/**
 * T101 — le terrain de la vue 3D, UNE géométrie (donc un seul appel de dessin) à couleurs par sommet :
 *   - la prairie : un disque d'herbe autour de la ferme, en trois verts répartis par bruit procédural (aucune texture), plus
 *     froide au loin, affleurant au sol des zones ;
 *   - le sol des zones : du sable doré (les allées), bordé d'un bord terreux doux qui le fond dans l'herbe ;
 *   - sous chaque planche, un liseré de terre travaillée (claire si elle est vide, sombre si elle est occupée) ;
 *   - les limites entre les bandes d'une serre (T86), en gravier clair ;
 *   - en « Belle », l'occlusion douce au pied des bâtiments : un dégradé du sol sombre au mur vers le sable, sans bord net.
 * Pur (three seulement pour la géométrie) : se teste sous Node.
 */
import { BufferGeometry, Color, Float32BufferAttribute } from 'three';
import { BORD_TERRE, GRAVIER, HERBE, HERBE_CLAIRE, HERBE_LOIN, HERBE_PROFONDE, SABLE, TERRE_FLANC, TERRE_OCCUPEE, TERRE_VIDE } from './palette-3d.ts';
import { geometrieSol } from './formes.ts';
import type { PointScene } from './scene.ts';

export interface PlancheTerrain {
  /** Coins du rectangle de la planche, dans l'ordre de `coinsRectScene`. */
  readonly coins: readonly PointScene[];
  readonly occupee: boolean;
}

export interface ParametresTerrain {
  readonly empreintes: readonly (readonly PointScene[])[];
  readonly epaisseur: number;
  readonly limites: readonly (readonly PointScene[])[];
  readonly planches: readonly PlancheTerrain[];
  readonly batiments: readonly { readonly coins: readonly PointScene[] }[];
  readonly occlusion: boolean;
  /** Rayon de la ferme (m) et son centre : la prairie s'étend sur plusieurs fois ce rayon. */
  readonly rayon: number;
  readonly centre: { readonly x: number; readonly z: number };
}

/** Le liseré de terre autour d'une planche (m), la hauteur des pièces posées au ras du sol, et la portée de l'occlusion. */
const LISERE_M = 0.28;
const Y_OCCLUSION = 0.01;
const Y_TERRE = 0.015;
const Y_LIMITE = 0.025;
const PORTEE_OCCLUSION_M = 1.8;
const SOMBRE_OCCLUSION = 0.5;
/** La prairie : étendue (en rayons de ferme), anneaux (en part du rayon de la prairie) et nombre de secteurs. */
const ETENDUE_PRAIRIE = 6;
/** Anneaux en rayons de ferme (le dernier : le bord de la prairie, noyé dans la brume), plus serrés près de la ferme. */
const ANNEAUX_RAYONS = [0, 0.35, 0.7, 1, 1.3, 1.6, 2, 2.6, 3.5, ETENDUE_PRAIRIE] as const;
const SECTEURS = 36;
/** La prairie affleure : à peine sous le sol des zones, de quoi éviter le scintillement. */
const Y_PRAIRIE = -0.03;
/** Le bord terreux des zones : largeur (m) et hauteur, entre la prairie et le sol. */
const BORD_M = 0.9;
const Y_BORD = -0.012;

/** Bruit de valeur déterministe 0..1 d'un couple d'entiers (aucun tirage au hasard : la prairie est la même à chaque ouverture). */
function bruit(i: number, j: number): number {
  const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

/** Bruit de valeur lissé en deux dimensions, 0..1. */
function bruitLisse(x: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const fx = x - i;
  const fz = z - j;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = bruit(i, j);
  const b = bruit(i + 1, j);
  const c = bruit(i, j + 1);
  const d = bruit(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

const VERT_CLAIR = new Color(HERBE_CLAIRE);
const VERT = new Color(HERBE);
const VERT_PROFOND = new Color(HERBE_PROFONDE);
const VERT_LOIN = new Color(HERBE_LOIN);

/**
 * L'herbe en un point : trois verts (soleil, moyen, ombre profonde) répartis par deux bruits de tailles différentes, des grandes
 * plaques de la prairie aux petites taches ; au loin, un vert plus froid.
 */
export function herbeA(x: number, z: number, echelle: number, distance: number): Color {
  const grand = bruitLisse(x / (echelle * 0.9), z / (echelle * 0.9));
  const petit = bruitLisse(x / (echelle * 0.3) + 17, z / (echelle * 0.3) - 9);
  const t = Math.min(1, Math.max(0, (grand * 0.55 + petit * 0.45 - 0.5) * 1.9 + 0.5));
  const c = t < 0.5 ? VERT_PROFOND.clone().lerp(VERT, t * 2) : VERT.clone().lerp(VERT_CLAIR, (t - 0.5) * 2);
  return c.lerp(VERT_LOIN, Math.min(1, distance * 0.5));
}

/** Rectangle `coins` élargi de `m` de chaque côté (ses coins sont ceux de `coinsRectScene` : −1−1, 1−1, 11, −11). */
function elargir(coins: readonly PointScene[], m: number): PointScene[] {
  const [a, b, , d] = coins;
  if (a === undefined || b === undefined || d === undefined) return [...coins];
  const lu = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  const lv = Math.hypot(d.x - a.x, d.z - a.z) || 1;
  const u = { x: (b.x - a.x) / lu, z: (b.z - a.z) / lu };
  const v = { x: (d.x - a.x) / lv, z: (d.z - a.z) / lv };
  return coins.map((p, i) => {
    const sx = i === 0 || i === 3 ? -1 : 1;
    const sz = i < 2 ? -1 : 1;
    return { x: p.x + sx * m * u.x + sz * m * v.x, z: p.z + sx * m * u.z + sz * m * v.z };
  });
}

export function geometrieTerrain(p: ParametresTerrain): BufferGeometry {
  const base = geometrieSol(p.empreintes, p.epaisseur);
  const positions = Array.from(base.getAttribute('position').array);
  base.dispose();
  const couleurs: number[] = [];
  const pose = (c: Color): void => {
    couleurs.push(c.r, c.g, c.b);
  };
  const sable = new Color(SABLE);
  const flanc = new Color(TERRE_FLANC);
  // Le sol des zones : un triangle qui descend sous y = 0 est un flanc.
  for (let i = 0; i < positions.length; i += 9) {
    const flancs = (positions[i + 1] ?? 0) < 0 || (positions[i + 4] ?? 0) < 0 || (positions[i + 7] ?? 0) < 0;
    for (let k = 0; k < 3; k += 1) pose(flancs ? flanc : sable);
  }

  /** Un triangle posé à plat, face vers le haut. */
  const triangle = (a: PointScene, b: PointScene, c: PointScene, y: number, ca: Color, cb: Color, cc: Color): void => {
    const croix = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    const sens = croix > 0 ? [a, c, b] : [a, b, c];
    const cols = croix > 0 ? [ca, cc, cb] : [ca, cb, cc];
    sens.forEach((s, k) => {
      positions.push(s.x, y, s.z);
      pose(cols[k] ?? ca);
    });
  };
  const quad = (q: readonly PointScene[], y: number, c: Color): void => {
    const [a, b, d, e] = q;
    if (a === undefined || b === undefined || d === undefined || e === undefined) return;
    triangle(a, b, d, y, c, c, c);
    triangle(a, d, e, y, c, c, c);
  };

  // La prairie : des anneaux de secteurs ; trois verts répartis par bruit, plus froids au loin.
  const rayonFerme = Math.max(1, p.rayon);
  const point = (k: number, s: number): { readonly p: PointScene; readonly c: Color } => {
    const r = (ANNEAUX_RAYONS[k] ?? ETENDUE_PRAIRIE) * rayonFerme;
    const a = ((s % SECTEURS) / SECTEURS) * Math.PI * 2;
    const x = p.centre.x + Math.cos(a) * r;
    const z = p.centre.z + Math.sin(a) * r;
    return { p: { x, z }, c: herbeA(x, z, rayonFerme * 0.6, (ANNEAUX_RAYONS[k] ?? ETENDUE_PRAIRIE) / ETENDUE_PRAIRIE) };
  };
  for (let k = 0; k < ANNEAUX_RAYONS.length - 1; k += 1) {
    for (let s = 0; s < SECTEURS; s += 1) {
      const a = point(k, s);
      const b = point(k, s + 1);
      const c = point(k + 1, s + 1);
      const d = point(k + 1, s);
      triangle(a.p, d.p, c.p, Y_PRAIRIE, a.c, d.c, c.c);
      if (k > 0) triangle(a.p, c.p, b.p, Y_PRAIRIE, a.c, c.c, b.c);
    }
  }

  // Le bord terreux des zones : un anneau dégradé, de la terre au bord du sol vers l'herbe du lieu.
  const bord = new Color(BORD_TERRE);
  /** Le tour `e` écarté de `m` vers l'extérieur. */
  const ecarter = (e: readonly PointScene[], m: number): PointScene[] => {
    const aire = e.reduce((t, q, i) => {
      const r = e[(i + 1) % e.length];
      return r === undefined ? t : t + (q.x * r.z - r.x * q.z);
    }, 0);
    const sens = aire > 0 ? 1 : -1;
    return e.map((q, i) => {
      const prec = e[(i + e.length - 1) % e.length];
      const suiv = e[(i + 1) % e.length];
      if (prec === undefined || suiv === undefined) return q;
      const normale = (u: PointScene, v: PointScene): { x: number; z: number } => {
        const dx = v.x - u.x;
        const dz = v.z - u.z;
        const l = Math.hypot(dx, dz) || 1;
        return { x: (sens * dz) / l, z: (-sens * dx) / l };
      };
      const n1 = normale(prec, q);
      const n2 = normale(q, suiv);
      let mx = n1.x + n2.x;
      let mz = n1.z + n2.z;
      const l = Math.hypot(mx, mz) || 1;
      mx /= l;
      mz /= l;
      // Angle vif : l'écart suit le biais du coin, borné pour ne pas s'allonger sans fin.
      const k = Math.min(2.5, 1 / Math.max(0.4, mx * n1.x + mz * n1.z));
      return { x: q.x + mx * m * k, z: q.z + mz * m * k };
    });
  };
  for (const e of p.empreintes) {
    if (e.length < 3) continue;
    const dehors = ecarter(e, BORD_M);
    for (let i = 0; i < e.length; i += 1) {
      const j = (i + 1) % e.length;
      const a = e[i];
      const b = e[j];
      const a2 = dehors[i];
      const b2 = dehors[j];
      if (a === undefined || b === undefined || a2 === undefined || b2 === undefined) continue;
      const ha = herbeA(a2.x, a2.z, rayonFerme * 0.6, 0);
      const hb = herbeA(b2.x, b2.z, rayonFerme * 0.6, 0);
      triangle(a, b, b2, Y_BORD, bord, bord, hb);
      triangle(a, b2, a2, Y_BORD, bord, hb, ha);
    }
  }

  // Sous chaque planche, un liseré de terre.
  const vide = new Color(TERRE_VIDE);
  const occupee = new Color(TERRE_OCCUPEE);
  const debutPlanches = couleurs.length / 3;
  for (const planche of p.planches) quad(elargir(planche.coins, LISERE_M), Y_TERRE, planche.occupee ? occupee : vide);

  // Les limites entre les bandes.
  const gravier = new Color(GRAVIER);
  for (const l of p.limites) quad(l, Y_LIMITE, gravier);

  // Occlusion douce au pied des bâtiments : sombre au mur, le sable du sol à 1,8 m.
  if (p.occlusion) {
    const sombre = sable.clone().multiplyScalar(SOMBRE_OCCLUSION);
    for (const b of p.batiments) {
      const dedans = b.coins;
      // T127 : le tour d'une grande serre découpée a plus de quatre coins.
      const n = dedans.length;
      const dehors = n > 4 ? ecarter(dedans, PORTEE_OCCLUSION_M) : elargir(dedans, PORTEE_OCCLUSION_M);
      for (let i = 0; i < n; i += 1) {
        const j = (i + 1) % n;
        const [a0, a1, b0, b1] = [dehors[i], dehors[j], dedans[i], dedans[j]];
        if (a0 === undefined || a1 === undefined || b0 === undefined || b1 === undefined) continue;
        triangle(a0, a1, b1, Y_OCCLUSION, sable, sable, sombre);
        triangle(a0, b1, b0, Y_OCCLUSION, sable, sombre, sombre);
      }
    }
  }

  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new Float32BufferAttribute(couleurs, 3));
  g.computeVertexNormals();
  g.userData.terres = { debut: debutPlanches, occupees: p.planches.map((x) => x.occupee) } satisfies Terres;
  return g;
}

/** Où sont les liserés de terre dans la géométrie (six sommets par planche, à la suite) et leur état peint. */
interface Terres {
  readonly debut: number;
  readonly occupees: boolean[];
}
const SOMMETS_PAR_PLANCHE = 6;

/**
 * T126b : une planche se vide ou s'occupe (le déroulé de la saison) : seule sa terre change de couleur, le terrain n'est pas refait.
 * `occupees` suit l'ordre des `planches` de `geometrieTerrain`. Rien n'est renvoyé à la carte graphique si rien ne change.
 */
export function repeindrePlanches(terrain: BufferGeometry, occupees: readonly boolean[]): void {
  const terres = terrain.userData.terres as Terres;
  const couleurs = terrain.getAttribute('color');
  const vide = new Color(TERRE_VIDE);
  const occupee = new Color(TERRE_OCCUPEE);
  let change = false;
  for (let i = 0; i < terres.occupees.length; i += 1) {
    const etat = occupees[i] === true;
    if (etat === terres.occupees[i]) continue;
    terres.occupees[i] = etat;
    const c = etat ? occupee : vide;
    for (let k = 0; k < SOMMETS_PAR_PLANCHE; k += 1) couleurs.setXYZ(terres.debut + i * SOMMETS_PAR_PLANCHE + k, c.r, c.g, c.b);
    change = true;
  }
  if (change) couleurs.needsUpdate = true;
}
