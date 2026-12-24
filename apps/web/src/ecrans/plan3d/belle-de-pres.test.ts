/**
 * Tests d'acceptation T130 — la 3D « belle de près » : ce qui se vérifie sans navigateur ni WebGL (tailles, sections, lissage, couleurs,
 * saisons). Le reste se juge sur les captures docs/suivi/T130-*.png.
 */
import { Color, Mesh, PerspectiveCamera, SRGBColorSpace, type BufferGeometry, type InstancedBufferGeometry } from 'three';
import type { DateCalendaire } from '@planif/core';
import { profilParDefaut, type DatesCroissance } from '@planif/core/croissance';
import { describe, expect, it } from 'vitest';
import { genererEclairages } from './eclairages.ts';
import { geometrieArbre } from './formes-arbres.ts';
import { TEINTES_VEHICULES } from './formes-vehicules.ts';
import { geometrieArceau, rayonArceau } from './formes.ts';
import { geometrieSilhouette, PARTIE } from './geometries-silhouettes.ts';
import { HERBE, SABLE } from './palette-3d.ts';
import { plantsDePlanche } from './plants.ts';
import { ENVELOPPE_PLANTS, RenduCultures } from './rendu-cultures.ts';
import { appliquerFiltres, FILTRES_TOUT, type CheminScene, type Scene, type VolumeScene } from './scene.ts';
import { piecesDeStructure } from './structure-serre.ts';
import { geometrieTerrain, repeindreHerbe, saisonDe, type Saison } from './terrain-3d.ts';
import { bordsDeChemin, couchesVoirie } from './voirie.ts';
import { geometrieVoirie } from './Voirie3d.tsx';

type V = readonly [number, number, number];
const droit = (nature: 'route' | 'chemin', largeur: number): CheminScene => ({ id: nature, nom: null, largeur, epaisseur: 0.02, segments: [{ cx: 0, cz: 50, longueur: 100, angle: 0 }], nature });
const sommet = (g: BufferGeometry, nom: string, i: number): V => {
  const a = g.getAttribute(nom);
  return [a.getX(i), a.getY(i), a.getZ(i)];
};
const aire = (a: V, b: V, c: V): number => {
  const [u, v] = [b.map((x, k) => x - (a[k] ?? 0)), c.map((x, k) => x - (a[k] ?? 0))];
  const [ux = 0, uy = 0, uz = 0] = u;
  const [vx = 0, vy = 0, vz = 0] = v;
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
};

/** Les fruits d'un plant : les triangles « fruit » qui se touchent. */
function fruits(g: BufferGeometry): { triangles: number; taille: V }[] {
  const partie = g.getAttribute('partie');
  const parent = new Map<string, string>();
  const racine = (k: string): string => {
    const p = parent.get(k) ?? k;
    if (p === k) return k;
    const r = racine(p);
    parent.set(k, r);
    return r;
  };
  const triangles: V[][] = [];
  for (let i = 0; i < partie.count; i += 3) {
    if (partie.getX(i) !== PARTIE.fruit) continue;
    const t = [0, 1, 2].map((k) => sommet(g, 'position', i + k).map((x, j) => x + (sommet(g, 'ancre', i + k)[j] ?? 0)) as unknown as V);
    triangles.push(t);
    const [a, b, c] = t.map((p) => p.map((x) => x.toFixed(4)).join());
    for (const autre of [b, c]) parent.set(racine(autre ?? ''), racine(a ?? ''));
  }
  const groupes = new Map<string, V[][]>();
  for (const t of triangles) {
    const k = racine((t[0] ?? [0, 0, 0]).map((x) => x.toFixed(4)).join());
    groupes.set(k, [...(groupes.get(k) ?? []), t]);
  }
  return [...groupes.values()].map((ts) => ({
    triangles: ts.length,
    taille: [0, 1, 2].map((j) => Math.max(...ts.flat().map((p) => p[j] ?? 0)) - Math.min(...ts.flat().map((p) => p[j] ?? 0))) as unknown as V,
  }));
}

describe('T130 (1) : tomates', () => {
  const g = geometrieSilhouette('tomate', 'belle');

  it('des fruits de 6 à 8 cm, quelle que soit la taille tirée pour le plant (0,85 à 1,15)', () => {
    const f = fruits(g);
    expect(f.length).toBeGreaterThanOrEqual(8);
    for (const { taille } of f) {
      for (const cote of taille) {
        expect(cote * 0.85).toBeGreaterThanOrEqual(0.052);
        expect(cote * 1.15).toBeLessThanOrEqual(0.083);
      }
      expect(Math.max(taille[0], taille[2])).toBeGreaterThanOrEqual(0.065);
    }
  });

  it('ronds à 1 m : au moins 32 triangles par fruit', () => {
    for (const { triangles } of fruits(g)) expect(triangles).toBeGreaterThanOrEqual(32);
  });

  it('aucun grand triangle plat : 40 cm² au plus pour un triangle de feuille (mesuré en mètres ; la tige est à part)', () => {
    const partie = g.getAttribute('partie');
    let pire = 0;
    for (let i = 0; i < partie.count; i += 3) if (partie.getX(i) === PARTIE.feuille && partie.getW(i) === 1) pire = Math.max(pire, aire(sommet(g, 'position', i), sommet(g, 'position', i + 1), sommet(g, 'position', i + 2)));
    expect(pire).toBeLessThanOrEqual(0.004);
  });

  it('à pied, en « Champ » aussi, les plants proches ont leur détail ; d’en haut, la silhouette légère', () => {
    const d = (s: string): DateCalendaire => s as DateCalendaire;
    const dates: DatesCroissance = { miseEnPlace: { prevue: d('2027-05-01'), reelle: null }, debutRecolte: { prevue: d('2027-07-01'), reelle: null }, finRecolte: { prevue: d('2027-09-15'), reelle: null }, arrachage: { prevue: d('2027-10-15'), reelle: null } };
    const volumes: VolumeScene[] = [{ id: 'p', code: '', zoneId: 'z', x: 0, z: 0, longueur: 30, largeur: 1, hauteur: 0.3, angle: 0, placee: true, couleur: '#2E7D32', cleFamille: null, culture: 'x', occupationId: 'o' }];
    const plants = volumes.map((v) => plantsDePlanche({ volume: v, culture: { espece: 'Tomate', profil: profilParDefaut('Tomate').profil, croissance: { sorte: 'annuelle', dates }, ecartementM: 0.5 }, jour: d('2027-08-02'), horsSol: false }));
    const scene: Scene = { semaine: 0, libelleSemaine: 'S01', socles: [], volumes, batiments: [] };
    const r = new RenduCultures();
    r.fixerQualite('champ');
    r.peupler(scene, appliquerFiltres(scene, FILTRES_TOUT), plants);
    const vus = (x: number, y: number, z: number): number[] => {
      const c = new PerspectiveCamera(60, 393 / 700, 0.1, 500);
      c.position.set(x, y, z);
      c.lookAt(0, 0.5, 0);
      c.updateMatrixWorld();
      r.suivre(c, 700, 393);
      return r.groupe.children.flatMap((o) => (o instanceof Mesh && o.visible && !('isInstancedMesh' in o) && (o.geometry as InstancedBufferGeometry).instanceCount > 0 && 'partie' in (o.geometry as InstancedBufferGeometry).attributes ? [(o.geometry as InstancedBufferGeometry).getAttribute('position').count] : []));
    };
    const detaillee = geometrieSilhouette('tomate', 'belle').getAttribute('position').count;
    const legere = geometrieSilhouette('tomate', 'champ').getAttribute('position').count;
    const enHaut = vus(6, 12, 8);
    expect(enHaut).toContain(legere);
    expect(enHaut).not.toContain(detaillee);
    expect(vus(1.2, 1.65, 3)).toContain(detaillee);
    r.liberer();
  });
});

describe('T130 (2) : arceaux et tubes à leur vraie section', () => {
  const NEFS = [5, 6, 8, 9.6];

  it('un arceau fait environ 6 cm d’épaisseur, de 4 à 9 cm selon la largeur de la chapelle', () => {
    const r = rayonArceau(NEFS);
    const g = geometrieArceau(8, r);
    g.computeBoundingBox();
    const rayon = (g.boundingBox?.max.x ?? 0) - 0.5;
    for (const nef of NEFS) {
      expect(2 * rayon * nef).toBeGreaterThanOrEqual(0.04);
      expect(2 * rayon * nef).toBeLessThanOrEqual(0.09);
    }
    expect(rayonArceau([])).toBeGreaterThan(0);
  });

  it('dans la serre où l’on est, poteaux et gouttières sont fins ; les autres gardent leur trait lisible de loin', () => {
    const serre = { id: 's', x: 0, z: 0, angle: 0, hauteur: 4, largeur: 19.2, profondeur: 40, nefs: 2, lignesPoteaux: [0], rangeesPoteaux: [-20, 0, 20], gouttieres: [-9.6, 0, 9.6] };
    const pres = piecesDeStructure([serre], 's');
    expect(pres.length).toBe(piecesDeStructure([serre]).length);
    for (const p of pres) expect(Math.min(p.ex, p.ez)).toBeLessThanOrEqual(0.12);
    expect(piecesDeStructure([serre], 'autre')).toEqual(piecesDeStructure([serre]));
  });
});

describe('T130 (3) : haies et arbres sans facettes', () => {
  it.each(['feuillu', 'conifere', 'fruitier', 'noyer', 'arbuste'])('%s : le feuillage est lissé (moins d’une face plate sur dix hors du tronc)', (sorte) => {
    for (const legere of [false, true]) {
      const g = geometrieArbre(sorte, legere);
      const [n, c] = [g.getAttribute('normal'), g.getAttribute('color')];
      let plates = 0;
      let total = 0;
      for (let i = 0; i < n.count; i += 3) {
        if (c.getY(i) <= c.getX(i)) continue; // le tronc et les fruits
        total += 1;
        const memes = [1, 2].every((k) => sommet(g, 'normal', i).every((x, j) => Math.abs(x - (sommet(g, 'normal', i + k)[j] ?? 0)) < 1e-3));
        if (memes) plates += 1;
      }
      expect(total).toBeGreaterThanOrEqual(40);
      expect(plates / total).toBeLessThan(0.1);
    }
  });

  it('silhouette irrégulière : d’un côté à l’autre, la couronne varie d’au moins 12 %', () => {
    for (const sorte of ['feuillu', 'arbuste', 'noyer']) {
      const g = geometrieArbre(sorte);
      const p = g.getAttribute('position');
      const portees = Array.from({ length: 16 }, (_, k) => {
        const a = (k * Math.PI) / 8;
        let m = 0;
        for (let i = 0; i < p.count; i += 1) m = Math.max(m, p.getX(i) * Math.cos(a) + p.getZ(i) * Math.sin(a));
        return m;
      });
      expect((Math.max(...portees) - Math.min(...portees)) / Math.max(...portees)).toBeGreaterThanOrEqual(0.12);
    }
  });
});

describe('T130 (4) : des couleurs de vrais engins', () => {
  it('aucune carrosserie violette ou rose', () => {
    for (const teinte of Object.values(TEINTES_VEHICULES).flat()) {
      const hsl = new Color(teinte).getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace);
      if (hsl.s > 0.25) expect(hsl.h < 0.68 || hsl.h > 0.96).toBe(true);
    }
  });
});

describe('T130 (5) : une herbe moins vive, nuancée, selon la saison', () => {
  const terrain = () => geometrieTerrain({ empreintes: [[{ x: -10, z: -10 }, { x: 10, z: -10 }, { x: 10, z: 10 }, { x: -10, z: 10 }]], epaisseur: 0.2, limites: [], planches: [], batiments: [], occlusion: false, rayon: 40, centre: { x: 0, z: 0 } });
  const couleurs = (g: BufferGeometry, saison: Saison): number[] => {
    repeindreHerbe(g, saison);
    return Array.from(g.getAttribute('color').array);
  };
  /** La moyenne de l'herbe (les sommets de la prairie, sous le sol des zones). */
  const herbe = (g: BufferGeometry, saison: Saison): Color => {
    repeindreHerbe(g, saison);
    const [p, c] = [g.getAttribute('position'), g.getAttribute('color')];
    const s = new Color(0, 0, 0);
    let n = 0;
    for (let i = 0; i < p.count; i += 1) {
      if (Math.abs(p.getY(i) + 0.03) > 1e-6) continue;
      s.r += c.getX(i);
      s.g += c.getY(i);
      s.b += c.getZ(i);
      n += 1;
    }
    return s.multiplyScalar(1 / n);
  };

  it('la saison vient du lundi de la semaine', () => {
    expect([saisonDe('2027-01-11'), saisonDe('2027-04-12'), saisonDe('2027-07-12'), saisonDe('2027-10-11'), saisonDe(undefined)]).toEqual(['hiver', 'printemps', 'ete', 'automne', 'printemps']);
  });

  it('moins vive qu’avant, plus sèche en été qu’au printemps', () => {
    const hsl = new Color(HERBE).getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace);
    expect(hsl.s).toBeLessThanOrEqual(0.4);
    const g = terrain();
    const [printemps, ete] = [herbe(g, 'printemps'), herbe(g, 'ete')];
    expect(ete.r / ete.g).toBeGreaterThan((printemps.r / printemps.g) * 1.1);
  });

  it('changer de saison ne repeint que l’herbe et revenir redonne les mêmes couleurs', () => {
    const g = terrain();
    const avant = couleurs(g, 'printemps');
    const ete = couleurs(g, 'ete');
    expect(ete).not.toEqual(avant);
    const sable = new Color(SABLE);
    for (let i = 0; i < avant.length; i += 3) if (Math.abs((avant[i] ?? 0) - sable.r) < 1e-6) expect(ete[i]).toBe(avant[i]);
    expect(couleurs(g, 'printemps')).toEqual(avant);
  });

  it('un chemin a ses bords de terre et d’herbe rase : plus larges que lui, dessous', () => {
    const couches = couchesVoirie([droit('chemin', 4)]);
    const [bord] = bordsDeChemin(couches);
    const gravier = couches[0]?.boites[0];
    expect(bord?.boites[0]?.ex).toBeGreaterThan(gravier?.ex ?? Infinity);
    expect((bord?.boites[0]?.y ?? 0) + (bord?.boites[0]?.ey ?? 0) / 2).toBeLessThan((gravier?.y ?? 0) + (gravier?.ey ?? 0) / 2);
    expect(bordsDeChemin([])).toEqual([]);
  });
});

describe('T130 (7) : relevés de la vraie ferme', () => {
  it('plus de traits noirs au bord de la route : les tranches sont éclairées comme le dessus', () => {
    const g = geometrieVoirie(couchesVoirie([droit('route', 6)]));
    const n = g.getAttribute('normal');
    for (let i = 0; i < n.count; i += 1) expect(n.getY(i)).toBe(1);
  });

  it('route et chemins de campagne, sans bâtiment : aucun lampadaire', () => {
    expect(genererEclairages({ volumes: [], batiments: [], chemins: [droit('route', 6), droit('chemin', 4)] }).lampadaires).toEqual([]);
  });
});

describe('T130 (relecture) : « Champ » à pied ne paie le détail que s’il y en a', () => {
  it('sans plant à moins de 3,5 m, toute l’enveloppe reste aux plants légers', () => {
    const d = (s: string): DateCalendaire => s as DateCalendaire;
    const dates: DatesCroissance = { miseEnPlace: { prevue: d('2027-05-01'), reelle: null }, debutRecolte: { prevue: d('2027-07-01'), reelle: null }, finRecolte: { prevue: d('2027-09-15'), reelle: null }, arrachage: { prevue: d('2027-10-15'), reelle: null } };
    const volumes: VolumeScene[] = Array.from({ length: 40 }, (_, i) => ({ id: `p${String(i)}`, code: '', zoneId: 'z', x: 1.6 * i, z: 0, longueur: 50, largeur: 1, hauteur: 0.3, angle: Math.PI / 2, placee: true, couleur: '#2E7D32', cleFamille: null, culture: 'x', occupationId: `o${String(i)}` }));
    const plants = volumes.map((v) => plantsDePlanche({ volume: v, culture: { espece: 'Tomate', profil: profilParDefaut('Tomate').profil, croissance: { sorte: 'annuelle', dates }, ecartementM: 0.3 }, jour: d('2027-08-02'), horsSol: false }));
    const scene: Scene = { semaine: 0, libelleSemaine: 'S01', socles: [], volumes, batiments: [] };
    const r = new RenduCultures();
    r.fixerQualite('champ');
    r.peupler(scene, appliquerFiltres(scene, FILTRES_TOUT), plants);
    const c = new PerspectiveCamera(60, 393 / 700, 0.1, 500);
    c.position.set(-6, 1.65, 0);
    c.lookAt(20, 1, 0);
    c.updateMatrixWorld();
    r.suivre(c, 700, 393);
    const lots = r.groupe.children.flatMap((o) => (o instanceof Mesh && o.visible && !('isInstancedMesh' in o) && 'partie' in (o.geometry as InstancedBufferGeometry).attributes ? [o.geometry as InstancedBufferGeometry] : []));
    const triangles = lots.reduce((n, g) => n + (g.getAttribute('position').count / 3) * g.instanceCount, 0);
    expect(triangles).toBeGreaterThan(0.7 * ENVELOPPE_PLANTS.champ.etroit);
    expect(triangles).toBeLessThanOrEqual(ENVELOPPE_PLANTS.champ.etroit);
    r.liberer();
  });
});
