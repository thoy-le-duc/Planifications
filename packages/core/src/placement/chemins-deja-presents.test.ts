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
});
