/**
 * T157 — la porte range les dates réelles, sur une base rangée comme PowerSync, AVEC sa file d'envoi : les occupations
 * touchées se repèrent dans `ps_crud`, le rangement y part avec la saisie, et un envoi ne passe jamais 500 lignes.
 * Le contrat complet : ./dates-rangees.test.ts (base mémoire, sans file).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ECRITURES_MAX_PAR_LOT, type Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type OrdreEcriture, type PorteDonnees } from '@planif/sync';
import { creerBasePowerSyncCrud, type BasePowerSyncCrud } from '../aujourdhui/test/base-powersync-crud.ts';
import type { SchemaJson } from '../aujourdhui/test/base-powersync.ts';

const FERME = 'ferme';
let base: BasePowerSyncCrud;
let porte: PorteDonnees;
const occupation = (id: string, serie: string | null, planche: string, d: Readonly<Record<string, string | null>> = {}): OrdreEcriture => {
  const l = { id, ferme_id: FERME, emplacement_id: planche, serie_id: serie, longueur_m: 30, prevu_du: '2027-04-05', prevu_au: '2027-06-07', reel_du: null, reel_au: null, ...d };
  return { sql: `INSERT INTO occupation (${Object.keys(l).join(', ')}) VALUES (${Object.keys(l).map(() => '?').join(', ')})`, parametres: Object.values(l) };
};
beforeEach(async () => {
  base = creerBasePowerSyncCrud(SCHEMA_LOCAL.toJSON() as SchemaJson);
  let instant = Date.parse('2027-05-18T08:00:00Z');
  porte = creerPorte(base, { utilisateurId: 'moi' as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => new Date((instant += 1000)) });
  await porte.ecrireEnsemble([occupation('o1', 's', 'p1'), occupation('o2', 's', 'p2'), occupation('voisine', 't', 'p1')]);
});
afterEach(() => {
  base.fermer();
});
const saisir = (etape: 'plantation' | 'arrachage', date: string, planches: readonly string[]) =>
  porte.saisirEvenement({ type: 'realise', date: date as never, source: 'tap', culture: { sorte: 'serie', serieId: 's' as Id<'Serie'> }, emplacementIds: planches as never, note: null, photos: [], remplaceEvenement: null, detail: { etape, quantiteReelle: null } });
const reel = (id: string) => base.lireDirect<{ reel_du: string | null; reel_au: string | null }>('SELECT reel_du, reel_au FROM occupation WHERE id = ?', [id])[0];
/** Ce que l'action a mis dans la file, une transaction à la fois. */
const file = async (action: () => Promise<unknown>) => {
  const avant = base.crud().at(-1)?.id ?? 0;
  await action();
  return base.crud().filter((c) => c.id > avant);
};

describe('T157 : rangement et file d’envoi', () => {
  it('la saisie et ses dates partent ensemble, une ligne par occupation changée, les deux colonnes seules', async () => {
    const lignes = await file(() => saisir('arrachage', '2027-05-18', ['p1']));
    expect(lignes.map((l) => [l.op, l.type, l.ligneId === 'o1' ? l.data : null])).toEqual([
      ['PUT', 'evenement', null],
      ['PATCH', 'occupation', { reel_du: '2027-04-05', reel_au: '2027-05-18' }],
    ]);
    expect(new Set(lignes.map((l) => l.txId)).size).toBe(1);
  });

  it('rien à changer : rien de plus dans la file', async () => {
    await saisir('plantation', '2027-04-09', ['p1', 'p2']);
    const lignes = await file(() =>
      porte.saisirEvenement({ type: 'recolte', date: '2027-05-20' as never, source: 'tap', culture: { sorte: 'serie', serieId: 's' as Id<'Serie'> }, emplacementIds: ['p1'] as never, note: null, photos: [], remplaceEvenement: null, detail: { quantite: 3, unite: 'piece', categorie: null } }),
    );
    expect(lignes.map((l) => l.type)).toEqual(['evenement']);
  });

  it('occupation ajoutée, ou modifiée sans dire laquelle : repérée dans la file ; les autres séries intactes', async () => {
    await saisir('plantation', '2027-04-09', ['p1', 'p2']);
    await porte.ecrireEnsemble([occupation('o3', 's', 'p3')]);
    expect(reel('o3')).toEqual({ reel_du: '2027-04-09', reel_au: null });
    await saisir('arrachage', '2027-05-18', ['p3']);
    await porte.ecrire(`UPDATE occupation SET emplacement_id = 'p9' WHERE emplacement_id = 'p3'`);
    expect(reel('o3'), 'déplacée : l’arrachage de p3 ne la suit pas').toEqual({ reel_du: '2027-04-09', reel_au: null });
    expect(reel('voisine')).toEqual({ reel_du: null, reel_au: null });
  });

  it('un lot presque plein : ce qui ne tient pas dans les 500 lignes attend la synchro, l’envoi n’est jamais refusé', async () => {
    const planches = Array.from({ length: 30 }, (_, k) => `x${String(k)}`);
    await porte.ecrireEnsemble(planches.map((p) => occupation(`occ-${p}`, 's', p)));
    const autres = Array.from({ length: ECRITURES_MAX_PAR_LOT - 11 }, (_, k) => occupation(`plein-${String(k)}`, null, 'p1'));
    const { ordre, verification } = porte.preparerSaisie({ type: 'realise', date: '2027-04-09' as never, source: 'tap', culture: { sorte: 'serie', serieId: 's' as Id<'Serie'> }, emplacementIds: planches as never, note: null, photos: [], remplaceEvenement: null, detail: { etape: 'plantation', quantiteReelle: null } });
    const lignes = await file(() => porte.ecrireEnsemble([...autres, ordre], verification));
    expect(lignes).toHaveLength(ECRITURES_MAX_PAR_LOT);
    expect(lignes.filter((l) => l.op === 'PATCH')).toHaveLength(10);
  });
});
