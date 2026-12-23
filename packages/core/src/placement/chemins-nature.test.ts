/**
 * Tests d'acceptation T133 — la nature d'un chemin dans le cœur et dans le plan préparé. Données fictives.
 *
 * ── Contrat (@planif/core/placement) ──
 *   NATURES_CHEMIN = ['route', 'chemin', 'piste'] ; type NatureChemin
 *   natureDeChemin(v): NatureChemin | undefined      null et undefined → 'chemin' ; une des trois → elle-même ; sinon undefined
 *   lirePlanPrepare : clé facultative `chemins`, liste de { nom?, nature?, largeurM, points: [[x, y], …] } (repère du fichier) ;
 *       PlanPrepare.chemins?: { nom: string | null, nature: NatureChemin, largeurM, points }[] (ABSENT sans la clé ; nature absente ou
 *       nulle → 'chemin') ; refus avec leur chemin (« chemins[0].nature … », « chemins[0].points … », « chemins[0].largeurM … »), mêmes
 *       bornes que validerChemin (2 à 200 points, largeur > 0 et ≤ 20 m) ; un plan qui n'a que des chemins n'est pas « vide ».
 *   PlanPose.chemins?: { points: PointLocal[] }[] : posés comme le reste (poserPlan, poserPlanDeuxPoints).
 */
import { describe, expect, it } from 'vitest';
import * as placement from '@planif/core/placement';

type Objet = Record<string, unknown>;
interface CheminLu {
  readonly nom: string | null;
  readonly nature: string;
  readonly largeurM: number;
  readonly points: readonly (readonly [number, number])[];
}
const M = placement as unknown as { NATURES_CHEMIN?: readonly string[]; natureDeChemin?: (v: unknown) => string | undefined };
const lire = (o: unknown) => placement.lirePlanPrepare(JSON.stringify(o));
const plan = (o: Objet = {}): Objet => ({ format: 'planifications/plan', version: 1, nom: 'Plan fictif', batiments: [], zones: [], planches: [], ...o });
const ROUTE = { nom: 'Communale', nature: 'route', largeurM: 6, points: [[0, 0], [100, 0]] };
const cheminsLus = (o: unknown): readonly CheminLu[] | undefined => {
  const r = lire(o);
  if (!r.ok) throw new Error(`plan refusé : ${r.erreurs.join(' | ')}`);
  return (r.plan as unknown as { chemins?: readonly CheminLu[] }).chemins;
};

describe('T133 : natures', () => {
  it('trois natures, et « chemin » quand rien n’est dit', () => {
    expect(M.NATURES_CHEMIN).toEqual(['route', 'chemin', 'piste']);
    expect([null, undefined, 'route', 'chemin', 'piste'].map((v) => M.natureDeChemin?.(v))).toEqual(['chemin', 'chemin', 'route', 'chemin', 'piste']);
  });
  it.each<[unknown]>([[''], ['Route'], ['autoroute'], [1], [true], [{}], [['route']]])('%j : refusée', (v) => {
    expect(typeof M.natureDeChemin).toBe('function');
    expect(M.natureDeChemin?.(v)).toBeUndefined();
  });
});

describe('T133 : plan préparé avec des chemins', () => {
  it('lus avec leur nature ; absente ou nulle : « chemin » ; un plan qui n’a que des chemins est accepté', () => {
    const lus = cheminsLus(plan({ chemins: [ROUTE, { largeurM: 3, points: [[0, 0], [0, 10]] }, { nom: null, nature: null, largeurM: 3, points: [[5, 0], [5, 10]] }] }));
    expect(lus).toEqual([
      { nom: 'Communale', nature: 'route', largeurM: 6, points: [[0, 0], [100, 0]] },
      { nom: null, nature: 'chemin', largeurM: 3, points: [[0, 0], [0, 10]] },
      { nom: null, nature: 'chemin', largeurM: 3, points: [[5, 0], [5, 10]] },
    ]);
  });
  it('sans la clé, le plan lu n’a pas de `chemins` (les anciens fichiers se lisent à l’identique)', () => {
    const r = lire(plan({ batiments: [{ ref: 'h', nom: 'Hangar', type: 'hangar', x: 0, y: 0, longueurM: 20, largeurM: 12, hauteurM: 6, orientationDeg: 0 }] }));
    expect(r.ok && 'chemins' in r.plan).toBe(false);
  });
  it.each<[string, Objet, RegExp]>([
    ['nature inconnue', { ...ROUTE, nature: 'autoroute' }, /chemins\[0\]\.nature/],
    ['un seul point', { ...ROUTE, points: [[0, 0]] }, /chemins\[0\]\.points/],
    ['point illisible', { ...ROUTE, points: [[0, 0], ['a', 1]] }, /chemins\[0\]\.points/],
    ['largeur de 25 m', { ...ROUTE, largeurM: 25 }, /chemins\[0\]\.largeurM/],
    ['largeur absente', { nature: 'route', points: ROUTE.points }, /chemins\[0\]\.largeurM/],
  ])('refusé avec son chemin : %s', (_n, c, motif) => {
    const r = lire(plan({ chemins: [c] }));
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.erreurs.join(' | ')).toMatch(motif);
  });
  it('posé dans la ferme comme le reste : translation, puis rotation d’un quart de tour', () => {
    const r = lire(plan({ chemins: [ROUTE] }));
    if (!r.ok) throw new Error(r.erreurs.join(' | '));
    const droit = placement.poserPlan(r.plan, { centre: { x: 10, y: 20 }, orientationDeg: 0 }) as unknown as { chemins?: { points: { x: number; y: number }[] }[] };
    const [a, b] = droit.chemins?.[0]?.points ?? [];
    expect((b?.x ?? NaN) - (a?.x ?? NaN)).toBeCloseTo(100, 6);
    expect((b?.y ?? NaN) - (a?.y ?? NaN)).toBeCloseTo(0, 6);
    const tourne = placement.poserPlan(r.plan, { centre: { x: 10, y: 20 }, orientationDeg: 90 }) as unknown as { chemins?: { points: { x: number; y: number }[] }[] };
    const [c, d] = tourne.chemins?.[0]?.points ?? [];
    expect((d?.x ?? NaN) - (c?.x ?? NaN)).toBeCloseTo(0, 6);
    expect((d?.y ?? NaN) - (c?.y ?? NaN)).toBeCloseTo(-100, 6);
  });
});
