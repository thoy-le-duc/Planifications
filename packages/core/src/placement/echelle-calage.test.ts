/**
 * T111 (relecture 2) : reconnaître les arbres d'un plan déjà importé en deux points, donc à une autre échelle que le fichier.
 *   echelleDuCalage(batimentDuPlan, batimentDeLaFerme) → k : le rapport ferme / plan du bâtiment de calage s'il est le même en longueur et en
 *     largeur (au millimètre de stockage près, quart de tour compris) et de 0,8 à 1,25 ; sinon 1.
 *   decorDejaPresent(plan, pose, ferme, echelle?) : `{ centre, k }` : un arbre est reconnu à sa place à l'échelle k autour du centre, ou à sa
 *     place posée ; un arbre de la ferme reconnu à la première ne compte plus pour la seconde. Sans quatrième argument : rien ne change.
 */
import { describe, expect, it } from 'vitest';
import { decorDejaPresent, echelleDuCalage, type PlanPose, type PlanPrepare } from './plan-prepare.ts';

const b = (longueurM: number, largeurM: number) => ({ longueurM, largeurM });

describe('T111 : l’échelle d’un bâtiment de calage', () => {
  it.each([
    ['posé en deux points à ×1,005', b(20, 12), b(20.1, 12.06), 1.005],
    ['bornes comprises : ×0,8', b(20, 12), b(16, 9.6), 0.8],
    ['bornes comprises : ×1,25', b(20, 12), b(25, 15), 1.25],
    ['quart de tour : longueur et largeur inversées', b(20, 12), b(12.06, 20.1), 1.005],
    ['même taille', b(20, 12), b(20, 12), 1],
    ['rapports différents (mesuré autrement)', b(20, 12), b(20.4, 12), 1],
    ['hors bornes', b(20, 12), b(30, 18), 1],
  ])('%s', (_cas, plan, ferme, k) => {
    expect(echelleDuCalage(plan, ferme)).toBeCloseTo(k, 9);
  });
  it('arrondi au millimètre de la base : 37,123 × 9,457 m à ×1,0047', () => {
    const mm = (v: number) => Math.round(v * 1000) / 1000;
    expect(echelleDuCalage(b(37.123, 9.457), b(mm(37.123 * 1.0047), mm(9.457 * 1.0047)))).toBeCloseTo(1.0047, 4);
  });
});

describe('T111 : arbres reconnus à l’échelle du calage', () => {
  const plan = (n: number): PlanPrepare => ({ nom: 'P', batiments: [], zones: [], planches: [], arbres: Array.from({ length: n }, () => ({ x: 0, y: 0, rayonM: 1, hauteurM: 4, sorte: 'noyer' as const })) });
  const pose = (...x: number[]): PlanPose => ({ batiments: [], zones: [], planches: [], arbres: x.map((v) => ({ centre: { x: v, y: 0 } })) });
  const ferme = (...x: number[]) => ({ arbres: x.map((v) => ({ x: v, y: 0, sorte: 'noyer' })), surfaces: [] });
  const echelle = { centre: { x: 0, y: 0 }, k: 1.01 };

  it('à 200 m du calage, l’arbre posé à ×1,01 (2 m plus loin) est reconnu avec l’échelle, pas sans', () => {
    expect(decorDejaPresent(plan(1), pose(200), ferme(202)).arbres).toEqual([]);
    expect(decorDejaPresent(plan(1), pose(200), ferme(202), echelle).arbres).toEqual([0]);
  });
  it('un arbre ajouté ensuite, calé (donc sans échelle), est reconnu aussi', () => {
    expect(decorDejaPresent(plan(2), pose(200, 100), ferme(202, 100), echelle).arbres).toEqual([0, 1]);
  });
  it('un arbre de la ferme ne sert qu’une fois : un nouvel arbre posé près d’un autre reste à créer', () => {
    // La ferme a l'arbre 0 (200 → 202) ; l'arbre 1, nouveau, se pose en 202 : il ne se confond pas avec lui.
    expect(decorDejaPresent(plan(2), pose(200, 202), ferme(202), echelle).arbres).toEqual([0]);
  });
});
