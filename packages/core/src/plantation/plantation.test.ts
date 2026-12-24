/**
 * Tests d'acceptation T142 (critique) — plantations pérennes, calcul pur (docs/backlog/T142-plantations-perennes.md).
 *
 * ── Contrat : packages/core/src/plantation/index.ts (pur : ni base, ni réseau, ni horloge) ──
 *
 *   planchesSurLePlan(zone: { contour }, batiment | null, emplacements) → PlancheSurPlan[]
 *     emplacements : { id, code, placementXM, placementYM, orientationDeg } (repère de la zone, T28a) ;
 *     rendu : { id, code, surPlan: { x, y, capDeg } | null } dans le repère de la FERME (x est, y nord),
 *     par `repereZone` et `depuisRepereZone` ; cap = cap de la zone + orientation, dans [0, 360[ ;
 *     null si la planche n'est pas placée ou si la zone n'a pas de repère.
 *
 *   choisirPlanches(planches, groupes, options?) → ResultatChoix
 *     planches : celles de LA zone ; groupes : { sorte: 'zone' } | { sorte: 'liste', ids } |
 *       { sorte: 'cote', cote: 'droite' | 'gauche', nombre } | { sorte: 'reste' } ;
 *     options : { occupees?: ids déjà occupés par une plantation en place ; droiteVers?: 'nord' | 'sud' }.
 *     Succès : { ok: true, groupes: ids[][] (même ordre que la demande, d'ouest en est), nonPlacees: ids }.
 *     Échec (rien n'est choisi) : { ok: false, erreur, planches: ids en cause } ; erreurs :
 *       'rangs_est_ouest' (poser la question), 'planches_non_placees', 'trop_peu_de_planches',
 *       'aucune_planche', 'chevauchement', 'planche_inconnue'.
 *
 *   datePlantationDe({ annee } | { date }) → { datePlantation, precisionDate: 'annee' | 'jour' } | null
 *     année seule : datePlantation = 'AAAA-01-01', précision 'annee'.
 *   libellePlantee(datePlantation, precisionDate) → 'plantée en 2019' | 'plantée le 15/03/2019'
 *
 *   preparerPlantation(demande, nouvelId) → { plantation, occupations } : les LIGNES écrites, le même
 *     code pour l'écran et la dictée. demande : { fermeId, especeId, varieteId, datePlantation,
 *     precisionDate, nombrePlants: number | null, emplacements: { id, longueurM }[] }.
 */
import { beforeAll, describe, expect, it } from 'vitest';

interface Emplacement {
  readonly id: string;
  readonly code: string;
  readonly placementXM: number | null;
  readonly placementYM: number | null;
  readonly orientationDeg: number | null;
}
interface PlancheSurPlan {
  readonly id: string;
  readonly code: string;
  readonly surPlan: { readonly x: number; readonly y: number; readonly capDeg: number } | null;
}
type Groupe =
  | { readonly sorte: 'zone' }
  | { readonly sorte: 'liste'; readonly ids: readonly string[] }
  | { readonly sorte: 'cote'; readonly cote: 'droite' | 'gauche'; readonly nombre: number }
  | { readonly sorte: 'reste' };
type Choix =
  | { readonly ok: true; readonly groupes: readonly (readonly string[])[]; readonly nonPlacees: readonly string[] }
  | { readonly ok: false; readonly erreur: string; readonly planches: readonly string[] };
type Ligne = Readonly<Record<string, unknown>>;
interface Module {
  planchesSurLePlan(
    zone: { readonly contour: readonly { x: number; y: number }[] | null },
    batiment: { centre: { x: number; y: number }; orientationDeg: number } | null,
    emplacements: readonly Emplacement[],
  ): readonly PlancheSurPlan[];
  choisirPlanches(planches: readonly PlancheSurPlan[], groupes: readonly Groupe[], options?: { occupees?: readonly string[]; droiteVers?: 'nord' | 'sud' }): Choix;
  datePlantationDe(dit: { annee: number } | { date: string }): { datePlantation: string; precisionDate: string } | null;
  libellePlantee(datePlantation: string, precisionDate: 'annee' | 'jour'): string;
  preparerPlantation(
    demande: {
      fermeId: string;
      especeId: string;
      varieteId: string | null;
      datePlantation: string;
      precisionDate: 'annee' | 'jour';
      nombrePlants: number | null;
      emplacements: readonly { id: string; longueurM: number }[];
    },
    nouvelId: () => string,
  ): { plantation: Ligne; occupations: readonly Ligne[] };
}

const CHEMIN = './index.ts';
let m: Module;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as Module;
});

const nom = (i: number) => `r${String(i).padStart(2, '0')}`;
const suite = (de: number, a: number) => Array.from({ length: a - de + 1 }, (_, i) => nom(de + i));
/** Rang n° i (1 à 20) : d'ouest en est, orienté nord-sud ; donnés dans le désordre. */
const rangs = (n = 20, cap = 0): PlancheSurPlan[] =>
  Array.from({ length: n }, (_, k) => ((k * 7) % n) + 1).map((i) => ({ id: nom(i), code: nom(i), surPlan: { x: 1.5 * i, y: 0, capDeg: cap } }));
const droite = (nombre: number): Groupe => ({ sorte: 'cote', cote: 'droite', nombre });
const gauche = (nombre: number): Groupe => ({ sorte: 'cote', cote: 'gauche', nombre });
const RESTE: Groupe = { sorte: 'reste' };

function groupes(r: Choix): readonly (readonly string[])[] {
  expect(r.ok, r.ok ? '' : r.erreur).toBe(true);
  return r.ok ? r.groupes : [];
}
const erreur = (r: Choix): string => (r.ok ? 'aucune erreur' : r.erreur);

describe('T142 cœur : « les N à droite », « le reste »', () => {
  it('l’exemple du ticket : 20 rangs d’ouest en est, 13 à droite → 8 à 20, le reste → 1 à 7', () => {
    expect(groupes(m.choisirPlanches(rangs(), [droite(13), RESTE]))).toEqual([suite(8, 20), suite(1, 7)]);
  });
  it('« le reste » cité en premier : même résultat, dans l’ordre demandé', () => {
    expect(groupes(m.choisirPlanches(rangs(), [RESTE, droite(13)]))).toEqual([suite(1, 7), suite(8, 20)]);
  });
  it('« à gauche » : l’ouest ; des rangs orientés à 180° se lisent pareil (nord en haut)', () => {
    expect(groupes(m.choisirPlanches(rangs(20, 180), [gauche(3), RESTE]))).toEqual([suite(1, 3), suite(4, 20)]);
    expect(groupes(m.choisirPlanches(rangs(20, 10), [droite(2)]))).toEqual([suite(19, 20)]);
  });
  it('les positions comptent, pas les codes : numérotés d’est en ouest, « à droite » prend les petits numéros', () => {
    const miroir = rangs().map((p) => ({ ...p, surPlan: p.surPlan === null ? null : { ...p.surPlan, x: -p.surPlan.x } }));
    expect(groupes(m.choisirPlanches(miroir, [droite(13)]))[0]?.toSorted()).toEqual(suite(1, 13));
  });
  it('le reste exclut les planches citées ET celles d’une plantation en place', () => {
    const r = m.choisirPlanches(rangs(), [droite(13), RESTE], { occupees: [nom(1), nom(2)] });
    expect(groupes(r)).toEqual([suite(8, 20), suite(3, 7)]);
  });
  it('« les 13 à droite » compte les places du plan, occupées comprises (le conflit sera signalé, rien n’est décalé)', () => {
    expect(groupes(m.choisirPlanches(rangs(), [droite(3)], { occupees: [nom(20)] }))).toEqual([suite(18, 20)]);
  });
  it('liste et reste ; toute la zone', () => {
    expect(groupes(m.choisirPlanches(rangs(4), [{ sorte: 'liste', ids: [nom(2), nom(4)] }, RESTE]))).toEqual([[nom(2), nom(4)], [nom(1), nom(3)]]);
    expect(groupes(m.choisirPlanches(rangs(4), [{ sorte: 'zone' }]))).toEqual([suite(1, 4)]);
  });
  it('moins de N planches : rien n’est choisi ; exactement N : tout', () => {
    expect(erreur(m.choisirPlanches(rangs(10), [droite(13), RESTE]))).toBe('trop_peu_de_planches');
    expect(groupes(m.choisirPlanches(rangs(13), [droite(13)]))).toEqual([suite(1, 13)]);
  });
  it('groupes qui se chevauchent, reste vide, zone vide, planche hors zone, nombre nul : refusés', () => {
    expect(erreur(m.choisirPlanches(rangs(), [droite(13), gauche(10)]))).toBe('chevauchement');
    expect(erreur(m.choisirPlanches(rangs(13), [droite(13), RESTE]))).toBe('aucune_planche');
    expect(erreur(m.choisirPlanches([], [{ sorte: 'zone' }]))).toBe('aucune_planche');
    expect(erreur(m.choisirPlanches(rangs(4), [{ sorte: 'liste', ids: ['voisine'] }]))).toBe('planche_inconnue');
    expect(m.choisirPlanches(rangs(4), [droite(0)]).ok).toBe(false);
  });
});

describe('T142 cœur : rangs est-ouest et planches non placées', () => {
  const estOuest = (): PlancheSurPlan[] => [1, 2, 3, 4].map((i) => ({ id: nom(i), code: nom(i), surPlan: { x: 0, y: 1.5 * i, capDeg: 90 } }));

  it('« à droite » de rangs est-ouest : la question est posée, rien n’est choisi', () => {
    expect(erreur(m.choisirPlanches(estOuest(), [droite(2)]))).toBe('rangs_est_ouest');
    expect(erreur(m.choisirPlanches(rangs(4, 270), [gauche(2), RESTE]))).toBe('rangs_est_ouest');
    expect(erreur(m.choisirPlanches(rangs(4, 80), [droite(2)]))).toBe('rangs_est_ouest');
  });
  it('la réponse « droite = le nord » ou « le sud » tranche', () => {
    expect(groupes(m.choisirPlanches(estOuest(), [droite(1), RESTE], { droiteVers: 'nord' }))).toEqual([[nom(4)], expect.arrayContaining(suite(1, 3))]);
    expect(groupes(m.choisirPlanches(estOuest(), [droite(1)], { droiteVers: 'sud' }))).toEqual([[nom(1)]]);
  });
  it('liste et toute la zone : pas de question', () => {
    expect(groupes(m.choisirPlanches(estOuest(), [{ sorte: 'zone' }]))[0]?.toSorted()).toEqual(suite(1, 4));
  });
  it('une planche non placée n’est jamais devinée : « à droite » s’arrête et la désigne', () => {
    const p = rangs().map((r) => (r.id === nom(15) ? { ...r, surPlan: null } : r));
    const r = m.choisirPlanches(p, [droite(13), RESTE]);
    expect(r).toEqual({ ok: false, erreur: 'planches_non_placees', planches: [nom(15)] });
  });
  it('liste explicite : acceptée, la non placée est signalée ; jamais glissée dans un « reste » sans le dire', () => {
    const p = rangs(4).map((r) => (r.id === nom(3) ? { ...r, surPlan: null } : r));
    const r = m.choisirPlanches(p, [{ sorte: 'liste', ids: [nom(1)] }]);
    expect(r).toEqual({ ok: true, groupes: [[nom(1)]], nonPlacees: [nom(3)] });
  });
});

describe('T142 cœur : positions dans la ferme (nord en haut)', () => {
  const rect = (l: number, h: number) => [
    { x: 100 - l / 2, y: 100 - h / 2 },
    { x: 100 + l / 2, y: 100 - h / 2 },
    { x: 100 + l / 2, y: 100 + h / 2 },
    { x: 100 - l / 2, y: 100 + h / 2 },
  ];
  const pl = (id: string, x: number | null, y: number | null, o: number | null): Emplacement => ({ id, code: id, placementXM: x, placementYM: y, orientationDeg: o });

  it('zone nord-sud : le repère de la zone est celui de la ferme ; non placée → null', () => {
    const [a, b] = m.planchesSurLePlan({ contour: rect(30, 40) }, null, [pl('a', 5, 0, 0), pl('b', null, null, null)]);
    expect(a?.surPlan?.x).toBeCloseTo(105, 6);
    expect(a?.surPlan?.y).toBeCloseTo(100, 6);
    expect(a?.surPlan?.capDeg).toBeCloseTo(0, 6);
    expect(b?.surPlan).toBeNull();
  });
  it('zone est-ouest : le cap de la zone s’ajoute, des rangs « droits » dans la zone courent est-ouest', () => {
    const [a] = m.planchesSurLePlan({ contour: rect(60, 20) }, null, [pl('a', 5, 0, 0)]);
    expect(a?.surPlan?.capDeg).toBeCloseTo(90, 6);
    expect(a?.surPlan?.y).toBeCloseTo(95, 6);
  });
  it('zone abritée : le bâtiment fait le repère (tourné de 180°, l’est et l’ouest s’échangent)', () => {
    const [a] = m.planchesSurLePlan({ contour: null }, { centre: { x: 0, y: 0 }, orientationDeg: 180 }, [pl('a', 5, 0, 0)]);
    expect(a?.surPlan?.x).toBeCloseTo(-5, 6);
  });
  it('zone ni placée ni abritée : aucune planche n’a de position', () => {
    expect(m.planchesSurLePlan({ contour: null }, null, [pl('a', 5, 0, 0)])[0]?.surPlan).toBeNull();
  });
});

describe('T142 cœur : année seule ou date complète', () => {
  it('une année reste une année', () => {
    expect(m.datePlantationDe({ annee: 2019 })).toEqual({ datePlantation: '2019-01-01', precisionDate: 'annee' });
    expect(m.libellePlantee('2019-01-01', 'annee')).toBe('plantée en 2019');
    expect(m.libellePlantee('2019-01-01', 'annee')).not.toMatch(/01\/01|janvier/);
  });
  it('une date complète reste complète, le 1er janvier compris', () => {
    expect(m.datePlantationDe({ date: '2019-03-15' })).toEqual({ datePlantation: '2019-03-15', precisionDate: 'jour' });
    expect(m.libellePlantee('2019-03-15', 'jour')).toBe('plantée le 15/03/2019');
    expect(m.libellePlantee('2019-01-01', 'jour')).toBe('plantée le 01/01/2019');
  });
  it('invalide : null', () => {
    for (const dit of [{ annee: 1800 }, { annee: 2019.5 }, { annee: 3000 }, { date: '2019-02-30' }, { date: 'hier' }]) expect(m.datePlantationDe(dit), JSON.stringify(dit)).toBeNull();
  });
});

describe('T142 cœur : les lignes écrites (même code pour l’écran et la dictée)', () => {
  let n = 0;
  const demande = { fermeId: 'f', especeId: 'asperge', varieteId: null, datePlantation: '2019-01-01', precisionDate: 'annee' as const, nombrePlants: null, emplacements: [{ id: 'e1', longueurM: 30 }, { id: 'e2', longueurM: 25 }] };

  it('une plantation et une occupation par planche, ouverte, depuis la plantation', () => {
    const r = m.preparerPlantation(demande, () => `id${String(++n)}`);
    expect(r.plantation).toMatchObject({ ferme_id: 'f', espece_id: 'asperge', variete_id: null, date_plantation: '2019-01-01', precision_date: 'annee', nombre_plants: null, date_arrachage: null });
    expect(r.occupations).toHaveLength(2);
    expect(r.occupations.map((o) => o.emplacement_id)).toEqual(['e1', 'e2']);
    expect(r.occupations.map((o) => o.longueur_m)).toEqual([30, 25]);
    for (const o of r.occupations) {
      expect(o).toMatchObject({ ferme_id: 'f', plantation_id: r.plantation.id, serie_id: null, evenement_id: null, nombre_places: null, prevu_du: '2019-01-01', prevu_au: '9999-12-31', reel_du: '2019-01-01', reel_au: null });
    }
    expect(new Set([r.plantation.id, ...r.occupations.map((o) => o.id)]).size).toBe(3);
  });
});
