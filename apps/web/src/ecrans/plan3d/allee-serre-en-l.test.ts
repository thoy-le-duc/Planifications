/**
 * T122c et T127 — à hauteur d'homme dans une grande serre en L : les parois suivent ses vraies parties, l'allée intérieure se
 * parcourt d'un bout à l'autre et d'une chapelle à l'autre, le coin manquant est dehors. Même serre fictive que
 * ./serre-un-batiment-3d.test.ts : cap 0°, centrée en (0 ; 0), x_scène = x_serre, z_scène = −y_serre. Chapelles de 9,60 m ; découpe :
 * chapelle 10 pour z de −19,6 à 32,3, chapelles 11 à 13 pour z < 32,3 ; l'allée court autour de z = 30.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { GRILLE_GRANDE_SERRE, POINTS_DEDANS, POINTS_DEHORS } from '../../../../../packages/core/src/placement/test/contrat-serre-un-batiment.ts';
import { PETITE_FERME, SAISON_2026, Z } from '../plan/test/petite-ferme.ts';
import type { ModuleCalculsPlan } from '../plan/test/contrat.ts';
import type { Plan } from '../plan/calculs.ts';
import { serreAutour } from './detail-abris.ts';
import { versScene, type BatimentScene } from './scene.ts';
import type { ModuleAllee, PlancheMonde, PointSol } from './test/contrat-allee.ts';

const CHEMIN = './allee.ts';
let m: ModuleAllee;
let serre: BatimentScene;
let monde: unknown;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleAllee;
  const calculs = (await import(/* @vite-ignore */ '../plan/calculs.ts')) as ModuleCalculsPlan;
  const C = '2026-01-15T08:00:00.000Z';
  const batiment = {
    id: '0192f0c1-0000-7000-8000-00000000b127', ferme_id: '0192f0c1-0000-7000-8000-00000000f001', nom: 'Grande serre', type: 'serre_chapelle',
    longueur_m: 300.8, largeur_m: 124.8, hauteur_m: 6, centre_x_m: 0, centre_y_m: 0, orientation_deg: 0, zone_id: Z.serre,
    nb_chapelles: 13, nb_troncons: 2, largeur_allee_m: 4.8, grille_detail: JSON.stringify(GRILLE_GRANDE_SERRE), cree_le: C, modifie_le: C, supprime_le: null,
  };
  const b = versScene(calculs.construirePlan({ ...PETITE_FERME, ...{ batiment: [batiment] } }, { saison: SAISON_2026, aujourdhui: '2026-06-10' }) as unknown as Plan, 0).batiments[0];
  if (b === undefined) throw new Error('serre absente');
  serre = b;
  monde = m.mondeDe({ planches: [], batiments: [serre] });
});

const dans = (p: PointSol): boolean => (serre.pans ?? []).some((q) => Math.abs(p.x - q.x) <= q.largeur / 2 && Math.abs(p.z - q.z) <= q.profondeur / 2);
function marcher(de: PointSol, vers: PointSol, sur: unknown = monde): PointSol[] {
  const d = Math.hypot(vers.x - de.x, vers.z - de.z);
  const n = Math.ceil(d / 0.25);
  const chemin = [de];
  let p = de;
  for (let i = 0; i < n; i += 1) {
    p = m.avancer(sur, p, (vers.x - de.x) / n, (vers.z - de.z) / n);
    chemin.push(p);
  }
  return chemin;
}
const arrivee = (de: PointSol, vers: PointSol): PointSol => marcher(de, vers).at(-1) ?? de;

describe('T122c : dans la grande serre en L', () => {
  it('l’allée intérieure se parcourt d’un bout à l’autre, d’une chapelle à l’autre, sans sortir', () => {
    const chemin = marcher({ x: -57.6, z: 30 }, { x: 20, z: 30 });
    expect(chemin.at(-1)?.x).toBeCloseTo(20, 1);
    for (const p of chemin) expect(dans(p)).toBe(true);
  });

  it('on traverse l’allée d’un tronçon à l’autre, et toutes les chapelles du tronçon entier', () => {
    expect(arrivee({ x: -9.6, z: 140 }, { x: -9.6, z: -140 }).z).toBeCloseTo(-140, 1);
    expect(arrivee({ x: -57, z: 90 }, { x: 57, z: 90 }).x).toBeCloseTo(57, 1);
  });

  it('le coin manquant est dehors : rien n’y arrête, ni bas plafond, ni bâche, ni fondu', () => {
    expect(arrivee({ x: 58, z: -140 }, { x: 42, z: 25 })).toEqual({ x: expect.closeTo(42, 1) as number, z: expect.closeTo(25, 1) as number });
    for (const [nom, x, y] of POINTS_DEHORS) expect(serreAutour([serre], { x, y: 1.65, z: -y }, 0), nom).toBeNull();
    for (const [nom, x, y] of POINTS_DEDANS) expect(serreAutour([serre], { x, y: 1.65, z: -y }, 0), nom).toBe(serre.id);
    const basse = m.mondeDe({ planches: [], batiments: [{ ...serre, hauteur: 1.6 }] });
    expect(m.hauteurOeil(basse, { x: 45, z: -60 })).toBeCloseTo(1.65, 5);
    expect(m.hauteurOeil(basse, { x: 45, z: 60 })).toBeLessThan(1.6);
    const haut = { position: { x: 90, y: 80, z: -60 }, cible: { x: 45, y: 0, z: -60 } };
    const auSol = (x: number, z: number) => m.poseDe(monde, { x, z, cap: 0, inclinaison: 0 });
    expect(m.trajet(monde, haut, auSol(50, -60), 600)).toMatchObject({ dureeMs: 600 });
    expect(m.trajet(monde, haut, auSol(50, -60), 600).fondu ?? false).toBe(false);
    expect(m.trajet(monde, haut, auSol(0, -60), 600).fondu).toBe(true);
  });

  it('du coin manquant, la vraie paroi arrête ; la porte du pignon laisse entrer', () => {
    expect(arrivee({ x: 29, z: 10 }, { x: 10, z: 10 }).x).toBeGreaterThan(24);
    const dedans = arrivee({ x: 20, z: 10 }, { x: 40, z: 10 }).x;
    expect(dedans).toBeGreaterThan(20);
    expect(dedans).toBeLessThan(24);
    expect(arrivee({ x: 48, z: 20 }, { x: 48, z: 60 }).z).toBeCloseTo(60, 1);
    expect(arrivee({ x: 28.8, z: 10 }, { x: 28.8, z: -60 }).z).toBeCloseTo(-60, 1);
  });

  it('dans tous les sens : on n’entre et ne sort qu’à une porte, jamais à travers une paroi', () => {
    const departs = [{ x: 28.8, z: 6 }, { x: 45, z: -40 }, { x: 19, z: 0 }, { x: 35, z: 60 }, { x: 28.8, z: -60 }];
    for (const de of departs) {
      for (let k = 0; k < 16; k += 1) {
        const cap = (k * Math.PI) / 8;
        let avant = de;
        for (const p of marcher(de, { x: de.x + 90 * Math.sin(cap), z: de.z + 90 * Math.cos(cap) })) {
          if (dans(avant) !== dans(p)) {
            const pan = (serre.pans ?? []).find((q) => Math.abs(p.x - q.x) < 0.8 && Math.abs(Math.abs(p.z - q.z) - q.profondeur / 2) < 0.3);
            expect(pan, `passage en (${p.x.toFixed(1)} ; ${p.z.toFixed(1)})`).toBeDefined();
          }
          avant = p;
        }
      }
    }
  });

  it('une planche contre la découpe : on se pose de son côté, dedans ou dehors', () => {
    const lit = (id: string, x: number, z: number): PlancheMonde => ({ id, zoneId: Z.serre, x, z, longueur: 30, largeur: 1, angle: Math.PI / 2, haut: 0.3 });
    const avec = m.mondeDe({ planches: [lit('dedans', 21, 5), lit('dehors', 45, -40)], batiments: [serre] });
    const [a, b] = [m.regardPlanche(avec, 'dedans', 0), m.regardPlanche(avec, 'dehors', 0)];
    if (a === null || b === null) throw new Error('aucun abord');
    expect(dans(a)).toBe(true);
    expect(dans(b)).toBe(false);
    const zone = m.regardZone(m.mondeDe({ planches: [], batiments: [serre] }), Z.serre, 0);
    if (zone === null) throw new Error('aucun abord dans la zone');
    expect(dans(zone)).toBe(true);
  });
});
