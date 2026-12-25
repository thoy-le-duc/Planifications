/**
 * T174 — « Jamais plantée » et « Rétablir la culture » sur plus de planches qu'un envoi n'en porte : le serveur refuse un
 * envoi de plus de 500 écritures. La file `ps_crud` compte ce qui part vraiment. Coupé entre deux envois, l'état reste
 * vrai et le geste se reprend ou s'annule en entier. Un traitement ou une plantation arrivés entre-temps arrêtent tout.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type BaseLocale, type PorteDonnees, type SaisieEvenement } from '@planif/sync';
import { creerBasePowerSyncCrud, type BasePowerSyncCrud } from '../aujourdhui/test/base-powersync-crud.ts';
import type { SchemaJson } from '../aujourdhui/test/base-powersync.ts';
import { EMPLACEMENT, FERME, OCCUPATION_LAITUE, SERIE_LAITUE, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { creerBanc, type Ligne } from '../serie/test/outils.ts';
import { arracherEnsemble, gesteGarde } from './arrachages.ts';
import { lireRetirees, retablirCulture } from './retirees.ts';

const JOUR = '2027-06-20';
const N = 600;
const planche = (k: number) => `0192f0c1-1212-7000-9000-${String(1_000_000 + k).padStart(12, '0')}`;
const occupation = (k: number) => `0192f0c1-1212-7000-9000-${String(2_000_000 + k).padStart(12, '0')}`;
const PLANCHES = Array.from({ length: N }, (_, k) => planche(k));
const ANCIENNE = occupation(9999);
let base: BasePowerSyncCrud;

beforeEach(async () => {
  const memoire = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (c: string) => memoire.get(c) ?? null, setItem: (c: string, v: string) => void memoire.set(c, v), removeItem: (c: string) => void memoire.delete(c) } });
  base = creerBasePowerSyncCrud(SCHEMA_LOCAL.toJSON() as SchemaJson);
  const banc = await creerBanc();
  const inserer = (table: string, l: Ligne) => base.execute(`INSERT INTO ${table} (${Object.keys(l).join(', ')}) VALUES (${Object.keys(l).map(() => '?').join(', ')})`, Object.values(l));
  for (const table of ['saison', 'famille', 'espece', 'variete', 'itineraire', 'zone', 'emplacement']) for (const l of banc.base.lireDirect<Ligne>(`SELECT * FROM ${table}`)) await inserer(table, l);
  const [s] = banc.base.lireDirect<Ligne>('SELECT * FROM serie WHERE id = ?', [SERIE_LAITUE]);
  const [o] = banc.base.lireDirect<Ligne>('SELECT * FROM occupation WHERE id = ?', [OCCUPATION_LAITUE]);
  const [e] = banc.base.lireDirect<Ligne>('SELECT * FROM emplacement WHERE id = ?', [EMPLACEMENT.t2p01]);
  banc.base.fermer();
  await inserer('serie', { ...s });
  for (const [k, id] of PLANCHES.entries()) {
    await inserer('emplacement', { ...e, id, code: `P${String(k)}` });
    await inserer('occupation', { ...o, id: occupation(k), emplacement_id: id });
  }
  // Retirée des mois plus tôt.
  await inserer('occupation', { ...o, id: ANCIENNE, emplacement_id: EMPLACEMENT.t2p03, supprime_le: '2027-03-01T08:00:00.000Z' });
}, 60_000);
afterEach(() => {
  base.fermer();
  Reflect.deleteProperty(globalThis, 'localStorage');
});

let instant = Date.parse(`${JOUR}T08:00:00Z`);
const porteSur = (b: BaseLocale): PorteDonnees => creerPorte(b, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => new Date((instant += 1000)) });
const porte = (): PorteDonnees => porteSur(base);
/** Base qui n'accepte que `n` envois. */
const coupee = (n: number): BaseLocale => ({
  getAll: (sql, p) => base.getAll(sql, p),
  execute: (sql, p) => base.execute(sql, p),
  onChange: (g, o) => base.onChange(g, o),
  writeTransaction: (fn) => (n-- > 0 ? base.writeTransaction(fn) : Promise.reject(new Error('base fermée'))),
});
/** Lignes de chaque envoi de l'action. */
const envois = async (action: () => Promise<unknown>): Promise<number[]> => {
  const avant = base.crud().at(-1)?.id ?? 0;
  await action();
  const parTx = new Map<unknown, number>();
  for (const l of base.crud()) if (l.id > avant) parTx.set(l.txId, (parTx.get(l.txId) ?? 0) + 1);
  return [...parTx.values()];
};
const statut = () => base.lireDirect<{ statut: string }>('SELECT statut FROM serie WHERE id = ?', [SERIE_LAITUE])[0]?.statut;
const enPlace = () => base.lireDirect<{ n: number }>('SELECT count(*) AS n FROM occupation WHERE supprime_le IS NULL')[0]?.n;
const jamais = (p: PorteDonnees) => arracherEnsemble(p, FERME, JOUR, [], [SERIE_LAITUE]);
const planter = (p: PorteDonnees) =>
  p.saisirEvenement({ type: 'realise', date: '2027-04-05', source: 'tap', culture: { sorte: 'serie', serieId: SERIE_LAITUE }, emplacementIds: PLANCHES.slice(0, 1), note: null, photos: [], remplaceEvenement: null, detail: { etape: 'plantation', quantiteReelle: null } } as unknown as SaisieEvenement);

it('T174 : prouvée par un seul traitement, notée arrachée puis annulée : ses dates réelles reviennent vides, comme avant', async () => {
  const dates = () => base.lireDirect('SELECT DISTINCT reel_du, reel_au FROM occupation WHERE supprime_le IS NULL');
  await porte().saisirEvenement({ type: 'traitement', date: '2027-05-03', source: 'tap', culture: { sorte: 'serie', serieId: SERIE_LAITUE }, emplacementIds: PLANCHES.slice(0, 2), note: null, photos: [], remplaceEvenement: null, detail: {} } as unknown as SaisieEvenement);
  expect(dates()).toEqual([{ reel_du: null, reel_au: null }]);
  const partis = await envois(async () => {
    const note = await arracherEnsemble(porte(), FERME, JOUR, [{ serieId: SERIE_LAITUE, libelle: 'Batavia', planches: PLANCHES.map((id) => ({ id, code: id })), date: '2027-06-07' }]);
    expect(note.notes, 'une seule culture, en trois saisies de 200 planches').toBe(1);
    expect(dates(), 'les 600 planches, pas seulement celles du premier envoi').toEqual([{ reel_du: '2027-04-05', reel_au: '2027-06-07' }]);
    await note.annuler();
  });
  expect(Math.max(...partis)).toBeLessThanOrEqual(500);
  expect(dates()).toEqual([{ reel_du: null, reel_au: null }]);
}, 60_000);

describe('T174 : « Jamais plantée » sur 600 planches', () => {
  it('envois de 500 au plus ; tout est retiré ; « Annuler » rend tout, de même', async () => {
    let note: Awaited<ReturnType<typeof jamais>> | undefined;
    const partis = await envois(async () => {
      note = await jamais(porte());
    });
    expect(partis.length).toBeGreaterThan(1);
    expect(Math.max(...partis)).toBeLessThanOrEqual(500);
    expect([statut(), enPlace(), note?.retirees]).toEqual(['abandonnee', 0, 1]);
    const retour = await envois(async () => {
      expect(await note?.annuler()).toBeNull();
    });
    expect(Math.max(...retour)).toBeLessThanOrEqual(500);
    expect([statut(), enPlace()]).toEqual(['prevue', N]);
  }, 60_000);

  it('coupé entre deux envois : la culture reste au plan avec ce qui lui reste, le geste est dit « en partie » et s’annule en entier', async () => {
    const erreur: unknown = await jamais(porteSur(coupee(1))).then(() => null, (e: unknown) => e);
    expect(erreur).toMatchObject({ name: 'GesteCoupe', retirees: 0, enPartie: 1 });
    expect(statut(), 'jamais dite retirée tant qu’elle ne l’est pas').toBe('prevue');
    expect(enPlace()).toBeGreaterThan(0);
    const garde = await gesteGarde(porte(), FERME, JOUR);
    expect(garde).toMatchObject({ notes: 0, retirees: 0, enPartie: 1 });
    expect(await garde?.annuler()).toBeNull();
    expect([statut(), enPlace()]).toEqual(['prevue', N]);
    expect(await gesteGarde(porte(), FERME, JOUR)).toBeNull();
  }, 60_000);

  it('coupé, puis recommencé : fini ; « Annuler » rend aussi ce que le premier essai avait retiré', async () => {
    await jamais(porteSur(coupee(1))).catch(() => undefined);
    await jamais(porte());
    expect([statut(), enPlace()]).toEqual(['abandonnee', 0]);
    const garde = await gesteGarde(porte(), FERME, JOUR);
    expect(garde).toMatchObject({ retirees: 1, enPartie: 0 });
    expect(await garde?.annuler()).toBeNull();
    expect([statut(), enPlace()]).toEqual(['prevue', N]);
  }, 60_000);

  it('l’annulation coupée elle aussi : le geste reste, et finit plus tard', async () => {
    await jamais(porte());
    const garde = await gesteGarde(porteSur(coupee(1)), FERME, JOUR);
    await expect(garde?.annuler()).rejects.toThrow('base fermée');
    const encore = await gesteGarde(porte(), FERME, JOUR);
    expect(encore).not.toBeNull();
    expect(await encore?.annuler()).toBeNull();
    expect([statut(), enPlace()]).toEqual(['prevue', N]);
  }, 60_000);

  it('plantation notée entre les deux envois : rien n’est retiré', async () => {
    let k = 0;
    const base2: BaseLocale = {
      ...coupee(1000),
      writeTransaction: async (fn) => {
        if (++k === 2) await planter(porte());
        return base.writeTransaction(fn);
      },
    };
    await expect(jamais(porteSur(base2))).rejects.toThrow('notée en terre');
    expect([statut(), enPlace()]).toEqual(['prevue', N]);
  }, 60_000);
});

describe('T174 : « Rétablir la culture » sur 600 planches', () => {
  const retiree = async () => {
    const r = (await lireRetirees(porte(), FERME))[0];
    if (r === undefined) throw new Error('rien de signalé');
    return r;
  };
  beforeEach(async () => {
    await jamais(porte());
    await planter(porte());
  }, 60_000);

  it('dit d’avance ce qui revient et ce qui ne revient pas ; envois de 500 au plus ; dates réelles partout ; annulable', async () => {
    const r = await retiree();
    expect(r.reviennent).toHaveLength(N);
    expect(r.restent).toEqual(['T2-P03']);
    let annuler: (() => Promise<string | null>) | undefined;
    const partis = await envois(async () => {
      annuler = (await retablirCulture(porte(), FERME, r)).annuler;
    });
    expect(Math.max(...partis)).toBeLessThanOrEqual(500);
    expect([statut(), enPlace()]).toEqual(['prevue', N]);
    expect(base.lireDirect<{ n: number }>(`SELECT count(*) AS n FROM occupation WHERE reel_du = '2027-04-05'`)[0]?.n).toBe(N);
    expect(await lireRetirees(porte(), FERME)).toEqual([]);
    const retour = await envois(async () => {
      expect(await annuler?.()).toBeNull();
    });
    expect(Math.max(...retour)).toBeLessThanOrEqual(500);
    expect([statut(), enPlace()]).toEqual(['abandonnee', 0]);
    expect((await retiree()).reviennent).toHaveLength(N);
  }, 60_000);

  it.each([1, 2])('coupé après %i envoi(s) : toujours signalée ; recommencé, tout revient, sauf la planche retirée avant', async (n) => {
    await expect(retablirCulture(porteSur(coupee(n)), FERME, await retiree())).rejects.toThrow('base fermée');
    expect(statut()).toBe('abandonnee');
    await retablirCulture(porte(), FERME, await retiree());
    expect([statut(), enPlace()]).toEqual(['prevue', N]);
    expect(base.lireDirect<{ supprime_le: string | null }>('SELECT supprime_le FROM occupation WHERE id = ?', [ANCIENNE])[0]?.supprime_le).toBe('2027-03-01T08:00:00.000Z');
  }, 60_000);

  it('une planche supprimée de la ferme entre-temps ne revient pas, et c’est dit ; la culture d’une autre ferme ne se rétablit pas d’ici', async () => {
    await base.execute(`UPDATE emplacement SET supprime_le = '2027-06-20T09:00:00.000Z' WHERE id = ?`, [planche(3)]);
    const r = await retiree();
    expect(r.reviennent).toHaveLength(N - 1);
    expect([...r.restent].sort()).toEqual(['P3', 'T2-P03']);
    await expect(retablirCulture(porte(), '0192f0c1-1212-7000-8000-0000000017ff', r)).rejects.toThrow();
    expect(statut()).toBe('abandonnee');
    await retablirCulture(porte(), FERME, r);
    expect(enPlace()).toBe(N - 1);
  }, 60_000);
});
