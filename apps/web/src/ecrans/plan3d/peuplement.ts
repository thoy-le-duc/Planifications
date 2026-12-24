/**
 * T122a — ce qui pousse sur une planche cette semaine, à l'écartement réel : ses rangs, ses plants (vus de près) et le couvert
 * qu'ils forment (vu de loin). Les dates, la hauteur et la maturité viennent du cœur, par ./plants.ts : ici, seulement leur
 * traduction en image. Calculé une fois par semaine, sans caméra ; le choix de ce qui se dessine est dans ./rendu-cultures.ts.
 *
 * La variation naturelle (taille, teinte, orientation) vient d'un mélange de l'identifiant de la planche, du rang et du numéro du
 * plant : la même planche a toujours le même aspect. Pur : ni React, ni three, ni horloge, ni hasard.
 */
import { solDuRang } from './hauteurs-plants.ts';
import { enTexte } from './palette-3d.ts';
import type { PlantsPlanche } from './plants.ts';
import { hauteurRendue, type BatimentScene, type VolumeScene } from './scene.ts';
import { allureDe, type Silhouette } from './silhouettes.ts';

/** Couleur linéaire (0 à 1), telle que la carte graphique l'attend. */
export type Teinte = readonly [number, number, number];

/** Forme du couvert vu de loin : des touffes, une haie palissée, un plafond de feuilles. */
export const PROFIL = { touffes: 0, haie: 1, plafond: 2 } as const;

interface Gabarit {
  /** Un plant dessiné tous les `pasMin` mètres au moins : un semis serré (carotte) se dessine par petites touffes. */
  readonly pasMin: number;
  readonly largeurMax: number;
  readonly hauteurMin: number;
  readonly profil: number;
  /** Grain du feuillage vu de loin (m) : fin pour une carotte, large pour une courge. */
  readonly grain: number;
  /** Ce qui se récolte est un fruit ou une fleur (il se forme et mûrit), et non la plante, sa pomme ou sa racine. */
  readonly fruits?: boolean;
  /** Fleurit encore pendant la récolte. */
  readonly remonte?: boolean;
  /** Part de la surface que les fruits mûrs occupent, vus de loin. */
  readonly eclat?: number;
  /** Suit le rang (pergola, éventail du poireau) au lieu de pousser dans tous les sens. */
  readonly aligne?: boolean;
  /** Largeur d'un adulte, en part de l'écartement : au-delà de 1, les plants se mêlent en rang continu (1,22 par défaut). */
  readonly foisonne?: number;
  /** Feuillage fin qui laisse voir la terre : part du rang qu'il couvre, vu de loin (1 par défaut). */
  readonly dense?: number;
}

const GABARITS: Readonly<Record<Silhouette, Gabarit>> = {
  tomate: { pasMin: 0.35, largeurMax: 0.8, hauteurMin: 0.12, profil: PROFIL.haie, grain: 0.13, fruits: true, remonte: true, eclat: 0.2 },
  concombre: { pasMin: 0.35, largeurMax: 0.8, hauteurMin: 0.12, profil: PROFIL.haie, grain: 0.18, fruits: true, remonte: true, eclat: 0.08 },
  salade: { pasMin: 0.12, largeurMax: 0.42, hauteurMin: 0.05, profil: PROFIL.touffes, grain: 0.06 },
  carotte: { pasMin: 0.13, largeurMax: 0.34, hauteurMin: 0.06, profil: PROFIL.touffes, grain: 0.028, dense: 0.82 },
  racine: { pasMin: 0.11, largeurMax: 0.36, hauteurMin: 0.06, profil: PROFIL.touffes, grain: 0.05 },
  chou: { pasMin: 0.3, largeurMax: 0.72, hauteurMin: 0.07, profil: PROFIL.touffes, grain: 0.1 },
  courgette: { pasMin: 0.6, largeurMax: 1.3, hauteurMin: 0.1, profil: PROFIL.touffes, grain: 0.16, fruits: true, remonte: true, eclat: 0.07 },
  coureuse: { pasMin: 0.6, largeurMax: 1.5, hauteurMin: 0.08, profil: PROFIL.touffes, grain: 0.15, fruits: true, eclat: 0.08 },
  fraisier: { pasMin: 0.2, largeurMax: 0.42, hauteurMin: 0.08, profil: PROFIL.touffes, grain: 0.06, fruits: true, remonte: true, eclat: 0.22 },
  poireau: { pasMin: 0.1, largeurMax: 0.42, hauteurMin: 0.12, profil: PROFIL.touffes, grain: 0.045, aligne: true, dense: 0.72 },
  oignon: { pasMin: 0.1, largeurMax: 0.3, hauteurMin: 0.08, profil: PROFIL.touffes, grain: 0.035, dense: 0.7 },
  asperge: { pasMin: 0.35, largeurMax: 1.1, hauteurMin: 0.2, profil: PROFIL.haie, grain: 0.045, foisonne: 2.4 },
  turion: { pasMin: 0.3, largeurMax: 0.3, hauteurMin: 0.2, profil: PROFIL.touffes, grain: 0.05 },
  pivoine: { pasMin: 0.6, largeurMax: 1.0, hauteurMin: 0.12, profil: PROFIL.touffes, grain: 0.09, fruits: true, eclat: 0.3 },
  kiwi: { pasMin: 3, largeurMax: 3.6, hauteurMin: 1.8, profil: PROFIL.plafond, grain: 0.22, fruits: true, eclat: 0.02, aligne: true },
  buisson: { pasMin: 0.35, largeurMax: 0.8, hauteurMin: 0.08, profil: PROFIL.touffes, grain: 0.09, fruits: true, remonte: true, eclat: 0.08 },
  touffe: { pasMin: 0.22, largeurMax: 0.7, hauteurMin: 0.07, profil: PROFIL.touffes, grain: 0.07 },
  mais: { pasMin: 0.2, largeurMax: 0.9, hauteurMin: 0.12, profil: PROFIL.haie, grain: 0.09, fruits: true, eclat: 0.03 },
};

export interface RangNaturel {
  /** Place en travers de la planche (m, depuis son milieu). */
  readonly dz: number;
  /** Sol sous le rang (m). */
  readonly y: number;
  /** Plants dessinés sur ce rang, et place du premier le long de la planche (m, depuis son milieu). */
  readonly nombre: number;
  readonly debut: number;
}

export interface Peuplement {
  readonly id: string;
  readonly silhouette: Silhouette;
  readonly x: number;
  readonly z: number;
  readonly angle: number;
  readonly longueur: number;
  readonly largeur: number;
  readonly rangs: readonly RangNaturel[];
  /** Écart entre deux plants dessinés sur le rang (m). */
  readonly pas: number;
  readonly hauteurM: number;
  readonly largeurPlantM: number;
  /** Taille apparente d'un plant (m) : sa largeur, ou le quart de sa hauteur. Même règle dans le nuanceur. */
  readonly tailleVueM: number;
  /** De 0 (levée) à 1 (adulte). */
  readonly croissance: number;
  /** Part du rang que le feuillage couvre, de 0 à 1 : en dessous de 1, la terre se voit entre les plants. */
  readonly couverture: number;
  /** Largeur (m) que prend le rang vu de très loin : la bande de planche qui lui revient, à mesure que la culture la couvre. */
  readonly largeurLoinM: number;
  readonly tailleFruit: number;
  readonly maturite: number;
  readonly floraison: number;
  readonly feuille: Teinte;
  readonly fruit: Teinte;
  /** 1 : la planche prend tout entière la couleur d'un filtre (estompée, irrigation…) ; 0 : couleurs naturelles. */
  readonly voile: number;
  readonly profil: number;
  readonly grain: number;
  readonly eclat: number;
  readonly aligne: boolean;
  readonly surelevationM: number;
  /** Hauteur libre sous la bâche ; infinie en plein champ. */
  readonly sousBacheM: number;
  readonly graine: number;
}

const lineaire = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const teinteDe = (hex: string): Teinte => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [lineaire(((n >> 16) & 255) / 255), lineaire(((n >> 8) & 255) / 255), lineaire((n & 255) / 255)];
};
const meler = (a: Teinte, b: Teinte, t: number): Teinte => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const marche = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** T146 : sur des sacs, les rangs et les touffes se resserrent. */
const RAMASSE_HORS_SOL = 0.6;
const JEUNE_POUSSE = teinteDe(enTexte(0xa9d65c));
const JAUNI = teinteDe(enTexte(0xc2a544));
/** Une planche teintée par un filtre garde un peu de son relief naturel. */
const VOILE = 0.82;

/** Mélange un texte ou deux entiers en un entier de 32 bits (FNV et finition de Murmur). */
function graineDe(texte: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < texte.length; i += 1) h = Math.imul(h ^ texte.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
/** Un nombre de 0 à 1, propre à (graine, a, b). */
function alea(graine: number, a: number, b: number): number {
  let h = graine ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Fruits de la semaine : taille (0 à 1), maturité, floraison. */
function recolteVue(p: PlantsPlanche, g: Gabarit, croissance: number): Pick<Peuplement, 'tailleFruit' | 'maturite' | 'floraison'> {
  // Une racine, une pomme, un fût : ils grossissent avec la plante, déjà de leur couleur.
  if (g.fruits !== true) return { tailleFruit: marche(0.3, 1, croissance), maturite: 1, floraison: 0 };
  const { phase, maturite } = p.recolte;
  if (phase === 'fruits-en-formation') return { tailleFruit: 0.3 + 0.65 * maturite, maturite: 0.85 * maturite, floraison: 1 };
  if (phase === 'a-recolter') return { tailleFruit: 1, maturite: 1, floraison: g.remonte === true ? 0.9 : 0 };
  if (phase === 'fin-de-recolte') return { tailleFruit: 0.8, maturite: 1, floraison: 0 };
  return { tailleFruit: 0, maturite: 0, floraison: croissance > 0.55 && g.remonte === true && p.jaunissement === 0 ? 0.8 : 0 };
}

/** Le peuplement d'une planche ; `teinte` : la couleur qu'un filtre lui donne, ou nulle ; `plafondM` : la bâche au-dessus d'elle (le dessin s'y arrête) ; `cle` : ce qui distingue son aspect, quand la planche porte plusieurs cultures. Nul si rien n'est planté. */
export function peuplementDe(p: PlantsPlanche, v: VolumeScene, teinte: string | null = null, plafondM = Infinity, cle = p.id): Peuplement | null {
  const s = p.semis;
  if (s === undefined) return null;
  const allure = allureDe(s.espece, p.forme);
  // L'asperge pendant sa récolte : la fougère n'est pas montée, on voit les turions.
  const turion = allure.silhouette === 'asperge' && p.hauteurM <= 0.06;
  const silhouette = turion ? 'turion' : allure.silhouette;
  const g = GABARITS[silhouette];
  const croissance = turion ? 1 : s.croissance;
  const plafond = g.profil === PROFIL.plafond;
  const pas = Math.min(v.longueur, plafond ? Math.max(g.pasMin, s.ecartM) : Math.max(g.pasMin, s.ecartM));
  const rangs = plafond ? [0] : s.rangs;
  const entreRangs = rangs.length > 1 ? Math.abs((rangs[1] ?? 0) - (rangs[0] ?? 0)) : v.largeur;
  // Les feuilles d'un adulte débordent un peu sur le plant voisin, sur le rang comme en travers : un couvert, pas des quilles ; une courgette ou une courge, davantage.
  const adulte = plafond ? Math.max(pas * 1.04, v.largeur) : Math.min(g.largeurMax, Math.max(s.largeurAdulteM, pas) * (g.foisonne ?? 1.22), Math.max(entreRangs * (g.largeurMax > 1 ? 1.5 : 1.12), 0.16));
  // Un plant s’étale avant de monter.
  // T146 : hors-sol, des touffes plus ramassées : les sacs se voient autour, même de haut.
  const largeurPlantM = adulte * (plafond || turion ? 1 : 0.28 + 0.72 * croissance ** 0.7) * (p.surelevationM > 0 ? RAMASSE_HORS_SOL : 1);
  const nombre = Math.max(1, Math.floor(v.longueur / pas + 1e-6));
  const reste = v.longueur - nombre * pas;
  const pleins = s.quinconce ? 0.5 : 0;
  const base = hauteurRendue(v);
  const jaune = Math.min(1, p.jaunissement);
  const naturelle = meler(meler(teinteDe(allure.feuille), JEUNE_POUSSE, 0.45 * (1 - marche(0, 0.6, croissance))), JAUNI, 0.75 * jaune);
  const voile = teinte === null ? 0 : VOILE;
  const cible = teinte === null ? naturelle : teinteDe(teinte);
  const hauteurM = Math.max(g.hauteurMin, Math.min(plafondM - p.surelevationM, plafond ? Math.max(p.structureM, p.hauteurM) : p.hauteurM * (1 - 0.12 * jaune)));
  return {
    id: p.id,
    silhouette,
    x: v.x,
    z: v.z,
    angle: v.angle,
    longueur: v.longueur,
    largeur: v.largeur,
    rangs: rangs.map((dz, r) => {
      const decale = r % 2 === 1 ? pleins : 0;
      const n = decale > 0 && nombre > 1 ? nombre - 1 : nombre;
      return { dz: p.surelevationM > 0 ? dz * RAMASSE_HORS_SOL : dz, y: solDuRang(base, p.surelevationM, dz, v.largeur), nombre: n, debut: -v.longueur / 2 + reste / 2 + pas * (0.5 + (n < nombre ? decale : 0)) };
    }),
    pas,
    hauteurM,
    tailleVueM: Math.max(largeurPlantM, hauteurM / 4),
    largeurPlantM,
    croissance,
    couverture: turion ? 0.45 : plafond ? marche(0, 0.5, croissance) : Math.min(1, largeurPlantM / pas) * (g.dense ?? 1) * (1 - 0.25 * jaune),
    largeurLoinM: plafond ? Math.max(adulte, v.largeur) : Math.max(largeurPlantM, Math.min(entreRangs, v.largeur) * (turion ? 0.7 : 0.55 + 0.45 * marche(0, 0.6, croissance)) * (p.surelevationM > 0 ? RAMASSE_HORS_SOL : 1)),
    ...recolteVue(p, g, croissance),
    feuille: meler(naturelle, cible, voile),
    fruit: meler(teinteDe(allure.fruit), cible, voile),
    voile,
    profil: g.profil,
    grain: g.grain,
    // T146 : sur des sacs, le rang est mince : ses fruits mûrs ressortent davantage de haut.
    eclat: (g.eclat ?? 0) * (p.surelevationM > 0 ? 2 : 1),
    aligne: g.aligne === true,
    surelevationM: p.surelevationM,
    sousBacheM: plafondM,
    graine: graineDe(cle),
  };
}

/** Jeu entre le haut des plants et la bâche (m). */
const JEU_BACHE_M = 0.25;
/** Hauteur libre (m) sous la bâche de la serre qui abrite la planche, au plus bas de sa largeur ; infinie en plein champ. Une tomate palissée se couche sous l'arceau, elle ne le traverse pas. */
export function hauteurSousBache(v: VolumeScene, batiments: readonly BatimentScene[]): number {
  let libre = Infinity;
  for (const b of batiments) {
    if (b.forme === 'volume') continue;
    const cos = Math.cos(b.angle);
    const sin = Math.sin(b.angle);
    const lx = (v.x - b.x) * cos - (v.z - b.z) * sin;
    const lz = (v.x - b.x) * sin + (v.z - b.z) * cos;
    if (Math.abs(lx) > b.largeur / 2 || Math.abs(lz) > b.profondeur / 2) continue;
    // Chaque nef est une demi-ellipse : la hauteur s'y lit au point de la planche le plus éloigné de son axe.
    const nef = b.largeur / b.nefs;
    const place = (lx + b.largeur / 2) / nef;
    const axe = Math.abs(place - Math.floor(place) - 0.5) * nef;
    const enTravers = Math.abs(Math.cos(v.angle - b.angle)) > 0.7 ? 0 : v.largeur * 0.3;
    const x = Math.min(0.96, (axe + enTravers) / (nef / 2));
    libre = Math.min(libre, b.hauteur * Math.sqrt(1 - x * x) - JEU_BACHE_M);
  }
  return Math.max(0.3, libre);
}

/** Nombres par plant : (x, y, z, angle) (largeur, hauteur, organes, croissance) (feuille r v b, phase) (fruit r v b, taille) (maturité, floraison, voile, taille vue). */
export const FLOTTANTS_PLANT = 20;

/**
 * Les plants `k0` (compris) à `k1` (exclu) du rang `r`, écrits dans `f` à partir de `debut`. Ils gardent place et orientation d'une
 * semaine à l'autre, et d'un extrait à l'autre.
 */
export function ecrirePlants(f: Float32Array, debut: number, p: Peuplement, r: number, k0: number, k1: number): void {
  const rang = p.rangs[r];
  if (rang === undefined) return;
  const cos = Math.cos(p.angle);
  const sin = Math.sin(p.angle);
  const jeu = p.aligne ? 0.08 : Math.PI;
  const organes = 0.3 + 0.7 * p.croissance;
  // Un plant ne sort ni de sa planche ni de son rang : le désordre reste petit.
  const libre = Math.min(0.12 * p.pas, 0.04);
  for (let k = k0; k < k1; k += 1) {
    const h1 = alea(p.graine, r, 4 * k);
    const h2 = alea(p.graine, r, 4 * k + 1);
    const h3 = alea(p.graine, r, 4 * k + 2);
    const h4 = alea(p.graine, r, 4 * k + 3);
    const dx = rang.debut + k * p.pas + (h1 - 0.5) * libre;
    const dz = Math.min(p.largeur / 2, Math.max(-p.largeur / 2, rang.dz + (h2 - 0.5) * libre));
    const vif = 0.86 + 0.28 * h4;
    const jaune = 0.1 * (h3 - 0.5);
    f.set(
      [
        p.x + dx * cos + dz * sin,
        rang.y - 0.01,
        p.z - dx * sin + dz * cos,
        p.angle + (h3 - 0.5) * 2 * jeu,
        p.largeurPlantM * (p.aligne ? 1 : 0.9 + 0.2 * h2),
        p.hauteurM * (0.88 + 0.24 * h1),
        organes * (0.92 + 0.16 * h4),
        p.croissance,
        p.feuille[0] * (vif + jaune),
        p.feuille[1] * vif,
        p.feuille[2] * (vif - jaune),
        h1 * 6.28,
        p.fruit[0],
        p.fruit[1],
        p.fruit[2],
        p.tailleFruit * (0.85 + 0.3 * h2),
        p.maturite,
        p.floraison,
        p.voile,
        p.tailleVueM,
      ],
      debut + (k - k0) * FLOTTANTS_PLANT,
    );
  }
}

/** Tous les plants du rang `r`, dans l'ordre de la planche. */
export function plantsDuRang(p: Peuplement, r: number): Float32Array {
  const n = p.rangs[r]?.nombre ?? 0;
  const f = new Float32Array(n * FLOTTANTS_PLANT);
  ecrirePlants(f, 0, p, r, 0, n);
  return f;
}

/** Nombres par tronçon de couvert : (x, y, z, angle) (longueur, hauteur, largeur, pas) (feuille r v b, départ) (fruit r v b, éclat) (profil, couverture, grain, graine + largeur vue de loin / 10). */
export const FLOTTANTS_TRONCON = 20;

/**
 * Un tronçon de couvert, de `u0` à `u1` (m, depuis le milieu de la planche), écrit dans `f` à partir de `debut`. `r` : le rang ; nul : toute
 * la largeur de la planche d'une seule nappe, quand ses rangs sont trop serrés à l'écran pour se lire.
 */
export function ecrireTroncon(f: Float32Array, debut: number, p: Peuplement, r: number | null, u0: number, u1: number): void {
  const rang = p.rangs[r ?? 0];
  if (rang === undefined) return;
  const cos = Math.cos(p.angle);
  const sin = Math.sin(p.angle);
  const dz = r === null ? 0 : rang.dz;
  const dx = (u0 + u1) / 2;
  const largeur = p.profil === PROFIL.plafond ? Math.max(p.largeurPlantM * 0.94, p.largeur) : p.largeurPlantM;
  f.set(
    [
      p.x + dx * cos + dz * sin,
      rang.y - 0.01,
      p.z - dx * sin + dz * cos,
      p.angle,
      u1 - u0,
      p.hauteurM,
      r === null ? p.largeur : largeur,
      p.pas,
      p.feuille[0],
      p.feuille[1],
      p.feuille[2],
      // Place du début du tronçon par rapport au premier plant : touffes du couvert et plants tombent au même endroit.
      u0 - rang.debut,
      p.fruit[0],
      p.fruit[1],
      p.fruit[2],
      p.eclat * p.tailleFruit * (0.35 + 0.65 * p.maturite),
      p.profil,
      // Les rangs réunis : la nappe garde la part de terre que laissaient les rangs.
      r === null ? p.couverture * Math.min(1, (p.largeurLoinM * p.rangs.length) / p.largeur) : p.couverture,
      p.grain,
      (p.graine % 997) + 13 * (r ?? 0) + Math.min(0.99, (r === null ? p.largeur : p.largeurLoinM) / 10),
    ],
    debut,
  );
}

/** Le couvert de la planche vu de loin : chaque rang d'un bout à l'autre, en tronçons d'au plus `longueurMax` mètres. */
export function tronconsDe(p: Peuplement, longueurMax: number): Float32Array {
  const n = Math.max(1, Math.ceil(p.longueur / longueurMax - 1e-6));
  const f = new Float32Array(p.rangs.length * n * FLOTTANTS_TRONCON);
  const place = (k: number): number => -p.longueur / 2 + (k * p.longueur) / n;
  p.rangs.forEach((_, r) => {
    for (let k = 0; k < n; k += 1) ecrireTroncon(f, (r * n + k) * FLOTTANTS_TRONCON, p, r, place(k), place(k + 1));
  });
  return f;
}

// ── Passage du couvert aux plants ───────────────────────────────────────────────────────────
// `x` : distance à la caméra, en part de la portée des plants. Les plants sont entiers jusqu'à PLANTS_ENTIERS, puis s'effacent ; le
// couvert, lui, a fini de monter sous eux avant qu'ils ne commencent à s'effacer. Les mêmes nombres servent aux nuanceurs.
export const COUVERT_DEBUT = 0.55;
export const PLANTS_ENTIERS = 0.8;
export const poidsPlants = (x: number): number => 1 - marche(PLANTS_ENTIERS, 1, x);
export const poidsCouvert = (x: number): number => marche(COUVERT_DEBUT, PLANTS_ENTIERS, x);
