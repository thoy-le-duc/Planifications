/**
 * Tests d'acceptation T111, règle 5 (pur) : les arbres et les surfaces dans le plan et la scène 3D ; une géométrie par sorte.
 *
 * ── Contrat ─────────────────────────────────────────────────────────────────────────────────
 * Plan 2D : `DonneesPlan.arbre?` et `DonneesPlan.surface_plan?` = lignes du schéma local (contour en texte JSON).
 * Scène (versScene) : `arbres` [{ id, sorte, x, z, rayon, hauteur }] avec z = −y ; `surfaces` [{ id, genre, contour: {x, z}[] }] ;
 *   les supprimés n'y sont pas ; absents ou vides sans arbre ni surface.
 * `formes-arbres.ts` : `geometrieArbre(sorte)` → BufferGeometry, unique par sorte (même objet à chaque appel), pied en y = 0,
 *   sommet en y = 1, |x| et |z| ≤ 1 (l'instance met à l'échelle rayon, hauteur, rayon), 120 triangles au plus.
 *   (La borne « au plus 2 appels de dessin de plus au téléphone » se vérifie en e2e : e2e/vue-3d-arbres.e2e.ts.)
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { BufferGeometry } from 'three';
import type { ModuleCalculsPlan } from '../plan/test/contrat.ts';
import { PETITE_FERME, SAISON_2026 } from '../plan/test/petite-ferme.ts';

const CHEMIN_CALCULS = '../plan/calculs.ts';
const CHEMIN_SCENE = './scene.ts';
const CHEMIN_FORMES = './formes-arbres.ts';
const C = '2026-12-22T08:00:00.000Z';
interface SceneT111 {
  readonly arbres?: readonly { id: string; sorte: string; x: number; z: number; rayon: number; hauteur: number }[];
  readonly surfaces?: readonly { id: string; genre: string; contour: readonly { x: number; z: number }[] }[];
}
let calculs: ModuleCalculsPlan;
let scene: { versScene(plan: unknown, semaine: number): SceneT111 };
beforeAll(async () => {
  calculs = (await import(/* @vite-ignore */ CHEMIN_CALCULS)) as ModuleCalculsPlan;
  scene = (await import(/* @vite-ignore */ CHEMIN_SCENE)) as typeof scene;
});

const horo = { cree_le: C, modifie_le: C, supprime_le: null };
const arbre = (id: string, sorte: string, supprime: string | null = null) => ({ id, ferme_id: 'f', x_m: 12, y_m: 30, rayon_m: 4, hauteur_m: 9, sorte, groupe: null, ...horo, supprime_le: supprime });
const surface = (id: string, genre: string, supprime: string | null = null) => ({ id, ferme_id: 'f', genre, nom: id, contour: JSON.stringify([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 6 }]), ...horo, supprime_le: supprime });
function versScene(extra: Record<string, unknown>): SceneT111 {
  const plan = calculs.construirePlan({ ...PETITE_FERME, ...extra }, { saison: SAISON_2026, aujourdhui: '2026-06-10' }) as unknown as { semaineCourante: number | null };
  return scene.versScene(plan, plan.semaineCourante ?? 0);
}

describe('T111 : la scène', () => {
  it('arbres à leur place (z vers le sud), avec couronne et hauteur ; surfaces avec leur contour ; les retirés absents', () => {
    const s = versScene({ arbre: [arbre('a1', 'noyer'), arbre('a2', 'feuillu', C)], surface_plan: [surface('b', 'bassin'), surface('c', 'cour'), surface('x', 'cour', C)] });
    expect(s.arbres).toEqual([{ id: 'a1', sorte: 'noyer', x: 12, z: -30, rayon: 4, hauteur: 9 }]);
    expect(s.surfaces?.map((x) => [x.id, x.genre])).toEqual([['b', 'bassin'], ['c', 'cour']]);
    expect(s.surfaces?.[0]?.contour.map((p) => [p.x, p.z + 0])).toEqual([[0, 0], [10, 0], [0, -6]]);
  });
  it('une ferme sans arbre ni surface n’ajoute rien, et le reste de la scène ne change pas', () => {
    const sans = versScene({});
    const vide = versScene({ arbre: [], surface_plan: [] });
    expect(sans.arbres ?? []).toEqual([]);
    expect(sans.surfaces ?? []).toEqual([]);
    expect(vide).toEqual(sans);
  });
});

describe('T111 : une géométrie par sorte', () => {
  const SORTES = ['feuillu', 'conifere', 'fruitier', 'noyer', 'arbuste'];
  async function charger(): Promise<(sorte: string) => BufferGeometry> {
    const m = (await import(/* @vite-ignore */ CHEMIN_FORMES).catch(() => ({}))) as { geometrieArbre?: (s: string) => BufferGeometry };
    expect(m.geometrieArbre, 'plan3d/formes-arbres.ts exporte geometrieArbre').toBeTypeOf('function');
    return m.geometrieArbre as (s: string) => BufferGeometry;
  }
  it('partagée d’un appel à l’autre, différente d’une sorte à l’autre', async () => {
    const g = await charger();
    for (const s of SORTES) expect(g(s), s).toBe(g(s));
    const formes = new Set(SORTES.map((s) => Array.from(g(s).getAttribute('position').array).map((v) => v.toFixed(3)).join(',')));
    expect(formes.size).toBe(SORTES.length);
  });
  it('unité : pied à 0, sommet à 1, dans un rayon de 1 ; 120 triangles au plus', async () => {
    const g = await charger();
    for (const s of SORTES) {
      const geo = g(s);
      geo.computeBoundingBox();
      const b = geo.boundingBox;
      expect(b?.min.y, s).toBeCloseTo(0, 6);
      expect(b?.max.y, s).toBeCloseTo(1, 6);
      expect(Math.max(-(b?.min.x ?? -9), b?.max.x ?? 9, -(b?.min.z ?? -9), b?.max.z ?? 9), s).toBeLessThanOrEqual(1.0001);
      expect((geo.index?.count ?? geo.getAttribute('position').count) / 3, s).toBeLessThanOrEqual(120);
    }
  });
});
