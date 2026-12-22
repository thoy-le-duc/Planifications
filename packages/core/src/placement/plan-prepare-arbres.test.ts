/**
 * Tests d'acceptation T111, règle 3 (pur) : le fichier de plan avec `arbres` et `surfaces` : lecture, limites, pose, et ce qui est
 * déjà dans la ferme. Contrat : ./test/contrat-arbres.ts. Données fictives.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { centreDuPlan, lirePlanPrepare, poserPlan, poserPlanDeuxPoints } from './plan-prepare.ts';
import { chargerArbres, type ModuleArbres, type PlanAvecDecor, type PoseAvecDecor } from './test/contrat-arbres.ts';

let m: ModuleArbres;
beforeAll(async () => {
  m = await chargerArbres();
});

type Objet = Record<string, unknown>;
const arbre = (autres: Objet = {}): Objet => ({ x: 10, y: 20, rayonM: 4, hauteurM: 9, sorte: 'noyer', ...autres });
const surface = (autres: Objet = {}): Objet => ({ genre: 'bassin', nom: 'Bassin A', contour: [[0, 0], [10, 0], [10, 10], [0, 10]], ...autres });
const fichier = (autres: Objet = {}): Objet => ({ format: 'planifications/plan', version: 1, nom: 'Décor fictif', batiments: [], zones: [], planches: [], ...autres });
const lire = (o: Objet) => lirePlanPrepare(JSON.stringify(o));
function plan(o: Objet): PlanAvecDecor {
  const r = lire(o);
  expect(r.ok ? [] : r.erreurs, 'plan lu').toEqual([]);
  if (!r.ok) throw new Error('plan refusé');
  return r.plan;
}
const erreurs = (o: Objet): readonly string[] => {
  const r = lire(o);
  return r.ok ? [] : r.erreurs;
};
const repete = (n: number, f: (i: number) => Objet): Objet[] => Array.from({ length: n }, (_, i) => f(i));

describe('T111 : lecture des arbres et des surfaces', () => {
  it('un plan qui n’a que des arbres et des surfaces n’est pas vide ; lu exactement, groupe facultatif', () => {
    const p = plan(fichier({ arbres: [arbre({ groupe: 'Rangée A', inconnu: 1 }), arbre({ x: 11, sorte: 'arbuste' })], surfaces: [surface(), surface({ genre: 'cour', nom: 'Cour B' })] }));
    expect(p.arbres).toEqual([
      { x: 10, y: 20, rayonM: 4, hauteurM: 9, sorte: 'noyer', groupe: 'Rangée A' },
      { x: 11, y: 20, rayonM: 4, hauteurM: 9, sorte: 'arbuste' },
    ]);
    expect(p.surfaces?.map((s) => [s.genre, s.nom, s.contour.length])).toEqual([['bassin', 'Bassin A', 4], ['cour', 'Cour B', 4]]);
  });

  it('un ancien fichier (sans les deux clés) se lit à l’identique : ni `arbres` ni `surfaces` dans le plan', () => {
    const p = plan(fichier({ zones: [{ ref: 'z', nom: 'Parcelle', contour: [[0, 0], [10, 0], [10, 10]] }] }));
    expect(Object.keys(p).sort()).toEqual(['batiments', 'nom', 'planches', 'zones']);
  });

  it.each([
    ['rayonM', 0.2],
    ['rayonM', 15.5],
    ['hauteurM', 0.4],
    ['hauteurM', 41],
    ['sorte', 'palmier'],
    ['x', 5001],
    ['y', '3'],
    ['groupe', ''],
    ['groupe', 'g'.repeat(81)],
  ])('arbre refusé avec son chemin : %s = %s', (cle, v) => {
    const e = erreurs(fichier({ arbres: [arbre(), arbre({ [cle]: v })] }));
    expect(e.some((x) => x.startsWith(`arbres[1].${cle} `) || x.startsWith(`arbres[1].${cle}:`)), e.join(' | ')).toBe(true);
  });

  it.each([
    ['genre', surface({ genre: 'mare' })],
    ['nom', surface({ nom: '' })],
    ['contour', surface({ contour: [[0, 0], [1, 1]] })],
    ['contour', surface({ contour: undefined })],
  ])('surface refusée avec son chemin : %s', (cle, s) => {
    const e = erreurs(fichier({ surfaces: [s] }));
    expect(e.some((x) => x.startsWith(`surfaces[0].${cle}`)), e.join(' | ')).toBe(true);
  });

  it('`arbres` ou `surfaces` qui n’est pas une liste : erreur', () => {
    expect(erreurs(fichier({ arbres: {}, surfaces: [surface()] })).some((x) => x.startsWith('arbres'))).toBe(true);
    expect(erreurs(fichier({ surfaces: 'cour', arbres: [arbre()] })).some((x) => x.startsWith('surfaces'))).toBe(true);
  });

  it('plafond propre de 1 000 arbres + surfaces : 997 + 3 passent, 998 + 3 refusés avec le compte', () => {
    const surfaces = repete(3, (i) => surface({ nom: `Bassin ${String(i)}` }));
    expect(plan(fichier({ arbres: repete(997, (i) => arbre({ x: i })), surfaces })).arbres).toHaveLength(997);
    const e = erreurs(fichier({ arbres: repete(998, (i) => arbre({ x: i })), surfaces }));
    expect(e.join(' ')).toMatch(/1\s?001\b.*1\s?000 au plus/);
  });

  it('les deux plafonds sont séparés : 500 zones et 1 000 arbres passent ; 501 zones restent refusées', () => {
    const zones = (n: number) => repete(n, (i) => ({ ref: `z${String(i)}`, nom: `Zone ${String(i)}`, contour: [[0, 0], [10, 0], [10, 10]] }));
    expect(lire(fichier({ zones: zones(500), arbres: repete(1000, () => arbre()) })).ok).toBe(true);
    expect(erreurs(fichier({ zones: zones(501), arbres: [arbre()] })).join(' ')).toMatch(/501 éléments, 500 au plus/);
  });
});

describe('T111 : pose des arbres et des surfaces', () => {
  const o = fichier({
    arbres: [arbre({ x: 0, y: 0 }), arbre({ x: 20, y: 0 }), arbre({ x: 20, y: 10 })],
    surfaces: [surface({ contour: [[0, 0], [20, 0], [20, 10], [0, 10]] })],
  });

  it('centre du plan : les positions et les contours comptent', () => {
    expect(centreDuPlan(plan(o))).toEqual({ x: 10, y: 5 });
    expect(centreDuPlan(plan(fichier({ surfaces: [surface({ contour: [[100, 0], [120, 0], [120, 40]] })] })))).toEqual({ x: 110, y: 20 });
  });

  it('sans rotation : le sud du fichier devient le sud de la ferme', () => {
    const p = poserPlan(plan(o), { centre: { x: 100, y: 200 }, orientationDeg: 0 }) as PoseAvecDecor;
    expect(p.arbres?.map((a) => a.centre)).toEqual([{ x: 90, y: 205 }, { x: 110, y: 205 }, { x: 110, y: 195 }]);
    expect(p.surfaces?.[0]?.contour[2]).toEqual({ x: 110, y: 195 });
  });

  it('90° horaire : l’est du plan passe au sud', () => {
    const p = poserPlan(plan(o), { centre: { x: 0, y: 0 }, orientationDeg: 90 }) as PoseAvecDecor;
    const [a, b] = p.arbres ?? [];
    expect(a?.centre.x).toBeCloseTo(5, 6);
    expect(a?.centre.y).toBeCloseTo(10, 6);
    expect(b?.centre.x).toBeCloseTo(5, 6);
    expect(b?.centre.y).toBeCloseTo(-10, 6);
  });

  it('en deux points, à l’échelle ×1,1 : positions et contours suivent', () => {
    const reperes = [{ nom: 'a', x: 0, y: 0 }, { nom: 'b', x: 20, y: 0 }] as const;
    const r = poserPlanDeuxPoints(plan(o), [{ x: 0, y: 0 }, { x: 22, y: 0 }], reperes);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const p = r.pose as PoseAvecDecor;
    expect(p.arbres?.[2]?.centre.x).toBeCloseTo(22, 6);
    expect(p.arbres?.[2]?.centre.y).toBeCloseTo(-11, 6);
    expect(p.surfaces?.[0]?.contour[2]?.x).toBeCloseTo(22, 6);
    expect(p.surfaces?.[0]?.contour[2]?.y).toBeCloseTo(-11, 6);
  });
});

describe('T111 : déjà dans la ferme', () => {
  const p = () => plan(fichier({ arbres: [arbre({ x: 0, y: 0 })], surfaces: [surface(), surface({ genre: 'cour', nom: 'Cour B' })] }));
  const pose = (): PoseAvecDecor => ({ batiments: [], zones: [], planches: [], arbres: [{ centre: { x: 0, y: 0 } }], surfaces: [{ contour: [] }, { contour: [] }] });
  const present = (x: number, y: number, sorte = 'noyer') => m.decorDejaPresent(p(), pose(), { arbres: [{ x, y, sorte }], surfaces: [] }).arbres;

  it('un arbre de même sorte à moins de 50 cm de sa place posée est déjà là ; à 50 cm ou plus, non', () => {
    expect(present(0, 0)).toEqual([0]);
    expect(present(0.49, 0)).toEqual([0]);
    expect(present(0.3, 0.4)).toEqual([]);
    expect(present(0.51, 0)).toEqual([]);
  });
  it('au même endroit mais d’une autre sorte : pas déjà là', () => {
    expect(present(0, 0, 'fruitier')).toEqual([]);
  });
  it('une surface : même genre et même nom, comparé comme à l’import (casse, accents, espaces)', () => {
    const d = (genre: string, nom: string) => m.decorDejaPresent(p(), pose(), { arbres: [], surfaces: [{ genre, nom }] }).surfaces;
    expect(d('bassin', '  bassin   a ')).toEqual([0]);
    expect(d('cour', 'Bassin A')).toEqual([]);
    expect(d('cour', 'côur b')).toEqual([1]);
  });
  it('ferme sans décor : rien', () => {
    expect(m.decorDejaPresent(p(), pose(), { arbres: [], surfaces: [] })).toEqual({ arbres: [], surfaces: [] });
  });
});
