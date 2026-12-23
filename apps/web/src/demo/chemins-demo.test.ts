/**
 * Tests d'acceptation T118 (relecture, R2) : la ferme de démo a des chemins crédibles : une route, une allée devant les serres, un accès
 * au magasin et un au hangar. Lignes de `lignesDeLaDemo` (sans navigateur ni base), plan construit comme la 2D, scène du jumeau.
 * Les chemins sont valides pour la base (au moins 2 points, largeur de 0 à 20 m), ne traversent ni bâtiment ni planche, et la
 * circulation décorative de T118 les emprunte (aucune route du bord, une voiture jusqu'au magasin).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { ModuleCalculsPlan } from '../ecrans/plan/test/contrat.ts';
import type { ModuleScene } from '../ecrans/plan3d/test/contrat.ts';
import type { ModuleJumeau, PlanJumeau, SceneJumeau } from '../ecrans/plan3d/test/contrat-jumeau.ts';
import { genererCirculation } from '../ecrans/plan3d/circulation.ts';
import { coinsRectScene } from '../ecrans/plan3d/scene.ts';
import { lignesDeLaDemo } from './remplir.ts';

const CHEMIN_CALCULS = '../ecrans/plan/calculs.ts';
const CHEMIN_SCENE = '../ecrans/plan3d/scene.ts';
const JOUR = '2026-09-30';
let calculs: ModuleCalculsPlan;
let m: ModuleJumeau & ModuleScene;
beforeAll(async () => {
  calculs = (await import(/* @vite-ignore */ CHEMIN_CALCULS)) as ModuleCalculsPlan;
  m = (await import(/* @vite-ignore */ CHEMIN_SCENE)) as ModuleJumeau & ModuleScene;
});

const tables = () => lignesDeLaDemo(JOUR, new Date('2026-09-30T08:00:00.000Z'));
const lignes = (k: string) => tables().get(k) ?? [];

function sceneDemo(): SceneJumeau & { readonly chemins?: readonly { readonly id: string; readonly nom: string | null; readonly largeur: number; readonly segments: readonly { cx: number; cz: number; longueur: number; angle: number }[] }[] } {
  const t = tables();
  const g = (k: string) => t.get(k) ?? [];
  const s = g('saison').find((l) => l.nom === '2026');
  if (s === undefined) throw new Error('démo sans saison 2026');
  const donnees = { zone: g('zone'), emplacement: g('emplacement'), occupation: g('occupation'), serie: g('serie'), plantation: g('plantation'), espece: g('espece'), variete: g('variete'), famille: g('famille'), batiment: g('batiment'), chemin: g('chemin') };
  const plan = calculs.construirePlan(donnees, { saison: { id: String(s.id), nom: '2026', debut: String(s.debut), fin: String(s.fin) }, aujourdhui: JOUR }) as unknown as PlanJumeau;
  return m.versScene(plan, plan.semaineCourante ?? 0);
}

describe('T118 : chemins de la ferme de démo', () => {
  it('quatre chemins au moins, nommés, valides pour la base, de la ferme de la démo', () => {
    const chemins = lignes('chemin');
    expect(chemins.length).toBeGreaterThanOrEqual(4);
    const ferme = lignes('ferme')[0]?.id;
    const noms = chemins.map((c) => String(c.nom).toLowerCase());
    expect(noms.some((n) => n.includes('route'))).toBe(true);
    expect(noms.some((n) => n.includes('magasin'))).toBe(true);
    expect(noms.some((n) => n.includes('hangar'))).toBe(true);
    expect(noms.some((n) => n.includes('allée') || n.includes('allee'))).toBe(true);
    for (const c of chemins) {
      expect(c.ferme_id).toBe(ferme);
      expect(c.supprime_le ?? null).toBeNull();
      const pts = JSON.parse(String(c.points)) as { x: number; y: number }[];
      expect(pts.length).toBeGreaterThanOrEqual(2);
      expect(pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
      expect(Number(c.largeur_m)).toBeGreaterThan(0);
      expect(Number(c.largeur_m)).toBeLessThanOrEqual(20);
    }
    expect(new Set(chemins.map((c) => c.id)).size).toBe(chemins.length);
  });

  it('la scène de la démo les montre, sans traverser un bâtiment ni une planche (axe à plus de 0,5 m)', () => {
    const s = sceneDemo();
    expect((s.chemins ?? []).length).toBeGreaterThanOrEqual(4);
    const rects = [
      ...s.batiments.map((b) => coinsRectScene(b.x, b.z, b.largeur, b.profondeur, b.angle)),
      ...s.volumes.filter((v) => v.placee).map((v) => coinsRectScene(v.x, v.z, v.longueur, v.largeur, v.angle)),
    ];
    const dedans = (px: number, pz: number, c: readonly { x: number; z: number }[]): boolean => {
      // Rectangle tourné : repère local par les deux premiers côtés.
      const [a, b, , d] = c as [{ x: number; z: number }, { x: number; z: number }, unknown, { x: number; z: number }];
      const ux = b.x - a.x;
      const uz = b.z - a.z;
      const vx = d.x - a.x;
      const vz = d.z - a.z;
      const lu = Math.hypot(ux, uz);
      const lv = Math.hypot(vx, vz);
      const s1 = ((px - a.x) * ux + (pz - a.z) * uz) / lu;
      const s2 = ((px - a.x) * vx + (pz - a.z) * vz) / lv;
      return s1 > 0.5 && s1 < lu - 0.5 && s2 > 0.5 && s2 < lv - 0.5;
    };
    for (const ch of s.chemins ?? []) {
      for (const g of ch.segments) {
        for (let t = 0; t <= 1; t += 0.02) {
          const dx = Math.sin(g.angle) * g.longueur;
          const dz = Math.cos(g.angle) * g.longueur;
          const x = g.cx - dx / 2 + dx * t;
          const z = g.cz - dz / 2 + dz * t;
          for (const r of rects) expect(dedans(x, z, r), `${String(ch.nom)} en (${x.toFixed(1)}, ${z.toFixed(1)})`).toBe(false);
        }
      }
    }
  });

  it('la circulation de la démo roule sur ces chemins : aucune route du bord, une voiture jusqu’au magasin', () => {
    const s = sceneDemo();
    const c = genererCirculation({ ...s, chemins: (s.chemins ?? []).map((ch) => ({ ...ch, epaisseur: 0.02 })) }, 'demo');
    expect(c.route).toBeNull();
    expect(c.vehicules.length).toBeGreaterThanOrEqual(4);
    // T133 : les voitures de passage ont un trajet « route » (la vraie, ./route-demo.test.ts).
    for (const v of c.vehicules) expect(['chemin', 'magasin', 'route']).toContain(c.trajets.find((t) => t.id === v.trajet)?.sorte);
    expect(c.vehicules.some((v) => v.versMagasin)).toBe(true);
  });
});
