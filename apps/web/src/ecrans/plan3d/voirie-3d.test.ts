/**
 * Tests d'acceptation T133 (critères 3 et 9) — la route, le chemin et la piste en 3D, vérifiables sans regarder l'image ; les
 * véhicules à leur taille et à leurs couleurs. Pur, sans WebGL.
 *
 * ── Contrat ──
 *   plan/calculs.ts : `CheminPlan.nature?` et scene.ts : `CheminScene.nature?` : 'route' | 'piste' présents ; 'chemin', nulle, absente
 *       ou inconnue : absente ou 'chemin'.
 *   plan3d/voirie.ts : `couchesVoirie(chemins: readonly CheminScene[]): CoucheVoirie[]`, une couche par matière présente (un
 *       InstancedMesh chacune) : { matiere: 'enrobe' | 'axe' | 'bas_cote' | 'gravier' | 'trace', couleur: 0xRRGGBB,
 *       boites: { x, y, z, angle, ex, ey, ez }[] } (y = centre ; ex en travers, ez le long ; dessus = y + ey / 2).
 *       route → enrobe + axe (pointillés) + bas_cote ; chemin → gravier ; piste → trace (deux traces de roues, l'herbe entre elles).
 *   Vue3d.tsx : `appelsHorsPlants` compte un seul appel pour toute la voirie (relecture : couches réunies, une couleur par instance).
 *   plan3d/formes-vehicules.ts : `TEINTES_VEHICULES: Record<'tracteur' | 'voiture', readonly number[]>`, lu par Animation3d.tsx.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ModuleCalculsPlan } from '../plan/test/contrat.ts';
import { PETITE_FERME, SAISON_2026 } from '../plan/test/petite-ferme.ts';
import type { Plan } from '../plan/calculs.ts';
import { DIMENSIONS_VEHICULES } from './circulation.ts';
import { versScene, type CheminScene, type Scene } from './scene.ts';

interface Boite { readonly x: number; readonly y: number; readonly z: number; readonly angle: number; readonly ex: number; readonly ey: number; readonly ez: number }
type Matiere = 'enrobe' | 'axe' | 'bas_cote' | 'gravier' | 'trace';
interface Couche { readonly matiere: Matiere; readonly couleur: number; readonly boites: readonly Boite[] }

async function voirie(chemins: readonly CheminScene[]): Promise<readonly Couche[]> {
  const chemin = './voirie.ts';
  const m = (await import(/* @vite-ignore */ chemin).catch(() => ({}))) as { couchesVoirie?: (c: readonly CheminScene[]) => readonly Couche[] };
  expect(typeof m.couchesVoirie, 'plan3d/voirie.ts exporte couchesVoirie').toBe('function');
  return m.couchesVoirie?.(chemins) ?? [];
}

/** Un chemin droit le long de z, de 0 à 100 m, sur l'axe x = 0. */
const droit = (nature: 'route' | 'chemin' | 'piste' | undefined, largeur: number): CheminScene =>
  ({ id: `c-${nature ?? 'sans'}`, nom: null, largeur, epaisseur: 0.02, segments: [{ cx: 0, cz: 50, longueur: 100, angle: 0 }], ...(nature === undefined ? {} : { nature }) });
const TOUS = [droit('route', 6), droit('chemin', 4), droit('piste', 3)];

const rvb = (n: number): [number, number, number] => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
const moyenne = (n: number): number => rvb(n).reduce((a, b) => a + b, 0) / 3;
const chroma = (n: number): number => Math.max(...rvb(n)) - Math.min(...rvb(n));
const dessus = (c: Couche): number => Math.max(...c.boites.map((b) => b.y + b.ey / 2));
const couche = (l: readonly Couche[], m: Matiere): Couche => {
  const c = l.find((x) => x.matiere === m);
  expect(c, `couche ${m}`).toBeDefined();
  return c ?? { matiere: m, couleur: 0, boites: [] };
};

describe('T133 : la nature arrive jusqu’à la scène', () => {
  it('construirePlan puis versScene ; sans nature (ferme d’avant) ou inconnue : un chemin', async () => {
    const calculs = (await import(/* @vite-ignore */ '../plan/calculs.ts')) as ModuleCalculsPlan;
    const ligne = (n: number, nature: unknown) => ({ id: `0192f0c1-0133-7000-8000-00000000000${String(n)}`, nom: `C${String(n)}`, points: '[{"x":0,"y":0},{"x":10,"y":0}]', largeur_m: 3, nature, supprime_le: null });
    const plan = calculs.construirePlan({ ...PETITE_FERME, ...{ chemin: [ligne(1, 'route'), ligne(2, 'piste'), ligne(3, null), ligne(4, 'autoroute'), ligne(5, 'chemin')] } }, { saison: SAISON_2026, aujourdhui: '2026-06-10' }) as unknown as Plan;
    const vues = (versScene(plan, 0).chemins ?? []).map((c) => (c as unknown as { nature?: string }).nature ?? 'chemin');
    expect(vues).toEqual(['route', 'piste', 'chemin', 'chemin', 'chemin']);
  });
});

describe('T133 : matières', () => {
  it('route : enrobé gris sombre de toute sa largeur ; chemin : gravier clair ; piste : ni l’un ni l’autre', async () => {
    const l = await voirie(TOUS);
    const enrobe = couche(l, 'enrobe');
    expect(chroma(enrobe.couleur)).toBeLessThanOrEqual(30);
    expect(moyenne(enrobe.couleur)).toBeLessThan(130);
    expect(enrobe.boites.map((b) => b.ex)).toEqual([6]);
    const gravier = couche(l, 'gravier');
    expect(moyenne(gravier.couleur)).toBeGreaterThan(170);
    expect(gravier.boites.map((b) => b.ex)).toEqual([4]);
    for (const b of [...enrobe.boites, ...gravier.boites]) expect(b.ez).toBeGreaterThanOrEqual(100);
  });
  it('route : un axe blanc en pointillés, au milieu', async () => {
    const axe = couche(await voirie([droit('route', 6)]), 'axe');
    expect(moyenne(axe.couleur)).toBeGreaterThan(200);
    expect(chroma(axe.couleur)).toBeLessThanOrEqual(45);
    expect(axe.boites.length).toBeGreaterThanOrEqual(5);
    const tries = [...axe.boites].sort((a, b) => a.z - b.z);
    for (const [i, b] of tries.entries()) {
      expect(Math.abs(b.x)).toBeLessThan(1e-6);
      expect(b.ex).toBeLessThanOrEqual(0.4);
      expect(b.ez).toBeLessThanOrEqual(10);
      expect(b.z - b.ez / 2).toBeGreaterThanOrEqual(-0.01);
      expect(b.z + b.ez / 2).toBeLessThanOrEqual(100.01);
      const avant = tries[i - 1];
      if (avant !== undefined) expect(b.z - b.ez / 2 - (avant.z + avant.ez / 2), 'un vide entre deux traits').toBeGreaterThan(1);
    }
  });
  it('route : des bas-côtés d’herbe de part et d’autre, hors de l’enrobé', async () => {
    const bords = couche(await voirie([droit('route', 6)]), 'bas_cote');
    const [r, v, b] = rvb(bords.couleur);
    expect(v).toBeGreaterThan(r);
    expect(v).toBeGreaterThan(b);
    expect(bords.boites.some((x) => x.x > 0) && bords.boites.some((x) => x.x < 0)).toBe(true);
    for (const x of bords.boites) expect(Math.abs(x.x) - x.ex / 2).toBeGreaterThanOrEqual(3 - 0.1);
  });
  it('piste : deux traces de roues étroites, l’herbe entre elles', async () => {
    const l = await voirie([droit('piste', 3)]);
    expect(l.map((c) => c.matiere)).toEqual(['trace']);
    const traces = couche(l, 'trace');
    expect(traces.boites.map((b) => Math.sign(b.x)).sort()).toEqual([-1, 1]);
    for (const b of traces.boites) {
      expect(b.ex).toBeLessThanOrEqual(0.8);
      expect(Math.abs(b.x) - b.ex / 2, 'vide au milieu').toBeGreaterThanOrEqual(0.3);
      expect(Math.abs(b.x) + b.ex / 2).toBeLessThanOrEqual(1.5 + 1e-6);
    }
  });
  it('jonctions propres : la route par-dessus le gravier, sans hauteurs égales (pas de scintillement), tout au ras du sol', async () => {
    const l = await voirie(TOUS);
    const y = (m: Matiere): number => dessus(couche(l, m));
    const ordre = [y('bas_cote'), y('gravier'), y('enrobe'), y('axe')];
    ordre.forEach((v, i) => {
      if (i > 0) expect(v - (ordre[i - 1] ?? 0), `couche ${String(i)}`).toBeGreaterThanOrEqual(0.005);
    });
    expect(y('gravier') - y('trace')).toBeGreaterThanOrEqual(0.005);
    for (const c of l) {
      expect(dessus(c)).toBeGreaterThan(0);
      expect(dessus(c)).toBeLessThanOrEqual(0.15);
    }
  });
  it('une couche par matière (cinq au plus), une couche sans chemin : aucune ; un seul appel de dessin pour toute la voirie', async () => {
    const vue = (await import(/* @vite-ignore */ './Vue3d.tsx')) as { appelsHorsPlants: (s: Scene, avecEtats?: boolean, supplement?: number) => number };
    expect(await voirie([])).toEqual([]);
    const l = await voirie([...TOUS, droit('route', 8), droit(undefined, 4)]);
    expect(l.map((c) => c.matiere).sort()).toEqual(['axe', 'bas_cote', 'enrobe', 'gravier', 'trace']);
    const vide = { socles: [], volumes: [], batiments: [], chemins: [] } as unknown as Scene;
    expect(vue.appelsHorsPlants({ ...vide, chemins: TOUS }) - vue.appelsHorsPlants(vide)).toBe(1);
  });
});

describe('T133 : véhicules à leur taille et à leurs couleurs', () => {
  it('tailles réelles, sans agrandissement', () => {
    const { tracteur, voiture } = DIMENSIONS_VEHICULES;
    expect(voiture.longueur).toBeGreaterThanOrEqual(3.6);
    expect(voiture.longueur).toBeLessThanOrEqual(5);
    expect(voiture.largeur).toBeGreaterThanOrEqual(1.6);
    expect(voiture.largeur).toBeLessThanOrEqual(2);
    expect(voiture.hauteur).toBeGreaterThanOrEqual(1.3);
    expect(voiture.hauteur).toBeLessThanOrEqual(1.9);
    expect(tracteur.longueur).toBeGreaterThanOrEqual(3);
    expect(tracteur.longueur).toBeLessThanOrEqual(4.5);
    expect(tracteur.largeur).toBeGreaterThanOrEqual(1.6);
    expect(tracteur.largeur).toBeLessThanOrEqual(2.4);
    expect(tracteur.hauteur).toBeGreaterThanOrEqual(2.2);
    expect(tracteur.hauteur).toBeLessThanOrEqual(3);
  });
  it('couleurs de vrais engins : aucun violet ni mauve', async () => {
    const chemin = './formes-vehicules.ts';
    const m = (await import(/* @vite-ignore */ chemin)) as { TEINTES_VEHICULES?: Readonly<Record<'tracteur' | 'voiture', readonly number[]>> };
    expect(m.TEINTES_VEHICULES, 'formes-vehicules.ts exporte TEINTES_VEHICULES').toBeDefined();
    for (const sorte of ['tracteur', 'voiture'] as const) {
      const teintes = m.TEINTES_VEHICULES?.[sorte] ?? [];
      expect(teintes.length).toBeGreaterThanOrEqual(3);
      for (const t of teintes) {
        const [r, v, b] = rvb(t);
        const d = chroma(t);
        if (d < 40) continue;
        const max = Math.max(r, v, b);
        const teinte = 60 * (max === r ? ((v - b) / d + 6) % 6 : max === v ? (b - r) / d + 2 : (r - v) / d + 4);
        expect(teinte > 245 && teinte < 335, `#${t.toString(16)} est violet`).toBe(false);
      }
    }
    expect(readFileSync(join(import.meta.dirname, 'Animation3d.tsx'), 'utf8')).toContain('TEINTES_VEHICULES');
  });
});
