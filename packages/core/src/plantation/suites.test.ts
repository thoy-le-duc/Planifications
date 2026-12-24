/** T142 — ce que les tests d'acceptation ne disent pas : ce qui ne se devine pas, et les moteurs qui parcourent les dates. */
import { describe, expect, it } from 'vitest';
import type { DateCalendaire } from '../dates/index.ts';
import { verifierProposition, type ActionModele } from '../dictee/index.ts';
import type { Emplacement, Id, Occupation } from '../domaine/index.ts';
import { construireExport } from '../export/index.ts';
import { detecterConflits } from '../planification/conflits.ts';
import { choisirPlanches, porteurDeZone, type PlancheSurPlan } from './index.ts';

const p = (id: string, x: number, y = 0, capDeg = 0): PlancheSurPlan => ({ id, code: id, surPlan: { x, y, capDeg } });

describe('T142 : choix des planches', () => {
  it('deux planches bout à bout à la limite du compte : rien de deviné', () => {
    const deuxBlocs = [p('a1', 0, 0), p('a2', 0, 40), p('b1', 5, 0), p('b2', 5, 40)];
    expect(choisirPlanches(deuxBlocs, [{ sorte: 'cote', cote: 'droite', nombre: 3 }])).toEqual({ ok: false, erreur: 'cote_ambigu', planches: ['a1', 'a2'] });
    expect(choisirPlanches(deuxBlocs, [{ sorte: 'cote', cote: 'droite', nombre: 2 }])).toMatchObject({ ok: true, groupes: [['b1', 'b2']] });
  });
  it('rangs penchés à 40° et décalés : la droite se mesure en travers des rangs', () => {
    // En travers (0, 1.5, 3) mais le long du rang décalés de 0, −20, 0 : le x seul se tromperait.
    const [c, s] = [Math.cos((40 * Math.PI) / 180), Math.sin((40 * Math.PI) / 180)];
    const penche = (id: string, travers: number, long: number) => p(id, travers * c + long * s, -travers * s + long * c, 40);
    expect(choisirPlanches([penche('1', 0, 0), penche('2', 1.5, -20), penche('3', 3, 0)], [{ sorte: 'cote', cote: 'gauche', nombre: 2 }])).toMatchObject({ ok: true, groupes: [['2', '1']] });
  });
  it('la planche non placée entre dans « le reste », et elle est signalée', () => {
    expect(choisirPlanches([p('a', 0), { id: 'b', code: 'b', surPlan: null }], [{ sorte: 'liste', ids: ['a'] }, { sorte: 'reste' }])).toEqual({ ok: true, groupes: [['a'], ['b']], nonPlacees: ['b'] });
  });
  it('repère d’une sous-zone : la serre de la racine d’abord, puis son contour, puis celui de la racine', () => {
    const carre = (n: number) => [{ x: 0, y: 0 }, { x: n, y: 0 }, { x: n, y: 2 * n }, { x: 0, y: 2 * n }];
    const zones = [{ id: 'r', zoneParenteId: null, contour: carre(10) }, { id: 's', zoneParenteId: 'r', contour: carre(4) }, { id: 'nue', zoneParenteId: 'r', contour: null }];
    const serre = { zoneId: 'r', centre: { x: 1, y: 2 }, orientationDeg: 30 };
    expect(porteurDeZone('s', zones, [serre]).batiment).toBe(serre);
    expect(porteurDeZone('s', zones, []).zone.contour).toBe(zones[1]?.contour);
    expect(porteurDeZone('nue', zones, []).zone.contour).toBe(zones[0]?.contour);
  });
});

describe('T142 : ce qui se dit de la date', () => {
  const dater = (a: Partial<ActionModele>) => {
    const r = verifierProposition(
      { actions: [{ type: 'planter', espece: 'asperge', zone: 'Champ', ...a }] },
      { zones: [{ id: 'z', nom: 'Champ' }], emplacements: [{ id: 'r1', zoneId: 'z', code: 'R1' }], especes: [{ id: 'a', nom: 'Asperge', perenne: true }], varietes: [], itineraires: [] },
      { aujourdhui: '2026-12-24', ici: null },
    );
    const [x] = r.ok ? r.actions : [];
    return [x?.plantation?.datePlantation, x?.plantation?.precisionDate, x?.problemes];
  };
  it.each<[Partial<ActionModele>, string, string, string[]]>([
    [{ quand: 'en 2019' }, '2019-01-01', 'annee', []],
    [{ quand: 'il y a cinq ans' }, '2021-01-01', 'annee', []],
    [{ quand: 'l’année dernière' }, '2025-01-01', 'annee', []],
    [{ quand: 'le 12 mars', annee: 2019 }, '2019-03-12', 'jour', []],
    [{ quand: 'mars', annee: 2019 }, '2019-01-01', 'annee', []],
    [{ quand: '12 mars 2019' }, '2019-03-12', 'jour', []],
    [{ annee: 2027 }, '2027-01-01', 'annee', ['date_future']],
    [{ decalageJours: 3, temps: 'futur' }, '2026-12-27', 'jour', ['date_future']],
    [{}, '2026-12-24', 'jour', ['date_incomprise']],
  ])('%o', (dit, date, precision, problemes) => {
    expect(dater(dit)).toEqual([date, precision, problemes]);
  });
  it('« 13 rangs » sans côté, « à droite » sans nombre : la planche est demandée', () => {
    expect(dater({ nombre: 13, annee: 2019 })[2]).toEqual(['planche_ambigue']);
    expect(dater({ cote: 'droite', annee: 2019 })[2]).toEqual(['planche_ambigue']);
  });
});

describe('T142 : moteurs et dates sans fin', () => {
  const planche = { id: 'r1', fermeId: 'f', supprimeLe: null, zoneId: 'z', code: 'R1', longueurM: 30, largeurM: 1, actifDu: '2026-10-01', actifAu: null, remplace: [], sorte: 'rang' } as unknown as Emplacement;
  const occ = (id: string, occupant: Occupation['occupant'], du: string, au: string): Occupation => ({
    id: id as Id<'Occupation'>, fermeId: 'f' as Id<'Ferme'>, supprimeLe: null, emplacementId: planche.id, occupant, place: { unite: 'longueur', longueurM: 30 }, positionM: null, prevuDu: du as DateCalendaire, prevuAu: au as DateCalendaire, reel: null,
  });
  const asperges = occ('a', { sorte: 'plantation', plantationId: 'p' as Id<'Plantation'> }, '2019-01-01', '9999-12-31');
  it('plantée avant que la planche soit saisie dans l’appli : pas un conflit ; une série, si', () => {
    expect(detecterConflits(planche, [asperges])).toEqual([]);
    expect(detecterConflits(planche, [occ('s', { sorte: 'serie', serieId: 's' as Id<'Serie'> }, '2019-01-01', '2019-05-01')]).map((c) => c.sorte)).toEqual(['emplacement_inactif']);
  });
  it('année seule : un conflit seulement s’il existe quel que soit le jour de la plantation', () => {
    const en2022 = { ...occ('a', { sorte: 'plantation', plantationId: 'p' as Id<'Plantation'> }, '2022-01-01', '9999-12-31'), anneeSeule: true as const };
    const serie = (du: string, au: string) => occ('s', { sorte: 'serie', serieId: 's' as Id<'Serie'> }, du, au);
    const ouverte = { ...planche, actifDu: '2010-01-01' as DateCalendaire };
    expect(detecterConflits(ouverte, [serie('2021-10-01', '2022-03-10'), en2022])).toEqual([]);
    expect(detecterConflits(ouverte, [serie('2022-10-01', '2022-12-31'), en2022])).toEqual([]);
    expect(detecterConflits(ouverte, [serie('2022-10-01', '2023-03-10'), en2022])).toMatchObject([{ sorte: 'surcharge', du: '2022-12-31', au: '2023-03-10' }]);
    // Au jour près, la même série gêne ; plantée et arrachée la même année : pas une période inversée.
    expect(detecterConflits(ouverte, [serie('2021-10-01', '2022-03-10'), { ...en2022, anneeSeule: undefined } as Occupation])).toHaveLength(1);
    expect(detecterConflits(ouverte, [{ ...en2022, reel: { du: '2022-01-01' as DateCalendaire, au: '2022-06-01' as DateCalendaire } }])).toEqual([]);
  });
  it('une série par-dessus : un conflit, sur la durée de la série, sans fin démesurée', () => {
    const r = detecterConflits(planche, [asperges, occ('s', { sorte: 'serie', serieId: 's' as Id<'Serie'> }, '2027-04-01', '2027-06-01')]);
    expect(r).toMatchObject([{ sorte: 'surcharge', du: '2027-04-01', au: '2027-06-01' }]);
  });
  it('export : l’occupation d’une plantation connue par son année ne montre pas de 1er janvier', () => {
    const horo = { cree_le: 'x', modifie_le: 'x', supprime_le: null };
    const o = { id: 'o', ferme_id: 'f', plantation_id: 'p', serie_id: null, prevu_du: '2019-01-01', prevu_au: '9999-12-31', reel_du: '2019-01-01', reel_au: null, ...horo };
    const f = construireExport({ fermeId: 'f', genereLe: 'x', tables: { plantation: [{ id: 'p', ferme_id: 'f', date_plantation: '2019-01-01', precision_date: 'annee', ...horo }], occupation: [o] } });
    const csv = f.find((x) => x.chemin === 'occupation.csv')?.contenu ?? '';
    expect(csv).toContain(';2019;9999-12-31;2019;');
    expect(f.map((x) => x.contenu).join('')).not.toContain('2019-01-01');
  });
});
