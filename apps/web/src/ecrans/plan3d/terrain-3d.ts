/**
 * T101 — le terrain de la vue 3D, UNE géométrie (donc un seul appel de dessin) à couleurs par sommet :
 *   - la prairie : un disque d'herbe tendre autour de la ferme, qui fonce et se refroidit au loin, par taches douces (bruit
 *     procédural, aucune texture), un peu sous le sol des zones, de sorte que chaque zone se lit comme un bloc posé sur l'herbe ;
 *   - le sol des zones : du sable (les allées), avec des flancs de terre ;
 *   - sous chaque planche, un liseré de terre travaillée (claire si elle est vide, sombre si elle est occupée) ;
 *   - les limites entre les bandes d'une serre (T86), en gravier clair ;
 *   - en « Belle », l'occlusion douce au pied des bâtiments : un dégradé du sol sombre au mur vers le sable, sans bord net.
 * Pur (three seulement pour la géométrie) : se teste sous Node.
 */
import { BufferGeometry, Color, Float32BufferAttribute } from 'three';
import { GRAVIER, HERBE, HERBE_LOIN, SABLE, TERRE_FLANC, TERRE_OCCUPEE, TERRE_VIDE } from './palette-3d.ts';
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
const ANNEAUX = [0, 0.1, 0.2, 0.35, 0.6, 1] as const;
const SECTEURS = 32;
/** Profondeur de la prairie sous le sol des zones, en part de leur épaisseur : le flanc de terre qui dépasse reste visible. */
const PROFONDEUR_PRAIRIE = 0.55;

/** Bruit de valeur déterministe 0..1 d'un couple d'entiers (aucun tirage au hasard : la prairie est la même à chaque ouverture). */
function bruit(i: number, j: number): number {
  const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return h - Math.floor(h);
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

  // La prairie : des anneaux de secteurs, la couleur passe de l'herbe proche à l'herbe lointaine, par taches.
  const rayonPrairie = Math.max(1, p.rayon) * ETENDUE_PRAIRIE;
  const yPrairie = -p.epaisseur * PROFONDEUR_PRAIRIE;
  const proche = new Color(HERBE);
  const loin = new Color(HERBE_LOIN);
  const point = (k: number, s: number): { readonly p: PointScene; readonly c: Color } => {
    const r = (ANNEAUX[k] ?? 1) * rayonPrairie;
    const a = (s / SECTEURS) * Math.PI * 2;
    const t = Math.min(1, (ANNEAUX[k] ?? 1) * 1.4);
    const c = proche.clone().lerp(loin, t);
    // Taches : plus claires ou plus sombres de quelques pour cent, jamais hors du vert.
    const n = k === 0 ? 0 : bruit(k, s % SECTEURS) - 0.5;
    c.multiplyScalar(1 + n * 0.16);
    return { p: { x: p.centre.x + Math.cos(a) * r, z: p.centre.z + Math.sin(a) * r }, c };
  };
  for (let k = 0; k < ANNEAUX.length - 1; k += 1) {
    for (let s = 0; s < SECTEURS; s += 1) {
      const a = point(k, s);
      const b = point(k, s + 1);
      const c = point(k + 1, s + 1);
      const d = point(k + 1, s);
      if (k === 0) triangle(a.p, d.p, c.p, yPrairie, a.c, d.c, c.c);
      else {
        triangle(a.p, d.p, c.p, yPrairie, a.c, d.c, c.c);
        triangle(a.p, c.p, b.p, yPrairie, a.c, c.c, b.c);
      }
    }
  }

  // Sous chaque planche, un liseré de terre.
  const vide = new Color(TERRE_VIDE);
  const occupee = new Color(TERRE_OCCUPEE);
  for (const planche of p.planches) quad(elargir(planche.coins, LISERE_M), Y_TERRE, planche.occupee ? occupee : vide);

  // Les limites entre les bandes.
  const gravier = new Color(GRAVIER);
  for (const l of p.limites) quad(l, Y_LIMITE, gravier);

  // Occlusion douce au pied des bâtiments : sombre au mur, le sable du sol à 1,8 m.
  if (p.occlusion) {
    const sombre = sable.clone().multiplyScalar(SOMBRE_OCCLUSION);
    for (const b of p.batiments) {
      const dedans = b.coins;
      const dehors = elargir(b.coins, PORTEE_OCCLUSION_M);
      for (let i = 0; i < 4; i += 1) {
        const j = (i + 1) % 4;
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
  return g;
}
