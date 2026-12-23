/**
 * T122b — au téléphone, la 3D s'ouvre du côté du soleil : la caméra au sud, façades éclairées, quand cela ne coûte presque rien au
 * cadrage de T113 (toute la ferme dans la partie libre de l'écran). Sur ordinateur (sans réserve), la vue de T28c ne change pas.
 */
import { describe, expect, it } from 'vitest';
import { lignesDeLaDemo } from '../../demo/remplir.ts';
import { meilleureVueDeFerme, pointsDeFerme, type Point3 } from './cadrage.ts';
import { AZIMUT_DEPART } from './test/contrat-camera.ts';
import { projeter } from './test/projection.ts';
import { vueOuverture } from './vue-ouverture.ts';

const CHAMP = 40;
const RAPPORT = 393 / 731;
const RESERVE = { haut: 0.08, bas: 0.07 } as const;

const demo = (): Point3[] =>
  pointsDeFerme({
    socles: [],
    volumes: [],
    batiments: (lignesDeLaDemo('2026-09-30', new Date('2026-09-30T08:00:00.000Z')).get('batiment') ?? []).map((l) => ({
      id: String(l.id),
      x: Number(l.centre_x_m),
      z: -Number(l.centre_y_m),
      largeur: Number(l.largeur_m),
      profondeur: Number(l.longueur_m),
      hauteur: Number(l.hauteur_m),
      angle: (-Number(l.orientation_deg) * Math.PI) / 180,
    })),
  });

describe('vueOuverture', () => {
  it('au téléphone, la démo se regarde depuis le sud, et tout tient encore dans la partie libre', () => {
    const v = vueOuverture(demo(), CHAMP, RAPPORT, AZIMUT_DEPART, RESERVE);
    if (v === null) throw new Error('pas de vue');
    expect(Math.cos(v.azimut)).toBeGreaterThan(-1e-9);
    expect(v.pose.position.z).toBeGreaterThan(v.pose.cible.z);
    for (const p of demo()) {
      const e = projeter(v.pose, CHAMP, RAPPORT, p);
      expect(e.profondeur).toBeGreaterThan(0);
      expect(Math.abs(e.x)).toBeLessThanOrEqual(1);
      expect(e.y).toBeGreaterThanOrEqual(-1 + 2 * RESERVE.bas);
      expect(e.y).toBeLessThanOrEqual(1 - 2 * RESERVE.haut);
    }
  });

  it('jamais plus d’un dixième de recul en plus de la meilleure vue ; sinon la meilleure vue', () => {
    const recul = (v: ReturnType<typeof vueOuverture>): number => (v === null ? NaN : Math.hypot(v.pose.position.x - v.pose.cible.x, v.pose.position.y - v.pose.cible.y, v.pose.position.z - v.pose.cible.z));
    // Une ferme en coin : vue du sud, sa pointe proche obligerait à reculer beaucoup.
    const coin: Point3[] = [{ x: -40, y: 0, z: 40 }, { x: 40, y: 0, z: 40 }, { x: 0, y: 0, z: -60 }, { x: -30, y: 25, z: 40 }, { x: 30, y: 25, z: 40 }];
    for (const points of [demo(), coin]) {
      const meilleure = meilleureVueDeFerme(points, CHAMP, RAPPORT, AZIMUT_DEPART, RESERVE);
      expect(recul(vueOuverture(points, CHAMP, RAPPORT, AZIMUT_DEPART, RESERVE))).toBeLessThanOrEqual(recul(meilleure) * 1.1 + 1e-9);
    }
  });

  it('sans réserve (ordinateur) : exactement la vue de T28c ; aucun point : nul', () => {
    expect(vueOuverture(demo(), CHAMP, 16 / 9, AZIMUT_DEPART)).toEqual(meilleureVueDeFerme(demo(), CHAMP, 16 / 9, AZIMUT_DEPART));
    expect(vueOuverture([], CHAMP, RAPPORT, AZIMUT_DEPART, RESERVE)).toBeNull();
  });
});
