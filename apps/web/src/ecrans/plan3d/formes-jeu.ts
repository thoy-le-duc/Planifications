/**
 * T101 (direction artistique « jeu vidéo propre ») — les formes qui remplacent les boîtes : la planche bombée (une butte de terre
 * biseautée), les murs d'un volume (bardage, fenêtres et porte suggérés par des couleurs par sommet, sans texture) et le toit
 * à deux pans, plus clair au faîtage. Chaque forme est unique et partagée ; seule l'échelle de l'instance change. Pur : three
 * seulement pour la géométrie, testable sous Node.
 */
import { BufferGeometry, Float32BufferAttribute } from 'three';

type V3 = readonly [number, number, number];

/** Construit une géométrie non indexée, normales par face, couleurs par sommet (blanc par défaut). */
class Constructeur {
  readonly positions: number[] = [];
  readonly couleurs: number[] = [];
  /** Un triangle, enroulé dans le sens direct vu de l'extérieur. */
  triangle(a: V3, b: V3, c: V3, teinte: number): void {
    for (const p of [a, b, c]) {
      this.positions.push(...p);
      this.couleurs.push(teinte, teinte, teinte);
    }
  }
  quad(a: V3, b: V3, c: V3, d: V3, teinte: number): void {
    this.triangle(a, b, c, teinte);
    this.triangle(a, c, d, teinte);
  }
  geometrie(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.couleurs, 3));
    g.computeVertexNormals();
    return g;
  }
}

/** Biseau de la planche : part de la largeur (z) et de la hauteur (y) réservée au chanfrein de la butte. */
const BISEAU_LARGEUR = 0.2;
const BISEAU_HAUTEUR = 0.35;

/**
 * La planche : une butte de terre, cube unité (de −0,5 à 0,5) sans dessous, dont les arêtes de dessus sont chanfreinées sur la
 * largeur et dont les bouts sont inclinés. Plus clair sur le dessus, plus sombre au pied. 28 triangles.
 */
export function geometrieButte(): BufferGeometry {
  const c = new Constructeur();
  const h = 0.5;
  const b = h - BISEAU_LARGEUR; // début du chanfrein, en z
  const e = h - BISEAU_LARGEUR; // et en x : le bout s'incline aussi
  const y0 = -h;
  const y1 = h - BISEAU_HAUTEUR; // pied du chanfrein
  const y2 = h;
  // Dessus (plat), chanfreins le long, chanfreins aux bouts, flancs verticaux sous le chanfrein.
  c.quad([-e, y2, b], [e, y2, b], [e, y2, -b], [-e, y2, -b], 1);
  c.quad([-e, y2, b], [-h, y1, h], [h, y1, h], [e, y2, b], 0.92); // chanfrein +z
  c.quad([e, y2, -b], [h, y1, -h], [-h, y1, -h], [-e, y2, -b], 0.92); // chanfrein −z
  c.quad([e, y2, b], [h, y1, h], [h, y1, -h], [e, y2, -b], 0.92); // chanfrein +x
  c.quad([-e, y2, -b], [-h, y1, -h], [-h, y1, h], [-e, y2, b], 0.92); // chanfrein −x
  c.quad([-h, y0, h], [h, y0, h], [h, y1, h], [-h, y1, h], 0.78); // flanc +z
  c.quad([h, y0, -h], [-h, y0, -h], [-h, y1, -h], [h, y1, -h], 0.78); // flanc −z
  c.quad([h, y0, h], [h, y0, -h], [h, y1, -h], [h, y1, h], 0.78); // flanc +x
  c.quad([-h, y0, -h], [-h, y0, h], [-h, y1, h], [-h, y1, -h], 0.78); // flanc −x
  return c.geometrie();
}

/** Fenêtres et porte : sombres, posées juste devant le mur (décalage en unités du cube, minuscule). */
const SAILLIE = 0.0015;
const TEINTE_VITRE = 0.2;
const TEINTE_PORTE = 0.32;
const TEINTE_SOUBASSEMENT = 0.8;
const TEINTE_PLANCHE = 0.94;

/**
 * Les murs d'un volume simple : un cube unité (de −0,5 à 0,5) dont chaque face porte un bandeau de fenêtres sombres et, sur la
 * face +z, une porte ; un soubassement plus sombre au pied et des lames de bardage plus claires/foncées en alternance. Tout est
 * en couleurs par sommet, que la couleur de l'instance (la teinte des murs) multiplie. 176 triangles environ.
 */
export function geometrieMursBatis(): BufferGeometry {
  const c = new Constructeur();
  const h = 0.5;
  /** Une face : origine du coin bas gauche, axes u (vers la droite) et v (vers le haut), normale n ; couleur de base 1. */
  const face = (o: V3, u: V3, v: V3, n: V3, fenetres: number, porte: boolean): void => {
    const p = (s: number, t: number, d = 0): V3 => [o[0] + u[0] * s + v[0] * t + n[0] * d, o[1] + u[1] * s + v[1] * t + n[1] * d, o[2] + u[2] * s + v[2] * t + n[2] * d];
    // Le mur : soubassement, puis le corps en lames alternées.
    c.quad(p(0, 0), p(1, 0), p(1, 0.12), p(0, 0.12), TEINTE_SOUBASSEMENT);
    const lames = 10;
    for (let k = 0; k < lames; k += 1) c.quad(p(k / lames, 0.12), p((k + 1) / lames, 0.12), p((k + 1) / lames, 1), p(k / lames, 1), k % 2 === 0 ? 1 : TEINTE_PLANCHE);
    // Fenêtres : un bandeau, des carreaux séparés.
    for (let k = 0; k < fenetres; k += 1) {
      const s0 = 0.08 + (k * 0.84) / fenetres + 0.015;
      const s1 = 0.08 + ((k + 1) * 0.84) / fenetres - 0.015;
      c.quad(p(s0, 0.5, SAILLIE), p(s1, 0.5, SAILLIE), p(s1, 0.78, SAILLIE), p(s0, 0.78, SAILLIE), TEINTE_VITRE);
    }
    if (porte) c.quad(p(0.4, 0, SAILLIE), p(0.6, 0, SAILLIE), p(0.6, 0.58, SAILLIE), p(0.4, 0.58, SAILLIE), TEINTE_PORTE);
  };
  face([-h, -h, h], [1, 0, 0], [0, 1, 0], [0, 0, 1], 3, true); // +z
  face([h, -h, -h], [-1, 0, 0], [0, 1, 0], [0, 0, -1], 3, false); // −z
  face([h, -h, h], [0, 0, -1], [0, 1, 0], [1, 0, 0], 3, false); // +x
  face([-h, -h, -h], [0, 0, 1], [0, 1, 0], [-1, 0, 0], 3, false); // −x
  // Le dessus, caché par le toit : un couvercle, pour qu'aucun jour ne se voie sous l'avancée.
  c.quad([-h, h, h], [h, h, h], [h, h, -h], [-h, h, -h], 0.8);
  return c.geometrie();
}

/**
 * Le toit : prisme à deux pans, de −0,5 à 0,5 en x et en z, du faîtage (y = 1, selon z) à l'égout (y = 0), les pans plus clairs
 * vers le faîtage. L'échelle de l'instance le fait déborder des murs. Pignons fermés.
 */
export function geometrieToitJeu(): BufferGeometry {
  const c = new Constructeur();
  const h = 0.5;
  const egout = 0.82;
  const faite = 1;
  const a: V3 = [-h, 0, -h];
  const b: V3 = [h, 0, -h];
  const f0: V3 = [0, 1, -h];
  const d: V3 = [-h, 0, h];
  const e: V3 = [h, 0, h];
  const f1: V3 = [0, 1, h];
  c.triangle(a, f0, b, 0.7);
  c.triangle(d, e, f1, 0.7);
  // Pans : l'égout plus sombre, le faîtage clair (dégradé par sommet).
  const pan = (p0: V3, p1: V3, p2: V3, p3: V3): void => {
    const t = (p: V3): number => (p[1] > 0.5 ? faite : egout);
    for (const [x, y, z] of [[p0, p1, p2], [p0, p2, p3]] as const) {
      for (const p of [x, y, z]) {
        c.positions.push(...p);
        c.couleurs.push(t(p), t(p), t(p));
      }
    }
  };
  pan(a, d, f1, f0);
  pan(b, f0, f1, e);
  return c.geometrie();
}
