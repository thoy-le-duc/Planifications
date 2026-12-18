/**
 * T101 — le terrain de la vue 3D, UNE géométrie (un seul appel de dessin) : prairie stylisée autour des zones, sol de sable des
 * zones, flancs de terre, terre sous chaque planche (plus sombre quand elle est occupée), traits de limite, et en « Belle »
 * l'occlusion douce au pied des bâtiments.
 */
import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { GRAVIER, HERBE, SABLE, TERRE_FLANC, TERRE_OCCUPEE, TERRE_VIDE } from './palette-3d.ts';
import { coinsRectScene } from './scene.ts';
import { geometrieTerrain, type ParametresTerrain } from './terrain-3d.ts';

const ZONE = coinsRectScene(0, 0, 40, 30, 0);
const BASE: ParametresTerrain = {
  empreintes: [ZONE],
  epaisseur: 0.2,
  limites: [],
  planches: [],
  batiments: [],
  occlusion: false,
  rayon: 60,
  centre: { x: 0, z: 0 },
};

function sommets(g: ReturnType<typeof geometrieTerrain>): { x: number; y: number; z: number; c: Color }[] {
  const p = g.getAttribute('position');
  const c = g.getAttribute('color');
  return Array.from({ length: p.count }, (_, i) => ({ x: p.getX(i), y: p.getY(i), z: p.getZ(i), c: new Color(c.getX(i), c.getY(i), c.getZ(i)) }));
}
const a = (n: number): Color => new Color(n);
const meme = (x: Color, y: Color): boolean => Math.abs(x.r - y.r) + Math.abs(x.g - y.g) + Math.abs(x.b - y.b) < 1e-4;
const avec = (g: ReturnType<typeof geometrieTerrain>, n: number): number => sommets(g).filter((s) => meme(s.c, a(n))).length;

describe('geometrieTerrain', () => {
  it('porte toujours une couleur par sommet', () => {
    const g = geometrieTerrain(BASE);
    expect(g.getAttribute('color').count).toBe(g.getAttribute('position').count);
  });

  it('le sol de la zone est de sable (dessus) ; les flancs sont de terre', () => {
    const s = sommets(geometrieTerrain(BASE));
    const dessus = s.filter((v) => v.y === 0 && Math.abs(v.x) <= 20 && Math.abs(v.z) <= 15);
    expect(dessus.length).toBeGreaterThan(0);
    for (const v of dessus) if (v.c.equals(a(TERRE_FLANC))) throw new Error('le dessus ne peut pas être de terre de flanc');
    expect(sommets(geometrieTerrain(BASE)).some((v) => meme(v.c, a(SABLE)))).toBe(true);
    expect(avec(geometrieTerrain(BASE), TERRE_FLANC)).toBeGreaterThan(0);
  });

  it('la prairie déborde largement des zones (au moins trois fois le rayon) et reste sous le sol des zones', () => {
    const s = sommets(geometrieTerrain(BASE)).filter((v) => meme(v.c, a(HERBE)) || v.y < 0);
    const herbe = sommets(geometrieTerrain(BASE)).filter((v) => v.y < 0 && v.y > -0.2);
    expect(herbe.length).toBeGreaterThan(0);
    expect(Math.max(...herbe.map((v) => Math.hypot(v.x, v.z)))).toBeGreaterThanOrEqual(180);
    expect(s.length).toBeGreaterThan(0);
  });

  it('la prairie n’est pas un aplat : elle varie d’une zone à l’autre (herbe plus claire près de la ferme)', () => {
    const herbe = sommets(geometrieTerrain(BASE)).filter((v) => v.y < 0 && v.y > -0.2);
    const distinctes = new Set(herbe.map((v) => v.c.getHexString()));
    expect(distinctes.size).toBeGreaterThan(3);
    for (const v of herbe) expect(v.c.g).toBeGreaterThan(v.c.b);
  });

  it('la prairie reste légère : moins de 800 triangles pour une ferme sans planche (prairie en trois verts)', () => {
    expect(geometrieTerrain(BASE).getAttribute('position').count / 3).toBeLessThan(800);
  });

  it('sous chaque planche, de la terre : claire si elle est vide, sombre si elle est occupée', () => {
    const vide = { coins: coinsRectScene(-5, 0, 10, 1.2, 0), occupee: false };
    const occupee = { coins: coinsRectScene(5, 0, 10, 1.2, 0), occupee: true };
    expect(avec(geometrieTerrain({ ...BASE, planches: [vide] }), TERRE_VIDE)).toBeGreaterThan(0);
    expect(avec(geometrieTerrain({ ...BASE, planches: [vide] }), TERRE_OCCUPEE)).toBe(0);
    expect(avec(geometrieTerrain({ ...BASE, planches: [occupee] }), TERRE_OCCUPEE)).toBeGreaterThan(0);
    expect(avec(geometrieTerrain({ ...BASE, planches: [occupee] }), TERRE_VIDE)).toBe(0);
  });

  it('la terre d’une planche est posée au ras du sol, juste au-dessus (pas de scintillement, pas de marche)', () => {
    const planche = { coins: coinsRectScene(0, 0, 10, 1.2, 0), occupee: true };
    const g = geometrieTerrain({ ...BASE, planches: [planche] });
    const terre = sommets(g).filter((v) => meme(v.c, a(TERRE_OCCUPEE)));
    expect(terre.length).toBe(6);
    for (const v of terre) {
      expect(v.y).toBeGreaterThan(0);
      expect(v.y).toBeLessThan(0.05);
    }
  });

  it('un liseré de terre déborde de la planche de chaque côté', () => {
    const planche = { coins: coinsRectScene(0, 0, 10, 1.2, 0), occupee: false };
    const terre = sommets(geometrieTerrain({ ...BASE, planches: [planche] })).filter((v) => meme(v.c, a(TERRE_VIDE)));
    expect(Math.max(...terre.map((v) => v.x))).toBeGreaterThan(5);
    expect(Math.max(...terre.map((v) => v.z))).toBeGreaterThan(0.6);
  });

  it('les limites de bande sont de gravier clair', () => {
    const limite = coinsRectScene(0, 0, 0.12, 20, 0);
    expect(avec(geometrieTerrain({ ...BASE, limites: [limite] }), GRAVIER)).toBe(6);
  });

  it('l’occlusion douce n’existe qu’en « Belle » : des sommets en plus au pied des bâtiments, sombres près du mur', () => {
    const serre = { coins: coinsRectScene(0, 0, 8, 20, 0) };
    const sans = geometrieTerrain({ ...BASE, batiments: [serre] });
    const avecOcc = geometrieTerrain({ ...BASE, batiments: [serre], occlusion: true });
    expect(avecOcc.getAttribute('position').count).toBeGreaterThan(sans.getAttribute('position').count);
    const ajoutes = sommets(avecOcc).slice(sommets(sans).length);
    const lum = (c: Color): number => c.r + c.g + c.b;
    const sombre = Math.min(...ajoutes.map((v) => lum(v.c)));
    const clair = Math.max(...ajoutes.map((v) => lum(v.c)));
    expect(sombre).toBeLessThan(clair * 0.7);
    // Le bord extérieur rejoint la couleur du sol : aucun liseré net.
    expect(ajoutes.some((v) => meme(v.c, a(SABLE)))).toBe(true);
    for (const v of ajoutes) {
      expect(v.y).toBeGreaterThan(0);
      expect(v.y).toBeLessThan(0.05);
    }
  });
});
