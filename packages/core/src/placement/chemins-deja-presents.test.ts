/** T133 : à la réimportation, un chemin de même nom et de mêmes points est reconnu (il n'est pas recréé). Données fictives. */
import { describe, expect, it } from 'vitest';
import { cheminsDejaPresents, lirePlanPrepare, poserPlan } from './index.ts';

const lu = lirePlanPrepare(
  JSON.stringify({
    format: 'planifications/plan', version: 1, nom: 'Plan fictif', batiments: [], zones: [], planches: [],
    chemins: [{ nom: 'Communale', nature: 'route', largeurM: 6, points: [[0, 0], [100, 0]] }, { largeurM: 3, points: [[0, 0], [0, 40]] }],
  }),
);
if (!lu.ok) throw new Error(lu.erreurs.join(' | '));
const { plan } = lu;
const pose = poserPlan(plan, { centre: { x: 0, y: 0 }, orientationDeg: 0 });
const points = (i: number) => pose.chemins?.[i]?.points ?? [];
const decale = (i: number, d: number) => points(i).map((p) => ({ x: p.x + d, y: p.y }));

describe('T133 : chemins déjà dans la ferme', () => {
  it('même nom (casse et accents ignorés) ou sans nom des deux côtés, mêmes points au demi-mètre près', () => {
    expect(cheminsDejaPresents(plan, pose, [])).toEqual([]);
    expect(cheminsDejaPresents(plan, pose, [{ nom: 'COMMUNALE', points: decale(0, 0.4) }, { nom: null, points: points(1) }])).toEqual([0, 1]);
  });
  it('autre nom, autre place ou autre nombre de points : un nouveau chemin', () => {
    expect(cheminsDejaPresents(plan, pose, [{ nom: 'Départementale', points: points(0) }, { nom: null, points: decale(1, 0.6) }])).toEqual([]);
    expect(cheminsDejaPresents(plan, pose, [{ nom: 'Communale', points: points(0).slice(0, 1) }])).toEqual([]);
  });
  it('un plan d’abord posé en deux points, à une autre échelle, est reconnu à cette échelle', () => {
    const ferme = [{ nom: 'Communale', points: points(0).map((p) => ({ x: p.x * 1.1, y: p.y * 1.1 })) }];
    expect(cheminsDejaPresents(plan, pose, ferme)).toEqual([]);
    expect(cheminsDejaPresents(plan, pose, ferme, { centre: { x: 0, y: 0 }, k: 1.1 })).toEqual([0]);
  });
  it('le même chemin redessiné en sens inverse est reconnu', () => {
    expect(cheminsDejaPresents(plan, pose, [{ nom: 'Communale', points: [...points(0)].reverse() }])).toEqual([0]);
  });
});

describe('T133 : le même chemin deux fois dans un fichier', () => {
  const lire = (chemins: readonly unknown[]) => {
    const r = lirePlanPrepare(JSON.stringify({ format: 'planifications/plan', version: 1, nom: 'Plan fictif', batiments: [], zones: [], planches: [], chemins }));
    if (!r.ok) throw new Error(r.erreurs.join(' | '));
    return r.plan.chemins ?? [];
  };
  const A = { nom: 'Communale', nature: 'route', largeurM: 6, points: [[0, 0], [50, 3], [100, 0]] };
  it('identique, ou en sens inverse : le premier seul est gardé', () => {
    expect(lire([A, A, { ...A, nature: 'chemin', points: [...A.points].reverse() }])).toEqual([A]);
  });
  it('un autre nom ou un autre tracé : les deux', () => {
    expect(lire([A, { ...A, nom: 'Autre' }, { ...A, points: [[0, 0], [50, 9], [100, 0]] }])).toHaveLength(3);
  });
});
