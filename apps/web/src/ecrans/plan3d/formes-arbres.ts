/**
 * T111 : les formes du décor, aplats par sommet, aucune texture. T130 : le feuillage est lissé et cabossé, sans facettes.
 *
 * `geometrieArbre(sorte)` est unique par sorte : pied en y = 0, sommet en y = 1, dans un rayon de 1 ; l'arbre la met à l'échelle (rayon,
 * hauteur, rayon). `legere` : la même silhouette en moins de triangles, pour « Champ ». `fusionnerArbres` et `fusionnerSurfaces` en font
 * UNE géométrie chacune : deux appels de dessin au plus, quel que soit le nombre d'arbres et de sortes (cinq maillages instanciés, un
 * par sorte, en feraient cinq). Pur (three pour la géométrie seulement) : se teste sous Node.
 */
import { BufferAttribute, BufferGeometry, Color, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three';
import { BERGE, COUR, COURONNES, EAU, EAU_CLAIRE, FRUIT, TRONC } from './palette-3d.ts';
import type { ArbreScene, PointScene, SurfaceScene } from './scene.ts';

type V3 = readonly [number, number, number];
/** Un anneau d'un solide de révolution : rayon, hauteur. */
type Anneau = readonly [rayon: number, y: number];

/** Bruit déterministe 0..1 : la ferme est la même à chaque ouverture. */
function bruit(i: number, j = 0): number {
  const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

const unite = (x: number, y: number, z: number): V3 => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};

/** Les douze sommets et les vingt faces d'un icosaèdre. */
const PHI = (1 + Math.sqrt(5)) / 2;
const ICO: readonly V3[] = ([[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0], [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI], [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]] as const).map(([x, y, z]) => unite(x, y, z));
const ICO_FACES = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];

/** Un sommet : sa place, sa normale (lissée), sa couleur. */
type Sommet = readonly [V3, V3, Color];

class Forme {
  readonly positions: number[] = [];
  readonly normales: number[] = [];
  readonly couleurs: number[] = [];

  lisse(...sommets: readonly Sommet[]): void {
    for (const [p, n, c] of sommets) {
      this.positions.push(...p);
      this.normales.push(...n);
      this.couleurs.push(c.r, c.g, c.b);
    }
  }

  /** Un triangle plat (tronc, fruits, sols) : une normale pour la face. */
  triangle(a: V3, b: V3, c: V3, t: readonly [Color, Color, Color]): void {
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = unite(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    this.lisse([a, n, t[0]], [b, n, t[1]], [c, n, t[2]]);
  }

  /**
   * Le cœur d'une masse de feuillage : un icosaèdre cabossé, aux normales tournées depuis son centre (aucune facette).
   */
  coeur(centre: V3, rayons: V3, teinte: number, graine: number): void {
    const sommets = ICO.map((d, i): Sommet => {
      const k = 0.84 + 0.2 * bruit(i, graine);
      const p: V3 = [centre[0] + d[0] * rayons[0] * k, centre[1] + d[1] * rayons[1] * k, centre[2] + d[2] * rayons[2] * k];
      return [p, d, new Color(teinte).multiplyScalar(0.8 + 0.26 * d[1])];
    });
    this.lisse(...ICO_FACES.flatMap((v) => sommets.slice(v, v + 1)));
  }

  /**
   * `n` feuilles (des bouquets, vus de près) semées sur la masse, chacune un triangle en pointe, penché à sa façon : le contour est
   * dentelé et la lumière, tournée depuis le centre, n'y dessine aucune facette.
   */
  feuilles(centre: V3, rayons: V3, teinte: number, graine: number, n: number): void {
    for (let i = 0; i < n; i += 1) {
      // Une spirale : les feuilles se répartissent sur toute la sphère, sans paquets ni trous.
      const y = 1 - (2 * (i + 0.5)) / n;
      const a = i * 2.39996 + graine;
      const d = unite(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y));
      const u0 = unite(-d[2], 0, d[0]);
      const v0 = unite(d[1] * u0[2] - d[2] * u0[1], d[2] * u0[0] - d[0] * u0[2], d[0] * u0[1] - d[1] * u0[0]);
      const tour = bruit(i, graine + 5) * Math.PI * 2;
      const u = unite(...([0, 1, 2].map((k) => (u0[k] ?? 0) * Math.cos(tour) + (v0[k] ?? 0) * Math.sin(tour)) as [number, number, number]));
      const v = unite(d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]);
      const loin = 0.9 + 0.08 * bruit(graine, i);
      const teint = 0.82 + 0.26 * d[1] + 0.32 * bruit(i, graine + 2);
      const point = (du: number, dv: number, haut: number): Sommet => {
        const p = [0, 1, 2].map((k) => (centre[k] ?? 0) + (d[k] ?? 0) * (rayons[k] ?? 0) * (loin + haut) + ((u[k] ?? 0) * du + (v[k] ?? 0) * dv) * Math.min(rayons[0], rayons[1] * 1.6)) as [number, number, number];
        const normale = unite(d[0] + (u[0] * du + v[0] * dv), d[1] + (u[1] * du + v[1] * dv) + 0.25, d[2] + (u[2] * du + v[2] * dv));
        return [p, normale, new Color(teinte).multiplyScalar(teint + haut)];
      };
      this.lisse(point(-0.24, -0.14, 0), point(0.24, -0.14, 0), point(0, 0.22, 0.02));
    }
  }

  /** Un étage de conifère : un cône à la jupe dentelée, et son dessous plus sombre. */
  etage(y0: number, rayon: number, y1: number, cotes: number, teinte: number): void {
    const jupe = (i: number, dessous = false): Sommet => {
      const k = i % cotes;
      const a = (k / cotes) * Math.PI * 2;
      const r = rayon * (k % 2 === 0 ? 1 : 0.72) * (0.86 + 0.14 * bruit(k, cotes + y0 * 10));
      const p: V3 = [Math.cos(a) * r, y0 - (k % 2 === 0 ? 0.04 : 0), Math.sin(a) * r];
      return [p, dessous ? unite(Math.cos(a) * 0.3, -1, Math.sin(a) * 0.3) : unite(Math.cos(a), 0.35, Math.sin(a)), new Color(teinte).multiplyScalar(dessous ? 0.55 : 0.75 + 0.3 * bruit(k, y0 * 7))];
    };
    const milieu = (i: number): Sommet => {
      const a = ((i % cotes) / cotes) * Math.PI * 2;
      const r = rayon * 0.5 * (0.85 + 0.3 * bruit(i % cotes, y1 * 9));
      return [[Math.cos(a) * r, y0 + (y1 - y0) * 0.45, Math.sin(a) * r], unite(Math.cos(a), 0.7, Math.sin(a)), new Color(teinte)];
    };
    const haut: Sommet = [[0, y1, 0], [0, 1, 0], new Color(teinte).multiplyScalar(1.15)];
    const bas: Sommet = [[0, y0 + 0.05, 0], [0, -1, 0], new Color(teinte).multiplyScalar(0.5)];
    for (let i = 0; i < cotes; i += 1) {
      this.lisse(jupe(i), milieu(i), jupe(i + 1));
      this.lisse(jupe(i + 1), milieu(i), milieu(i + 1));
      this.lisse(milieu(i), haut, milieu(i + 1));
      this.lisse(bas, jupe(i, true), jupe(i + 1, true));
    }
  }

  /** Solide de révolution à `cotes` faces, du bas vers le haut ; un rayon nul est une pointe (troncs et fruits). */
  tour(anneaux: readonly Anneau[], cotes: number, teinte: number, centre: readonly [number, number] = [0, 0]): void {
    const bas = anneaux[0]?.[1] ?? 0;
    const haut = anneaux.at(-1)?.[1] ?? 1;
    const base = new Color(teinte);
    const couleur = (y: number): Color => base.clone().multiplyScalar(0.62 + (0.5 * (y - bas)) / (haut - bas || 1));
    const point = (k: number, i: number): V3 => {
      const [r = 0, y = 0] = anneaux[k] ?? [];
      const a = ((i % cotes) / cotes) * Math.PI * 2;
      return [centre[0] + Math.cos(a) * r, y, centre[1] + Math.sin(a) * r];
    };
    for (let k = 0; k + 1 < anneaux.length; k += 1) {
      const [r0 = 0, y0 = 0] = anneaux[k] ?? [];
      const [r1 = 0, y1 = 0] = anneaux[k + 1] ?? [];
      const [c0, c1] = [couleur(y0), couleur(y1)];
      for (let i = 0; i < cotes; i += 1) {
        const [a, b] = [point(k, i), point(k, i + 1)];
        const [c, d] = [point(k + 1, i), point(k + 1, i + 1)];
        if (r0 > 0) this.triangle(a, c, b, [c0, c1, c0]);
        if (r1 > 0) this.triangle(b, c, d, [c0, c1, c1]);
      }
    }
  }

  /** Un fruit : une petite pyramide double, 8 triangles. */
  fruit(x: number, y: number, z: number, r: number): void {
    this.tour([[0, y - r * 0.5], [r, y], [0, y + r * 0.5]], 4, FRUIT, [x, z]);
  }

  /** T130 : une haie pose sa masse au sol : rien ne flotte, rien ne s'enfonce. */
  poserAuSol(): this {
    for (let i = 1; i < this.positions.length; i += 3) this.positions[i] = Math.max(0, this.positions[i] ?? 0);
    return this;
  }

  /** Les arbres s'inscrivent dans leur gabarit : pied en y = 0, sommet en y = 1, rayon de 1 au plus. */
  auGabarit(): this {
    let [bas, haut, large] = [Infinity, -Infinity, 1];
    for (let i = 0; i < this.positions.length; i += 3) {
      const [x = 0, y = 0, z = 0] = this.positions.slice(i, i + 3);
      bas = Math.min(bas, y);
      haut = Math.max(haut, y);
      large = Math.max(large, Math.abs(x), Math.abs(z));
    }
    for (let i = 0; i < this.positions.length; i += 3) {
      this.positions[i] = (this.positions[i] ?? 0) / large;
      this.positions[i + 1] = ((this.positions[i + 1] ?? 0) - bas) / (haut - bas);
      this.positions[i + 2] = (this.positions[i + 2] ?? 0) / large;
    }
    return this;
  }

  geometrie(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normales, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.couleurs, 3));
    return g;
  }
}

/** Une masse de feuillage d'une couronne : centre (x, y, z) et rayons (large, haut). */
type Masse = readonly [x: number, y: number, z: number, large: number, haut: number];
/** La couronne de chaque sorte, les masses principales d'abord : « Champ » n'en garde que les deux premières. */
const COURONNE: Readonly<Record<string, readonly Masse[]>> = {
  feuillu: [[-0.12, 0.56, 0.04, 0.74, 0.26], [0.26, 0.74, -0.1, 0.58, 0.24], [0.1, 0.48, 0.34, 0.5, 0.18]],
  // Large, étalé.
  noyer: [[-0.3, 0.54, 0.05, 0.68, 0.24], [0.34, 0.62, -0.12, 0.62, 0.26], [0.02, 0.76, 0.2, 0.52, 0.2]],
  fruitier: [[0, 0.58, 0, 0.78, 0.3], [-0.22, 0.76, 0.16, 0.46, 0.2], [0.3, 0.52, -0.22, 0.46, 0.18]],
  // Un buisson de haie, jusqu'au sol.
  // T130 : basse et large, son centre près du sol : ce qui passe dessous est rabattu au sol (`poserAuSol`).
  arbuste: [[-0.14, 0.32, 0.02, 0.84, 0.62], [0.44, 0.5, -0.08, 0.56, 0.42]],
};

function construire(sorte: string, legere: boolean): BufferGeometry {
  const f = new Forme();
  const vert = COURONNES[sorte] ?? COURONNES.feuillu ?? 0;
  const tronc = (rayon: number, haut: number): void => {
    f.tour([[rayon, 0], [rayon * 0.75, haut]], legere ? 3 : 5, TRONC);
  };
  if (sorte === 'conifere') {
    tronc(0.13, 0.22);
    const etages = legere ? ([[0.14, 1, 0.68], [0.46, 0.72, 1]] as const) : ([[0.14, 1, 0.55], [0.38, 0.78, 0.8], [0.62, 0.52, 1]] as const);
    for (const [y0, r, y1] of etages) f.etage(y0, r, y1, legere ? 6 : 8, vert);
  } else {
    if (sorte !== 'arbuste') tronc(0.12, 0.45);
    const masses = COURONNE[sorte] ?? COURONNE.feuillu ?? [];
    const gardees = masses.slice(0, legere ? 1 : sorte === 'fruitier' ? 1 : 2);
    // 120 triangles au plus par arbre : ce que les fruits et le tronc prennent, les feuilles ne l'ont pas.
    const parMasse = legere ? 20 : sorte === 'fruitier' ? 56 : 35;
    gardees.forEach(([x, y, z, l, h], i) => {
      const [large, haut] = gardees.length === 1 ? [Math.min(0.9, l * 1.2), h * 1.2] : [l, h];
      f.coeur([x, y, z], [large, haut, large], vert, i + 1);
      f.feuilles([x, y, z], [large, haut, large], vert, i + 1, parMasse);
    });
    if (sorte === 'fruitier' && !legere) for (let i = 0; i < 4; i += 1) f.fruit(Math.cos(i * 1.7 + 0.4) * 0.74, 0.48 + 0.1 * (i % 3), Math.sin(i * 1.7 + 0.4) * 0.74, 0.11);
  }
  if (sorte === 'arbuste') f.poserAuSol();
  return f.auGabarit().geometrie();
}

const formes = new Map<string, BufferGeometry>();

/** La géométrie partagée d'une sorte (la même à chaque appel). Une sorte inconnue (téléphone pas à jour) est dessinée en feuillu. */
export function geometrieArbre(sorte: string, legere = false): BufferGeometry {
  const cle = `${sorte}${legere ? '-legere' : ''}`;
  let g = formes.get(cle);
  if (g === undefined) {
    g = construire(sorte, legere);
    formes.set(cle, g);
  }
  return g;
}

const LARGEUR_HAIE = 1.18;

/**
 * Tous les arbres en une géométrie : chaque forme mise à sa taille, tournée et un peu teintée (tirage fixe : son rang de position).
 * Normales et couleurs sur des entiers normalisés : 20 octets par sommet, pour que 2 000 arbres restent légers au téléphone.
 */
export function fusionnerArbres(arbres: readonly ArbreScene[], legere: boolean): BufferGeometry {
  const sources = arbres.map((a) => geometrieArbre(a.sorte, legere));
  const n = sources.reduce((t, g) => t + g.getAttribute('position').count, 0);
  const positions = new Float32Array(n * 3);
  const normales = new Int8Array(n * 4);
  const couleurs = new Uint8Array(n * 4);
  let i = 0;
  arbres.forEach((a, rang) => {
    const g = sources[rang];
    if (g === undefined) return;
    const [p, m, c] = [g.getAttribute('position'), g.getAttribute('normal'), g.getAttribute('color')];
    const angle = bruit(a.x, a.z) * Math.PI * 2;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const teinte = 0.88 + 0.24 * bruit(a.z, a.x);
    // T130 : les buissons d'une haie s'élargissent un peu pour se toucher : une masse continue et non des boules à la file.
    const large = a.rayon * (a.sorte === 'arbuste' ? LARGEUR_HAIE : 1);
    for (let k = 0; k < p.count; k += 1, i += 1) {
      const [x, y, z] = [p.getX(k), p.getY(k), p.getZ(k)];
      positions[i * 3] = a.x + (x * cos + z * sin) * large;
      positions[i * 3 + 1] = y * a.hauteur;
      positions[i * 3 + 2] = a.z + (z * cos - x * sin) * large;
      // La normale suit l'inverse de l'échelle.
      const [nx, ny, nz] = [m.getX(k) / large, m.getY(k) / a.hauteur, m.getZ(k) / large];
      const l = Math.hypot(nx, ny, nz) || 1;
      normales[i * 4] = ((nx * cos + nz * sin) / l) * 127;
      normales[i * 4 + 1] = (ny / l) * 127;
      normales[i * 4 + 2] = ((nz * cos - nx * sin) / l) * 127;
      couleurs[i * 4] = Math.min(255, c.getX(k) * teinte * 255);
      couleurs[i * 4 + 1] = Math.min(255, c.getY(k) * teinte * 255);
      couleurs[i * 4 + 2] = Math.min(255, c.getZ(k) * teinte * 255);
      couleurs[i * 4 + 3] = 255;
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(positions, 3));
  g.setAttribute('normal', new BufferAttribute(normales, 4, true));
  g.setAttribute('color', new BufferAttribute(couleurs, 4, true));
  return g;
}

/** Hauteurs (m) au-dessus de la prairie : sous les chemins (5 cm) pour une cour, la berge d'un bassin un peu relevée. */
const Y_COUR = 0.008;
const Y_EAU = 0.02;
const Y_BERGE = 0.16;
const BERGE_M = 0.7;

/** Le point est dans le contour. */
function dedans(p: PointScene, c: readonly PointScene[]): boolean {
  let impair = false;
  c.forEach((a, i) => {
    const b = c[(i + c.length - 1) % c.length] ?? a;
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) impair = !impair;
  });
  return impair;
}

/** Les bassins (eau, berge, reflets clairs) et les cours (gravier compacté) en une géométrie. */
export function fusionnerSurfaces(surfaces: readonly SurfaceScene[]): BufferGeometry {
  const f = new Forme();
  const plat = (a: PointScene, b: PointScene, c: PointScene, y: number, t: Color): void => {
    const croix = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    const [q, r] = croix > 0 ? [c, b] : [b, c];
    f.triangle([a.x, y, a.z], [q.x, y, q.z], [r.x, y, r.z], [t, t, t]);
  };
  const [eau, claire, berge, cour] = [new Color(EAU), new Color(EAU_CLAIRE), new Color(BERGE), new Color(COUR)];
  for (const s of surfaces) {
    // Sens direct vu du ciel (aire positive en x, −z), pour que la berge aille vers l'extérieur.
    const aire = s.contour.reduce((t, a, i) => t + a.x * (s.contour[(i + 1) % s.contour.length]?.z ?? 0) - (s.contour[(i + 1) % s.contour.length]?.x ?? 0) * a.z, 0);
    const c = aire > 0 ? [...s.contour].reverse() : s.contour;
    const bassin = s.genre === 'bassin';
    for (const [i = 0, j = 0, k = 0] of ShapeUtils.triangulateShape(c.map((p) => new Vector2(p.x, -p.z)), [])) {
      const [p, q, r] = [c[i], c[j], c[k]];
      if (p !== undefined && q !== undefined && r !== undefined) plat(p, q, r, bassin ? Y_EAU : Y_COUR, bassin ? eau : cour);
    }
    if (!bassin) continue;
    const normales = c.map((a, i) => {
      const b = c[(i + 1) % c.length] ?? a;
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return { x: -(b.z - a.z) / l, z: (b.x - a.x) / l };
    });
    const bord = c.map((p, i) => {
      const [n, m] = [normales[(i + c.length - 1) % c.length] ?? { x: 0, z: 0 }, normales[i] ?? { x: 0, z: 0 }];
      const l = Math.hypot(n.x + m.x, n.z + m.z) || 1;
      return { x: p.x + ((n.x + m.x) / l) * BERGE_M, z: p.z + ((n.z + m.z) / l) * BERGE_M };
    });
    c.forEach((a, i) => {
      const j = (i + 1) % c.length;
      const [b, a2, b2] = [c[j], bord[i], bord[j]];
      if (b === undefined || a2 === undefined || b2 === undefined) return;
      const [A, B]: [V3, V3] = [[a.x, Y_BERGE, a.z], [b.x, Y_BERGE, b.z]];
      const [A2, B2]: [V3, V3] = [[a2.x, -0.04, a2.z], [b2.x, -0.04, b2.z]];
      f.triangle(A, A2, B2, [berge, berge, berge]);
      f.triangle(A, B2, B, [berge, berge, berge]);
    });
    // Quelques reflets : des lames claires, toutes dans le même sens, bien à l'intérieur.
    const [xs, zs] = [c.map((p) => p.x), c.map((p) => p.z)];
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const l = Math.min(x1 - x0, z1 - z0) * 0.14;
    for (let i = 0; i < 6; i += 1) {
      const p = { x: x0 + (x1 - x0) * (0.12 + 0.76 * bruit(i, 3)), z: z0 + (z1 - z0) * (0.14 + 0.13 * i) };
      const lame = [{ x: p.x - l, z: p.z }, { x: p.x, z: p.z - l * 0.12 }, { x: p.x + l, z: p.z }, { x: p.x, z: p.z + l * 0.12 }] as const;
      if (!lame.every((q) => dedans(q, c))) continue;
      plat(lame[0], lame[1], lame[2], Y_EAU + 0.02, claire);
      plat(lame[0], lame[2], lame[3], Y_EAU + 0.02, claire);
    }
  }
  return f.geometrie();
}
