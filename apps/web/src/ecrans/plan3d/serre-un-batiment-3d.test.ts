/**
 * Tests d'acceptation T127 — la grande serre en 3D : murs, toit, sol, structure et pointage suivent l'emprise réelle.
 * Contrat : core/src/placement/test/contrat-serre-un-batiment.ts. Serre au cap 0°, centrée en (0 ; 0) : x_scène = x_serre, z_scène = −y_serre.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { GRILLE_GRANDE_SERRE, POINTS_DEDANS, POINTS_DEHORS } from '../../../../../packages/core/src/placement/test/contrat-serre-un-batiment.ts';
import { PETITE_FERME, SAISON_2026, Z } from '../plan/test/petite-ferme.ts';
import type { ModuleCalculsPlan } from '../plan/test/contrat.ts';
import type { Plan } from '../plan/calculs.ts';
import * as pointage from './pointage.ts';
import { versScene, type PointScene, type Scene } from './scene.ts';
import { piecesDeStructure, TEINTE_SOL_ALLEE } from './structure-serre.ts';

interface Pan { nef: number; x: number; z: number; largeur: number; profondeur: number }

let scene: Scene;
let simple: Scene;
beforeAll(async () => {
  const calculs = (await import(/* @vite-ignore */ '../plan/calculs.ts')) as ModuleCalculsPlan;
  const C = '2026-01-15T08:00:00.000Z';
  const construire = (grille_detail: string | null): Scene => {
    const batiment = {
      id: '0192f0c1-0000-7000-8000-00000000b127', ferme_id: '0192f0c1-0000-7000-8000-00000000f001', nom: 'Grande serre', type: 'serre_chapelle',
      longueur_m: 300.8, largeur_m: 124.8, hauteur_m: 6, centre_x_m: 0, centre_y_m: 0, orientation_deg: 0, zone_id: Z.serre,
      nb_chapelles: 13, nb_troncons: 2, largeur_allee_m: 4.8, grille_detail, cree_le: C, modifie_le: C, supprime_le: null,
    };
    return versScene(calculs.construirePlan({ ...PETITE_FERME, ...{ batiment: [batiment] } }, { saison: SAISON_2026, aujourdhui: '2026-06-10' }) as unknown as Plan, 0);
  };
  scene = construire(JSON.stringify(GRILLE_GRANDE_SERRE));
  simple = construire(null);
});

const serre = () => {
  const b = scene.batiments[0];
  if (b === undefined) throw new Error('serre absente de la scène');
  return b;
};
const pans = (): Pan[] => (serre() as unknown as { pans?: Pan[] }).pans ?? [];
function dansPolygone(p: PointScene, c: readonly PointScene[]): boolean {
  let dedans = false;
  c.forEach((a, i) => {
    const b = c[(i + 1) % c.length] ?? a;
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) dedans = !dedans;
  });
  return dedans;
}

describe('T127 : murs et toit', () => {
  it('une bâche continue par chapelle à travers l’allée (aucun mur), deux pour la chapelle 10, une seule pour 11 à 13', () => {
    const vu = pans().map((p) => [p.nef, Math.round(p.z * 100) / 100, Math.round(p.profondeur * 100) / 100]);
    vu.sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0) || (a[1] ?? 0) - (b[1] ?? 0));
    expect(vu).toEqual([
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [n, 0, 300.8]),
      [10, -85, 130.8], [10, 91.35, 118.1],
      [11, 91.35, 118.1], [12, 91.35, 118.1], [13, 91.35, 118.1],
    ]);
    for (const p of pans()) {
      expect(p.largeur).toBeCloseTo(9.6, 6);
      expect(p.x).toBeCloseTo(-62.4 + 9.6 * (p.nef - 0.5), 6);
    }
  });
  it('grille simple : pas de pans, la serre se dessine comme avant', () => {
    expect((simple.batiments[0] as unknown as { pans?: unknown }).pans).toBeUndefined();
    expect(simple.socles.find((s) => s.id === Z.serre)?.contour ?? null).toBeNull();
  });
});

describe('T127 : sol et structure', () => {
  it('le sol de la zone abritée suit l’emprise : allée comprise, rien dans la découpe', () => {
    const contour = scene.socles.find((s) => s.id === Z.serre)?.contour;
    expect(contour, 'socle avec contour').toBeTruthy();
    for (const [nom, x, y] of POINTS_DEDANS) expect(dansPolygone({ x, z: -y }, contour ?? []), nom).toBe(true);
    for (const [nom, x, y] of POINTS_DEHORS) expect(dansPolygone({ x, z: -y }, contour ?? []), nom).toBe(false);
  });
  it('sol d’allée sur les chapelles 1 à 9 seulement ; ni poteau ni gouttière dans la découpe', () => {
    const pieces = piecesDeStructure([serre()]);
    const couvre = (p: (typeof pieces)[number], x: number, z: number): boolean => Math.abs(x - p.x) < p.ex / 2 && Math.abs(z - p.z) < p.ez / 2;
    const sol = pieces.filter((p) => p.teinte === TEINTE_SOL_ALLEE);
    expect(sol.some((p) => couvre(p, -57.6, 30))).toBe(true);
    expect(sol.some((p) => couvre(p, 19.2, 30))).toBe(true);
    expect(sol.some((p) => couvre(p, 28.8, 30) || couvre(p, 48, 30))).toBe(false);
    // Aucune pièce au cœur de la découpe : chapelle 10 avant son début, chapelles 11 à 13 au nord.
    for (const p of pieces.filter((x) => x.teinte !== TEINTE_SOL_ALLEE)) {
      for (const [x, z] of [[28.8, -10], [43.2, -10], [43.2, -100], [52.8, -100]] as const) expect(couvre(p, x, z), `pièce en (${String(p.x)} ; ${String(p.z)})`).toBe(false);
    }
  });
});

describe('T127 : pointage', () => {
  const toucher = (x: number, y: number): string | null => {
    const f = (pointage as unknown as { boitesDeScene?: (s: Pick<Scene, 'socles' | 'batiments'>, e: number) => pointage.BoiteZone[] }).boitesDeScene;
    if (f === undefined) throw new Error('./pointage.ts doit exporter « boitesDeScene » (T127)');
    return pointage.zoneSousRayon({ x, y: 100, z: -y }, { x: 0, y: -1, z: 0 }, f({ socles: scene.socles.filter((s) => s.id === Z.serre), batiments: scene.batiments }, 0.1));
  };
  it('on touche la serre dans son emprise (allée comprise), rien dans la découpe', () => {
    for (const [nom, x, y] of POINTS_DEDANS) expect(toucher(x, y), nom).toBe(Z.serre);
    for (const [nom, x, y] of POINTS_DEHORS) expect(toucher(x, y), nom).toBeNull();
  });
});
