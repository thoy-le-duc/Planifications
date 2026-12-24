/**
 * Tests d'acceptation T154 (critique) — corriger et arracher une plantation pérenne, côté cœur. Pur.
 *
 * Contrat nouveau, dans '@planif/core/plantation' (lignes `plantation` et `occupation` en snake_case,
 * comme `preparerPlantation`) :
 *   arracherPlantation({ plantation, occupations, date, emplacementIds? }, nouvelId)
 *     → { ok: true, nouvelle: ligne | null, arrachee: { id, date_arrachage }, occupations: [{ id, plantation_id, reel_du, reel_au }] }
 *     | { ok: false, erreur: 'date_invalide' | 'avant_plantation' | 'aucune_planche' | 'planche_inconnue' }
 *     `emplacementIds` absent : toute la plantation. Une partie : la plantation d'origine garde son id, ses
 *     planches restantes (et ses campagnes) ; les planches arrachées passent sur `nouvelle`, sa copie, sans
 *     changer d'identifiant d'occupation. Toutes les planches encore en place citées : pas de `nouvelle`.
 *   corrigerPlantation({ plantation, occupations }, { datePlantation?, precisionDate?, varieteId?, nombrePlants? })
 *     → { ok: true, plantation: { date_plantation, precision_date, variete_id, nombre_plants }, occupations: [{ id, prevu_du, reel_du }] }
 *     | { ok: false, erreur: 'date_invalide' | 'apres_arrachage' }
 *   libellePlantee(date, precision, aujourdhui?) : « à planter le 15/03/2027 » quand la date est à venir.
 * Et `Occupation.saisieLe` (jour de saisie) : une année seule est en terre au plus tard ce jour-là.
 */
import { describe, expect, it } from 'vitest';
import type { DateCalendaire } from '../dates/index.ts';
import type { Emplacement, Id, Occupation } from '../domaine/index.ts';
import { construireExport } from '../export/index.ts';
import { detecterConflits } from '../planification/conflits.ts';
import { debutCertain } from '../planification/occupations.ts';
import { alertesRotation } from '../planification/rotation.ts';
import { validerOccupationDePlantation, validerPlantation } from '../saisies/plantation.ts';
import { arracherPlantation, corrigerPlantation, libellePlantee, preparerPlantation } from './index.ts';

const id = (n: number) => `0192f0c1-0154-7000-8000-${n.toString(16).padStart(12, '0')}`;
const FERME = id(1);
const [R1, R2, R3] = [id(11), id(12), id(13)] as const;
let compteur = 1000;
const nouvelId = () => id(compteur++);

type Ligne = Record<string, string | number | null>;
function asperges(d: { datePlantation?: string; precisionDate?: 'annee' | 'jour' } = {}) {
  const { plantation, occupations } = preparerPlantation(
    { fermeId: FERME, especeId: id(2), varieteId: null, nombrePlants: 300, datePlantation: d.datePlantation ?? '2019-01-01', precisionDate: d.precisionDate ?? 'annee', emplacements: [R1, R2, R3].map((e) => ({ id: e, longueurM: 30 })) },
    nouvelId,
  );
  return { plantation: plantation as Ligne, occupations: occupations as readonly Ligne[] };
}

type Arrachage = Extract<ReturnType<typeof arracherPlantation>, { ok: true }>;
function arracher(p: ReturnType<typeof asperges>, date: string, emplacementIds?: readonly string[]): Arrachage {
  const r = arracherPlantation({ ...p, date, ...(emplacementIds === undefined ? {} : { emplacementIds }) }, nouvelId);
  if (!r.ok) throw new Error(r.erreur);
  return r;
}
/** Les lignes après l'arrachage, comme le téléphone les aura. */
function apres(p: ReturnType<typeof asperges>, r: Arrachage) {
  const origine = r.nouvelle === null ? { ...p.plantation, date_arrachage: r.arrachee.date_arrachage } : p.plantation;
  return {
    plantations: r.nouvelle === null ? [origine] : [origine, r.nouvelle as Ligne],
    occupations: p.occupations.map((o): Ligne => ({ ...o, ...r.occupations.find((x) => x.id === o.id) })),
  };
}
/** Chaque ligne passe les règles que le serveur rejoue, dates comprises. */
function valides(x: ReturnType<typeof apres>): void {
  for (const l of x.plantations) {
    const p = validerPlantation(l);
    expect(p.ok, JSON.stringify(p)).toBe(true);
    if (!p.ok) continue;
    for (const o of x.occupations.filter((y) => y.plantation_id === l.id)) {
      const v = validerOccupationDePlantation(o, p.valeur);
      expect(v.ok, JSON.stringify(v)).toBe(true);
    }
  }
}

const planche = (e: string): Emplacement => ({ id: e, fermeId: FERME, supprimeLe: null, zoneId: id(3), code: 'R', longueurM: 30, largeurM: 1, actifDu: '2010-01-01', actifAu: null, remplace: [], sorte: 'rang' }) as unknown as Emplacement;
const versOccupation = (o: Ligne): Occupation =>
  ({
    id: o.id, fermeId: o.ferme_id, supprimeLe: null, emplacementId: o.emplacement_id, occupant: { sorte: 'plantation', plantationId: o.plantation_id }, place: { unite: 'longueur', longueurM: o.longueur_m },
    positionM: null, prevuDu: o.prevu_du, prevuAu: o.prevu_au, reel: o.reel_du === null ? null : { du: o.reel_du, au: o.reel_au },
  }) as unknown as Occupation;
const serie = (e: string, du: string, au: string): Occupation =>
  ({ id: 'serie', fermeId: FERME, supprimeLe: null, emplacementId: e, occupant: { sorte: 'serie', serieId: 's' as Id<'Serie'> }, place: { unite: 'longueur', longueurM: 30 }, positionM: null, prevuDu: du, prevuAu: au, reel: null }) as unknown as Occupation;

describe('T154 : arracher', () => {
  it('toute la plantation : une date, pas de seconde plantation, rien de supprimé', () => {
    const p = asperges();
    const r = arracher(p, '2026-10-15');
    expect(r.nouvelle).toBeNull();
    expect(r.arrachee).toEqual({ id: p.plantation.id, date_arrachage: '2026-10-15' });
    expect(r.occupations.map((o) => [o.id, o.plantation_id, o.reel_du, o.reel_au])).toEqual(p.occupations.map((o) => [o.id, p.plantation.id, '2019-01-01', '2026-10-15']));
    valides(apres(p, r));
  });

  it('une partie : la plantation se sépare en deux ; l’origine reste en place, les occupations gardent leur identifiant', () => {
    const p = asperges();
    const r = arracher(p, '2026-10-15', [R1, R2]);
    expect(r.nouvelle).toMatchObject({ ferme_id: FERME, espece_id: p.plantation.espece_id, variete_id: null, date_plantation: '2019-01-01', precision_date: 'annee', date_arrachage: '2026-10-15', supprime_le: null });
    expect(r.nouvelle?.id).not.toBe(p.plantation.id);
    expect(r.arrachee.id).toBe(r.nouvelle?.id);
    expect(r.occupations.map((o) => o.id)).toEqual(p.occupations.slice(0, 2).map((o) => o.id));
    for (const o of r.occupations) expect([o.plantation_id, o.reel_au]).toEqual([r.nouvelle?.id, '2026-10-15']);
    valides(apres(p, r));
  });

  it('toutes les planches citées une à une : comme toute la plantation', () => {
    expect(arracher(asperges(), '2026-10-15', [R3, R1, R2]).nouvelle).toBeNull();
  });

  it('une plantation prévue dont la date est passée (sans début réel) : l’arrachage pose le début réel', () => {
    const p = asperges({ datePlantation: '2025-03-15', precisionDate: 'jour' });
    const prevue = { ...p, occupations: p.occupations.map((o) => ({ ...o, reel_du: null })) };
    const r = arracher(prevue, '2026-10-15', [R1]);
    expect(r.occupations[0]).toMatchObject({ reel_du: '2025-03-15', reel_au: '2026-10-15' });
  });

  it.each<[string, string, readonly string[] | undefined, string]>([
    ['date impossible', '2026-02-30', undefined, 'date_invalide'],
    ['date absente', '', undefined, 'date_invalide'],
    ['avant la plantation', '2018-12-31', undefined, 'avant_plantation'],
    ['aucune planche', '2026-10-15', [], 'aucune_planche'],
    ['planche qui n’y est pas', '2026-10-15', [R1, id(99)], 'planche_inconnue'],
  ])('refusé : %s', (_nom, date, emplacementIds, erreur) => {
    expect(arracherPlantation({ ...asperges(), date, ...(emplacementIds === undefined ? {} : { emplacementIds }) }, nouvelId)).toEqual({ ok: false, erreur });
  });

  it('la place se libère à cette date : une série dès ce jour, pas de conflit ; la veille, si ; sur la planche gardée, toujours', () => {
    const p = asperges();
    const occ = apres(p, arracher(p, '2026-10-15', [R1])).occupations.map(versOccupation);
    const conflits = (e: string, du: string) => detecterConflits(planche(e), [...occ, serie(e, du, '2027-01-15')]).map((c) => c.sorte);
    expect(conflits(R1, '2026-10-15')).toEqual([]);
    expect(conflits(R1, '2026-10-14')).toEqual(['surcharge']);
    expect(conflits(R2, '2027-01-01')).toEqual(['surcharge']);
  });

  it('la rotation suit : le délai se compte depuis l’année de l’arrachage, pas depuis la plantation', () => {
    const p = asperges();
    const o = versOccupation(apres(p, arracher(p, '2026-10-15', [R1])).occupations[0] ?? {});
    const famille = 'fam' as Id<'Famille'>;
    const alertes = (annee: number) =>
      alertesRotation(
        { espece: { id: 'a' as Id<'Espece'>, familleId: famille, delaisRetour: undefined }, famille: { id: famille, delaiRetourMinimalAns: 4, delaiRetourConseilleAns: 6 } } as unknown as Parameters<typeof alertesRotation>[0],
        planche(R1),
        annee,
        { occupations: [{ occupation: o, especeId: 'a' as Id<'Espece'>, familleId: famille }], assolements: [], saisons: [] },
        { zones: [{ id: id(3) as Id<'Zone'>, zoneParenteId: null }], emplacements: [planche(R1)] },
      );
    expect(alertes(2027)[0]).toMatchObject({ niveau: 'rouge', lignes: [{ annee: 2026, ecartAns: 1 }] });
    expect(alertes(2031)[0]?.niveau).toBe('orange');
    expect(alertes(2032)).toEqual([]);
  });

  it('export : les deux plantations, l’année reste une année, la date d’arrachage entière', () => {
    const p = asperges();
    const x = apres(p, arracher(p, '2026-10-15', [R1, R2]));
    const h = { cree_le: '2026-10-15T08:00:00.000Z', modifie_le: '2026-10-15T08:00:00.000Z' };
    const f = construireExport({ fermeId: FERME, genereLe: h.cree_le, tables: { plantation: x.plantations.map((l) => ({ ...l, ...h })), occupation: x.occupations.map((l) => ({ ...l, ...h })) } });
    const csv = f.find((y) => y.chemin === 'plantation.csv')?.contenu ?? '';
    expect(csv.trim().split('\n')).toHaveLength(3);
    expect(csv).toContain('2026-10-15');
    expect(f.map((y) => y.contenu).join('')).not.toContain('2019-01-01');
  });
});

describe('T154 : corriger', () => {
  it('l’année : la plantation et toutes ses occupations suivent ; le reste ne change pas', () => {
    const p = asperges();
    const r = corrigerPlantation(p, { datePlantation: '2020-01-01', precisionDate: 'annee' });
    if (!r.ok) throw new Error(r.erreur);
    expect(r.plantation).toEqual({ date_plantation: '2020-01-01', precision_date: 'annee', variete_id: null, nombre_plants: 300 });
    expect(r.occupations).toEqual(p.occupations.map((o) => ({ id: o.id, prevu_du: '2020-01-01', reel_du: '2020-01-01' })));
  });
  it('variété et nombre de plants seuls : la date ne bouge pas ; « non dit » s’efface', () => {
    const r = corrigerPlantation(asperges(), { varieteId: id(5), nombrePlants: null });
    expect(r.ok && r.plantation).toEqual({ date_plantation: '2019-01-01', precision_date: 'annee', variete_id: id(5), nombre_plants: null });
  });
  it('une plantation à venir reste sans début réel', () => {
    const p = asperges({ datePlantation: '2027-03-15', precisionDate: 'jour' });
    const r = corrigerPlantation({ ...p, occupations: p.occupations.map((o) => ({ ...o, reel_du: null })) }, { datePlantation: '2027-04-01', precisionDate: 'jour' });
    expect(r.ok && r.occupations.map((o) => [o.prevu_du, o.reel_du])).toEqual(Array(3).fill(['2027-04-01', null]));
  });
  it('refusé : après l’arrachage, ou date impossible', () => {
    const p = asperges();
    const arrachee = { ...p, plantation: { ...p.plantation, date_arrachage: '2022-06-01' } };
    expect(corrigerPlantation(arrachee, { datePlantation: '2023-01-01', precisionDate: 'annee' })).toEqual({ ok: false, erreur: 'apres_arrachage' });
    expect(corrigerPlantation(p, { datePlantation: '2019-02-30', precisionDate: 'jour' })).toEqual({ ok: false, erreur: 'date_invalide' });
  });
});

describe('T154 : une année seule et le jour de saisie', () => {
  const en2026 = (saisieLe: string): Occupation =>
    ({ ...versOccupation(asperges({ datePlantation: '2026-01-01' }).occupations[0] ?? {}), anneeSeule: true, saisieLe: saisieLe as DateCalendaire });

  it('saisie en mars 2026, série de juin à septembre 2026 : conflit', () => {
    expect(debutCertain(en2026('2026-03-15'))).toBe('2026-03-15');
    expect(detecterConflits(planche(R1), [en2026('2026-03-15'), serie(R1, '2026-06-01', '2026-09-30')]).map((c) => c.sorte)).toEqual(['surcharge']);
  });
  it('série finie avant la saisie : toujours aucun conflit ; saisie une autre année : le 31 décembre', () => {
    expect(detecterConflits(planche(R1), [en2026('2026-03-15'), serie(R1, '2025-10-01', '2026-02-28')])).toEqual([]);
    expect(debutCertain(en2026('2027-05-01'))).toBe('2026-12-31');
  });
});

describe('T154 : une plantation à venir', () => {
  it('« à planter le », jamais « plantée » ; passée, elle est « plantée »', () => {
    expect(libellePlantee('2027-03-15', 'jour', '2026-12-24')).toBe('à planter le 15/03/2027');
    expect(libellePlantee('2027-03-15', 'jour', '2027-03-15')).toBe('plantée le 15/03/2027');
  });
});
