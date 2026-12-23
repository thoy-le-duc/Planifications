/**
 * Tests d'acceptation T128 — la 3D des serres en verre et panneaux, sans image : des fonctions pures. Serres fictives.
 *
 * ── Contrat ─────────────────────────────────────────────────────────────────────────────────────
 *
 *   BatimentScene.couverture?: Couverture — lue du plan (absente sans couverture : la scène est celle d'aujourd'hui).
 *   Serre en `verre` ou `verre_solaire` : `arceaux` vide (plus d'arceaux ni de bâche), et `detailAbri` ne pose plus de lisses.
 *
 *   plan3d/toiture.ts (pur) :
 *     toitureVitree(b: BatimentScene): readonly { sorte: 'verre' | 'panneaux'; coins: readonly {x,y,z}[] }[]
 *       Repère de la SCÈNE (+z = sud, +x = est). Deux pans (4 coins : 2 au faîtage, 2 à la gouttière) par chapelle de chaque partie
 *       réelle (`pansDe`), d'un tenant au-dessus d'une allée intérieure ; faîtage le long de la serre, à `hauteur` au plus.
 *       `verre` : deux pans 'verre'. `verre_solaire` : un 'panneaux' (le plus tourné vers le sud ; à égalité, celui qui regarde
 *       l'ouest) et un 'verre'. Sinon (bâche, absente, bâtiment) : rien.
 *     paroisVitrees(b): readonly { sorte: 'vitre' | 'soubassement'; coins: 4 × {x,y,z} }[] — rectangles verticaux sur le seul tour de
 *       l'emprise réelle (jamais dans l'allée ni la découpe) : soubassement de 0 à 0,3–1,2 m, vitre jusqu'à la gouttière.
 *       Les triangles des pignons ne sont pas des parois (à dessiner avec le toit). Sinon : rien.
 *     opaciteToiture({ distanceM, dedans, plancheChoisie }): number (0 à 1) — `dedans` (sous le toit) : 1 ; sinon planche choisie : 0 ;
 *       sinon 0,1 au plus à 5 m, 1 à 200 m, croissante.
 *     OPACITE_VERRE (≤ 0,35), TEINTE_SOUBASSEMENT (claire), TEINTE_PANNEAU (sombre, tirant sur le bleu), 0xRRGGBB.
 *
 *   palette-3d.ts : teinteToit(type, couverture?) — sans couverture, les teintes d'aujourd'hui.
 *   Vue3d.tsx : `appelsHorsPlants` compte les nouveaux maillages : 2 de plus au plus.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { GRILLE_GRANDE_SERRE } from '../../../../../packages/core/src/placement/test/contrat-serre-un-batiment.ts';
import { PETITE_FERME, SAISON_2026, Z } from '../plan/test/petite-ferme.ts';
import type { ModuleCalculsPlan } from '../plan/test/contrat.ts';
import type { Plan } from '../plan/calculs.ts';
import { detailAbri } from './detail-abris.ts';
import * as palette from './palette-3d.ts';
import { versScene, type BatimentScene, type Scene } from './scene.ts';
import { pansDe } from './structure-serre.ts';

interface P3 { readonly x: number; readonly y: number; readonly z: number }
interface Face { readonly sorte: string; readonly coins: readonly P3[] }
interface ModuleToiture {
  toitureVitree?: (b: BatimentScene) => readonly Face[];
  paroisVitrees?: (b: BatimentScene) => readonly Face[];
  opaciteToiture?: (o: { distanceM: number; dedans: boolean; plancheChoisie: boolean }) => number;
  OPACITE_VERRE?: number;
  TEINTE_SOUBASSEMENT?: number;
  TEINTE_PANNEAU?: number;
}

const CHEMIN = './toiture.ts';
let t: ModuleToiture = {};
let calculs: ModuleCalculsPlan;
beforeAll(async () => {
  calculs = (await import(/* @vite-ignore */ '../plan/calculs.ts')) as ModuleCalculsPlan;
  // Absent avant le ticket : chaque test le dit par une assertion.
  t = (await import(/* @vite-ignore */ CHEMIN).catch(() => ({}))) as ModuleToiture;
});
function toit(b: BatimentScene): readonly Face[] {
  expect(typeof t.toitureVitree, './toiture.ts doit exporter toitureVitree').toBe('function');
  return t.toitureVitree?.(b) ?? [];
}
function parois(b: BatimentScene): readonly Face[] {
  expect(typeof t.paroisVitrees, './toiture.ts doit exporter paroisVitrees').toBe('function');
  return t.paroisVitrees?.(b) ?? [];
}

type Ligne = Record<string, string | number | null>;
const C = '2026-01-15T08:00:00.000Z';
const serre = (couverture: string | null, o: Ligne = {}): Ligne => ({
  id: '0192f0c1-0000-7000-8000-00000000b128', ferme_id: '0192f0c1-0000-7000-8000-00000000f001', nom: 'Serre', type: 'serre_chapelle',
  longueur_m: 300.8, largeur_m: 124.8, hauteur_m: 6, centre_x_m: 0, centre_y_m: 0, orientation_deg: 0, zone_id: Z.serre,
  nb_chapelles: 13, nb_troncons: 2, largeur_allee_m: 4.8, grille_detail: null, couverture, cree_le: C, modifie_le: C, supprime_le: null, ...o,
});
const hangar = (i: number, couverture: string | null): Ligne => ({
  ...serre(couverture), id: `0192f0c1-0000-7000-8000-00000000c12${String(i)}`, nom: `H${String(i)}`, type: 'hangar', longueur_m: 20, largeur_m: 10, centre_x_m: 200 + 20 * i, zone_id: null, nb_chapelles: null, nb_troncons: null, largeur_allee_m: null,
});
const sceneDe = (...batiment: Ligne[]): Scene =>
  versScene(calculs.construirePlan({ ...PETITE_FERME, ...{ batiment } }, { saison: SAISON_2026, aujourdhui: '2026-06-10' }) as unknown as Plan, 0);
const premier = (s: Scene): BatimentScene => {
  const b = s.batiments[0];
  if (b === undefined) throw new Error('serre absente de la scène');
  return b;
};
const bati = (couverture: string | null, o: Ligne = {}): BatimentScene => premier(sceneDe(serre(couverture, o)));
const enL = { grille_detail: JSON.stringify(GRILLE_GRANDE_SERRE) };

/** Scène → repère de la serre (x = largeur, z = longueur). */
function local(b: BatimentScene, p: P3): { x: number; z: number } {
  const [dx, dz, c, s] = [p.x - b.x, p.z - b.z, Math.cos(b.angle), Math.sin(b.angle)];
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}
const arrondi = (v: number): number => Math.round(v * 100) / 100 + 0;
const bornes = (v: readonly number[]): [number, number] => [arrondi(Math.min(...v)), arrondi(Math.max(...v))];
/** Emprise au sol d'un pan, repère de la serre. */
function emprise(b: BatimentScene, f: Face): { x: [number, number]; z: [number, number] } {
  const l = f.coins.map((p) => local(b, p));
  return { x: bornes(l.map((p) => p.x)), z: bornes(l.map((p) => p.z)) };
}
/** Vers où le pan descend, à l'horizontale (scène) : du faîtage à la gouttière. */
function regarde(f: Face): { x: number; z: number } {
  const tri = [...f.coins].sort((a, b) => b.y - a.y);
  const [h1, h2, b1, b2] = tri as [P3, P3, P3, P3];
  const x = (b1.x + b2.x - h1.x - h2.x) / 2;
  const z = (b1.z + b2.z - h1.z - h2.z) / 2;
  const n = Math.hypot(x, z);
  return { x: x / n, z: z / n };
}
/** Les deux pans de chaque morceau de chapelle, retrouvés par leur emprise. */
function paires(b: BatimentScene): [Face, Face][] {
  const faces = toit(b);
  const morceaux = pansDe(b);
  expect(faces).toHaveLength(2 * morceaux.length);
  return morceaux.map((m) => {
    const dessus = faces.filter((f) => {
      const e = emprise(b, f);
      return e.x[0] >= arrondi(m.x - m.largeur / 2) - 0.02 && e.x[1] <= arrondi(m.x + m.largeur / 2) + 0.02 && Math.abs((e.z[0] + e.z[1]) / 2 - m.z) < 0.02;
    });
    expect(dessus, `chapelle ${String(m.nef)} à z ${String(m.z)}`).toHaveLength(2);
    const [a, z] = dessus as [Face, Face];
    const [ea, eb] = [emprise(b, a), emprise(b, z)];
    // À eux deux, toute la largeur et toute la longueur du morceau, sans dépasser.
    expect(bornes([...ea.x, ...eb.x])).toEqual(bornes([m.x - m.largeur / 2, m.x + m.largeur / 2]));
    for (const e of [ea, eb]) expect(e.z).toEqual(bornes([m.z - m.profondeur / 2, m.z + m.profondeur / 2]));
    return [a, z];
  });
}

describe('T128 : la scène', () => {
  it('porte la couverture ; absente, la scène est celle d’aujourd’hui', () => {
    expect((bati('verre_solaire') as unknown as { couverture?: string }).couverture).toBe('verre_solaire');
    expect('couverture' in bati(null)).toBe(false);
  });
  it('en verre : ni arceaux ni lisses, les portes restent ; en bâche ou sans rien : comme avant', () => {
    const avant = bati(null);
    for (const c of ['verre', 'verre_solaire']) {
      const b = bati(c);
      expect(b.arceaux, c).toHaveLength(0);
      const d = detailAbri(b);
      expect(d.pieces.filter((p) => p.sorte === 'lisse')).toEqual([]);
      expect(d.portes).toBe(detailAbri(avant).portes);
    }
    expect(bati('bache').arceaux).toEqual(avant.arceaux);
    expect(avant.arceaux.length).toBeGreaterThan(0);
  });
});

describe('T128 : la toiture', () => {
  it('13 chapelles de 9,60 m : 26 pans, deux par chapelle, d’un tenant au-dessus de l’allée', () => {
    const b = bati('verre_solaire');
    expect(toit(b)).toHaveLength(26);
    paires(b);
    for (const f of toit(b)) {
      expect(f.coins).toHaveLength(4);
      expect(emprise(b, f).z).toEqual([-150.4, 150.4]);
      const y = f.coins.map((p) => p.y).sort((u, v) => u - v);
      expect(y[0]).toBeCloseTo(y[1] ?? 0, 6);
      expect(y[2]).toBeCloseTo(y[3] ?? 0, 6);
      expect(y[3]).toBeLessThanOrEqual(6.001);
      // De « petits » pans : une dent de scie, pas une voûte.
      expect((y[3] ?? 0) - (y[0] ?? 0)).toBeGreaterThanOrEqual(0.5);
      expect((y[3] ?? 0) - (y[0] ?? 0)).toBeLessThanOrEqual(3);
    }
  });

  it('serre en L : les vraies parties (chapelle 10 en deux morceaux, rien dans la découpe)', () => {
    const b = bati('verre_solaire', enL);
    expect(toit(b)).toHaveLength(28);
    const morceaux = paires(b);
    expect(morceaux.filter(([a]) => emprise(b, a).z[0] === -150.4 && emprise(b, a).z[1] === 150.4)).toHaveLength(9);
  });

  it.each([0, 30, 90, 137, 180, 270, 315])('cap %i° : le pan de panneaux est le plus tourné vers le sud', (cap) => {
    const b = bati('verre_solaire', { orientation_deg: cap, centre_x_m: 40, centre_y_m: -25 });
    for (const [a, c] of paires(b)) {
      const p = a.sorte === 'panneaux' ? a : c;
      const v = a.sorte === 'panneaux' ? c : a;
      expect([p.sorte, v.sorte]).toEqual(['panneaux', 'verre']);
      const [rp, rv] = [regarde(p), regarde(v)];
      if (Math.abs(rp.z - rv.z) < 1e-6) expect(rp.x, 'à égalité : vers l’ouest').toBeLessThan(0);
      else expect(rp.z).toBeGreaterThan(rv.z);
    }
  });

  it('en verre sans panneaux : 26 pans de verre ; une serre sans grille : deux pans', () => {
    expect(toit(bati('verre')).map((f) => f.sorte)).toEqual(Array.from({ length: 26 }, () => 'verre'));
    const tunnel = bati('verre_solaire', { type: 'serre_tunnel', longueur_m: 40, largeur_m: 8, hauteur_m: 3.5, nb_chapelles: null, nb_troncons: null, largeur_allee_m: null });
    expect(toit(tunnel).map((f) => f.sorte).sort()).toEqual(['panneaux', 'verre']);
  });

  it('bâche, sans couverture, hangar solaire : ni toit vitré ni parois', () => {
    for (const b of [bati(null), bati('bache'), premier(sceneDe(hangar(0, 'solaire')))]) {
      expect(toit(b)).toEqual([]);
      expect(parois(b)).toEqual([]);
    }
  });
});

describe('T128 : les parois', () => {
  const dedans = (b: BatimentScene, x: number, z: number): boolean => pansDe(b).some((m) => Math.abs(x - m.x) < m.largeur / 2 && Math.abs(z - m.z) < m.profondeur / 2);

  it.each<[string, Ligne, number]>([['serre pleine', {}, 2 * (124.8 + 300.8)], ['serre en L', enL, 870.4]])('%s : vitre et soubassement sur le seul tour', (_nom, o, tour) => {
    const b = bati('verre_solaire', { ...o, orientation_deg: 0 });
    const gouttiere = Math.min(...toit(b).flatMap((f) => f.coins.map((p) => p.y)));
    for (const sorte of ['soubassement', 'vitre']) {
      let total = 0;
      for (const f of parois(b).filter((p) => p.sorte === sorte)) {
        expect(f.coins).toHaveLength(4);
        const l = f.coins.map((p) => local(b, p));
        const [x0, x1] = bornes(l.map((p) => p.x));
        const [z0, z1] = bornes(l.map((p) => p.z));
        expect(Math.min(x1 - x0, z1 - z0), 'vertical').toBeLessThan(0.3);
        const selonZ = z1 - z0 > x1 - x0;
        total += selonZ ? z1 - z0 : x1 - x0;
        const [mx, mz] = [(x0 + x1) / 2, (z0 + z1) / 2];
        const cotes = selonZ ? [dedans(b, mx - 0.4, mz), dedans(b, mx + 0.4, mz)] : [dedans(b, mx, mz - 0.4), dedans(b, mx, mz + 0.4)];
        expect(cotes.filter(Boolean), `paroi ${sorte} en (${String(mx)} ; ${String(mz)})`).toHaveLength(1);
        const [bas, haut] = bornes(f.coins.map((p) => p.y));
        if (sorte === 'soubassement') {
          expect(bas).toBe(0);
          expect(haut).toBeGreaterThanOrEqual(0.3);
          expect(haut).toBeLessThanOrEqual(1.2);
        } else {
          expect(bas).toBeLessThanOrEqual(1.2);
          expect(haut).toBeCloseTo(gouttiere, 1);
        }
      }
      expect(total, sorte).toBeCloseTo(tour, 1);
    }
  });

  it('on voit à travers : verre transparent, soubassement clair, panneaux sombres et bleutés', () => {
    expect(t.OPACITE_VERRE, './toiture.ts doit exporter OPACITE_VERRE').toBeDefined();
    expect(t.OPACITE_VERRE).toBeGreaterThan(0);
    expect(t.OPACITE_VERRE).toBeLessThanOrEqual(0.35);
    const rvb = (v: number | undefined): [number, number, number] => [((v ?? -1) >> 16) & 255, ((v ?? -1) >> 8) & 255, (v ?? -1) & 255];
    expect(t.TEINTE_SOUBASSEMENT).toBeDefined();
    expect(Math.min(...rvb(t.TEINTE_SOUBASSEMENT))).toBeGreaterThanOrEqual(0xa0);
    const [r, v, bl] = rvb(t.TEINTE_PANNEAU);
    expect(t.TEINTE_PANNEAU).toBeDefined();
    expect(bl).toBeGreaterThan(r);
    expect((r + v + bl) / 3).toBeLessThan(0x80);
  });
});

describe('T128 : lisible d’en haut', () => {
  const o = (distanceM: number, dedans = false, plancheChoisie = false): number => {
    expect(typeof t.opaciteToiture, './toiture.ts doit exporter opaciteToiture').toBe('function');
    return t.opaciteToiture?.({ distanceM, dedans, plancheChoisie }) ?? NaN;
  };
  it('pleine de loin, effacée de près, sans retour en arrière', () => {
    expect(o(200)).toBe(1);
    expect(o(5)).toBeLessThanOrEqual(0.1);
    let avant = 0;
    for (let d = 0; d <= 300; d += 5) {
      const v = o(d);
      expect(v).toBeGreaterThanOrEqual(avant);
      expect(v).toBeLessThanOrEqual(1);
      avant = v;
    }
  });
  it('planche choisie : effacée même de loin ; à hauteur d’homme sous le toit : les panneaux restent au-dessus', () => {
    expect(o(200, false, true)).toBe(0);
    expect(o(3, true, false)).toBe(1);
    expect(o(3, true, true)).toBe(1);
  });
});

describe('T128 : les autres bâtiments', () => {
  const teinte: (type: string, couverture?: string) => number = palette.teinteToit;
  const rvb = (v: number): [number, number, number] => [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  it('sans couverture, les toits d’aujourd’hui ; tuile, tôle rouge, tôle grise et solaire se distinguent', () => {
    expect([teinte('hangar'), teinte('magasin')]).toEqual([0xb85c3f, 0x9c3f2e]);
    const [tuile, rouge, grise, solaire] = ['tuile', 'tole_rouge', 'tole_grise', 'solaire'].map((c) => teinte('hangar', c)) as [number, number, number, number];
    expect(new Set([tuile, rouge, grise, solaire]).size).toBe(4);
    const [r, v, b] = rvb(rouge);
    expect(r).toBeGreaterThan(Math.max(v, b) * 1.5);
    expect(Math.max(...rvb(grise)) - Math.min(...rvb(grise))).toBeLessThanOrEqual(24);
    const [sr, sv, sb] = rvb(solaire);
    expect(sb).toBeGreaterThan(sr);
    expect((sr + sv + sb) / 3).toBeLessThan(0x80);
  });
});

describe('T128 : appels de dessin', () => {
  it.each<[string, Ligne]>([['serre pleine', {}], ['serre en L', enL]])('%s et toutes les couvertures : 2 appels de plus au plus', async (_nom, o) => {
    const vue = (await import(/* @vite-ignore */ './Vue3d.tsx')) as { appelsHorsPlants: (s: Scene) => number };
    const tous = (c: readonly (string | null)[]): Scene =>
      sceneDe(
        serre(c[0] ?? null, o),
        serre(c[1] ?? null, { id: '0192f0c1-0000-7000-8000-00000000b129', zone_id: null, centre_x_m: 400 }),
        serre(c[2] ?? null, { id: '0192f0c1-0000-7000-8000-00000000b12a', zone_id: null, centre_x_m: 600 }),
        ...[0, 1, 2, 3].map((i) => hangar(i, c[3 + i] ?? null)),
      );
    const avec = tous(['verre_solaire', 'verre', 'bache', 'tuile', 'tole_rouge', 'tole_grise', 'solaire']);
    // La scène trie par nom : la serre en verre et panneaux se reconnaît à sa couverture, pas à sa place.
    const vitree = avec.batiments.find((b) => (b as { couverture?: unknown }).couverture === 'verre_solaire');
    if (vitree === undefined) throw new Error('serre en verre absente de la scène');
    expect(toit(vitree).length).toBeGreaterThan(0);
    expect(vue.appelsHorsPlants(avec) - vue.appelsHorsPlants(tous([]))).toBeLessThanOrEqual(2);
  });
});
