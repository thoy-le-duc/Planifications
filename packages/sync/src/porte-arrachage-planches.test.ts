/**
 * T157 — un arrachage se note planche par planche : une autre planche de la série se note ensuite, jamais deux
 * fois la même (T13e à T13o), par tous les chemins d'écriture.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DateCalendaire, Id } from '@planif/core';
import { DejaFait, faitDeLigne } from './fait-unique.ts';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees, type SaisieEvenement } from './index.ts';
import { creerBaseMemoire, type BaseMemoire } from './test/base-memoire.ts';

const uuid = (n: number) => `0192f0c1-1570-7000-8000-${n.toString(16).padStart(12, '0')}`;
const [FERME, SERIE, P1, P2, P3] = [uuid(1), uuid(2), uuid(11), uuid(12), uuid(13)];
let base: BaseMemoire;
let porte: PorteDonnees;
beforeEach(() => {
  base = creerBaseMemoire(SCHEMA_LOCAL);
  porte = creerPorte(base, { utilisateurId: uuid(3) as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
});
afterEach(() => {
  base.fermer();
});
const fait = (planches: readonly string[], etape: 'arrachage' | 'plantation' = 'arrachage', remplaceEvenement: SaisieEvenement['remplaceEvenement'] = null): SaisieEvenement => ({
  type: 'realise', date: '2027-05-18' as DateCalendaire, source: 'tap', culture: { sorte: 'serie', serieId: SERIE as Id<'Serie'> }, emplacementIds: planches as Id<'Emplacement'>[], note: null, photos: [], remplaceEvenement, detail: { etape, quantiteReelle: null },
});
const n = () => base.lireDirect<{ n: number }>('SELECT count(*) AS n FROM evenement')[0]?.n;
/** Le chemin de l'écran. */
const ecran = async (s: SaisieEvenement) => {
  const e = porte.preparerSaisie(s);
  await porte.ecrireEnsemble([e.ordre], e.verification);
  return e.id;
};

describe.each([['écran', (s: SaisieEvenement) => ecran(s)], ['voix, agent', (s: SaisieEvenement) => porte.saisirEvenement(s)]] as const)('T157, arrachage par planche (%s)', (_nom, ecrire) => {
  it('une autre planche : écrit ; la même, ou un lot qui la contient : DejaFait, rien d’écrit', async () => {
    await ecrire(fait([P1]));
    await ecrire(fait([P2]));
    for (const planches of [[P1], [P2], [P1.toUpperCase()], [P1, P3]]) await expect(ecrire(fait(planches)), planches.join()).rejects.toBeInstanceOf(DejaFait);
    expect(n()).toBe(2);
    await ecrire(fait([P3]));
  });

  it('une saisie sans planche vaut pour toute la série, dans les deux sens', async () => {
    await ecrire(fait([]));
    await expect(ecrire(fait([P1]))).rejects.toBeInstanceOf(DejaFait);
  });
  it('… et toute la série est refusée si une planche est déjà notée', async () => {
    await ecrire(fait([P1]));
    await expect(ecrire(fait([]))).rejects.toBeInstanceOf(DejaFait);
  });

  it('annulé : la planche se note de nouveau ; corrigé vers une autre : c’est elle qui compte', async () => {
    const id = await ecrire(fait([P1]));
    const corrige = await ecrire(fait([P2], 'arrachage', { sorte: 'correction', evenementId: id }));
    await expect(ecrire(fait([P2]))).rejects.toBeInstanceOf(DejaFait);
    await ecrire(fait([P1]));
    await ecrire(fait([P2], 'arrachage', { sorte: 'annulation', evenementId: corrige }));
    await ecrire(fait([P2]));
  });

  it('la plantation, elle, reste unique pour toute la série', async () => {
    await ecrire(fait([P1], 'plantation'));
    await expect(ecrire(fait([P2], 'plantation'))).rejects.toBeInstanceOf(DejaFait);
  });
});

describe('T157 : deux saisies ensemble, deux téléphones', () => {
  it('deux arrachages d’une même transaction qui partagent une planche : rien d’écrit ; de planches distinctes : écrits', async () => {
    const lot = (a: readonly string[], b: readonly string[]) => {
      const [x, y] = [porte.preparerSaisie(fait(a)), porte.preparerSaisie(fait(b))];
      return porte.ecrireEnsemble([x.ordre, y.ordre], x.verification);
    };
    await expect(lot([P1, P2], [P2, P3])).rejects.toBeInstanceOf(DejaFait);
    expect(n()).toBe(0);
    await lot([P1], [P2]);
    expect(n()).toBe(2);
  });

  it('noté sur un autre téléphone, puis reçu : la même planche est refusée ici, l’autre non', async () => {
    base.recevoir(`INSERT INTO evenement (id, ferme_id, auteur_id, date, horodatage, type, source, serie_id, emplacement_ids, detail, photos) VALUES (?, ?, ?, '2027-05-18', '2027-05-18T06:00:00.000Z', 'realise', 'tap', ?, ?, '{"etape":"arrachage","quantiteReelle":null}', '[]')`, [uuid(50), FERME, uuid(4), SERIE, JSON.stringify([P1])]);
    await expect(ecran(fait([P1]))).rejects.toBeInstanceOf(DejaFait);
    await ecran(fait([P2]));
  });

  it('liste de planches illisible : toute la série, comme avant T157', () => {
    const ligne = { ferme_id: FERME, type: 'realise', serie_id: SERIE, campagne_id: null, remplace_sorte: null, detail: '{"etape":"arrachage"}' };
    for (const emplacement_ids of [undefined, null, 'x', '[]']) expect(faitDeLigne({ ...ligne, emplacement_ids })).not.toHaveProperty('emplacementIds');
  });
});

describe('T157 : un lot d’arrachages (« cultures finies »), contrôlé en une recherche', () => {
  const autre = (k: number) => uuid(1000 + k);
  const pour = (serie: string, planches: readonly string[]): SaisieEvenement => ({ ...fait(planches), culture: { sorte: 'serie', serieId: serie as Id<'Serie'> } });
  const ecrire = (saisies: readonly SaisieEvenement[]) => {
    const e = saisies.map((s) => porte.preparerSaisie(s));
    return porte.ecrireEnsemble(e.map((x) => x.ordre), e[0]?.verification);
  };
  const lot = Array.from({ length: 40 }, (_, k) => pour(autre(k), [P1]));

  it('quarante séries : tout s’écrit, en quelques lectures', async () => {
    const lues: string[] = [];
    const espion = creerPorte({ ...base, getAll: (sql, p) => base.getAll(sql, p), execute: (sql, p) => base.execute(sql, p), onChange: (g, o) => base.onChange(g, o), writeTransaction: (fn) => base.writeTransaction((tx) => fn({ ...tx, execute: (sql, p) => tx.execute(sql, p), getAll: (sql, p) => { lues.push(sql); return tx.getAll(sql, p); } })) }, { utilisateurId: uuid(3) as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
    const e = lot.map((s) => espion.preparerSaisie(s));
    await espion.ecrireEnsemble(e.map((x) => x.ordre), e[0]?.verification);
    expect(n()).toBe(40);
    expect(lues.length).toBeLessThan(10);
  });

  it.each([
    ['déjà noté', async () => { await ecran(pour(autre(7), [P1])); }, false],
    ['déjà noté sur toute la série', async () => { await ecran(pour(autre(7), [])); }, false],
    ['déjà noté sur une autre planche', async () => { await ecran(pour(autre(7), [P2])); }, true],
    ['une correction y mène', async () => { const id = await ecran(pour(autre(7), [P2])); await ecran({ ...pour(autre(7), [P1]), remplaceEvenement: { sorte: 'correction', evenementId: id } }); }, false],
    ['noté puis annulé', async () => { const id = await ecran(pour(autre(7), [P1])); await ecran({ ...pour(autre(7), [P1]), remplaceEvenement: { sorte: 'annulation', evenementId: id } }); }, true],
    ['une plantation notée', async () => { await ecran({ ...fait([P1], 'plantation'), culture: { sorte: 'serie', serieId: autre(7) as Id<'Serie'> } }); }, true],
  ] as const)('un seul du lot : %s', async (_nom, avant, passe) => {
    await avant();
    const deja = n() ?? 0;
    if (passe) await ecrire(lot);
    else await expect(ecrire(lot)).rejects.toBeInstanceOf(DejaFait);
    expect(n(), 'tout ou rien').toBe(passe ? deja + 40 : deja);
  });

  it('deux saisies du lot sur la même série : refusé si elles partagent une planche, écrit sinon', async () => {
    await expect(ecrire([...lot, pour(autre(3), [P1, P2])])).rejects.toBeInstanceOf(DejaFait);
    expect(n()).toBe(0);
    await ecrire([...lot, pour(autre(3), [P2])]);
    expect(n()).toBe(41);
  });
});
