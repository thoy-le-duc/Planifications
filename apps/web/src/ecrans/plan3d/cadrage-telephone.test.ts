/**
 * Tests d'acceptation T113 (règle 3) : la vue d'ouverture de la 3D, au téléphone, englobe tous les bâtiments
 * placés de la ferme de démo, en vue de trois quarts (35 à 45° au-dessus de l'horizon), sans rien couper :
 * ni sous la barre du bas (qui flotte sur la scène), ni sous le bouton « ‹ Plan » du haut.
 *
 * Contrat (cadrage.ts) : `meilleureVueDeFerme(points, champ, rapport, azimutPrefere, reserve?)` accepte en
 * dernier paramètre `reserve = { haut, bas }`, des parts de la hauteur de la toile (0 à 0,4) masquées par
 * les commandes flottantes : la ferme entière tient dans la partie libre de l'écran, qui va de y = −1 + 2·bas
 * à y = 1 − 2·haut (coordonnées d'écran normalisées).
 */
import { describe, expect, it } from 'vitest';
import { lignesDeLaDemo } from '../../demo/remplir.ts';
import { AZIMUT_DEPART } from './test/contrat-camera.ts';
import { projeter } from './test/projection.ts';
import { meilleureVueDeFerme, pointsDeFerme, type Point3, type Pose } from './cadrage.ts';

const CHAMP = 40;
/** Toile d'un Pixel 7 en vue 3D plein écran : 412 × ~800 px. */
const RAPPORT_TELEPHONE = 412 / 800;
const RESERVE = { haut: 0.07, bas: 0.18 } as const;
const RAD = Math.PI / 180;

type Reserve = { readonly haut: number; readonly bas: number };
type Vue = (points: readonly Point3[], champ: number, rapport: number, azimut: number, reserve?: Reserve) => { readonly azimut: number; readonly pose: Pose } | null;
const vue = meilleureVueDeFerme as unknown as Vue;

/** Bâtiments de la ferme de démo, tels que la scène les place (scene.ts : x, −y, tournés de −cap). */
function batimentsDemo() {
  const t = lignesDeLaDemo('2026-09-30', new Date('2026-09-30T08:00:00.000Z'));
  return (t.get('batiment') ?? []).map((l) => ({
    id: String(l.id),
    x: Number(l.centre_x_m),
    z: -Number(l.centre_y_m),
    largeur: Number(l.largeur_m),
    profondeur: Number(l.longueur_m),
    hauteur: Number(l.hauteur_m),
    angle: -Number(l.orientation_deg) * RAD,
  }));
}

const pointsDemo = (): Point3[] => pointsDeFerme({ socles: [], volumes: [], batiments: batimentsDemo() });

describe('T113 : cadrage de la ferme de démo au téléphone', () => {
  it('la démo a des bâtiments placés (sinon le test ne prouve rien)', () => {
    expect(batimentsDemo().length).toBeGreaterThanOrEqual(6);
  });

  it('tous les coins de tous les bâtiments, au sol et au toit, tiennent dans la partie libre de l’écran', () => {
    const v = vue(pointsDemo(), CHAMP, RAPPORT_TELEPHONE, AZIMUT_DEPART, RESERVE);
    expect(v).not.toBeNull();
    if (v === null) return;
    for (const p of pointsDemo()) {
      const e = projeter(v.pose, CHAMP, RAPPORT_TELEPHONE, p);
      expect(e.profondeur, 'devant la caméra').toBeGreaterThan(0);
      expect(Math.abs(e.x), `x de (${String(p.x)}, ${String(p.y)}, ${String(p.z)})`).toBeLessThanOrEqual(1);
      expect(e.y, `y sous la barre du bas`).toBeGreaterThanOrEqual(-1 + 2 * RESERVE.bas);
      expect(e.y, `y sous le bouton du haut`).toBeLessThanOrEqual(1 - 2 * RESERVE.haut);
    }
  });

  it('la ferme remplit l’écran : elle touche presque les bords de la partie libre (marge de 10 % au plus)', () => {
    const v = vue(pointsDemo(), CHAMP, RAPPORT_TELEPHONE, AZIMUT_DEPART, RESERVE);
    if (v === null) throw new Error('pas de vue');
    const es = pointsDemo().map((p) => projeter(v.pose, CHAMP, RAPPORT_TELEPHONE, p));
    const largeur = Math.max(...es.map((e) => Math.abs(e.x)));
    const bas = Math.min(...es.map((e) => e.y));
    const haut = Math.max(...es.map((e) => e.y));
    const libre = 2 - 2 * RESERVE.bas - 2 * RESERVE.haut;
    expect(Math.max(largeur, (haut - bas) / libre)).toBeGreaterThan(0.75);
  });

  it('la ferme est centrée dans la partie libre, pas au milieu de la toile entière', () => {
    const v = vue(pointsDemo(), CHAMP, RAPPORT_TELEPHONE, AZIMUT_DEPART, RESERVE);
    if (v === null) throw new Error('pas de vue');
    const ys = pointsDemo().map((p) => projeter(v.pose, CHAMP, RAPPORT_TELEPHONE, p).y);
    const milieu = (Math.min(...ys) + Math.max(...ys)) / 2;
    const milieuLibre = RESERVE.bas - RESERVE.haut;
    expect(Math.abs(milieu - milieuLibre)).toBeLessThan(0.05);
  });

  it('vue de trois quarts : la caméra regarde de 35 à 45° au-dessus de l’horizon', () => {
    const v = vue(pointsDemo(), CHAMP, RAPPORT_TELEPHONE, AZIMUT_DEPART, RESERVE);
    if (v === null) throw new Error('pas de vue');
    const dx = v.pose.position.x - v.pose.cible.x;
    const dy = v.pose.position.y - v.pose.cible.y;
    const dz = v.pose.position.z - v.pose.cible.z;
    const plongee = (Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI;
    expect(plongee).toBeGreaterThanOrEqual(35);
    expect(plongee).toBeLessThanOrEqual(45.001);
  });

  it('sans réserve, la vue reste celle d’avant (même appel à quatre arguments)', () => {
    const sans = vue(pointsDemo(), CHAMP, RAPPORT_TELEPHONE, AZIMUT_DEPART);
    const zero = vue(pointsDemo(), CHAMP, RAPPORT_TELEPHONE, AZIMUT_DEPART, { haut: 0, bas: 0 });
    expect(sans).not.toBeNull();
    expect(zero?.pose.position.x).toBeCloseTo(sans?.pose.position.x ?? Number.NaN, 6);
    expect(zero?.pose.cible.y).toBeCloseTo(sans?.pose.cible.y ?? Number.NaN, 6);
  });
});
