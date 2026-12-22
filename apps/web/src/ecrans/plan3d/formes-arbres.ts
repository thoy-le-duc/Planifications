/**
 * T111 : les formes du décor, dans le style « jeu vidéo propre » (T101) : facettes franches, aplats par sommet, aucune texture.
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

class Forme {
  readonly positions: number[] = [];
  readonly couleurs: number[] = [];

  triangle(a: V3, b: V3, c: V3, t: readonly [Color, Color, Color]): void {
    this.positions.push(...a, ...b, ...c);
    for (const x of t) this.couleurs.push(x.r, x.g, x.b);
  }

  /**
   * Solide de révolution à `cotes` faces, du bas vers le haut ; un rayon nul est une pointe. Chaque sommet est un peu rentré (`relief`),
   * pour une silhouette vivante ; un anneau sur deux tourne d'un demi-pas. La teinte s'éclaircit vers le haut.
   */
  tour(anneaux: readonly Anneau[], cotes: number, teinte: number, relief: number, centre: readonly [number, number] = [0, 0]): void {
    const bas = anneaux[0]?.[1] ?? 0;
    const haut = anneaux.at(-1)?.[1] ?? 1;
    const base = new Color(teinte);
    const couleur = (y: number): Color => base.clone().multiplyScalar(0.62 + (0.5 * (y - bas)) / (haut - bas || 1));
    const point = (k: number, i: number): V3 => {
      const [r = 0, y = 0] = anneaux[k] ?? [];
      const a = (((i % cotes) + (k % 2) / 2) / cotes) * Math.PI * 2;
      const rr = r * (1 - relief * bruit(k * 7 + (i % cotes), cotes));
      return [centre[0] + Math.cos(a) * rr, y, centre[1] + Math.sin(a) * rr];
    };
    for (let k = 0; k + 1 < anneaux.length; k += 1) {
      const [r0 = 0, y0 = 0] = anneaux[k] ?? [];
      const [r1 = 0, y1 = 0] = anneaux[k + 1] ?? [];
      const [c0, c1] = [couleur(y0), couleur(y1)];
      for (let i = 0; i < cotes; i += 1) {
        const decale = k % 2;
        const [a, b] = [point(k, i), point(k, i + 1)];
        const [c, d] = [point(k + 1, i), point(k + 1, i + 1)];
        // Le triangle posé sur l'anneau du bas pointe vers le sommet du haut qui lui fait face (demi-pas).
        if (r0 > 0) this.triangle(a, decale === 0 ? c : d, b, [c0, c1, c0]);
        if (r1 > 0) {
          if (decale === 0) this.triangle(b, c, d, [c0, c1, c1]);
          else this.triangle(a, c, d, [c0, c1, c1]);
        }
      }
    }
  }

  /** Un fruit : une petite pyramide double, 8 triangles. */
  fruit(x: number, y: number, z: number, r: number): void {
    this.tour([[0, y - r * 0.5], [r, y], [0, y + r * 0.5]], 4, FRUIT, 0, [x, z]);
  }

  geometrie(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.couleurs, 3));
    g.computeVertexNormals();
    return g;
  }
}

function construire(sorte: string, legere: boolean): BufferGeometry {
  const f = new Forme();
  const vert = COURONNES[sorte] ?? COURONNES.feuillu ?? 0;
  const cotes = legere ? 5 : 8;
  const tronc = (rayon: number, haut: number): void => {
    f.tour([[rayon, 0], [rayon * 0.75, haut]], legere ? 3 : 5, TRONC, 0);
  };
  switch (sorte) {
    case 'conifere':
      tronc(0.13, 0.2);
      if (legere) f.tour([[1, 0.12], [0, 1]], 6, vert, 0.05);
      else {
        f.tour([[0.3, 0.2], [1, 0.12], [0, 0.55]], cotes, vert, 0.12);
        f.tour([[0.78, 0.36], [0, 0.78]], cotes, vert, 0.12);
        f.tour([[0.52, 0.6], [0, 1]], cotes, vert, 0.12);
      }
      break;
    case 'arbuste':
      if (legere) f.tour([[0.8, 0], [0.95, 0.5], [0, 1]], cotes, vert, 0.1);
      else {
        f.tour([[0.75, 0], [1, 0.42], [0.62, 0.86], [0, 1]], cotes, vert, 0.18);
      }
      break;
    case 'fruitier':
      tronc(0.12, 0.36);
      f.tour(legere ? [[0, 0.24], [1, 0.6], [0, 1]] : [[0, 0.26], [0.86, 0.4], [1, 0.68], [0.55, 0.94], [0, 1]], cotes, vert, 0.14);
      if (!legere) for (let i = 0; i < 4; i += 1) f.fruit(Math.cos(i * 1.7 + 0.4) * 0.84, 0.46 + 0.12 * (i % 3), Math.sin(i * 1.7 + 0.4) * 0.84, 0.13);
      break;
    case 'noyer':
      // Large, étalé : une couronne basse et une calotte décalée.
      tronc(0.13, 0.4);
      f.tour(legere ? [[0, 0.24], [1, 0.52], [0.7, 0.86], [0, 1]] : [[0, 0.26], [0.85, 0.36], [1, 0.58], [0.6, 0.84], [0, 0.9]], cotes, vert, 0.16);
      if (!legere) f.tour([[0.5, 0.6], [0.52, 0.84], [0, 1]], 6, vert, 0.1, [0.2, -0.16]);
      break;
    default:
      // Feuillu : une boule haute.
      tronc(0.12, 0.36);
      f.tour(legere ? [[0, 0.2], [1, 0.58], [0, 1]] : [[0, 0.22], [0.8, 0.36], [1, 0.6], [0.66, 0.88], [0, 1]], cotes, vert, 0.16);
  }
  return f.geometrie();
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
    for (let k = 0; k < p.count; k += 1, i += 1) {
      const [x, y, z] = [p.getX(k), p.getY(k), p.getZ(k)];
      positions[i * 3] = a.x + (x * cos + z * sin) * a.rayon;
      positions[i * 3 + 1] = y * a.hauteur;
      positions[i * 3 + 2] = a.z + (z * cos - x * sin) * a.rayon;
      // La normale suit l'inverse de l'échelle.
      const [nx, ny, nz] = [m.getX(k) / a.rayon, m.getY(k) / a.hauteur, m.getZ(k) / a.rayon];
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
