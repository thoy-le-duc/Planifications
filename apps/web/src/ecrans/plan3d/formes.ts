/**
 * Formes de la vue 3D (T28c) : les géométries three qui servent à toute la ferme, construites une
 * fois et partagées. Un seul arceau, une seule bâche, un seul bout de tunnel (instanciés avec une
 * échelle par serre), un seul toit ; le sol de toutes les zones est UNE géométrie fusionnée.
 * Pas de React ici : ce fichier ne dépend que de three et de la scène (pure), et se teste sous Node.
 */
import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three';
import { COULEURS } from '../../ui/jetons.ts';
import { coinsRectScene, type BandeScene, type PointScene, type SocleScene } from './scene.ts';

/** Contour au sol d'un socle : son contour s'il en a un, sinon son rectangle (tourné). */
export function empreinteDe(s: SocleScene): readonly PointScene[] {
  return s.contour ?? coinsRectScene(s.x, s.z, s.largeur, s.profondeur, s.angle);
}

/**
 * Le sol de toutes les zones en une seule géométrie : pour chaque empreinte, la face du dessus
 * (polygone triangulé, concave compris : un L reste un L) à y = 0, et les flancs jusqu'à
 * y = −epaisseur. Un seul appel de dessin quel que soit le nombre de zones. À dessiner des deux
 * côtés (l'orientation des triangles dépend du sens du contour).
 */
export function geometrieSocles(empreintes: readonly (readonly PointScene[])[], epaisseur: number): BufferGeometry {
  const positions: number[] = [];
  const sommet = (x: number, y: number, z: number): void => {
    positions.push(x, y, z);
  };
  for (const e of empreintes) {
    if (e.length < 3) continue;
    const triangles = ShapeUtils.triangulateShape(
      e.map((p) => new Vector2(p.x, p.z)),
      [],
    );
    for (const t of triangles) {
      for (const i of t) {
        const p = e[i];
        if (p !== undefined) sommet(p.x, 0, p.z);
      }
    }
    for (let i = 0; i < e.length; i += 1) {
      const a = e[i];
      const b = e[(i + 1) % e.length];
      if (a === undefined || b === undefined) continue;
      sommet(a.x, 0, a.z);
      sommet(b.x, 0, b.z);
      sommet(b.x, -epaisseur, b.z);
      sommet(a.x, 0, a.z);
      sommet(b.x, -epaisseur, b.z);
      sommet(a.x, -epaisseur, a.z);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

/** Le même sol, avec les limites des bandes dessinées dessus : une couleur par sommet. */
export function geometrieSol(empreintes: readonly (readonly PointScene[])[], epaisseur: number, limites: readonly (readonly PointScene[])[] = []): BufferGeometry {
  const g = geometrieSocles(empreintes, epaisseur);
  const positions = [...g.getAttribute('position').array];
  // T86 : les limites entre les bandes d'une serre, des rectangles plats juste au-dessus du sol, d'une autre couleur (par sommet).
  if (limites.length > 0) {
    const sol = new Color(COULEURS.secondaire);
    const trait = new Color(COULEURS.trait);
    const couleurs: number[] = [];
    for (let i = 0; i < positions.length / 3; i += 1) couleurs.push(sol.r, sol.g, sol.b);
    for (const r of limites) {
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const p = r[k];
        if (p === undefined) continue;
        positions.push(p.x, HAUTEUR_LIMITE_M, p.z);
        couleurs.push(trait.r, trait.g, trait.b);
      }
    }
    g.setAttribute('color', new Float32BufferAttribute(couleurs, 3));
  }
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

/** T86 : hauteur (m) des limites de bandes au-dessus du sol, et largeur de leur trait. */
const HAUTEUR_LIMITE_M = 0.02;
const LARGEUR_LIMITE_M = 0.12;

/**
 * T86 : le rectangle de la limite de chaque bande sauf la première de sa serre (son bord de x local négatif), en repère de scène.
 * T88 : une case de serre en grille a la limite de son bord de x local négatif sauf en chapelle 1 et, quand la serre a plusieurs
 * tronçons (séparés par des allées), celles de ses deux bouts (y local négatif et positif). Deux tronçons qui se touchent (allée
 * de 0) partagent un bout : il n'est posé qu'une fois.
 */
export function limitesDeBandes(bandes: readonly BandeScene[]): PointScene[][] {
  const limites: PointScene[][] = [];
  const vues = new Set<string>();
  const poser = (r: PointScene[]): void => {
    const c = r.reduce((s, p) => ({ x: s.x + p.x / r.length, z: s.z + p.z / r.length }), { x: 0, z: 0 });
    const cle = `${Math.round(c.x * 1000).toString()}/${Math.round(c.z * 1000).toString()}`;
    if (vues.has(cle)) return;
    vues.add(cle);
    limites.push(r);
  };
  for (const b of bandes) {
    const cos = Math.cos(b.angle);
    const sin = Math.sin(b.angle);
    const ouest = b.chapelle === undefined ? b.rang > 1 : b.chapelle > 1;
    if (ouest) poser(coinsRectScene(b.x - (b.largeur / 2) * cos, b.z + (b.largeur / 2) * sin, LARGEUR_LIMITE_M, b.profondeur, b.angle));
    if ((b.nbTroncons ?? 1) > 1) {
      // Axe de la longueur de la serre en repère de scène : (−sin, −cos).
      const d = b.profondeur / 2;
      poser(coinsRectScene(b.x + d * sin, b.z + d * cos, b.largeur, LARGEUR_LIMITE_M, b.angle));
      poser(coinsRectScene(b.x - d * sin, b.z - d * cos, b.largeur, LARGEUR_LIMITE_M, b.angle));
    }
  }
  return limites;
}

/**
 * Géométrie à partir de ses sommets, de leurs normales et, si elle est indexée, de ses triangles.
 * Arceau, bâche et bout sont écrits ici plutôt que pris à TorusGeometry, CylinderGeometry et
 * CircleGeometry (T46) : mêmes sommets, mêmes triangles, et ces classes de three ne pèsent plus dans la vue 3D.
 */
function geometrieDe(positions: readonly number[], normales: readonly number[], index?: readonly number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normales, 3));
  if (index !== undefined) g.setIndex([...index]);
  return g;
}

/** Grille indexée de `c` × `r` quadrilatères (deux triangles chacun, enroulés comme ceux de three) ; `sommet(i, j)` rend la position et la normale. */
function grille(c: number, r: number, sommet: (i: number, j: number) => readonly number[]): BufferGeometry {
  const positions: number[] = [];
  const normales: number[] = [];
  const index: number[] = [];
  const n = (i: number, j: number): number => j * (c + 1) + i;
  for (let j = 0; j <= r; j += 1) {
    for (let i = 0; i <= c; i += 1) {
      const [px = 0, py = 0, pz = 0, nx = 0, ny = 0, nz = 0] = sommet(i, j);
      positions.push(px, py, pz);
      normales.push(nx, ny, nz);
      if (i < c && j < r) index.push(n(i, j + 1), n(i, j), n(i + 1, j + 1), n(i, j), n(i + 1, j), n(i + 1, j + 1));
    }
  }
  return geometrieDe(positions, normales, index);
}

/** T130 : épaisseur d'un tube d'arceau (m). */
const SECTION_ARCEAU_M = 0.06;
/**
 * T130 : le rayon du tube de l'arceau unité pour que, mis à la largeur des chapelles de la ferme, il fasse environ 6 cm. Une seule
 * géométrie pour toutes : la largeur retenue est au milieu (géométrique) de la plus étroite et de la plus large.
 */
export function rayonArceau(largeurs: readonly number[]): number {
  const milieu = largeurs.length === 0 ? 8 : Math.sqrt(Math.min(...largeurs) * Math.max(...largeurs));
  return SECTION_ARCEAU_M / 2 / Math.max(1, milieu);
}

/**
 * Un arceau : demi-cercle de rayon 0,5 dans le plan x-y (de x = −0,5 à 0,5, jusqu'à y = 0,5), tube
 * fin. L'échelle (largeur, 2 × hauteur, ~) en fait l'arceau d'une chapelle. Sans `rayon`, le demi-tore de TorusGeometry(0,5, 0,008, 3, 8, π).
 */
export function geometrieArceau(segments = 8, rayon = 0.008): BufferGeometry {
  return grille(segments, 3, (i, j) => {
    const u = (i * Math.PI) / segments;
    const v = (j * 2 * Math.PI) / 3;
    const nx = Math.cos(v) * Math.cos(u);
    const ny = Math.cos(v) * Math.sin(u);
    const nz = Math.sin(v);
    return [0.5 * Math.cos(u) + rayon * nx, 0.5 * Math.sin(u) + rayon * ny, rayon * nz, nx, ny, nz];
  });
}

/**
 * La bâche d'une chapelle : demi-cylindre ouvert de rayon 0,5, de longueur 1 selon z (de −0,5 à
 * 0,5), face extérieure en avant. Échelle (largeur, 2 × hauteur, profondeur). Le demi-cylindre ouvert
 * de CylinderGeometry(0,5, 0,5, 1, 10, 1, true, 0, π), son axe (y) tourné vers z.
 */
export function geometrieBache(segments = 10): BufferGeometry {
  return grille(segments, 1, (i, j) => {
    const t = (i * Math.PI) / segments;
    return [0.5 * Math.cos(t), 0.5 * Math.sin(t), j - 0.5, Math.cos(t), Math.sin(t), 0];
  });
}

/** Le bout d'un tunnel : demi-disque de rayon 0,5 dans le plan x-y, face vers +z, en éventail de 10 triangles (ceux de CircleGeometry). */
export function geometrieBout(segments = 10): BufferGeometry {
  const positions = [0, 0, 0];
  const index: number[] = [];
  for (let k = 0; k <= segments; k += 1) {
    positions.push(0.5 * Math.cos((k * Math.PI) / segments), 0.5 * Math.sin((k * Math.PI) / segments), 0);
    if (k > 0) index.push(k, k + 1, 0);
  }
  return geometrieDe(positions, positions.map((_, i) => (i % 3 === 2 ? 1 : 0)), index);
}

/**
 * T102 : la bâche d'une chapelle avec ses deux bouts fermés, en UNE géométrie (un seul appel de dessin pour toutes les bâches : celui
 * que le détail des serres ajoute au maillage de structure est ainsi compensé). Le demi-cylindre de `geometrieBache` et, à z = ±0,5, le
 * demi-disque de `geometrieBout` (face vers l'extérieur : +z au bout nord, −z au bout sud). L'échelle (largeur, 2 × hauteur, profondeur)
 * place les bouts aux pignons. T122b : `segments` : l'arrondi, plus fin en « Belle » (les arceaux aussi).
 */
export function geometrieBacheFermee(segments = 10): BufferGeometry {
  const bache = geometrieBache(segments);
  const bout = geometrieBout(segments);
  const positions = [...bache.getAttribute('position').array];
  const normales = [...bache.getAttribute('normal').array];
  const index = [...(bache.getIndex()?.array ?? [])];
  const pb = bout.getAttribute('position').array;
  const ib = [...(bout.getIndex()?.array ?? [])];
  for (const sens of [1, -1]) {
    const debut = positions.length / 3;
    for (let i = 0; i < pb.length; i += 3) {
      positions.push(pb[i] ?? 0, pb[i + 1] ?? 0, sens * 0.5);
      normales.push(0, 0, sens);
    }
    // Vers −z, le sens des triangles est inversé pour que la face regarde vers l'extérieur.
    for (let k = 0; k < ib.length; k += 3) {
      const [a = 0, b = 0, c = 0] = [ib[k], ib[k + 1], ib[k + 2]];
      index.push(...(sens === 1 ? [a, b, c] : [a, c, b]).map((v) => v + debut));
    }
  }
  bache.dispose();
  bout.dispose();
  return geometrieDe(positions, normales, index);
}

/**
 * Une planche : le cube unité centré de BoxGeometry (mêmes matrices d'instance) sans la face du
 * dessous, que la caméra ne voit jamais (au-dessus du sol) : 10 triangles au lieu de 12, normales
 * par face comme le cube.
 */
export function geometriePlanche(): BufferGeometry {
  const h = 0.5;
  // Chaque face : sa normale, puis quatre coins enroulés dans le sens direct vu de l'extérieur.
  const faces: readonly (readonly [readonly number[], readonly number[]])[] = [
    [[0, 1, 0], [-h, h, h, h, h, h, h, h, -h, -h, h, -h]], // dessus
    [[1, 0, 0], [h, -h, h, h, -h, -h, h, h, -h, h, h, h]], // +x
    [[-1, 0, 0], [-h, -h, -h, -h, -h, h, -h, h, h, -h, h, -h]], // -x
    [[0, 0, 1], [-h, -h, h, h, -h, h, h, h, h, -h, h, h]], // +z
    [[0, 0, -1], [h, -h, -h, -h, -h, -h, -h, h, -h, h, h, -h]], // -z
  ];
  const positions: number[] = [];
  const normales: number[] = [];
  for (const [n, c] of faces) {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      positions.push(c[3 * k] ?? 0, c[3 * k + 1] ?? 0, c[3 * k + 2] ?? 0);
      normales.push(n[0] ?? 0, n[1] ?? 0, n[2] ?? 0);
    }
  }
  return geometrieDe(positions, normales);
}

/** Les murs d'un volume simple : un cube unité, posé par l'échelle. */
export function geometrieMurs(): BufferGeometry {
  return new BoxGeometry();
}

/**
 * Le toit d'un volume simple : un prisme à deux pans, de −0,5 à 0,5 en x et en z, du faîtage
 * (y = 1, selon z) à l'égout (y = 0). Échelle (largeur, hauteur du toit, profondeur).
 */
export function geometrieToit(): BufferGeometry {
  // Sections triangulaires en x = ±... : la section est dans le plan x-y, le faîtage court selon z.
  const a = [-0.5, 0, -0.5] as const;
  const b = [0.5, 0, -0.5] as const;
  const c = [0, 1, -0.5] as const;
  const d = [-0.5, 0, 0.5] as const;
  const e = [0.5, 0, 0.5] as const;
  const f = [0, 1, 0.5] as const;
  const sommets = [
    // Pignons.
    ...a, ...c, ...b,
    ...d, ...e, ...f,
    // Pan gauche.
    ...a, ...d, ...f, ...a, ...f, ...c,
    // Pan droit.
    ...b, ...c, ...f, ...b, ...f, ...e,
  ];
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(sommets, 3));
  g.computeVertexNormals();
  return g;
}
