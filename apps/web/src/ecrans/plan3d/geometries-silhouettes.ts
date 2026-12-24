/**
 * T122a — les plants vus de près : une géométrie par silhouette (./silhouettes.ts) et par qualité, produite par le code (aucun
 * modèle ni image d'un tiers), partagée par toutes les instances. Style « jeu de ferme » : feuilles en rubans courbes, larges et
 * nettes, fruits ronds, sans texture. three seul, testable sous Node.
 *
 * Un sommet = `ancre` + `position` : l'ancre vit dans le gabarit du plant (x et z de −0,5 à 0,5 de sa largeur, y de 0 à 1 de sa
 * hauteur) ; la position s'y ajoute, soit dans le même gabarit (une salade grossit d'un bloc), soit en mètres (`partie.w` = 1 :
 * une feuille ou un fruit de tomate garde ses proportions sur un plant de 3 m). `partie` = (sorte, seuil, retard, en mètres) :
 *   sorte   feuille (teintée par l'espèce), fruit (idem, du vert à sa couleur), bois (couleur du sommet), fleur (idem, en fleur) ;
 *   seuil   part de la croissance (0 à 1) à partir de laquelle l'organe apparaît : le jeune plant n'a que deux feuilles ;
 *   retard  un fruit en retard mûrit après les autres.
 * Les normales sont bombées (vers l'extérieur du plant) : un feuillage doux sous n'importe quelle lumière.
 */
import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { DetailPlant } from './geometries-plants.ts';
import type { Silhouette } from './silhouettes.ts';

/** Un organe s'ouvre un peu avant son seuil, entier juste après ; à croissance nulle (repos), aucune feuille. Même règle dans le nuanceur. */
export const OUVERTURE = [-0.14, 0.02] as const;
export function ouverture(seuil: number, croissance: number): number {
  if (croissance <= 0) return 0;
  const t = Math.min(1, Math.max(0, (croissance - seuil - OUVERTURE[0]) / (OUVERTURE[1] - OUVERTURE[0])));
  return t * t * (3 - 2 * t);
}

export const PARTIE = { feuille: 0, fruit: 1, bois: 2, fleur: 3 } as const;
/** Triangles d'un plant, au plus. */
export const TRIANGLES_SILHOUETTE_MAX: Readonly<Record<DetailPlant, number>> = { belle: 650, champ: 160 };

type V3 = readonly [number, number, number];
const plus = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const fois = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const unite = (a: V3): V3 => {
  const n = Math.hypot(...a);
  return n < 1e-9 ? [0, 1, 0] : fois(a, 1 / n);
};
const croix = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const TAU = 2 * Math.PI;
/** Angle d'or : des feuilles successives qui ne se cachent pas, comme sur une vraie tige. */
const OR = 2.39996;

interface Organe {
  readonly ancre?: V3;
  readonly sorte?: number;
  readonly seuil?: number;
  readonly retard?: number;
  /** La position est en mètres (sinon dans le gabarit du plant). */
  readonly metres?: boolean;
}

interface Feuille extends Organe {
  /** Direction au sol (radians), longueur, demi-largeur la plus grande. */
  readonly az: number;
  readonly l: number;
  readonly w: number;
  /** Élévation à la base et à la pointe (radians) : la feuille se courbe de l'une à l'autre. */
  readonly e0: number;
  readonly e1: number;
  readonly n?: number;
  /** Creux de la nervure, en part de la demi-largeur ; 0 : un ruban plat (deux fois moins de triangles). */
  readonly pli?: number;
  /** Part de la longueur où la feuille est la plus large (0 à 1) et largeur à la base (part de w). */
  readonly ventre?: number;
  readonly base?: number;
  /** Teinte à la base et à la pointe : un gris qui multiplie la couleur de l'espèce, ou une couleur pleine. */
  readonly t0?: V3;
  readonly t1?: V3;
  /** Bord ondulé, en part de la demi-largeur. */
  readonly onde?: number;
  readonly part?: V3;
}

const SOMBRE: V3 = [0.5, 0.56, 0.5];
const CLAIR: V3 = [1.12, 1.1, 0.95];
const TIGE: V3 = [0.8, 0.95, 0.65];

class Plante {
  readonly positions: number[] = [];
  readonly normales: number[] = [];
  readonly teintes: number[] = [];
  readonly ancres: number[] = [];
  readonly parties: number[] = [];
  /** Fruits (ou racines, pommes, fleurs récoltées) du plant. */
  fruits = 0;

  private sommet(o: Organe, p: V3, n: V3, t: V3): void {
    this.positions.push(...p);
    this.normales.push(...unite(n));
    this.teintes.push(...t);
    this.ancres.push(...(o.ancre ?? [0, 0, 0]));
    this.parties.push(o.sorte ?? PARTIE.feuille, o.seuil ?? 0, o.retard ?? 0, o.metres === true ? 1 : 0);
  }
  tri(o: Organe, a: readonly [V3, V3, V3], b: readonly [V3, V3, V3], c: readonly [V3, V3, V3]): void {
    for (const [p, n, t] of [a, b, c]) this.sommet(o, p, n, t);
  }

  /** Une feuille : un ruban courbe de `n` tronçons, pointu au bout, plié ou non le long de sa nervure. */
  feuille(f: Feuille): this {
    const n = f.n ?? 3;
    const pli = f.pli ?? 0;
    const ventre = f.ventre ?? 0.5;
    const base = f.base ?? 0.25;
    const t0 = f.t0 ?? SOMBRE;
    const t1 = f.t1 ?? CLAIR;
    const cote: V3 = [-Math.sin(f.az), 0, Math.cos(f.az)];
    const dehors: V3 = [Math.cos(f.az), 0, Math.sin(f.az)];
    let p: V3 = f.part ?? [0, 0, 0];
    const rangs: { m: V3; g: V3; d: V3; nm: V3; ng: V3; nd: V3; t: V3; bord: V3 }[] = [];
    for (let i = 0; i <= n; i += 1) {
      const s = i / n;
      const el = f.e0 + (f.e1 - f.e0) * s;
      const dir: V3 = [dehors[0] * Math.cos(el), Math.sin(el), dehors[2] * Math.cos(el)];
      if (i > 0) p = plus(p, dir, f.l / n);
      const profil = s < ventre ? base + (1 - base) * Math.sin(((s / ventre) * Math.PI) / 2) : Math.cos((((s - ventre) / (1 - ventre)) * Math.PI) / 2) ** 0.7;
      const w = i === n ? 0 : f.w * profil;
      const haut = unite(croix(cote, dir));
      const dessus = haut[1] < 0 ? fois(haut, -1) : haut;
      const onde = (f.onde ?? 0) * f.w * (i % 2 === 0 ? 1 : -1);
      const leve = pli * w;
      // Normale bombée : le dessus de la feuille, vers l'extérieur du plant et vers le ciel ; les bords s'écartent.
      const nm = plus(plus(fois(dessus, 0.55), dehors, 0.35), [0, 1, 0], 0.45);
      const t: V3 = [t0[0] + (t1[0] - t0[0]) * s, t0[1] + (t1[1] - t0[1]) * s, t0[2] + (t1[2] - t0[2]) * s];
      rangs.push({
        m: p,
        g: plus(plus(p, cote, w), dessus, leve + (w > 0 ? onde : 0)),
        d: plus(plus(p, cote, -w), dessus, leve - (w > 0 ? onde : 0)),
        nm,
        ng: plus(nm, cote, 0.4),
        nd: plus(nm, cote, -0.4),
        t: pli > 0 ? fois(t, 1.1) : t,
        bord: pli > 0 ? fois(t, 0.96) : t,
      });
    }
    for (let i = 0; i < n; i += 1) {
      const a = rangs[i];
      const b = rangs[i + 1];
      if (a === undefined || b === undefined) continue;
      const pointe = i === n - 1;
      if (pli > 0) {
        this.tri(f, [a.m, a.nm, a.t], [b.m, b.nm, b.t], [a.g, a.ng, a.bord]);
        this.tri(f, [a.m, a.nm, a.t], [a.d, a.nd, a.bord], [b.m, b.nm, b.t]);
        if (!pointe) {
          this.tri(f, [a.g, a.ng, a.bord], [b.m, b.nm, b.t], [b.g, b.ng, b.bord]);
          this.tri(f, [a.d, a.nd, a.bord], [b.d, b.nd, b.bord], [b.m, b.nm, b.t]);
        }
      } else {
        this.tri(f, [a.g, a.ng, a.t], [a.d, a.nd, a.t], [b.g, b.ng, b.t]);
        if (!pointe) this.tri(f, [a.d, a.nd, a.t], [b.d, b.nd, b.t], [b.g, b.ng, b.t]);
      }
    }
    return this;
  }

  /** Une feuille ronde et lobée (concombre, courgette, kiwi, fraisier) : un éventail de `n` lobes autour de sa nervure, un peu en coupe. */
  palme(o: Organe & { readonly centre: V3; readonly az: number; readonly r: number; readonly pente: number; readonly n: number; readonly creux?: number; readonly etroit?: number; readonly t0?: V3; readonly t1?: V3 }): this {
    const u: V3 = [Math.cos(o.az) * Math.cos(o.pente), Math.sin(o.pente), Math.sin(o.az) * Math.cos(o.pente)];
    const v: V3 = [-Math.sin(o.az), 0, Math.cos(o.az)];
    const haut0 = unite(croix(v, u));
    const haut = haut0[1] < 0 ? fois(haut0, -1) : haut0;
    const nc = plus(fois(haut, 0.8), [0, 1, 0], 0.4);
    const bord = (i: number): readonly [V3, V3, V3] => {
      const a = Math.PI * (-0.86 + (1.72 * i) / o.n);
      const r = o.r * (i % 2 === 0 ? 1 : 1 - (o.creux ?? 0.22)) * (0.82 + 0.18 * Math.cos(a));
      const p = plus(plus(plus(o.centre, u, r * Math.cos(a)), v, r * Math.sin(a) * (o.etroit ?? 1)), haut, o.r * (i % 2 === 0 ? -0.12 : 0.1));
      return [p, plus(plus(nc, u, 0.35 * Math.cos(a)), v, 0.35 * Math.sin(a)), o.t1 ?? CLAIR];
    };
    const c: readonly [V3, V3, V3] = [o.centre, nc, o.t0 ?? [0.82, 0.88, 0.74]];
    for (let i = 0; i < o.n; i += 1) this.tri(o, c, bord(i), bord(i + 1));
    return this;
  }

  /** Une boule (ou un fuseau) lisse : rayons (x, y, z), `seg` méridiens, `bandes` de latitude. `haut` éclaircit le dessus. */
  boule(o: Organe & { readonly centre: V3; readonly r: V3; readonly seg: number; readonly bandes: number; readonly t?: V3; readonly pied?: number }): this {
    if (o.sorte === PARTIE.fruit) this.fruits += 1;
    const t = o.t ?? [1, 1, 1];
    const s = (i: number, j: number): readonly [V3, V3, V3] => {
      const a = (Math.PI * i) / o.bandes;
      const b = (TAU * j) / o.seg;
      const d: V3 = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
      return [[o.centre[0] + d[0] * o.r[0], o.centre[1] + d[1] * o.r[1], o.centre[2] + d[2] * o.r[2]], [d[0] / o.r[0], d[1] / o.r[1], d[2] / o.r[2]], fois(t, (o.pied ?? 0.8) + (1.08 - (o.pied ?? 0.8)) * (0.5 + d[1] / 2))];
    };
    for (let j = 0; j < o.seg; j += 1) {
      for (let i = 0; i < o.bandes; i += 1) {
        if (i > 0) this.tri(o, s(i, j), s(i, j + 1), s(i + 1, j));
        if (i < o.bandes - 1) this.tri(o, s(i, j + 1), s(i + 1, j + 1), s(i + 1, j));
      }
    }
    return this;
  }

  /** Une tige droite à `n` pans, de `a` à `b` (dans le même repère que l'organe), de rayon r0 à r1. */
  tige(o: Organe & { readonly a: V3; readonly b: V3; readonly r0: number; readonly r1: number; readonly n?: number; readonly t0?: V3; readonly t1?: V3 }): this {
    const n = o.n ?? 3;
    const axe = unite(plus(o.b, o.a, -1));
    const u = unite(croix(axe, Math.abs(axe[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const v = croix(axe, u);
    const pt = (c: V3, r: number, i: number, t: V3): readonly [V3, V3, V3] => {
      const d = plus(fois(u, Math.cos((TAU * i) / n)), v, Math.sin((TAU * i) / n));
      return [plus(c, d, r), d, t];
    };
    const t0 = o.t0 ?? TIGE;
    const t1 = o.t1 ?? t0;
    for (let i = 0; i < n; i += 1) {
      this.tri(o, pt(o.a, o.r0, i, t0), pt(o.b, o.r1, i, t1), pt(o.a, o.r0, i + 1, t0));
      if (o.r1 > 0) this.tri(o, pt(o.a, o.r0, i + 1, t0), pt(o.b, o.r1, i, t1), pt(o.b, o.r1, i + 1, t1));
    }
    return this;
  }

  geometrie(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normales, 3));
    g.setAttribute('teinte', new Float32BufferAttribute(this.teintes, 3));
    g.setAttribute('ancre', new Float32BufferAttribute(this.ancres, 3));
    g.setAttribute('partie', new Float32BufferAttribute(this.parties, 4));
    return g;
  }
}

/** Suite de nombres de 0 à 1, toujours la même (petites irrégularités d'un modèle, sans hasard). */
function suite(graine: number): () => number {
  let s = graine;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

const JAUNE_FLEUR: V3 = [0.98, 0.72, 0.06];
const BLANC: V3 = [0.95, 0.95, 0.9];
const FICELLE: V3 = [0.72, 0.66, 0.5];
const BOIS: V3 = [0.32, 0.2, 0.11];

/** `b` : vrai en « Belle » ; sinon la même plante avec moins de feuilles et de facettes. */
const CONSTRUCTEURS: Readonly<Record<Silhouette, (p: Plante, b: boolean) => void>> = {
  /** Palissée sur sa ficelle : des feuilles composées de folioles dentées, des grappes de fruits de 7 cm, les plus basses mûres d'abord. */
  tomate: (p, b) => {
    const h = suite(11);
    p.tige({ sorte: PARTIE.bois, a: [0, 0, 0], b: [0, 1.04, 0], r0: 0.012, r1: 0.012, t0: FICELLE });
    p.tige({ a: [0, 0, 0], b: [0, 0.97, 0], r0: 0.035, r1: 0.016, t0: [0.62, 0.78, 0.5], t1: [0.95, 1, 0.7] });
    const n = b ? 9 : 8;
    for (let i = 0; i < n; i += 1) {
      const s = i / (n - 1);
      const az = i * OR;
      const l = (b ? 0.42 : 0.48) * (1 - 0.4 * s) * (0.9 + 0.2 * h());
      const o = { ancre: [0, 0.1 + 0.86 * s, 0] as V3, seuil: i < 3 ? 0 : 0.55 * s, metres: true };
      const e0 = 0.55 + 0.35 * s;
      if (b) {
        // T130 : la feuille composée, un pétiole fin et cinq folioles découpées (14 à 20 cm) : aucun grand aplat au premier plan.
        p.feuille({ ...o, az, l, w: 0.007, e0, e1: -0.75, n: 1, base: 1 });
        for (const [q, cote] of [[0.45, -1], [0.45, 1], [0.76, -1], [0.76, 1], [1, 0]] as const) {
          const el = e0 + ((-0.75 - e0) * q) / 2;
          // Des folioles de 14 cm au plus : aucune ne traverse l'allée.
          const r = 0.07 * (1.05 - 0.3 * s);
          const d = l * q * Math.cos(el);
          const lateral = cote * r * 0.6;
          const centre: V3 = [Math.cos(az) * d - Math.sin(az) * lateral, l * q * Math.sin(el), Math.sin(az) * d + Math.cos(az) * lateral];
          p.palme({ ...o, centre, az: az + cote * 0.9, r, pente: -0.35 - 0.35 * h(), n: 5, creux: 0.16, etroit: 0.66, t0: [0.62, 0.68, 0.56], t1: [1.02 + 0.14 * h(), 1.08, 0.9] });
        }
      } else {
        // De loin : le pétiole et deux folioles plus larges, sans grand aplat non plus.
        p.feuille({ ...o, az, l, w: 0.007, e0, e1: -0.75, n: 1, base: 1 });
        for (const c of [-1, 1]) {
          const d = l * 0.7 * Math.cos(e0 * 0.4);
          p.palme({ ...o, centre: [Math.cos(az) * d - Math.sin(az) * c * 0.07, l * 0.7 * Math.sin(e0 * 0.4), Math.sin(az) * d + Math.cos(az) * c * 0.07], az: az + c * 0.9, r: 0.13 * (1.1 - 0.3 * s), pente: -0.6, n: 4, creux: 0.16, etroit: 0.6, t0: [0.62, 0.68, 0.56], t1: [1.08, 1.08, 0.9] });
        }
      }
    }
    const grappes = b ? 4 : 3;
    for (let g = 0; g < grappes; g += 1) {
      const y = 0.16 + (0.6 * g) / (grappes - 1);
      const az = g * OR + 0.9;
      const o = { ancre: [Math.cos(az) * 0.08, y, Math.sin(az) * 0.08] as V3, metres: true, retard: g / grappes, seuil: 0.2 };
      for (let k = 0; k < (b ? (g === 0 ? 3 : 2) : 2); k += 1) {
        const c: V3 = [Math.cos(az) * (0.12 + 0.035 * (k % 2)) - Math.sin(az) * 0.055 * (k - 1), -0.058 * k, Math.sin(az) * (0.12 + 0.035 * (k % 2)) + Math.cos(az) * 0.055 * (k - 1)];
        // T130 : 7 cm (6 à 8 avec la taille tirée pour le plant), ronds de près.
        p.boule({ ...o, sorte: PARTIE.fruit, centre: c, r: [b ? 0.036 : 0.035, 0.035, b ? 0.036 : 0.035], seg: b ? 7 : 5, bandes: b ? 4 : 2 });
      }
      p.palme({ ...o, sorte: PARTIE.fleur, ancre: [Math.cos(az) * 0.1, Math.min(0.97, y + 0.2), Math.sin(az) * 0.1], centre: [Math.cos(az) * 0.12, 0, Math.sin(az) * 0.12], az, r: 0.024, pente: 0.2, n: b ? 3 : 2, t0: [0.95, 0.6, 0.05], t1: JAUNE_FLEUR });
    }
  },

  /** Palissé : de grandes feuilles rondes et anguleuses au bout de leur pétiole, de longs fruits qui pendent. */
  concombre: (p, b) => {
    p.tige({ sorte: PARTIE.bois, a: [0, 0, 0], b: [0, 1.04, 0], r0: 0.012, r1: 0.012, t0: FICELLE });
    p.tige({ a: [0, 0, 0], b: [0, 0.97, 0], r0: 0.03, r1: 0.015, t0: TIGE });
    const n = b ? 16 : 9;
    for (let i = 0; i < n; i += 1) {
      const s = i / (n - 1);
      const az = i * OR;
      const l = 0.24 * (1 - 0.4 * s);
      const o = { ancre: [0, 0.08 + 0.88 * s, 0] as V3, seuil: i < 2 ? 0 : 0.55 * s, metres: true };
      const c: V3 = [Math.cos(az) * l, l * 0.45, Math.sin(az) * l];
      p.tige({ ...o, a: [0, 0, 0], b: c, r0: 0.008, r1: 0.006, n: b ? 3 : 2 });
      p.palme({ ...o, centre: c, az, r: 0.21 * (1 - 0.38 * s), pente: -0.5, n: b ? 9 : 5, creux: 0.2 });
    }
    const f = b ? 6 : 4;
    for (let g = 0; g < f; g += 1) {
      const az = g * OR + 1.2;
      const o = { ancre: [Math.cos(az) * 0.12, 0.2 + (0.6 * g) / f, Math.sin(az) * 0.12] as V3, metres: true, seuil: 0.25 };
      p.boule({ ...o, sorte: PARTIE.fruit, centre: [Math.cos(az) * 0.1, -0.13, Math.sin(az) * 0.1], r: [0.026, 0.14, 0.026], seg: b ? 6 : 4, bandes: b ? 4 : 2, pied: 1.05, retard: g / f / 2 });
      p.palme({ ...o, sorte: PARTIE.fleur, centre: [Math.cos(az) * 0.14, 0.1, Math.sin(az) * 0.14], az, r: 0.035, pente: 0.3, n: b ? 5 : 2, t0: [0.95, 0.6, 0.05], t1: JAUNE_FLEUR });
    }
  },

  /** Une rosette : trois étages de feuilles bouclées, de l'extérieur couché au cœur clair et dressé. */
  salade: (p, b) => {
    const h = suite(5);
    const etages = b
      ? ([[7, 0.5, 0.2, 0.15, 0.55, 0], [6, 0.4, 0.19, 0.55, 1, 0.15], [5, 0.3, 0.15, 0.95, 1.5, 0.35]] as const)
      : ([[6, 0.5, 0.23, 0.2, 0.6, 0], [5, 0.36, 0.2, 0.75, 1.25, 0.2]] as const);
    etages.forEach(([n, l, w, e0, e1, seuil], k) => {
      const clair = 1 + 0.13 * k;
      for (let i = 0; i < n; i += 1) p.feuille({ az: (TAU * (i + 0.5 * k)) / n + 0.2 * h(), l: l * (0.92 + 0.16 * h()), w, e0, e1, n: b ? 4 : 2, pli: 0.35, ventre: 0.68, base: 0.4, onde: b ? 0.16 : 0, seuil, t0: fois([0.72, 0.78, 0.62], clair), t1: fois([1.02, 1.02, 0.86], clair) });
    });
    // Étirée au gabarit : une rosette de 1 de large et 1 de haut, le cœur au sommet.
    for (let i = 0; i < p.positions.length; i += 3) p.positions[i + 1] = Math.min(1, Math.max(0, (p.positions[i + 1] ?? 0) * 2.1 + 0.02));
  },

  /** Un panache de feuilles très découpées, en fines plumes, et l'épaule orange de la racine qui sort de terre. */
  carotte: (p, b) => {
    const h = suite(23);
    const n = b ? 13 : 7;
    for (let i = 0; i < n; i += 1) {
      const az = i * OR;
      const dehors = i / n;
      const e0 = 1.5 - 0.5 * dehors;
      const l = 1.02 - 0.2 * dehors - 0.12 * h();
      const seuil = i < 3 ? 0 : 0.5 * dehors;
      p.feuille({ az, l, w: b ? 0.014 : 0.03, e0, e1: e0 - 0.9 - 0.5 * dehors, n: b ? 3 : 2, ventre: 0.5, base: 0.6, seuil });
      // Les plumes : de fines folioles légères, de plus en plus courtes vers la pointe.
      const el = e0 - 0.3;
      for (const [q, k] of b ? ([[0.38, 1], [0.52, 0.95], [0.66, 0.8], [0.8, 0.55]] as const) : ([[0.5, 1], [0.75, 0.7]] as const)) {
        const part: V3 = [Math.cos(az) * Math.cos(el) * l * q, Math.sin(el) * l * q, Math.sin(az) * Math.cos(el) * l * q];
        for (const c of [-1, 1]) p.feuille({ az: az + c * 1.15, part, l: 0.27 * k, w: b ? 0.022 : 0.05, e0: 0.75, e1: 0, n: 1, base: 1, seuil, t0: [0.9, 0.98, 0.78], t1: [1.28, 1.2, 0.95] });
      }
    }
    for (let i = 1; i < p.positions.length; i += 3) p.positions[i] = Math.min(1, p.positions[i] ?? 0);
    p.boule({ sorte: PARTIE.fruit, metres: true, centre: [0, 0.004, 0], r: [0.024, 0.02, 0.024], seg: b ? 7 : 5, bandes: 2 });
  },

  /** Radis, navet, betterave : un bouquet de feuilles dressées sur une racine ronde, à demi sortie de terre. */
  racine: (p, b) => {
    const h = suite(31);
    const n = b ? 8 : 5;
    for (let i = 0; i < n; i += 1) {
      // Des feuilles larges et basses, couchées vers l'extérieur : le collet rouge se voit au milieu.
      const e0 = i < 2 ? 0.95 : 0.7 - 0.2 * h();
      p.feuille({ ancre: [0, 0.12, 0], az: i * OR, l: 0.6 * (1 - 0.14 * h()), w: 0.15, e0, e1: e0 - 0.75, n: b ? 4 : 2, pli: 0.3, ventre: 0.72, base: 0.1, seuil: i < 2 ? 0 : (0.6 * i) / n, t0: [0.75, 0.8, 0.6], onde: b ? 0.1 : 0 });
    }
    p.boule({ sorte: PARTIE.fruit, metres: true, centre: [0, 0.026, 0], r: [0.036, 0.034, 0.036], seg: b ? 9 : 6, bandes: b ? 4 : 3, pied: 0.9 });
  },

  /** De grandes feuilles épaisses et bleutées, étalées, autour d'une pomme serrée qui se forme sur le tard. */
  chou: (p, b) => {
    const etages = b ? ([[7, 0.52, 0.2, 0.2, 0.55, 0], [6, 0.42, 0.19, 0.6, 1.25, 0.2]] as const) : ([[6, 0.52, 0.22, 0.25, 0.6, 0], [4, 0.4, 0.2, 0.7, 1.25, 0.2]] as const);
    etages.forEach(([n, l, w, e0, e1, seuil], k) => {
      for (let i = 0; i < n; i += 1) p.feuille({ az: (TAU * (i + 0.5 * k)) / n, l, w, e0, e1, n: b ? 4 : 2, pli: 0.42, ventre: 0.62, base: 0.3, seuil, onde: b ? 0.06 : 0, t0: [0.68, 0.78, 0.72], t1: fois([1, 1.03, 1], 1 + 0.08 * k) });
    });
    for (let i = 1; i < p.positions.length; i += 3) p.positions[i] = Math.min(1, (p.positions[i] ?? 0) * 1.9);
    p.boule({ sorte: PARTIE.fruit, centre: [0, 0.4, 0], r: [0.23, 0.3, 0.23], seg: b ? 9 : 6, bandes: b ? 5 : 3, seuil: 0.5, pied: 0.72 });
    // Deux feuilles enveloppantes plaquées sur la pomme.
    for (let i = 0; i < (b ? 3 : 0); i += 1) p.feuille({ az: (TAU * i) / 3 + 0.4, part: [Math.cos((TAU * i) / 3 + 0.4) * 0.2, 0.14, Math.sin((TAU * i) / 3 + 0.4) * 0.2], l: 0.58, w: 0.17, e0: 1.25, e1: 2.7, n: 4, pli: 0.2, seuil: 0.6, t0: [0.8, 0.9, 0.8], t1: [1.15, 1.18, 1] });
  },

  /** Un grand bouquet ouvert : larges feuilles découpées au bout de tiges creuses, fleurs jaunes et fruits au pied. */
  courgette: (p, b) => {
    const h = suite(41);
    const n = b ? 12 : 7;
    for (let i = 0; i < n; i += 1) {
      const az = i * OR;
      const dehors = (i + 0.5) / n;
      const r = 0.12 + 0.28 * Math.sqrt(dehors);
      const y = 0.9 - 0.42 * dehors + 0.08 * h();
      const seuil = i > n - 4 ? 0 : 0.6 * (1 - dehors);
      const c: V3 = [Math.cos(az) * r, y, Math.sin(az) * r];
      p.tige({ a: [0, 0.04, 0], b: c, r0: 0.016, r1: 0.011, n: b ? 3 : 2, seuil, t0: [0.75, 0.9, 0.6], t1: [1.05, 1.15, 0.85] });
      p.palme({ centre: c, az, r: 0.21 + 0.04 * h(), pente: -0.3, n: b ? 11 : 6, creux: 0.3, seuil, t0: [0.95, 1.02, 0.9], t1: [0.98, 1, 0.88] });
    }
    const f = b ? 4 : 2;
    for (let i = 0; i < f; i += 1) {
      const az = i * 1.75 + 0.5;
      const o = { ancre: [Math.cos(az) * 0.2, 0.06, Math.sin(az) * 0.2] as V3, metres: true, seuil: 0.3 };
      const dir: V3 = [Math.cos(az), 0.32, Math.sin(az)];
      p.fruits += 1;
      // Le fruit couché vers l'extérieur, la fleur au bout.
      p.tige({ ...o, sorte: PARTIE.fruit, a: [0, 0, 0], b: fois(dir, 0.2), r0: 0.022, r1: 0.034, n: b ? 6 : 4, t0: [0.95, 1.05, 0.85], t1: [1.1, 1.15, 0.95] });
      p.tige({ ...o, sorte: PARTIE.fruit, a: fois(dir, 0.2), b: fois(dir, 0.225), r0: 0.034, r1: 0, n: b ? 6 : 4, t0: [1.2, 1.25, 1] });
      p.palme({ ancre: [Math.cos(az + 0.8) * 0.2, 0.42, Math.sin(az + 0.8) * 0.2], metres: true, seuil: 0.3, sorte: PARTIE.fleur, centre: [0, 0.03, 0], az: az + 0.8, r: 0.085, pente: 0.7, n: b ? 9 : 4, creux: 0.5, t0: [0.9, 0.45, 0.03], t1: JAUNE_FLEUR });
    }
  },

  /** Melon, courges : un tapis de feuilles rondes au ras du sol, et de gros fruits posés dessous. */
  coureuse: (p, b) => {
    const h = suite(47);
    const n = b ? 12 : 7;
    for (let i = 0; i < n; i += 1) {
      const az = i * OR;
      const r = 0.06 + 0.34 * Math.sqrt((i + 0.5) / n);
      const y = 0.55 + 0.4 * h();
      const c: V3 = [Math.cos(az) * r, y, Math.sin(az) * r];
      const seuil = i < 3 ? 0 : (0.6 * i) / n;
      if (b) p.tige({ a: [c[0] * 0.8, 0, c[2] * 0.8], b: c, r0: 0.01, r1: 0.008, seuil });
      p.palme({ centre: c, az: az + h(), r: 0.17, pente: -0.12, n: b ? 9 : 5, creux: 0.12, seuil });
    }
    for (let i = 0; i < 2; i += 1) p.boule({ ancre: [i === 0 ? 0.24 : -0.26, 0, i === 0 ? -0.2 : 0.16], metres: true, seuil: 0.3, sorte: PARTIE.fruit, centre: [0, 0.085, 0], r: [0.1, 0.09, 0.1], seg: b ? 9 : 6, bandes: b ? 5 : 3, retard: 0.3 * i });
    for (let i = 0; i < 2; i += 1) p.palme({ ancre: [i === 0 ? -0.1 : 0.12, 0.95, i === 0 ? -0.24 : 0.26], metres: true, seuil: 0.3, sorte: PARTIE.fleur, centre: [0, 0.03, 0], az: i, r: 0.06, pente: 0.4, n: b ? 7 : 4, creux: 0.5, t0: [0.9, 0.5, 0.05], t1: JAUNE_FLEUR });
  },

  /** Une touffe de feuilles à trois folioles sur de fins pétioles, des fleurs blanches, des fraises qui pendent au bord. */
  fraisier: (p, b) => {
    const h = suite(59);
    const n = b ? 11 : 7;
    for (let i = 0; i < n; i += 1) {
      const az = i * OR;
      const dehors = (i + 0.5) / n;
      const r = 0.34 * Math.sqrt(dehors);
      const c: V3 = [Math.cos(az) * r, 0.88 - 0.52 * dehors + 0.06 * h(), Math.sin(az) * r];
      const seuil = i < 3 ? 0 : 0.5 * dehors;
      if (b) p.tige({ a: [0, 0, 0], b: c, r0: 0.012, r1: 0.009, n: 2, seuil });
      for (let k = -1; k <= 1; k += 1) p.feuille({ az: az + k * 1.5, part: c, l: k === 0 ? 0.27 : 0.23, w: 0.125, e0: 0.25, e1: -0.6, n: b ? 2 : 1, pli: b ? 0.25 : 0, ventre: 0.5, base: b ? 0.35 : 0.9, seuil, t0: [0.78, 0.85, 0.7] });
    }
    const f = b ? 7 : 4;
    for (let i = 0; i < f; i += 1) {
      const az = (TAU * i) / f + 0.3 * h();
      const o = { ancre: [Math.cos(az) * 0.52, 0.34, Math.sin(az) * 0.52] as V3, metres: true, seuil: 0.2 };
      p.boule({ ...o, sorte: PARTIE.fruit, centre: [0, -0.04 - 0.04 * (i % 2), 0], r: [0.046, 0.06, 0.046], seg: b ? 6 : 4, bandes: b ? 4 : 2, retard: (i % 3) / 3, pied: 0.95 });
      if (i % 2 === 0) p.palme({ ancre: [Math.cos(az + 0.5) * 0.44, 0.96, Math.sin(az + 0.5) * 0.44], metres: true, seuil: 0.2, sorte: PARTIE.fleur, centre: [0, 0.025, 0], az, r: 0.068, pente: 0.2, n: b ? 6 : 3, t0: [0.95, 0.7, 0.1], t1: BLANC });
    }
  },

  /** Un éventail de lames bleutées, plates et pliées, sur un fût blanc. */
  poireau: (p, b) => {
    p.tige({ a: [0, 0, 0], b: [0, 0.3, 0], r0: 0.07, r1: 0.06, n: b ? 6 : 4, sorte: PARTIE.fruit, t0: [1, 1, 1], t1: [0.72, 0.9, 0.62] });
    const n = b ? 9 : 5;
    for (let i = 0; i < n; i += 1) {
      const c = i % 2 === 0 ? 1 : -1;
      const s = i / (n - 1);
      const e0 = 0.75 + 0.75 * s;
      p.feuille({ az: 0.6 * Math.sin(i * 2.1) + (c > 0 ? 0 : Math.PI), part: [0, 0.2 + 0.12 * s, 0], l: 0.72 - 0.02 * i, w: 0.055, e0, e1: e0 - 0.95 + 0.6 * s, n: b ? 4 : 2, pli: 0.6, ventre: 0.35, base: 0.8, seuil: i > n - 4 ? 0 : 0.5 * (1 - s), t0: [0.85, 0.98, 0.85], t1: [0.95, 1, 0.98] });
    }
  },

  /** Quelques tubes dressés sur un bulbe doré posé sur la terre. */
  oignon: (p, b) => {
    const h = suite(67);
    const n = b ? 7 : 4;
    for (let i = 0; i < n; i += 1) {
      // Des tubes creux, gonflés à mi-hauteur, presque droits ; les plus vieux se cassent à la pointe.
      const az = i * OR;
      const e = 1.5 - (0.22 * i) / n;
      const l = 1 - 0.22 * h();
      const m: V3 = [Math.cos(az) * Math.cos(e) * l * 0.6, 0.05 + Math.sin(e) * l * 0.6, Math.sin(az) * Math.cos(e) * l * 0.6];
      const e2 = e - (i % 3 === 2 ? 0.7 : 0.12);
      const f: V3 = plus(m, [Math.cos(az) * Math.cos(e2) * l * 0.36, Math.sin(e2) * l * 0.36, Math.sin(az) * Math.cos(e2) * l * 0.36]);
      const seuil = i < 3 ? 0 : (0.5 * i) / n;
      p.tige({ a: [0, 0.05, 0], b: m, r0: 0.04, r1: 0.06, n: b ? 5 : 3, seuil, t0: [0.72, 0.8, 0.66], t1: [0.95, 1, 1] });
      p.tige({ a: m, b: f, r0: 0.06, r1: 0, n: b ? 5 : 3, seuil, t0: [0.95, 1, 1], t1: [1.15, 1.12, 0.95] });
    }
    p.boule({ sorte: PARTIE.fruit, metres: true, centre: [0, 0.022, 0], r: [0.042, 0.036, 0.042], seg: b ? 8 : 5, bandes: b ? 4 : 2, pied: 0.85 });
  },

  /** La fougère d'été : de fins rameaux en nuage léger sur des tiges hautes. */
  asperge: (p, b) => {
    const h = suite(71);
    const tiges = b ? 7 : 4;
    for (let k = 0; k < tiges; k += 1) {
      const az = k * OR;
      const l = 1 - 0.18 * h();
      const pied = 0.06 + 0.05 * h();
      const haut: V3 = [Math.cos(az) * 0.34, l, Math.sin(az) * 0.34];
      p.tige({ a: [Math.cos(az) * pied, 0, Math.sin(az) * pied], b: haut, r0: 0.012, r1: 0.003, n: b ? 3 : 2, t0: [0.85, 0.95, 0.7], t1: [1.1, 1.15, 0.8], seuil: 0.07 * k });
      // Le nuage : des rameaux fins, serrés, plus longs au milieu, qui se mêlent à ceux des pieds voisins.
      const n = b ? 17 : 8;
      for (let i = 0; i < n; i += 1) {
        const s = 0.2 + (0.78 * i) / n;
        const o: V3 = [haut[0] * (0.2 + 0.8 * s), l * s, haut[2] * (0.2 + 0.8 * s)];
        p.feuille({ az: i * OR + k, part: o, l: 0.2 + 0.26 * Math.sin(Math.PI * Math.min(1, 1.15 - s)), w: b ? 0.06 : 0.17, e0: 0.7, e1: b ? 0.1 : 0.3, n: b ? 2 : 1, base: b ? 0.45 : 1, ventre: 0.4, seuil: 0.07 * k, t0: [0.66, 0.8, 0.55], t1: [1.25, 1.2, 0.95] });
      }
    }
  },

  /** Au printemps : les turions, verts à pointe violette, seuls sortis de terre. */
  turion: (p, b) => {
    const h = suite(73);
    const n = b ? 6 : 4;
    for (let i = 0; i < n; i += 1) {
      const az = i * OR;
      const r = 0.05 + 0.3 * h();
      const c: V3 = [Math.cos(az) * r, 0, Math.sin(az) * r];
      const l = 0.55 + 0.45 * h();
      const w = 0.045;
      p.tige({ a: c, b: plus(c, [0, l * 0.75, 0]), r0: w, r1: w * 0.85, n: b ? 6 : 4, t0: [1.35, 1.3, 1.1], t1: [1, 1, 0.8] });
      p.tige({ a: plus(c, [0, l * 0.75, 0]), b: plus(c, [0, l, 0]), r0: w * 1.05, r1: 0, n: b ? 6 : 4, t0: [0.9, 0.78, 0.95], t1: [0.85, 0.5, 1.05] });
    }
  },

  /** Un buisson de feuilles sombres et découpées, couvert de grosses fleurs roses en pompons. */
  pivoine: (p, b) => {
    const h = suite(83);
    const n = b ? 18 : 10;
    for (let i = 0; i < n; i += 1) {
      const az = i * OR;
      const dehors = (i + 0.5) / n;
      const r = 0.3 * Math.sqrt(dehors);
      const y = (0.72 - 0.45 * dehors) * (0.9 + 0.2 * h());
      const seuil = i < 4 ? 0 : 0.5 * dehors;
      for (let k = -1; k <= 1; k += 1) if (b || k !== 0 || i % 2 === 0) p.feuille({ az: az + k * 0.65, part: [Math.cos(az) * r, y, Math.sin(az) * r], l: k === 0 ? 0.3 : 0.24, w: b ? 0.055 : 0.08, e0: 0.5, e1: -0.5, n: b ? 2 : 1, base: b ? 0.4 : 0.9, seuil, t0: [0.62, 0.72, 0.6], t1: [1.08, 1.05, 0.9] });
    }
    const f = b ? 5 : 3;
    for (let i = 0; i < f; i += 1) {
      const az = i * OR + 0.5;
      const r = i === 0 ? 0.03 : 0.27;
      const o = { ancre: [Math.cos(az) * r, i === 0 ? 0.95 : 0.8, Math.sin(az) * r] as V3, metres: true, seuil: 0.3, sorte: PARTIE.fruit, retard: 0.4 * (i % 2) };
      p.boule({ ...o, centre: [0, 0.02, 0], r: [0.07, 0.055, 0.07], seg: b ? 7 : 5, bandes: 3, pied: 0.75 });
      for (let k = 0; k < (b ? 6 : 0); k += 1) p.feuille({ ...o, az: (TAU * k) / 6, part: [0, -0.02, 0], l: 0.12, w: 0.055, e0: 0.15, e1: 0.9, n: 2, base: 0.6, t0: [0.85, 0.8, 0.85], t1: [1.15, 1.25, 1.18] });
    }
  },

  /** En pergola : un tronc, deux bras, un plafond de feuilles rondes et des fruits bruns qui pendent dessous. */
  kiwi: (p, b) => {
    const h = suite(97);
    p.tige({ sorte: PARTIE.bois, a: [0, 0, 0], b: [0.01, 0.86, 0], r0: 0.02, r1: 0.014, n: b ? 6 : 4, t0: BOIS, t1: fois(BOIS, 1.3) });
    for (const c of [-1, 1]) p.tige({ sorte: PARTIE.bois, a: [0.01, 0.85, 0], b: [0.5 * c, 0.88, 0.02 * c], r0: 0.012, r1: 0.006, n: 3, t0: BOIS, t1: fois(BOIS, 1.4) });
    const n = b ? 64 : 22;
    for (let i = 0; i < n; i += 1) {
      const c: V3 = [((i + 0.5) / n - 0.5) * 0.98, 0.88 + 0.1 * h(), (((i * 0.618) % 1) - 0.5) * 0.92];
      p.palme({ ancre: c, metres: true, centre: [0, 0, 0], az: i * OR, r: b ? 0.33 : 0.5, pente: -0.2 + 0.25 * h(), n: b ? 5 : 4, creux: 0.06, seuil: 0.05 + 0.5 * h(), t0: [0.85, 0.92, 0.75] });
    }
    const f = b ? 12 : 6;
    for (let i = 0; i < f; i += 1) p.boule({ ancre: [((i + 0.5) / f - 0.5) * 0.9, 0.84, (((i * 0.618) % 1) - 0.5) * 0.6], metres: true, sorte: PARTIE.fruit, centre: [0, -0.08, 0], r: [0.035, 0.05, 0.035], seg: b ? 6 : 4, bandes: b ? 3 : 2, seuil: 0.3 });
  },

  /** Aubergine, poivron, haricot : un arbrisseau rond, ses fruits pendus sous les feuilles. */
  buisson: (p, b) => {
    const h = suite(101);
    p.tige({ a: [0, 0, 0], b: [0, 0.6, 0], r0: 0.03, r1: 0.02, n: b ? 4 : 3, t0: [0.6, 0.7, 0.45] });
    const n = b ? 24 : 12;
    for (let i = 0; i < n; i += 1) {
      const s = i / (n - 1);
      const az = i * OR;
      const r = 0.16 + 0.1 * Math.sin(Math.PI * s);
      p.feuille({ az, part: [Math.cos(az) * r * 0.7, 0.25 + 0.62 * s, Math.sin(az) * r * 0.7], l: 0.3 - 0.08 * s, w: 0.12, e0: 0.5 + 0.3 * s, e1: -0.7 + 0.4 * s, n: b ? 3 : 2, pli: b ? 0.2 : 0, ventre: 0.45, base: 0.3, seuil: i < 5 ? 0 : 0.5 * h() });
    }
    const f = b ? 6 : 4;
    for (let i = 0; i < f; i += 1) {
      const az = i * OR + 0.7;
      p.boule({ ancre: [Math.cos(az) * 0.4, 0.42 + 0.08 * (i % 3), Math.sin(az) * 0.4], metres: true, seuil: 0.3, sorte: PARTIE.fruit, centre: [0, -0.05, 0], r: [0.032, 0.062, 0.032], seg: b ? 6 : 4, bandes: b ? 4 : 2, retard: (i % 3) / 3 });
    }
  },

  /** Une touffe dense de petites feuilles : aromatiques, pommes de terre, et toute espèce inconnue. */
  touffe: (p, b) => {
    const h = suite(103);
    const n = b ? 30 : 15;
    for (let i = 0; i < n; i += 1) {
      const az = i * OR;
      const dehors = (i + 0.5) / n;
      const r = 0.3 * Math.sqrt(dehors);
      p.feuille({ az, part: [Math.cos(az) * r, (0.72 - 0.55 * dehors) * (0.85 + 0.3 * h()), Math.sin(az) * r], l: 0.26, w: 0.09, e0: 0.95 - 0.5 * dehors, e1: 0.1 - 0.7 * dehors, n: b ? 3 : 2, ventre: 0.5, base: 0.3, pli: b ? 0.2 : 0, seuil: i < 5 ? 0 : 0.5 * dehors });
    }
    for (let i = 0; i < p.positions.length; i += 3) p.positions[i + 1] = Math.min(1, p.positions[i + 1] ?? 0);
  },

  /** Une haute tige, de longues lames qui retombent, un panicule au sommet et les épis dorés. */
  mais: (p, b) => {
    p.tige({ a: [0, 0, 0], b: [0, 0.9, 0], r0: 0.03, r1: 0.015, n: b ? 5 : 3, t0: [0.8, 0.9, 0.6] });
    const n = b ? 11 : 7;
    for (let i = 0; i < n; i += 1) {
      const s = i / (n - 1);
      p.feuille({ ancre: [0, 0.1 + 0.72 * s, 0], metres: true, az: i * 2.75, l: 0.62 * (1 - 0.3 * s), w: 0.05, e0: 1.15, e1: -0.85, n: b ? 5 : 3, pli: b ? 0.3 : 0, ventre: 0.35, base: 0.7, seuil: i < 3 ? 0 : 0.55 * s });
    }
    for (let i = 0; i < 2; i += 1) p.boule({ ancre: [0, 0.45 + 0.1 * i, 0], metres: true, seuil: 0.4, sorte: PARTIE.fruit, centre: [i === 0 ? 0.06 : -0.06, 0.08, 0], r: [0.03, 0.11, 0.03], seg: b ? 7 : 4, bandes: b ? 4 : 2 });
    for (let i = 0; i < (b ? 6 : 3); i += 1) p.feuille({ sorte: PARTIE.bois, ancre: [0, 0.89, 0], metres: true, az: i * OR, l: 0.26, w: 0.012, e0: 1.3, e1: 0.7, n: 1, base: 1, seuil: 0.7, t0: [0.75, 0.62, 0.3], t1: [0.9, 0.76, 0.42] });
  },
};

export function geometrieSilhouette(s: Silhouette, detail: DetailPlant): BufferGeometry {
  const p = new Plante();
  CONSTRUCTEURS[s](p, detail === 'belle');
  return p.geometrie();
}

/** Triangles et fruits d'un plant, comptés sur la géométrie, une fois. */
const mesures = new Map<string, { readonly triangles: number; readonly fruits: number }>();
export function mesureSilhouette(s: Silhouette, detail: DetailPlant): { readonly triangles: number; readonly fruits: number } {
  const cle = `${s}/${detail}`;
  let m = mesures.get(cle);
  if (m === undefined) {
    const p = new Plante();
    CONSTRUCTEURS[s](p, detail === 'belle');
    m = { triangles: p.parties.length / 12, fruits: p.fruits };
    mesures.set(cle, m);
  }
  return m;
}
