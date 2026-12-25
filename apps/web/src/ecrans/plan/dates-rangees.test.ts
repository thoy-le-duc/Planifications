/**
 * T157 (critique) — le téléphone range les dates réelles à l'écriture, hors ligne compris (base mémoire, sans réseau).
 *
 * Contrat : toute écriture par la porte (`saisirEvenement`, `ecrireEnsemble`) qui note, corrige ou annule un réalisé ou
 * une récolte d'une série, ou qui ajoute, déplace ou supprime une occupation, recalcule DANS LA MÊME transaction
 * `occupation.reel_du` / `reel_au` de la seule série touchée (UPDATE de la vue `occupation`, donc envoyé au serveur) :
 * `reel_du` = mise en place notée (à défaut, pour un arrachage, la date prévue) ; `reel_au` = arrachage noté seulement,
 * jamais une fin décalée. Doute (récolte après l'arrachage, arrachage sans planche) : `reel_au` vide. Pérennes,
 * couvertures, séries sans aucun événement, autres fermes : jamais touchées. Mêmes règles qu'au serveur
 * (apps/api/src/sync/dates-reelles-accord.integration.test.ts).
 * Un envoi du téléphone ne passe pas 500 lignes (le serveur le refuse) : un geste groupé se coupe en conséquence.
 *
 * Ferme : ../serie/test/ferme-serie.ts, la batavia (05/04 → 07/06/2027) posée sur T2-P01 et T2-P02.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, type BaseLocale, type PorteDonnees } from '@planif/sync';
import type { Culture } from '../aujourdhui/calculs.ts';
import { annulerSaisie, changerDate, evenementDuJournal, marquerFait, noterRecolte, type ContexteEcriture } from '../aujourdhui/ecritures.ts';
import { ecrireDictee } from '../dicter/ecrire.ts';
import { EMPLACEMENT, ESPECE, FERME, OCCUPATION_FRAISE, OCCUPATION_LAITUE, SERIE_LAITUE, UTILISATEUR, VARIETE } from '../serie/test/ferme-serie.ts';
import { creerBanc, type Banc, type Ligne } from '../serie/test/outils.ts';
import { arracherEnsemble } from './arrachages.ts';

const [P1, P2] = [EMPLACEMENT.t2p01, EMPLACEMENT.t2p02];
const SUR_P1 = '0192f0c1-1212-7000-8000-000000001571';
const AUTRE_FERME = '0192f0c1-1212-7000-8000-00000000f057';
let b: Banc;

const copier = async (table: string, id: string, change: Ligne): Promise<void> => {
  const [o] = b.base.lireDirect<Ligne>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
  const copie = { ...o, ...change };
  await b.base.execute(`INSERT INTO ${table} (${Object.keys(copie).join(', ')}) VALUES (${Object.keys(copie).map(() => '?').join(', ')})`, Object.values(copie));
};
beforeEach(async () => {
  b = await creerBanc();
  await copier('occupation', OCCUPATION_LAITUE, { id: SUR_P1, emplacement_id: P1 });
});
afterEach(() => {
  b.base.fermer();
});

const porteSur = (base: BaseLocale, jour: string): PorteDonnees => {
  let instant = Date.parse(`${jour}T08:00:00Z`);
  return creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => new Date(instant++) });
};
const porteAu = (jour: string): PorteDonnees => porteSur(b.base, jour);
const ctx = (jour: string, porte = porteAu(jour)): ContexteEcriture => ({ porte, fermeId: FERME, aujourdhui: jour });
const batavia = (planches: readonly string[] = [P1, P2]): Culture => ({
  cible: { sorte: 'serie', serieId: SERIE_LAITUE as Id<'Serie'> },
  cibleId: SERIE_LAITUE,
  especeId: ESPECE.batavia,
  varieteId: VARIETE.grenobloise,
  espece: 'Batavia',
  variete: 'Grenobloise',
  unite: 'piece',
  famille: null,
  emplacements: planches.map((id) => ({ id, code: id === P1 ? 'T2-P01' : 'T2-P02', zone: 'Tunnel 2' })) as unknown as Culture['emplacements'],
});
const reel = (id: string): [unknown, unknown] => {
  const [o] = b.base.lireDirect<Ligne>('SELECT reel_du, reel_au FROM occupation WHERE id = ?', [id]);
  if (o === undefined) throw new Error('occupation absente');
  return [o.reel_du, o.reel_au];
};
const deux = () => [reel(SUR_P1), reel(OCCUPATION_LAITUE)];
const RIEN = [null, null];
const vu = async (jour: string, id: string) => {
  const ev = await evenementDuJournal(ctx(jour), id);
  if (ev === null) throw new Error('saisie absente');
  return ev;
};

describe('T157 : noter, corriger, annuler', () => {
  it('planté en avance puis date corrigée en retard : reel_du suit, reel_au reste vide ; annulé : tout se vide', async () => {
    const id = await marquerFait(ctx('2027-03-31'), batavia(), 'plantation');
    expect(deux()).toEqual([['2027-03-31', null], ['2027-03-31', null]]);
    const corrigee = await changerDate(ctx('2027-04-20'), await vu('2027-04-20', id), '2027-04-10');
    expect(deux()).toEqual([['2027-04-10', null], ['2027-04-10', null]]);
    await annulerSaisie(ctx('2027-04-21'), await vu('2027-04-21', corrigee));
    expect(deux()).toEqual([RIEN, RIEN]);
  });

  it('arraché planche par planche : chacune sa date ; la correction la déplace, l’annulation la rend', async () => {
    const un = await marquerFait(ctx('2027-05-10'), batavia([P1]), 'arrachage');
    expect(deux()).toEqual([['2027-04-05', '2027-05-10'], RIEN]);
    await marquerFait(ctx('2027-05-18'), batavia([P2]), 'arrachage');
    expect(deux()).toEqual([['2027-04-05', '2027-05-10'], ['2027-04-05', '2027-05-18']]);
    const corrigee = await changerDate(ctx('2027-05-19'), await vu('2027-05-19', un), '2027-05-08');
    expect(reel(SUR_P1)[1]).toBe('2027-05-08');
    await annulerSaisie(ctx('2027-05-20'), await vu('2027-05-20', corrigee));
    expect(deux()).toEqual([RIEN, ['2027-04-05', '2027-05-18']]);
  });

  it('récolte notée après l’arrachage : reel_au se vide ; récolte annulée : il revient', async () => {
    await marquerFait(ctx('2027-05-18'), batavia(), 'arrachage');
    expect(reel(SUR_P1)[1]).toBe('2027-05-18');
    const id = await noterRecolte(ctx('2027-05-20'), batavia(), 12, 'piece');
    expect([reel(SUR_P1)[1], reel(OCCUPATION_LAITUE)[1]]).toEqual([null, null]);
    await annulerSaisie(ctx('2027-05-20'), await vu('2027-05-20', id));
    expect(reel(SUR_P1)[1]).toBe('2027-05-18');
  });

  it('par `saisirEvenement` (voix, agent) : de même ; un arrachage sans planche ne libère rien', async () => {
    const porte = porteAu('2027-05-18');
    const saisir = (etape: 'plantation' | 'arrachage', date: string, emplacementIds: readonly string[]) =>
      porte.saisirEvenement({ type: 'realise', date: date as never, source: 'voix', culture: { sorte: 'serie', serieId: SERIE_LAITUE as Id<'Serie'> }, emplacementIds: emplacementIds as never, note: null, photos: [], remplaceEvenement: null, detail: { etape, quantiteReelle: null } });
    await saisir('plantation', '2027-04-02', [P1, P2]);
    expect(reel(SUR_P1)).toEqual(['2027-04-02', null]);
    await saisir('arrachage', '2027-05-18', []);
    expect(deux()).toEqual([['2027-04-02', null], ['2027-04-02', null]]);
  });

  it('dictée validée : arrachage rangé avec le lot ; « Annuler » le retire', async () => {
    const annuler = await ecrireDictee(porteAu('2027-05-18'), FERME, [{ date: '2027-05-18', ecritures: [{ sorte: 'fait', culture: batavia([P1]), etape: 'arrachage' }] }], () => undefined);
    expect(deux()).toEqual([['2027-04-05', '2027-05-18'], RIEN]);
    await annuler();
    expect(deux()).toEqual([RIEN, RIEN]);
  });
});

describe('T157 : occupation ajoutée, déplacée, supprimée', () => {
  const COLONNES = ['id', 'ferme_id', 'emplacement_id', 'serie_id', 'longueur_m', 'prevu_du', 'prevu_au'];
  const ajout = (id: string, planche: string) => ({ sql: `INSERT INTO occupation (${COLONNES.join(', ')}) VALUES (${COLONNES.map(() => '?').join(', ')})`, parametres: [id, FERME, planche, SERIE_LAITUE, 30, '2027-04-05', '2027-06-07'] });

  it('ajoutée après la saisie : elle prend ses dates ; déplacée : la plantation la suit, pas l’arrachage ; supprimée : intacte', async () => {
    await marquerFait(ctx('2027-04-09'), batavia(), 'plantation');
    const neuve = '0192f0c1-1212-7000-8000-000000001573';
    await porteAu('2027-04-10').ecrireEnsemble([ajout(neuve, EMPLACEMENT.c2p01)]);
    expect(reel(neuve)).toEqual(['2027-04-09', null]);

    await marquerFait(ctx('2027-05-18'), batavia([P1]), 'arrachage');
    await porteAu('2027-05-19').ecrireEnsemble([{ sql: 'UPDATE occupation SET emplacement_id = ? WHERE id = ?', parametres: [EMPLACEMENT.c3p01, SUR_P1] }]);
    expect(reel(SUR_P1), 'sur sa nouvelle planche').toEqual(['2027-04-09', null]);

    await porteAu('2027-05-20').ecrireEnsemble([{ sql: 'UPDATE occupation SET supprime_le = ? WHERE id = ?', parametres: ['2027-05-20T08:00:00.000Z', neuve] }]);
    await marquerFait(ctx('2027-05-21'), batavia([P2]), 'arrachage');
    expect([reel(neuve), reel(OCCUPATION_LAITUE)]).toEqual([['2027-04-09', null], ['2027-04-09', '2027-05-21']]);
  });
});

describe('T157 : ce qui n’est jamais touché', () => {
  it('pérenne, couverture, série sans saisie, autre ferme : identiques ; une saisie d’une autre ferme ne compte pas', async () => {
    const COUVERTURE = '0192f0c1-1212-7000-8000-000000001574';
    const MUETTE = '0192f0c1-1212-7000-8000-000000001575';
    const AILLEURS = '0192f0c1-1212-7000-8000-000000001576';
    await copier('occupation', OCCUPATION_LAITUE, { id: COUVERTURE, serie_id: null, evenement_id: 'bache', emplacement_id: P1 });
    await copier('serie', SERIE_LAITUE, { id: 'muette' });
    await copier('occupation', OCCUPATION_LAITUE, { id: MUETTE, serie_id: 'muette', emplacement_id: P1, reel_du: '2027-04-01', reel_au: '2027-04-30' });
    await copier('occupation', OCCUPATION_LAITUE, { id: AILLEURS, ferme_id: AUTRE_FERME });
    b.base.recevoir(`INSERT INTO evenement (id, ferme_id, auteur_id, date, horodatage, type, source, serie_id, emplacement_ids, detail, photos) VALUES ('ailleurs', ?, ?, '2027-05-01', '2027-05-01T08:00:00.000Z', 'realise', 'tap', ?, ?, '{"etape":"arrachage","quantiteReelle":null}', '[]')`, [AUTRE_FERME, UTILISATEUR, SERIE_LAITUE, JSON.stringify([P1, P2])]);
    const temoins = () => b.base.lireDirect<Ligne>('SELECT * FROM occupation WHERE id IN (?, ?, ?, ?) ORDER BY id', [OCCUPATION_FRAISE, COUVERTURE, MUETTE, AILLEURS]);
    const avant = temoins();

    await marquerFait(ctx('2027-05-18'), batavia([P1]), 'arrachage');
    await porteAu('2027-05-19').ecrireEnsemble([{ sql: 'UPDATE occupation SET position_m = NULL WHERE id IN (?, ?)', parametres: [MUETTE, OCCUPATION_FRAISE] }]);
    expect(deux(), 'la saisie de l’autre ferme ne libère pas P2').toEqual([['2027-04-05', '2027-05-18'], RIEN]);
    expect(temoins()).toEqual(avant);
  });
});

/** Base qui refuse toute écriture sur `occupation` après les `permises` premières. */
const enPanne = (permises = 0): BaseLocale => {
  let faites = 0;
  return {
    getAll: (sql, p) => b.base.getAll(sql, p),
    execute: (sql, p) => b.base.execute(sql, p),
    onChange: (g, o) => b.base.onChange(g, o),
    writeTransaction: (fn) =>
      b.base.writeTransaction((tx) =>
        fn({
          getAll: (sql, p) => tx.getAll(sql, p),
          execute: (sql, p) => (/^\s*UPDATE\s+"?occupation\b/i.test(sql) && faites++ >= permises ? Promise.reject(new Error('disque plein')) : tx.execute(sql, p)),
        }),
      ),
  };
};
const evenements = () => b.base.lireDirect<Ligne>('SELECT * FROM evenement ORDER BY id');

describe('T157 : une seule transaction', () => {
  it('le rangement échoue : la saisie n’est pas écrite non plus', async () => {
    await expect(marquerFait(ctx('2027-05-18', porteSur(enPanne(), '2027-05-18')), batavia(), 'arrachage')).rejects.toThrow('disque plein');
    expect([evenements(), deux()]).toEqual([[], [RIEN, RIEN]]);
  });
});

describe('T157 : noter d’un coup, plus de 500 lignes', () => {
  const N = 900;
  const id = (k: number) => `0192f0c1-1212-7000-9000-${String(k).padStart(12, '0')}`;
  const semer = async () => {
    await b.base.writeTransaction(async (tx) => {
      const [s] = b.base.lireDirect<Ligne>('SELECT * FROM serie WHERE id = ?', [SERIE_LAITUE]);
      const [o] = b.base.lireDirect<Ligne>('SELECT * FROM occupation WHERE id = ?', [OCCUPATION_LAITUE]);
      const inserer = async (table: string, l: Ligne) => {
        await tx.execute(`INSERT INTO ${table} (${Object.keys(l).join(', ')}) VALUES (${Object.keys(l).map(() => '?').join(', ')})`, Object.values(l));
      };
      for (let k = 0; k < N; k++) {
        await inserer('serie', { ...s, id: id(k) });
        for (const [n, planche] of [P1, P2].entries()) await inserer('occupation', { ...o, id: `${id(k)}-${String(n)}`, serie_id: id(k), emplacement_id: planche });
      }
    });
  };
  const liste = Array.from({ length: N }, (_, k) => ({ serieId: id(k), libelle: 'Batavia', planches: [{ id: P1, code: 'T2-P01' }, { id: P2, code: 'T2-P02' }], date: '2027-06-07' }));
  const ranges = () => b.base.lireDirect<{ n: number }>(`SELECT count(*) AS n FROM occupation WHERE reel_au = '2027-06-07'`)[0]?.n;
  /** Base qui compte, transaction par transaction, les lignes écrites : ce que le téléphone enverra d'un bloc. */
  const compter = () => {
    const envois: number[] = [];
    const base: BaseLocale = {
      getAll: (sql, p) => b.base.getAll(sql, p),
      execute: (sql, p) => b.base.execute(sql, p),
      onChange: (g, o) => b.base.onChange(g, o),
      writeTransaction: (fn) => {
        let lignes = 0;
        return b.base
          .writeTransaction((tx) =>
            fn({
              getAll: (sql, p) => tx.getAll(sql, p),
              execute: async (sql, p) => {
                const r = await tx.execute(sql, p);
                lignes += r.rowsAffected;
                return r;
              },
            }),
          )
          .then((r) => {
            envois.push(lignes);
            return r;
          });
      },
    };
    return { base, envois };
  };

  it('900 séries sur deux planches : tout est rangé, en envois que le serveur accepte, et tout s’annule', async () => {
    await semer();
    const { base, envois } = compter();
    const note = await arracherEnsemble(porteSur(base, '2027-06-20'), FERME, '2027-06-20', liste);
    expect([note.notes, ranges()]).toEqual([N, 2 * N]);
    expect(Math.max(...envois), 'lignes par envoi').toBeLessThanOrEqual(500);
    envois.length = 0;
    await note.annuler();
    expect(ranges()).toBe(0);
    expect(Math.max(...envois), 'lignes par envoi, à l’annulation').toBeLessThanOrEqual(500);
  }, 180_000);

  it('une panne en cours de route : rien ne reste noté', async () => {
    await semer();
    // Elle survient à la 700e occupation rangée, après le premier envoi ; une fois.
    let faites = 0;
    const panne: BaseLocale = {
      getAll: (sql, p) => b.base.getAll(sql, p),
      execute: (sql, p) => b.base.execute(sql, p),
      onChange: (g, o) => b.base.onChange(g, o),
      writeTransaction: (fn) =>
        b.base.writeTransaction((tx) =>
          fn({
            getAll: (sql, p) => tx.getAll(sql, p),
            execute: async (sql, p) => {
              const r = await tx.execute(sql, p);
              if (!/^\s*UPDATE\s+"?occupation\b/i.test(sql)) return r;
              const avant = faites;
              faites += r.rowsAffected;
              if (avant < 700 && faites >= 700) throw new Error('disque plein');
              return r;
            },
          }),
        ),
    };
    await expect(arracherEnsemble(porteSur(panne, '2027-06-20'), FERME, '2027-06-20', liste)).rejects.toThrow('disque plein');
    expect(ranges()).toBe(0);
  }, 180_000);
});

describe('T157 : une saisie ne relit que sa série', () => {
  it('3 000 saisies d’autres séries : aucune lecture ne les ramène', async () => {
    await b.base.writeTransaction(async (tx) => {
      for (let k = 0; k < 3000; k++) await tx.execute(`INSERT INTO evenement (id, ferme_id, auteur_id, date, horodatage, type, source, serie_id, emplacement_ids, detail, photos) VALUES (?, ?, ?, '2027-05-01', '2027-05-01T08:00:00.000Z', 'realise', 'tap', ?, '[]', '{"etape":"arrachage","quantiteReelle":null}', '[]')`, [`autre-${String(k)}`, FERME, UTILISATEUR, `autre-serie-${String(k % 500)}`]);
    });
    let plusGros = 0;
    const lu = <T,>(sql: string, lignes: T[]): T[] => {
      if (/\bevenement\b/.test(sql)) plusGros = Math.max(plusGros, lignes.length, JSON.stringify(lignes).length / 200);
      return lignes;
    };
    const base: BaseLocale = {
      getAll: async (sql, p) => lu(sql, await b.base.getAll(sql, p)),
      execute: (sql, p) => b.base.execute(sql, p),
      onChange: (g, o) => b.base.onChange(g, o),
      writeTransaction: (fn) => b.base.writeTransaction((tx) => fn({ execute: (sql, p) => tx.execute(sql, p), getAll: async (sql, p) => lu(sql, await tx.getAll(sql, p)) })),
    };
    await marquerFait(ctx('2027-05-18', porteSur(base, '2027-05-18')), batavia(), 'arrachage');
    expect(reel(SUR_P1)[1]).toBe('2027-05-18');
    expect(plusGros).toBeLessThan(100);
  });
});
