/**
 * T95 : un plan préparé (fichier JSON, docs/plan-prepare.md) : lecture stricte, conflits de noms, limites de l'appli et pose
 * (docs/backlog/T95-importer-un-plan.md). Pur : du texte et des mètres, ni DOM, ni réseau, ni horloge, jamais d'exception.
 *
 * Repère du fichier : mètres, x vers l'est, y vers le SUD, origine libre ; caps en degrés depuis le nord, sens horaire.
 * Repère de la ferme : x vers l'est, y vers le NORD (./repere.ts). `poserPlan` passe de l'un à l'autre.
 *
 * Tout texte du fichier reste du texte : il est lu, borné et rendu tel quel, jamais interprété.
 */
import type { Degres, PointLocal, TypeAbri, TypeBatiment } from '../domaine/entites.ts';
import { ARBRE_HAUTEUR_MAX_M, ARBRE_HAUTEUR_MIN_M, ARBRE_RAYON_MAX_M, ARBRE_RAYON_MIN_M, GENRES_SURFACE, SORTES_ARBRE, type GenreSurface, type SorteArbre } from './arbres.ts';
import { dimensionsGrille, GRILLE_SERRE } from './cases.ts';
import { CHEMIN_POINTS_MAX, CHEMIN_POINTS_MIN, NATURES_CHEMIN, natureDeChemin, nomComparable, PLAFOND_LARGEUR_CHEMIN_M, validerChemin, type NatureChemin } from './chemins.ts';
import { repereZone, versRepereZone, type RepereZone } from './repere.ts';
import { couverturesDe, lireCouverture, type Couverture } from './couverture.ts';
import { CONTOUR_SOMMETS_MAX, CONTOUR_SOMMETS_MIN, PLAFONDS_BATIMENT, tropLoin, TYPES_BATIMENT, validerContour } from './validation.ts';

/** Un fichier de plus de 1 Mo (octets UTF-8) est refusé avant toute lecture. */
export const TAILLE_MAX_PLAN_OCTETS = 1_048_576;
/** Éléments au plus par import (bâtiments + zones + planches) : ECRITURES_MAX_PAR_LOT du cœur (le test le vérifie). */
export const ECRITURES_MAX_PLAN = 500;
/** T111 : arbres et surfaces (bassins, cours) au plus par fichier, comptés à part des ECRITURES_MAX_PLAN. */
export const ELEMENTS_DECOR_MAX_PLAN = 1_000;
/** T133 : chemins au plus par fichier, comptés à part des autres. */
export const CHEMINS_MAX_PLAN = 200;
/** Longueur maximale d'un texte du plan (nom, ref, code), en caractères. */
export const NOM_PLAN_MAX = 80;

const FORMAT = 'planifications/plan';
const VERSION = 1;
const TYPES_ABRI: readonly TypeAbri[] = ['plein_champ', 'tunnel', 'serre', 'hors_sol'];
const BORNES = {
  dimension: { min: 0.1, max: 2_000 },
  coordonnee: { min: -5_000, max: 5_000 },
  hauteur: { min: 0, max: 30 },
  orientation: { min: 0, max: 360 },
  rayonArbre: { min: ARBRE_RAYON_MIN_M, max: ARBRE_RAYON_MAX_M },
  hauteurArbre: { min: ARBRE_HAUTEUR_MIN_M, max: ARBRE_HAUTEUR_MAX_M },
} as const;
/** Largeur d'un emplacement acceptée par la base et le serveur (PLAFONDS_STRUCTURE de @planif/db). */
const LARGEUR_EMPLACEMENT_MAX_M = 1_000;

export interface GrillePlan {
  readonly nb_chapelles: number;
  readonly nb_troncons: number;
  readonly largeur_allee_m: number;
}

export interface PlanBatiment {
  readonly ref: string;
  readonly nom: string;
  readonly type: TypeBatiment;
  /** Centre, repère du fichier. */
  readonly x: number;
  readonly y: number;
  readonly longueurM: number;
  readonly largeurM: number;
  readonly hauteurM: number;
  readonly orientationDeg: number;
  /** La zone abritée (son `ref`), ou null. */
  readonly zone: string | null;
  readonly grille: GrillePlan | null;
  /** T128 : la couverture ; absente quand le fichier ne la donne pas. */
  readonly couverture?: Couverture;
}

export interface PlanZone {
  readonly ref: string;
  readonly nom: string;
  readonly typeAbri: TypeAbri | null;
  /** La zone parente (son `ref`), ou null. */
  readonly parent: string | null;
  /** Sommets [x, y], repère du fichier. */
  readonly contour: readonly (readonly [number, number])[];
  /**
   * T112 : les chapelles que couvre la zone dans la serre à grille qui abrite sa parente (comptées de 1), lues de `chapelles: "4-7"`
   * (ou `"5"`) ; null quand le fichier ne les donne pas. Toujours posée par `lirePlanPrepare` ; facultative dans le type pour un plan
   * construit à la main (absente : comme null).
   */
  readonly chapelles?: ChapellesPlan | null;
  /**
   * T112 : le tronçon de la zone dans cette serre (compté de 1), lu de `troncon: 2` ; absent quand le fichier ne le donne pas (la clé
   * n'est alors pas posée).
   */
  readonly troncon?: number;
}

/** T112 : de la chapelle `debut` à la chapelle `fin`, comprises (comptées de 1). */
export interface ChapellesPlan {
  readonly debut: number;
  readonly fin: number;
}

export interface PlanPlanche {
  /** La zone de la planche (son `ref`). */
  readonly zone: string;
  readonly code: string;
  /** Centre, repère du fichier. */
  readonly x: number;
  readonly y: number;
  readonly longueurM: number;
  readonly largeurM: number;
  readonly orientationDeg: number;
}

/** T111 : un arbre du plan ; `groupe` absent quand le fichier ne le donne pas. */
export interface PlanArbre {
  readonly x: number;
  readonly y: number;
  readonly rayonM: number;
  readonly hauteurM: number;
  readonly sorte: SorteArbre;
  readonly groupe?: string;
}

/** T111 : un bassin ou une cour du plan (ni zone de culture, ni planches). */
export interface PlanSurface {
  readonly genre: GenreSurface;
  readonly nom: string;
  /** Sommets [x, y], repère du fichier. */
  readonly contour: readonly (readonly [number, number])[];
}

/** T133 : une route, un chemin ou un passage du plan (ligne ouverte). */
export interface PlanChemin {
  readonly nom: string | null;
  readonly nature: NatureChemin;
  readonly largeurM: number;
  /** Points [x, y], repère du fichier. */
  readonly points: readonly (readonly [number, number])[];
}

export interface PlanPrepare {
  readonly nom: string;
  readonly batiments: readonly PlanBatiment[];
  readonly zones: readonly PlanZone[];
  readonly planches: readonly PlanPlanche[];
  /** T99 : deux points connus du plan, pour le caler en deux taps sur la photo ; absent quand le fichier n'en donne pas. */
  readonly reperes?: readonly [Repere, Repere];
  /** T111 : absents quand le fichier n'a pas la clé (un ancien fichier se lit à l'identique). */
  readonly arbres?: readonly PlanArbre[];
  readonly surfaces?: readonly PlanSurface[];
  /** T133 : absents quand le fichier n'a pas la clé. */
  readonly chemins?: readonly PlanChemin[];
}

/** T99 : un point nommé du plan (repère du fichier : y vers le sud). */
export interface Repere {
  readonly nom: string;
  readonly x: number;
  readonly y: number;
}

/** T99 : deux repères à moins de 10 m l'un de l'autre caleraient mal le plan. */
export const REPERES_DISTANCE_MIN_M = 10;
/** T99 : l'échelle permise entre le plan et les deux points touchés. */
export const ECHELLE_MIN = 0.8;
export const ECHELLE_MAX = 1.25;

export type ResultatLecturePlan = { readonly ok: true; readonly plan: PlanPrepare } | { readonly ok: false; readonly erreurs: readonly string[] };

// ── Lecture ──────────────────────────────────────────────────────────────────────────────────────

type Objet = Readonly<Record<string, unknown>>;

const estObjet = (v: unknown): v is Objet => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Une clé propre de l'objet (jamais héritée : `__proto__`, `constructor`… ne viennent pas du prototype). */
const champ = (o: Objet, cle: string): unknown => (Object.prototype.hasOwnProperty.call(o, cle) ? o[cle] : undefined);
const fr = (v: number): string => String(v).replace('-', '−').replace('.', ',');
const enMilliers = (v: number): string => fr(v).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** Octets UTF-8 du texte, sans l'encoder (le cœur n'a ni TextEncoder ni Buffer dans ses types). */
function octetsUtf8(texte: string): number {
  let n = 0;
  for (let i = 0; i < texte.length; i++) {
    const c = texte.charCodeAt(i);
    // Une paire de substitution (deux unités) fait 4 octets : 2 par unité.
    n += c < 0x80 ? 1 : c < 0x800 || (c >= 0xd800 && c <= 0xdfff) ? 2 : 3;
  }
  return n;
}

// eslint-disable-next-line no-control-regex -- c'est précisément ce qu'on refuse.
const CONTROLE = /[\u0000-\u001f\u007f-\u009f]/;
/**
 * Caractères invisibles, de format ou de mise en page (catégories Unicode Cf, Zl, Zp : U+200B…U+200F, U+202A…U+202E, U+2066…U+2069,
 * U+FEFF, trait d'union conditionnel, U+2028, U+2029…), et lettres blanches du hangeul (U+115F, U+1160, U+3164, U+FFA0, catégorie Lo
 * mais sans trait) : un nom qui en porte ne s'affiche pas comme il se compare. L'espace insécable (Zs) reste permise.
 */
const INVISIBLE = /[\p{Cf}\p{Zl}\p{Zp}\u115f\u1160\u3164\uffa0]/u;
/** Erreurs détaillées au plus ; au-delà, une ligne « et N autres erreurs ». */
const ERREURS_MAX = 30;

/** Au plus ERREURS_MAX erreurs, puis « et N autres erreurs » (N ≥ 2 : à 31 erreurs, toutes sont dites). */
function plafonner(erreurs: readonly string[], total = erreurs.length): string[] {
  return total <= ERREURS_MAX + 1 ? erreurs.slice(0, total) : [...erreurs.slice(0, ERREURS_MAX), `et ${String(total - ERREURS_MAX)} autres erreurs`];
}

/**
 * Un nom tel que l'appli le compare : formes de compatibilité Unicode ramenées (NFKC : « Ｓ » est « S »), espaces internes (insécables
 * comprises) ramenées à une seule, puis sans casse, ni accents, ni espaces autour (`nomComparable`).
 */
export const nomDePlan = (nom: string): string => nomComparable(nom.normalize('NFKC').replace(/\s+/g, ' '));

/** Ce que lit un champ : sa valeur, ou null avec l'erreur notée. Seules les ERREURS_MAX + 1 premières sont gardées, toutes comptées. */
class Lecteur {
  readonly erreurs: string[] = [];
  total = 0;

  erreur(chemin: string, message: string): null {
    if (++this.total <= ERREURS_MAX + 1) this.erreurs.push(`${chemin} : ${message}`);
    return null;
  }

  texte(o: Objet, cle: string, chemin: string): string | null {
    const v = champ(o, cle);
    const ici = `${chemin}${cle}`;
    if (v === undefined) return this.erreur(ici, 'champ manquant');
    if (typeof v !== 'string') return this.erreur(ici, 'un texte est attendu');
    if (v.trim() === '') return this.erreur(ici, 'texte vide');
    // En points de code (un « é » composé ou un emoji simple comptent pour un).
    const n = Array.from(v).length;
    if (n > NOM_PLAN_MAX) return this.erreur(ici, `${String(n)} caractères, ${String(NOM_PLAN_MAX)} au plus`);
    if (CONTROLE.test(v)) return this.erreur(ici, 'caractère de contrôle (retour à la ligne, tabulation…) interdit');
    if (INVISIBLE.test(v)) return this.erreur(ici, 'caractère invisible ou de direction du texte interdit');
    return v;
  }

  nombre(o: Objet, cle: string, chemin: string, bornes: { readonly min: number; readonly max: number }, unite: string): number | null {
    return this.valeur(champ(o, cle), `${chemin}${cle}`, bornes, unite);
  }

  valeur(v: unknown, ici: string, bornes: { readonly min: number; readonly max: number }, unite: string): number | null {
    if (v === undefined) return this.erreur(ici, 'champ manquant');
    if (typeof v !== 'number') return this.erreur(ici, 'un nombre est attendu');
    if (!Number.isFinite(v)) return this.erreur(ici, 'un nombre fini est attendu');
    if (v < bornes.min || v > bornes.max) return this.erreur(ici, `${fr(v)} hors bornes (de ${enMilliers(bornes.min)} à ${enMilliers(bornes.max)}${unite})`);
    return v;
  }

  liste(o: Objet, cle: string): readonly unknown[] | null {
    const v = champ(o, cle);
    if (v === undefined) return this.erreur(cle, 'champ manquant');
    if (!Array.isArray(v)) return this.erreur(cle, 'une liste est attendue');
    return v as readonly unknown[];
  }

  /** Une référence facultative (`zone`, `parent`) : absente ou null → null ; sinon un texte. */
  referenceFacultative(o: Objet, cle: string, chemin: string): string | null | undefined {
    const v = champ(o, cle);
    if (v === undefined || v === null) return null;
    if (typeof v !== 'string' || v.trim() === '') {
      this.erreur(`${chemin}${cle}`, 'une référence (texte) est attendue');
      return undefined;
    }
    return v;
  }
}

function lireGrille(l: Lecteur, v: unknown, chemin: string): GrillePlan | null | undefined {
  if (v === undefined || v === null) return null;
  if (!estObjet(v)) {
    l.erreur(chemin, 'un objet { nb_chapelles, nb_troncons, largeur_allee_m } est attendu');
    return undefined;
  }
  const entier = (cle: string, max: number): number | null => {
    const n = l.nombre(v, cle, `${chemin}.`, { min: 1, max }, '');
    if (n !== null && !Number.isInteger(n)) return l.erreur(`${chemin}.${cle}`, 'un nombre entier est attendu');
    return n;
  };
  const nbChapelles = entier('nb_chapelles', GRILLE_SERRE.chapellesMax);
  const nbTroncons = entier('nb_troncons', GRILLE_SERRE.tronconsMax);
  const allee = l.nombre(v, 'largeur_allee_m', `${chemin}.`, { min: 0, max: GRILLE_SERRE.alleeMaxM }, ' m');
  if (nbChapelles === null || nbTroncons === null || allee === null) return undefined;
  return { nb_chapelles: nbChapelles, nb_troncons: nbTroncons, largeur_allee_m: allee };
}

function lireContour(l: Lecteur, v: unknown, chemin: string, min = CONTOUR_SOMMETS_MIN, max = CONTOUR_SOMMETS_MAX): [number, number][] | null {
  if (v === undefined) return l.erreur(chemin, 'champ manquant');
  if (!Array.isArray(v)) return l.erreur(chemin, 'une liste de points [x, y] est attendue');
  const brut = v as readonly unknown[];
  if (brut.length < min) return l.erreur(chemin, `${String(brut.length)} point${brut.length > 1 ? 's' : ''}, il en faut ${String(min)} au moins`);
  if (brut.length > max) return l.erreur(chemin, `${String(brut.length)} points, ${String(max)} au plus`);
  const points: [number, number][] = [];
  for (const [i, p] of brut.entries()) {
    const ici = `${chemin}[${String(i)}]`;
    if (!Array.isArray(p) || p.length !== 2) {
      l.erreur(ici, 'un point [x, y] (deux nombres) est attendu');
      continue;
    }
    const paire = p as readonly unknown[];
    const x = l.valeur(paire[0], `${ici}[0]`, BORNES.coordonnee, ' m');
    const y = l.valeur(paire[1], `${ici}[1]`, BORNES.coordonnee, ' m');
    if (x !== null && y !== null) points.push([x, y]);
  }
  return points.length === brut.length ? points : null;
}

function lireBatiment(l: Lecteur, v: unknown, chemin: string): PlanBatiment | null {
  if (!estObjet(v)) return l.erreur(chemin, 'un objet est attendu');
  const c = `${chemin}.`;
  const ref = l.texte(v, 'ref', c);
  const nom = l.texte(v, 'nom', c);
  const typeBrut = champ(v, 'type');
  let type: TypeBatiment | null = null;
  if (typeBrut === undefined) l.erreur(`${c}type`, 'champ manquant');
  else if (typeof typeBrut !== 'string' || !(TYPES_BATIMENT as readonly string[]).includes(typeBrut)) l.erreur(`${c}type`, `type inconnu (${TYPES_BATIMENT.join(', ')})`);
  else type = typeBrut as TypeBatiment;
  const x = l.nombre(v, 'x', c, BORNES.coordonnee, ' m');
  const y = l.nombre(v, 'y', c, BORNES.coordonnee, ' m');
  const longueurM = l.nombre(v, 'longueurM', c, BORNES.dimension, ' m');
  const largeurM = l.nombre(v, 'largeurM', c, BORNES.dimension, ' m');
  const hauteurM = l.nombre(v, 'hauteurM', c, BORNES.hauteur, ' m');
  const orientationDeg = l.nombre(v, 'orientationDeg', c, BORNES.orientation, '°');
  const zone = l.referenceFacultative(v, 'zone', c);
  const grille = lireGrille(l, champ(v, 'grille'), `${c}grille`);
  const couvertureBrute = champ(v, 'couverture') ?? null;
  const couverture = type === null ? null : lireCouverture(type, couvertureBrute);
  if (type !== null && couvertureBrute !== null && couverture === null) l.erreur(`${c}couverture`, `valeur inconnue pour ce type de bâtiment (${couverturesDe(type).join(', ')})`);
  if (ref === null || nom === null || type === null || x === null || y === null || longueurM === null || largeurM === null || hauteurM === null || orientationDeg === null || zone === undefined || grille === undefined || (couvertureBrute !== null && couverture === null)) return null;
  return { ref, nom, type, x, y, longueurM, largeurM, hauteurM, orientationDeg, zone, grille, ...(couverture === null ? {} : { couverture }) };
}

function lireZone(l: Lecteur, v: unknown, chemin: string): PlanZone | null {
  if (!estObjet(v)) return l.erreur(chemin, 'un objet est attendu');
  const c = `${chemin}.`;
  const ref = l.texte(v, 'ref', c);
  const nom = l.texte(v, 'nom', c);
  const abriBrut = champ(v, 'typeAbri');
  let typeAbri: TypeAbri | null | undefined = null;
  if (abriBrut !== undefined && abriBrut !== null) {
    if (typeof abriBrut !== 'string' || !(TYPES_ABRI as readonly string[]).includes(abriBrut)) {
      l.erreur(`${c}typeAbri`, `type d’abri inconnu (${TYPES_ABRI.join(', ')})`);
      typeAbri = undefined;
    } else {
      typeAbri = abriBrut as TypeAbri;
    }
  }
  const parent = l.referenceFacultative(v, 'parent', c);
  const contour = lireContour(l, champ(v, 'contour'), `${c}contour`);
  const chapelles = lireChapelles(l, champ(v, 'chapelles'), `${c}chapelles`);
  const troncon = lireTroncon(l, champ(v, 'troncon'), `${c}troncon`);
  if (ref === null || nom === null || typeAbri === undefined || parent === undefined || contour === null || chapelles === undefined || troncon === undefined) return null;
  return { ref, nom, typeAbri, parent, contour, chapelles, ...(troncon === null ? {} : { troncon }) };
}

/** T112 : un entier de 1 au plus grand nombre de tronçons d'une grille ; absent ou null → null. */
function lireTroncon(l: Lecteur, v: unknown, chemin: string): number | null | undefined {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > GRILLE_SERRE.tronconsMax) {
    l.erreur(chemin, `un nombre entier de 1 à ${String(GRILLE_SERRE.tronconsMax)} est attendu (tronçons comptés de 1)`);
    return undefined;
  }
  return v;
}

/** T112 : « N » ou « N-M », entiers de 1 au plus grand nombre de chapelles d'une grille, N ≤ M ; absent ou null → null. */
function lireChapelles(l: Lecteur, v: unknown, chemin: string): ChapellesPlan | null | undefined {
  if (v === undefined || v === null) return null;
  const attendu = 'un texte « N » ou « N-M » est attendu (chapelles comptées de 1, par exemple « 4-7 »)';
  if (typeof v !== 'string') {
    l.erreur(chemin, attendu);
    return undefined;
  }
  const m = /^([1-9][0-9]{0,2})(?:-([1-9][0-9]{0,2}))?$/.exec(v);
  if (m === null) {
    l.erreur(chemin, attendu);
    return undefined;
  }
  const debut = Number(m[1]);
  const fin = m[2] === undefined ? debut : Number(m[2]);
  if (fin < debut) {
    l.erreur(chemin, `« ${v} » : la première chapelle vient avant la dernière (« ${String(fin)}-${String(debut)} »)`);
    return undefined;
  }
  if (fin > GRILLE_SERRE.chapellesMax) {
    l.erreur(chemin, `« ${v} » : ${String(GRILLE_SERRE.chapellesMax)} chapelles au plus`);
    return undefined;
  }
  return { debut, fin };
}

function lirePlanche(l: Lecteur, v: unknown, chemin: string): PlanPlanche | null {
  if (!estObjet(v)) return l.erreur(chemin, 'un objet est attendu');
  const c = `${chemin}.`;
  const zone = l.texte(v, 'zone', c);
  const code = l.texte(v, 'code', c);
  const x = l.nombre(v, 'x', c, BORNES.coordonnee, ' m');
  const y = l.nombre(v, 'y', c, BORNES.coordonnee, ' m');
  const longueurM = l.nombre(v, 'longueurM', c, BORNES.dimension, ' m');
  const largeurM = l.nombre(v, 'largeurM', c, BORNES.dimension, ' m');
  const orientationDeg = l.nombre(v, 'orientationDeg', c, BORNES.orientation, '°');
  if (zone === null || code === null || x === null || y === null || longueurM === null || largeurM === null || orientationDeg === null) return null;
  return { zone, code, x, y, longueurM, largeurM, orientationDeg };
}

/** T111 : une valeur parmi `permises`, ou null avec l'erreur notée. */
function lireParmi<T extends string>(l: Lecteur, o: Objet, cle: string, chemin: string, permises: readonly T[]): T | null {
  const v = champ(o, cle);
  if (v === undefined) return l.erreur(`${chemin}${cle}`, 'champ manquant');
  return permises.find((p) => p === v) ?? l.erreur(`${chemin}${cle}`, `valeur inconnue (${permises.join(', ')})`);
}

function lireArbre(l: Lecteur, v: unknown, chemin: string): PlanArbre | null {
  if (!estObjet(v)) return l.erreur(chemin, 'un objet est attendu');
  const c = `${chemin}.`;
  const x = l.nombre(v, 'x', c, BORNES.coordonnee, ' m');
  const y = l.nombre(v, 'y', c, BORNES.coordonnee, ' m');
  const rayonM = l.nombre(v, 'rayonM', c, BORNES.rayonArbre, ' m');
  const hauteurM = l.nombre(v, 'hauteurM', c, BORNES.hauteurArbre, ' m');
  const sorte = lireParmi(l, v, 'sorte', c, SORTES_ARBRE);
  const groupeBrut = champ(v, 'groupe') ?? null;
  const groupe = groupeBrut === null ? null : l.texte(v, 'groupe', c);
  if (x === null || y === null || rayonM === null || hauteurM === null || sorte === null || (groupeBrut !== null && groupe === null)) return null;
  return { x, y, rayonM, hauteurM, sorte, ...(groupe === null ? {} : { groupe }) };
}

function lireSurface(l: Lecteur, v: unknown, chemin: string): PlanSurface | null {
  if (!estObjet(v)) return l.erreur(chemin, 'un objet est attendu');
  const c = `${chemin}.`;
  const genre = lireParmi(l, v, 'genre', c, GENRES_SURFACE);
  const nom = l.texte(v, 'nom', c);
  const contour = lireContour(l, champ(v, 'contour'), `${c}contour`);
  return genre === null || nom === null || contour === null ? null : { genre, nom, contour };
}

/** T133 : nom facultatif, nature facultative (absente ou nulle : un chemin), largeur et points aux bornes de `validerChemin`. */
function lireChemin(l: Lecteur, v: unknown, chemin: string): PlanChemin | null {
  if (!estObjet(v)) return l.erreur(chemin, 'un objet est attendu');
  const c = `${chemin}.`;
  const nomBrut = champ(v, 'nom') ?? null;
  const nom = nomBrut === null ? null : l.texte(v, 'nom', c);
  const nature = natureDeChemin(champ(v, 'nature')) ?? l.erreur(`${c}nature`, `valeur inconnue (${NATURES_CHEMIN.join(', ')})`);
  const largeurM = l.nombre(v, 'largeurM', c, { min: 0.001, max: PLAFOND_LARGEUR_CHEMIN_M }, ' m');
  const points = lireContour(l, champ(v, 'points'), `${c}points`, CHEMIN_POINTS_MIN, CHEMIN_POINTS_MAX);
  if ((nomBrut !== null && nom === null) || nature === null || largeurM === null || points === null) return null;
  const r = validerChemin({ points: points.map(([x, y]) => ({ x, y })), largeur_m: largeurM });
  return r.ok ? { nom, nature, largeurM, points } : l.erreur(`${c}points`, r.erreur.message);
}

/** T111 : deux surfaces de même genre et de même nom : au réimport, on ne saurait plus laquelle est laquelle. */
function verifierSurfaces(l: Lecteur, surfaces: readonly (PlanSurface | null)[]): void {
  const vues = new Map<string, number>();
  surfaces.forEach((s, i) => {
    if (s === null) return;
    const cle = `${s.genre}\u0000${nomDePlan(s.nom)}`;
    const avant = vues.get(cle);
    if (avant === undefined) vues.set(cle, i);
    else l.erreur(`surfaces[${String(i)}].nom`, `« ${s.nom} » est déjà le nom de surfaces[${String(avant)}], du même genre`);
  });
}

/**
 * Les liens du plan, éléments lisibles seulement : refs uniques, références qui pointent sur une zone, pas de boucle de parents,
 * un bâtiment au plus par zone, un code de planche au plus par zone (comme la base).
 */
function verifierLiens(l: Lecteur, b: readonly (PlanBatiment | null)[], z: readonly (PlanZone | null)[], p: readonly (PlanPlanche | null)[]): void {
  const refs = (liste: readonly ({ readonly ref: string } | null)[], cle: string): Map<string, number> => {
    const vus = new Map<string, number>();
    liste.forEach((e, i) => {
      if (e === null) return;
      const avant = vus.get(e.ref);
      if (avant === undefined) vus.set(e.ref, i);
      else l.erreur(`${cle}[${String(i)}].ref`, `« ${e.ref} » est déjà la ref de ${cle}[${String(avant)}]`);
    });
    return vus;
  };
  refs(b, 'batiments');
  const zones = refs(z, 'zones');
  const abritees = new Map<string, number>();
  b.forEach((e, i) => {
    if (e?.zone == null) return;
    if (!zones.has(e.zone)) {
      l.erreur(`batiments[${String(i)}].zone`, `aucune zone n’a la ref « ${e.zone} »`);
      return;
    }
    const avant = abritees.get(e.zone);
    if (avant === undefined) abritees.set(e.zone, i);
    else l.erreur(`batiments[${String(i)}].zone`, `la zone « ${e.zone} » est déjà abritée par batiments[${String(avant)}]`);
  });
  z.forEach((e, i) => {
    if (e?.parent != null && !zones.has(e.parent)) l.erreur(`zones[${String(i)}].parent`, `aucune zone n’a la ref « ${e.parent} »`);
  });
  // T112 : des chapelles et un tronçon se déclarent sur une sous-zone d'une serre à grille, dans sa grille. Deux zones peuvent se
  // recouper (le fichier ne l'interdit pas).
  z.forEach((e, i) => {
    if (e === null || (e.chapelles == null && e.troncon === undefined)) return;
    const rang = e.parent === null ? undefined : abritees.get(e.parent);
    const serre = rang === undefined ? null : (b[rang] ?? null);
    const grille = serre?.grille ?? null;
    const verifier = (cle: 'chapelles' | 'troncon', valeur: number | undefined, max: (g: GrillePlan) => number, mot: string): void => {
      if (valeur === undefined) return;
      const ici = `zones[${String(i)}].${cle}`;
      if (serre === null || grille === null) {
        l.erreur(ici, `${cle === 'chapelles' ? 'des chapelles se déclarent' : 'un tronçon se déclare'} sur une sous-zone d’une serre qui a une grille (\`parent\` : la zone abritée par la serre)`);
        return;
      }
      const n = max(grille);
      if (valeur > n) l.erreur(ici, `${mot} ${String(valeur)} : « ${serre.nom} » a ${String(n)} ${mot}${n > 1 ? 's' : ''}`);
    };
    verifier('chapelles', e.chapelles?.fin, (g) => g.nb_chapelles, 'chapelle');
    verifier('troncon', e.troncon, (g) => g.nb_troncons, 'tronçon');
  });
  // Boucles, en temps linéaire : chaque zone est parcourue une fois. On remonte les parents en marquant le chemin « en cours » ; retomber
  // sur une zone en cours ferme une boucle, signalée une fois, sur sa zone de plus petit rang.
  const parentDe = new Map<string, string | null>();
  for (const e of z) if (e !== null && !parentDe.has(e.ref)) parentDe.set(e.ref, e.parent);
  const etat = new Map<string, 'en_cours' | 'vue'>();
  z.forEach((e, i) => {
    if (e === null || zones.get(e.ref) !== i || etat.has(e.ref)) return;
    const chemin: string[] = [];
    let courante: string | null = e.ref;
    while (courante !== null && parentDe.has(courante) && !etat.has(courante)) {
      etat.set(courante, 'en_cours');
      chemin.push(courante);
      courante = parentDe.get(courante) ?? null;
    }
    if (courante !== null && etat.get(courante) === 'en_cours') {
      const boucle = chemin.slice(chemin.indexOf(courante));
      let rang = Infinity;
      for (const r of boucle) rang = Math.min(rang, zones.get(r) ?? Infinity);
      const dite = boucle.length <= 6 ? [...boucle, courante].join(' → ') : `${boucle.slice(0, 3).join(' → ')} → … → ${courante}, ${String(boucle.length)} zones`;
      l.erreur(`zones[${String(rang)}].parent`, `boucle de zones (${dite})`);
    }
    for (const r of chemin) etat.set(r, 'vue');
  });
  // Deux zones, ou deux bâtiments, de même nom dans le plan : on ne saurait plus lequel est lequel (un bâtiment et sa zone, si).
  const nomsUniques = (liste: readonly ({ readonly nom: string } | null)[], cle: string): void => {
    const vus = new Map<string, number>();
    liste.forEach((e, i) => {
      if (e === null) return;
      const n = nomDePlan(e.nom);
      const avant = vus.get(n);
      if (avant === undefined) vus.set(n, i);
      else l.erreur(`${cle}[${String(i)}].nom`, `« ${e.nom} » est déjà le nom de ${cle}[${String(avant)}]`);
    });
  };
  nomsUniques(b, 'batiments');
  nomsUniques(z, 'zones');
  const codes = new Map<string, number>();
  p.forEach((e, i) => {
    if (e === null) return;
    if (!zones.has(e.zone)) {
      l.erreur(`planches[${String(i)}].zone`, `aucune zone n’a la ref « ${e.zone} »`);
      return;
    }
    const cle = `${e.zone}\u0000${e.code.trim().toLowerCase()}`;
    const avant = codes.get(cle);
    if (avant === undefined) codes.set(cle, i);
    else l.erreur(`planches[${String(i)}].code`, `« ${e.code} » est déjà le code de planches[${String(avant)}], dans la même zone`);
  });
}

/** T99 : la clé facultative `reperes` : absente → null ; sinon exactement 2 points nommés, à 10 m l'un de l'autre au moins. */
function lireReperes(l: Lecteur, v: unknown): readonly [Repere, Repere] | null {
  if (v === undefined) return null;
  if (!Array.isArray(v)) return l.erreur('reperes', 'une liste de 2 points { nom, x, y } est attendue');
  const brut = v as readonly unknown[];
  if (brut.length !== 2) return l.erreur('reperes', `${String(brut.length)} point${brut.length > 1 ? 's' : ''}, il en faut 2`);
  const lus = brut.map((r, i): Repere | null => {
    const ici = `reperes[${String(i)}]`;
    if (!estObjet(r)) return l.erreur(ici, 'un objet { nom, x, y } est attendu');
    const nom = l.texte(r, 'nom', `${ici}.`);
    const x = l.nombre(r, 'x', `${ici}.`, BORNES.coordonnee, ' m');
    const y = l.nombre(r, 'y', `${ici}.`, BORNES.coordonnee, ' m');
    return nom === null || x === null || y === null ? null : { nom, x, y };
  });
  const [a, b] = lus;
  if (a == null || b == null) return null;
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (d < REPERES_DISTANCE_MIN_M) return l.erreur('reperes', `les deux points sont à ${fr(Math.round(d * 100) / 100)} m l’un de l’autre, il en faut ${String(REPERES_DISTANCE_MIN_M)} au moins`);
  return [a, b];
}

/**
 * Lit un plan préparé. Rend le plan typé (clés inconnues ignorées, `zone`, `grille`, `typeAbri` et `parent` absents à null), ou
 * TOUTES les erreurs, en français, chacune précédée de son chemin (« zones[3].contour : 2 points, il en faut 3 au moins »).
 */
export function lirePlanPrepare(texte: string): ResultatLecturePlan {
  try {
    return lireSansGarde(texte);
  } catch {
    return { ok: false, erreurs: ['fichier : illisible'] };
  }
}

function lireSansGarde(texte: string): ResultatLecturePlan {
  // Chaque unité UTF-16 fait au moins un octet : au-delà de la borne en unités, inutile de compter.
  if (texte.length > TAILLE_MAX_PLAN_OCTETS || octetsUtf8(texte) > TAILLE_MAX_PLAN_OCTETS) {
    return { ok: false, erreurs: ['fichier : plus de 1 Mo, il n’est pas lu (coupez le plan en plusieurs fichiers)'] };
  }
  let brut: unknown;
  try {
    brut = JSON.parse(texte);
  } catch {
    return { ok: false, erreurs: ['fichier : ce n’est pas du JSON lisible'] };
  }
  if (!estObjet(brut)) return { ok: false, erreurs: ['fichier : un objet JSON est attendu (le plan entre accolades)'] };
  // Trop d'éléments : refusé avant d'en lire un seul (un fichier de 1 Mo de « {} » ne fige pas le téléphone).
  const longueur = (cle: string): number => {
    const v = champ(brut, cle);
    return Array.isArray(v) ? v.length : 0;
  };
  const total = longueur('batiments') + longueur('zones') + longueur('planches');
  if (total > ECRITURES_MAX_PLAN) {
    return { ok: false, erreurs: [`plan : ${String(total).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} éléments, ${String(ECRITURES_MAX_PLAN)} au plus par import : coupez le plan en deux fichiers`] };
  }
  // T111 : les arbres et les surfaces ont leur propre plafond, refusé lui aussi avant d'en lire un seul.
  const decor = longueur('arbres') + longueur('surfaces');
  if (decor > ELEMENTS_DECOR_MAX_PLAN) {
    return { ok: false, erreurs: [`plan : ${enMilliers(decor)} arbres, bassins et cours, ${enMilliers(ELEMENTS_DECOR_MAX_PLAN)} au plus par import : coupez le plan en deux fichiers`] };
  }
  const nChemins = longueur('chemins');
  if (nChemins > CHEMINS_MAX_PLAN) {
    return { ok: false, erreurs: [`plan : ${enMilliers(nChemins)} chemins, ${String(CHEMINS_MAX_PLAN)} au plus par import : coupez le plan en deux fichiers`] };
  }
  const l = new Lecteur();
  const format = champ(brut, 'format');
  if (format !== FORMAT) l.erreur('format', format === undefined ? `champ manquant (« ${FORMAT} » attendu)` : `« ${FORMAT} » attendu`);
  const version = champ(brut, 'version');
  if (version !== VERSION) l.erreur('version', version === undefined ? `champ manquant (${String(VERSION)} attendu)` : `version ${String(VERSION)} attendue`);
  const nom = l.texte(brut, 'nom', '');
  const listes = { batiments: l.liste(brut, 'batiments'), zones: l.liste(brut, 'zones'), planches: l.liste(brut, 'planches') };
  // Clés facultatives : absentes (ou null), elles ne sont pas dans le plan lu.
  const facultative = (cle: string): readonly unknown[] | null => ((champ(brut, cle) ?? null) === null ? null : l.liste(brut, cle));
  const [listeArbres, listeSurfaces, listeChemins] = [facultative('arbres'), facultative('surfaces'), facultative('chemins')];
  if (total + decor + nChemins === 0 && listes.batiments !== null && listes.zones !== null && listes.planches !== null) l.erreur('plan', 'vide : aucun bâtiment, aucune zone, aucune planche');
  // Chaque élément est lu, même si un autre est fautif : toutes les erreurs en une fois.
  const lus = <T>(liste: readonly unknown[] | null, cle: string, lire: (l: Lecteur, v: unknown, chemin: string) => T | null): (T | null)[] =>
    (liste ?? []).map((v, i) => lire(l, v, `${cle}[${String(i)}]`));
  const b = lus(listes.batiments, 'batiments', lireBatiment);
  const z = lus(listes.zones, 'zones', lireZone);
  const p = lus(listes.planches, 'planches', lirePlanche);
  verifierLiens(l, b, z, p);
  const arbres = lus(listeArbres, 'arbres', lireArbre);
  const surfaces = lus(listeSurfaces, 'surfaces', lireSurface);
  verifierSurfaces(l, surfaces);
  const chemins = lus(listeChemins, 'chemins', lireChemin);
  const reperes = lireReperes(l, champ(brut, 'reperes'));
  if (l.total > 0 || nom === null) return { ok: false, erreurs: l.total > 0 ? plafonner(l.erreurs, l.total) : ['nom : illisible'] };
  const complets = <T>(liste: readonly (T | null)[]): T[] => liste.filter((e): e is T => e !== null);
  return {
    ok: true,
    plan: {
      nom,
      batiments: complets(b),
      zones: complets(z),
      planches: complets(p),
      ...(reperes === null ? {} : { reperes }),
      ...(listeArbres === null ? {} : { arbres: complets(arbres) }),
      ...(listeSurfaces === null ? {} : { surfaces: complets(surfaces) }),
      ...(listeChemins === null ? {} : { chemins: sansDoubles(complets(chemins)) }),
    },
  };
}

// ── Conflits de noms (règle 3) ───────────────────────────────────────────────────────────────────

/**
 * Les noms des zones du plan (tels qu'écrits, ordre du plan, sans doublon) qui sont déjà ceux d'une zone de la ferme, comparés comme
 * l'appli les compare (NFKC, espaces internes ramenées à une seule, sans casse, ni accents, ni espaces autour).
 */
export function zonesEnConflit(plan: PlanPrepare, nomsExistants: readonly string[]): string[] {
  const pris = new Set(nomsExistants.map(nomDePlan));
  const conflits: string[] = [];
  for (const z of plan.zones) if (pris.has(nomDePlan(z.nom)) && !conflits.includes(z.nom)) conflits.push(z.nom);
  return conflits;
}

// ── Ce que l'appli accepte (au-delà du fichier) ──────────────────────────────────────────────────

const estSerre = (t: TypeBatiment): boolean => t === 'serre_tunnel' || t === 'serre_chapelle';

/**
 * Les zones du plan qui n'ont pas de contour à elles dans l'appli : celles qu'un bâtiment abrite (leur forme est celle du
 * bâtiment), et les sous-zones d'une zone abritée par une serre (ce sont ses bandes ou ses cases, T86 et T88). Leur contour du
 * fichier est ignoré.
 */
export function zonesSansContour(plan: PlanPrepare): Set<string> {
  const abritees = new Set(plan.batiments.flatMap((b) => (b.zone === null ? [] : [b.zone])));
  const sousSerre = new Set(plan.batiments.flatMap((b) => (b.zone !== null && estSerre(b.type) ? [b.zone] : [])));
  return new Set(plan.zones.filter((z) => abritees.has(z.ref) || (z.parent !== null && sousSerre.has(z.parent))).map((z) => z.ref));
}

/**
 * Ce que le fichier permet mais que l'appli refuserait à l'enregistrement, dit dès l'aperçu, avec le nom de l'élément et la
 * limite : dimensions et grille d'un bâtiment (PLAFONDS_BATIMENT, règles de la grille), largeur d'une planche, contour d'une zone
 * qui se recoupe ou n'a pas de surface. Liste vide : tout passe.
 */
export function refusDeLAppli(plan: PlanPrepare): string[] {
  const erreurs: string[] = [];
  plan.batiments.forEach((b, i) => {
    // Mêmes plafonds et même grille que le placement d'un bâtiment (./ligne.ts, rejoué par la porte et le serveur), sans en
    // charger le code : la fiche d'import reste un petit morceau.
    const refus = (champ: string, message: string): void => {
      erreurs.push(`batiments[${String(i)}].${champ} : « ${b.nom} » : ${message}`);
    };
    if (b.longueurM > PLAFONDS_BATIMENT.longueurM) refus('longueurM', `la longueur d’un bâtiment est de ${String(PLAFONDS_BATIMENT.longueurM)} m au plus.`);
    if (b.largeurM > PLAFONDS_BATIMENT.largeurM) refus('largeurM', `la largeur d’un bâtiment est de ${String(PLAFONDS_BATIMENT.largeurM)} m au plus.`);
    // Au millimètre, comme elle sera écrite : 0,4 mm vaut 0.
    if (!(Math.round(b.hauteurM * 1000) > 0)) refus('hauteurM', 'la hauteur d’un bâtiment est d’au moins 1 mm.');
    const g = b.grille;
    if (g !== null && dimensionsGrille({ longueurM: b.longueurM, largeurM: b.largeurM, nbChapelles: g.nb_chapelles, nbTroncons: g.nb_troncons, largeurAlleeM: g.largeur_allee_m }) === null) {
      refus('grille', `les chapelles ou les tronçons feraient moins d’un millimètre : réduisez les allées (${fr(g.largeur_allee_m)} m) ou le nombre de tronçons (${String(g.nb_troncons)}).`);
    }
  });
  const sansContour = zonesSansContour(plan);
  plan.zones.forEach((z, i) => {
    if (sansContour.has(z.ref)) return;
    const r = validerContour(z.contour.map(([x, y]) => ({ x, y })));
    if (!r.ok) erreurs.push(`zones[${String(i)}].contour : « ${z.nom} » : ${r.erreur.message}`);
  });
  plan.planches.forEach((p, i) => {
    if (p.largeurM > LARGEUR_EMPLACEMENT_MAX_M) erreurs.push(`planches[${String(i)}].largeurM : « ${p.code} » : la largeur d’une planche est de ${enMilliers(LARGEUR_EMPLACEMENT_MAX_M)} m au plus.`);
  });
  plan.surfaces?.forEach((s, i) => {
    const r = validerContour(s.contour.map(([x, y]) => ({ x, y })));
    if (!r.ok) erreurs.push(`surfaces[${String(i)}].contour : « ${s.nom} » : ${r.erreur.message}`);
  });
  return plafonner(erreurs);
}

// ── Pose (règle 4) ───────────────────────────────────────────────────────────────────────────────

const RAD = Math.PI / 180;

/** Demi-étendues (est-ouest, nord-sud) d'un rectangle de longueur L au cap θ et de largeur l. */
function demiEtendues(longueurM: number, largeurM: number, orientationDeg: number): { readonly dx: number; readonly dy: number } {
  const s = Math.abs(Math.sin(orientationDeg * RAD));
  const c = Math.abs(Math.cos(orientationDeg * RAD));
  return { dx: (s * longueurM + c * largeurM) / 2, dy: (c * longueurM + s * largeurM) / 2 };
}

/**
 * Centre du rectangle englobant le plan (repère du fichier) : bâtiments et planches tournés de leur cap, contours des zones et des
 * surfaces, pieds des arbres, points des chemins.
 */
export function centreDuPlan(plan: PlanPrepare): PointLocal {
  let [xMin, xMax, yMin, yMax] = [Infinity, -Infinity, Infinity, -Infinity];
  const etendre = (x: number, y: number, dx = 0, dy = 0): void => {
    xMin = Math.min(xMin, x - dx);
    xMax = Math.max(xMax, x + dx);
    yMin = Math.min(yMin, y - dy);
    yMax = Math.max(yMax, y + dy);
  };
  for (const r of [...plan.batiments, ...plan.planches]) {
    const { dx, dy } = demiEtendues(r.longueurM, r.largeurM, r.orientationDeg);
    etendre(r.x, r.y, dx, dy);
  }
  for (const z of [...plan.zones, ...(plan.surfaces ?? [])]) for (const [x, y] of z.contour) etendre(x, y);
  for (const a of plan.arbres ?? []) etendre(a.x, a.y);
  for (const c of plan.chemins ?? []) for (const [x, y] of c.points) etendre(x, y);
  return xMin > xMax ? { x: 0, y: 0 } : { x: (xMin + xMax) / 2, y: (yMin + yMax) / 2 };
}

export interface PoseDuPlan {
  /** Centre de la vue, repère de la ferme (y vers le nord). */
  readonly centre: PointLocal;
  /** Rotation du plan, degrés, sens horaire vu du ciel. */
  readonly orientationDeg: Degres;
}

export interface RectanglePose {
  readonly centre: PointLocal;
  readonly orientationDeg: Degres;
}

/** Le plan posé dans le repère de la ferme, élément par élément, dans l'ordre du plan. */
export interface PlanPose {
  readonly batiments: readonly RectanglePose[];
  readonly zones: readonly { readonly contour: readonly PointLocal[] }[];
  readonly planches: readonly RectanglePose[];
  /** T111 : absents quand le plan n'en a pas la clé. */
  readonly arbres?: readonly { readonly centre: PointLocal }[];
  readonly surfaces?: readonly { readonly contour: readonly PointLocal[] }[];
  /** T133 */
  readonly chemins?: readonly { readonly points: readonly PointLocal[] }[];
}

/** T111 : les arbres et les surfaces du plan (T133 : et ses chemins), posés par `point` (repère du fichier vers celui de la ferme). */
function poserDecor(plan: PlanPrepare, point: (x: number, y: number) => PointLocal): Pick<PlanPose, 'arbres' | 'surfaces' | 'chemins'> {
  return {
    ...(plan.arbres === undefined ? {} : { arbres: plan.arbres.map((a) => ({ centre: point(a.x, a.y) })) }),
    ...(plan.surfaces === undefined ? {} : { surfaces: plan.surfaces.map((s) => ({ contour: s.contour.map(([x, y]) => point(x, y)) })) }),
    ...(plan.chemins === undefined ? {} : { chemins: plan.chemins.map((c) => ({ points: c.points.map(([x, y]) => point(x, y)) })) }),
  };
}

const capDans360 = (v: number): number => {
  const c = ((v % 360) + 360) % 360;
  return c >= 360 ? 0 : c;
};

/**
 * Pose le plan : son centre (`centreDuPlan`) va au centre de la vue, et le plan tourne de `orientationDeg` (sens horaire vu du
 * ciel) autour de ce centre ; le sud du fichier devient le sud de la ferme (y inversé). Caps ramenés dans [0, 360[. Sans mutation.
 */
export function poserPlan(plan: PlanPrepare, pose: PoseDuPlan): PlanPose {
  return poserAutour(plan, centreDuPlan(plan), pose.centre, pose.orientationDeg);
}

/** Le plan tourné de `rotationDeg` (sens horaire vu du ciel) autour du point `pivot` du fichier, qui va en `centre` (repère de la ferme). */
function poserAutour(plan: PlanPrepare, pivot: PointLocal, centre: PointLocal, rotationDeg: number): PlanPose {
  const t = rotationDeg * RAD;
  const [s, k] = [Math.sin(t), Math.cos(t)];
  const point = (x: number, y: number): PointLocal => {
    const dx = x - pivot.x;
    const dn = pivot.y - y;
    return { x: centre.x + dx * k + dn * s, y: centre.y - dx * s + dn * k };
  };
  const rectangle = (r: { readonly x: number; readonly y: number; readonly orientationDeg: number }): RectanglePose => ({
    centre: point(r.x, r.y),
    orientationDeg: capDans360(r.orientationDeg + rotationDeg),
  });
  return {
    batiments: plan.batiments.map(rectangle),
    zones: plan.zones.map((z) => ({ contour: z.contour.map(([x, y]) => point(x, y)) })),
    planches: plan.planches.map(rectangle),
    ...poserDecor(plan, point),
  };
}

// ── T96 : importer un plan calé sur un bâtiment déjà placé ───────────────────────────────────────

/** Ce que l'import sait de la ferme (repère de la ferme, y vers le nord) : ses bâtiments, tous placés, et ses zones. */
export interface FermeDeLImport {
  readonly batiments: readonly {
    readonly nom: string;
    readonly centre: PointLocal;
    readonly orientationDeg: number;
    readonly longueurM: number;
    readonly largeurM: number;
  }[];
  readonly zones: readonly { readonly nom: string }[];
}

export interface ElementsDejaPresents {
  /** Noms (tels qu'écrits dans le plan) des bâtiments, puis des zones, du plan déjà dans la ferme, dans l'ordre du plan. */
  readonly presents: readonly string[];
  /** Indices (dans le plan, croissants) de ce qui ne sera pas créé : les éléments présents et tout leur contenu. */
  readonly exclus: { readonly batiments: readonly number[]; readonly zones: readonly number[]; readonly planches: readonly number[] };
  /** Les bâtiments du plan présents dans la ferme : ceux sur lesquels caler l'import. */
  readonly calages: readonly { readonly batiment: number; readonly nom: string }[];
  /** Les noms (tels qu'écrits dans le plan) portés par plusieurs bâtiments de la ferme : présents, mais jamais calages (on ne saurait lequel). */
  readonly calagesAmbigus: readonly { readonly nom: string; readonly nombre: number }[];
}

/**
 * T96 règle 1 : les éléments du plan déjà dans la ferme, même genre (bâtiment pour bâtiment, zone pour zone) et même nom comparé comme
 * `zonesEnConflit` ; un bâtiment qui abrite une zone présente l'est aussi (sans être un calage : il n'est pas dans la ferme). Ils ne sont
 * pas créés, ni leur contenu : sous-zones d'une zone présente (à tous les niveaux), zone abritée par un bâtiment présent et ses sous-zones,
 * planches de toutes ces zones. Pur, sans mutation.
 */
export function elementsDejaPresents(plan: PlanPrepare, ferme: FermeDeLImport): ElementsDejaPresents {
  const batimentsFerme = new Map<string, number>();
  for (const b of ferme.batiments) batimentsFerme.set(nomDePlan(b.nom), (batimentsFerme.get(nomDePlan(b.nom)) ?? 0) + 1);
  const zonesFerme = new Set(ferme.zones.map((z) => nomDePlan(z.nom)));
  const zonesPresentes = plan.zones.flatMap((z, i) => (zonesFerme.has(nomDePlan(z.nom)) ? [i] : []));
  const refsPresentes = new Set(zonesPresentes.map((i) => plan.zones[i]?.ref ?? ''));
  // Les bâtiments de la ferme sous le même nom : présents ; seuls ceux dont le nom n'y est porté qu'une fois sont des calages.
  const nombreDans = (i: number): number => batimentsFerme.get(nomDePlan(plan.batiments[i]?.nom ?? '')) ?? 0;
  const memeNom = plan.batiments.flatMap((_b, i) => (nombreDans(i) > 0 ? [i] : []));
  // Décision du chef : un bâtiment qui abrite une zone déjà dans la ferme est lui aussi présent (pas de second bâtiment au-dessus d'elle).
  const listes = plan.batiments.flatMap((b, i) => (nombreDans(i) > 0 || (b.zone !== null && refsPresentes.has(b.zone)) ? [i] : []));
  // Les zones écartées : les présentes, celles des bâtiments présents, puis leurs sous-zones, niveau par niveau (le plan lu n'a pas de boucle).
  const ecartees = new Set<string>([...refsPresentes, ...listes.flatMap((i) => plan.batiments[i]?.zone ?? [])]);
  const filles = new Map<string, string[]>();
  for (const z of plan.zones) if (z.parent !== null) filles.set(z.parent, [...(filles.get(z.parent) ?? []), z.ref]);
  for (const pile = [...ecartees]; pile.length > 0; ) {
    for (const f of filles.get(pile.pop() ?? '') ?? []) {
      if (ecartees.has(f)) continue;
      ecartees.add(f);
      pile.push(f);
    }
  }
  // Relecture : un bâtiment dont la zone abritée est écartée, pour n'importe quelle raison, est écarté avec elle (sa zone n'est pas créée).
  const batiments = plan.batiments.flatMap((b, i) => (listes.includes(i) || (b.zone !== null && ecartees.has(b.zone)) ? [i] : []));
  return {
    presents: [...listes.map((i) => plan.batiments[i]?.nom ?? ''), ...zonesPresentes.map((i) => plan.zones[i]?.nom ?? '')],
    exclus: {
      batiments,
      zones: plan.zones.flatMap((z, i) => (ecartees.has(z.ref) ? [i] : [])),
      planches: plan.planches.flatMap((p, i) => (ecartees.has(p.zone) ? [i] : [])),
    },
    calages: memeNom.filter((i) => nombreDans(i) === 1).map((i) => ({ batiment: i, nom: plan.batiments[i]?.nom ?? '' })),
    calagesAmbigus: memeNom.filter((i) => nombreDans(i) > 1).map((i) => ({ nom: plan.batiments[i]?.nom ?? '', nombre: nombreDans(i) })),
  };
}

/** T111 : ce que l'import sait du décor de la ferme (lignes non supprimées de la ferme ouverte, repère de la ferme). */
export interface DecorDeLaFerme {
  readonly arbres: readonly { readonly x: number; readonly y: number; readonly sorte: string }[];
  readonly surfaces: readonly { readonly genre: string; readonly nom: string }[];
}

/** Un arbre de même sorte à moins de cette distance de sa place posée est le même arbre. */
const MEME_ARBRE_M = 0.5;
type ArbreDeLaFerme = DecorDeLaFerme['arbres'][number];
const AUCUN_ARBRE: ReadonlySet<ArbreDeLaFerme> = new Set();

/**
 * T111 : les indices (dans le plan, croissants) des arbres et des surfaces du plan déjà dans la ferme : une surface de même genre et de
 * même nom (`nomDePlan`), un arbre de même sorte à MOINS de 50 cm de la place où le plan le pose. Les arbres de la ferme sont rangés par
 * carreaux de 50 cm : 1 000 arbres contre 2 000 restent immédiats. Pur, sans mutation.
 *
 * `echelle` (`echelleDuCalage`, autour du centre du bâtiment de calage) : le plan a pu être posé en deux points, donc à une autre échelle.
 * Un arbre se reconnaît d'abord à sa place à cette échelle, puis à sa place posée ; un arbre de la ferme reconnu la première fois ne sert
 * plus la seconde. Elle ne sert qu'à reconnaître : la place de ce qui est créé reste celle de `pose`.
 */
export function decorDejaPresent(
  plan: PlanPrepare,
  pose: PlanPose,
  ferme: DecorDeLaFerme,
  echelle?: { readonly centre: PointLocal; readonly k: number },
): { readonly arbres: readonly number[]; readonly surfaces: readonly number[] } {
  const carreau = (v: number): number => Math.floor(v / MEME_ARBRE_M);
  const parCarreau = new Map<string, ArbreDeLaFerme[]>();
  for (const a of ferme.arbres) {
    const cle = `${a.sorte} ${String(carreau(a.x))} ${String(carreau(a.y))}`;
    const liste = parCarreau.get(cle);
    if (liste === undefined) parCarreau.set(cle, [a]);
    else liste.push(a);
  }
  /** L'arbre de la ferme le plus proche de `p`, de cette sorte et à moins de 50 cm, hors de `sauf`. */
  const planteEn = (sorte: string, p: PointLocal, sauf: ReadonlySet<ArbreDeLaFerme>): ArbreDeLaFerme | null => {
    let [proche, distance]: [ArbreDeLaFerme | null, number] = [null, MEME_ARBRE_M];
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const a of parCarreau.get(`${sorte} ${String(carreau(p.x) + i)} ${String(carreau(p.y) + j)}`) ?? []) {
          const d = Math.hypot(a.x - p.x, a.y - p.y);
          if (d < distance && !sauf.has(a)) [proche, distance] = [a, d];
        }
      }
    }
    return proche;
  };
  const centres = (plan.arbres ?? []).map((a, i) => ({ sorte: a.sorte, centre: pose.arbres?.[i]?.centre }));
  const reconnus = new Set<number>();
  const pris = new Set<ArbreDeLaFerme>();
  if (echelle !== undefined && echelle.k !== 1) {
    const { centre: o, k } = echelle;
    centres.forEach(({ sorte, centre }, i) => {
      const a = centre === undefined ? null : planteEn(sorte, { x: o.x + (centre.x - o.x) * k, y: o.y + (centre.y - o.y) * k }, AUCUN_ARBRE);
      if (a === null) return;
      reconnus.add(i);
      pris.add(a);
    });
  }
  const cleSurface = (s: { readonly genre: string; readonly nom: string }): string => `${s.genre} ${nomDePlan(s.nom)}`;
  const surfaces = new Set(ferme.surfaces.map(cleSurface));
  return {
    arbres: centres.flatMap(({ sorte, centre }, i) => (reconnus.has(i) || (centre !== undefined && planteEn(sorte, centre, pris) !== null) ? [i] : [])),
    surfaces: (plan.surfaces ?? []).flatMap((s, i) => (surfaces.has(cleSurface(s)) ? [i] : [])),
  };
}

/** T133 : les mêmes points à moins de 50 cm près, dans un sens ou dans l'autre. */
function memeTrace(a: readonly PointLocal[], b: readonly PointLocal[]): boolean {
  const pres = (sens: readonly PointLocal[]): boolean =>
    a.every((p, i) => {
      const q = sens[i];
      return q !== undefined && Math.hypot(p.x - q.x, p.y - q.y) < MEME_ARBRE_M;
    });
  return a.length === b.length && (pres(b) || pres([...b].reverse()));
}
const nomDeCle = (nom: string | null): string => nomDePlan(nom ?? '');

/** T133 : un chemin donné deux fois dans le fichier (même nom, même tracé, fût-il en sens inverse) ne compte qu'une fois : le premier. */
function sansDoubles(chemins: readonly PlanChemin[]): PlanChemin[] {
  const points = (c: PlanChemin): PointLocal[] => c.points.map(([x, y]) => ({ x, y }));
  return chemins.filter((c, i) => !chemins.slice(0, i).some((d) => nomDeCle(d.nom) === nomDeCle(c.nom) && memeTrace(points(d), points(c))));
}

/** T133 : ce que l'import sait des chemins de la ferme (lignes non supprimées de la ferme ouverte, repère de la ferme). */
export interface CheminDeLaFerme {
  readonly nom: string | null;
  readonly points: readonly PointLocal[];
}

/**
 * T133 : les indices (croissants) des chemins du plan déjà dans la ferme : même nom (`nomDePlan`, ou aucun nom des deux côtés) et mêmes
 * points, dans un sens ou dans l'autre, à moins de 50 cm près. `echelle` : comme `decorDejaPresent` (un plan d'abord posé en deux points). Pur.
 */
export function cheminsDejaPresents(plan: PlanPrepare, pose: PlanPose, ferme: readonly CheminDeLaFerme[], echelle?: { readonly centre: PointLocal; readonly k: number }): readonly number[] {
  const { centre: o, k } = echelle ?? { centre: { x: 0, y: 0 }, k: 1 };
  return (plan.chemins ?? []).flatMap((c, i) => {
    const points = pose.chemins?.[i]?.points ?? [];
    const memes = (autres: readonly PointLocal[], f: number): boolean => memeTrace(points.map((p) => ({ x: o.x + (p.x - o.x) * f, y: o.y + (p.y - o.y) * f })), autres);
    return ferme.some((f) => nomDeCle(f.nom) === nomDeCle(c.nom) && (memes(f.points, 1) || memes(f.points, k))) ? [i] : [];
  });
}

/** Le bâtiment de calage : son indice dans le plan, et le centre et le cap de son homologue dans la ferme. */
export interface CalageDuPlan {
  readonly batiment: number;
  readonly centre: PointLocal;
  readonly orientationDeg: number;
  /** Longueur et largeur inversées entre le plan et la ferme (`quartDeTourCalage`) : 90° de plus. */
  readonly quartDeTour?: boolean;
}

/**
 * T96 règle 3 : le plan posé calé sur un bâtiment. Rotation r = cap dans la ferme − cap dans le plan (+ 180° si `retourne`, un bâtiment
 * étant symétrique par demi-tour), autour du centre du bâtiment dans le plan, qui va au centre de celui de la ferme. Mêmes conventions que
 * `poserPlan` ; tous les éléments du plan, dans son ordre ; caps dans [0, 360[ ; sans mutation.
 */
export function poserPlanCale(plan: PlanPrepare, calage: CalageDuPlan, retourne: boolean): PlanPose {
  const b = plan.batiments[calage.batiment];
  // Indice hors du plan : pas de calage possible, le plan se pose par son centre, sans autre rotation que le retournement.
  if (b === undefined) return poserAutour(plan, centreDuPlan(plan), calage.centre, retourne ? 180 : 0);
  return poserAutour(plan, { x: b.x, y: b.y }, calage.centre, capDans360(calage.orientationDeg - b.orientationDeg + (calage.quartDeTour === true ? 90 : 0) + (retourne ? 180 : 0)));
}

/** Écart relatif au-delà duquel la taille du bâtiment de calage mérite d'être dite. */
const ECART_TAILLE_MAX = 0.1;
/** Deux mesures égales à 10 % près (de celle de la ferme). */
const memeTaille = (duPlan: number, deLaFerme: number): boolean => Math.abs(duPlan - deLaFerme) <= ECART_TAILLE_MAX * deLaFerme;

/**
 * Relecture T96 : la longueur et la largeur du bâtiment de calage sont inversées entre le plan et la ferme (à 10 % près), sans que les tailles
 * non inversées conviennent déjà (un bâtiment carré n'en a pas besoin). Le calage ajoute alors 90° (`CalageDuPlan.quartDeTour`).
 */
export function quartDeTourCalage(
  batimentDuPlan: Pick<PlanBatiment, 'longueurM' | 'largeurM'>,
  batimentDeLaFerme: { readonly longueurM: number; readonly largeurM: number },
): boolean {
  const droit = memeTaille(batimentDuPlan.longueurM, batimentDeLaFerme.longueurM) && memeTaille(batimentDuPlan.largeurM, batimentDeLaFerme.largeurM);
  const inverse = memeTaille(batimentDuPlan.longueurM, batimentDeLaFerme.largeurM) && memeTaille(batimentDuPlan.largeurM, batimentDeLaFerme.longueurM);
  return inverse && !droit;
}

/**
 * T96 règle 4 : les deux tailles du bâtiment de calage quand sa longueur ou sa largeur, dans le plan, s'écarte de plus de 10 % de celle de
 * la ferme ; null sinon.
 */
export function ecartDeTailleCalage(
  batimentDuPlan: Pick<PlanBatiment, 'longueurM' | 'largeurM'>,
  batimentDeLaFerme: { readonly longueurM: number; readonly largeurM: number },
): { readonly plan: { readonly longueurM: number; readonly largeurM: number }; readonly ferme: { readonly longueurM: number; readonly largeurM: number } } | null {
  if (memeTaille(batimentDuPlan.longueurM, batimentDeLaFerme.longueurM) && memeTaille(batimentDuPlan.largeurM, batimentDeLaFerme.largeurM)) return null;
  // Longueur et largeur inversées : le calage ajoute un quart de tour, ce n'est pas un écart.
  if (quartDeTourCalage(batimentDuPlan, batimentDeLaFerme)) return null;
  return {
    plan: { longueurM: batimentDuPlan.longueurM, largeurM: batimentDuPlan.largeurM },
    ferme: { longueurM: batimentDeLaFerme.longueurM, largeurM: batimentDeLaFerme.largeurM },
  };
}

/** Les tailles de la ferme sont gardées au millimètre : deux tailles à la même échelle peuvent s'écarter d'autant. */
const ARRONDI_TAILLE_M = 0.001 + 1e-9;

/**
 * T111 : l'échelle à laquelle le bâtiment de calage a été posé dans la ferme (T99, deux points) : le rapport ferme / plan, s'il est le même
 * en longueur et en largeur (inversées si `quartDeTourCalage`) et dans les bornes de T99 ; 1 sinon (bâtiment mesuré ou modifié autrement).
 */
export function echelleDuCalage(
  batimentDuPlan: Pick<PlanBatiment, 'longueurM' | 'largeurM'>,
  batimentDeLaFerme: { readonly longueurM: number; readonly largeurM: number },
): number {
  const { longueurM: a, largeurM: b } = batimentDuPlan;
  const [fa, fb] = quartDeTourCalage(batimentDuPlan, batimentDeLaFerme)
    ? [batimentDeLaFerme.largeurM, batimentDeLaFerme.longueurM]
    : [batimentDeLaFerme.longueurM, batimentDeLaFerme.largeurM];
  // Le plus grand côté donne l'échelle la plus précise.
  const k = a >= b ? fa / a : fb / b;
  const memeRapport = Math.abs(fa - k * a) <= ARRONDI_TAILLE_M && Math.abs(fb - k * b) <= ARRONDI_TAILLE_M;
  return memeRapport && k >= ECHELLE_MIN && k <= ECHELLE_MAX ? k : 1;
}

const auMm = (p: PointLocal): PointLocal => ({ x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 });

/**
 * Le repère de chaque zone du plan posé (par `ref`), là où l'éditeur gardera le placement de ses planches, au millimètre comme il sera
 * écrit : le bâtiment pour une zone abritée et pour les cases ou bandes d'une serre, le contour pour une parcelle, la zone racine pour
 * une sous-zone qui n'a ni l'un ni l'autre (T91). Une zone sans repère n'y est pas.
 */
export function reperesDesZones(plan: PlanPrepare, pose: PlanPose): Map<string, RepereZone> {
  const sansContour = zonesSansContour(plan);
  const parBatiment = new Map<string, RepereZone>();
  plan.batiments.forEach((b, i) => {
    const r = pose.batiments[i];
    if (b.zone !== null && r !== undefined) parBatiment.set(b.zone, { centre: auMm(r.centre), orientationDeg: Math.round(r.orientationDeg * 1000) / 1000 });
  });
  const reperes = new Map<string, RepereZone>();
  plan.zones.forEach((z, i) => {
    const abri = parBatiment.get(z.ref) ?? (z.parent !== null && sansContour.has(z.ref) ? parBatiment.get(z.parent) : undefined);
    if (abri !== undefined) {
      reperes.set(z.ref, abri);
    } else if (!sansContour.has(z.ref)) {
      const ecrit = validerContour((pose.zones[i]?.contour ?? []).map(auMm));
      const r = ecrit.ok ? repereZone({ contour: ecrit.valeur }) : null;
      if (r !== null) reperes.set(z.ref, r);
    }
  });
  const parent = new Map(plan.zones.map((z) => [z.ref, z.parent]));
  for (const z of plan.zones) {
    if (reperes.has(z.ref)) continue;
    let racine = z.ref;
    for (let k = 0, p = parent.get(racine) ?? null; p !== null && k <= plan.zones.length; k++, p = parent.get(racine) ?? null) racine = p;
    const r = reperes.get(racine);
    if (r !== undefined) reperes.set(z.ref, r);
  }
  return reperes;
}

/**
 * Les éléments du plan posé que la base refuserait, au millimètre comme ils seraient écrits : à plus de 5 000 m de l'origine de la
 * ferme (centre d'un bâtiment ou d'une planche, un sommet de contour), ou, avec le plan, une planche à plus de 5 000 m du centre de
 * sa zone (son placement, comme la porte le vérifie). Chaque élément compte une fois.
 */
export function elementsTropLoin(pose: PlanPose, plan?: PlanPrepare): number {
  const loin = (p: PointLocal): boolean => {
    const m = auMm(p);
    return tropLoin(m.x, m.y);
  };
  const reperes = plan === undefined ? null : reperesDesZones(plan, pose);
  let n = 0;
  for (const r of pose.batiments) if (loin(r.centre)) n++;
  pose.planches.forEach((r, i) => {
    const zone = plan?.planches[i]?.zone;
    const repere = zone === undefined ? undefined : reperes?.get(zone);
    if (loin(r.centre) || (repere !== undefined && loin(versRepereZone(repere, auMm(r.centre))))) n++;
  });
  for (const z of [...pose.zones, ...(pose.surfaces ?? [])]) if (z.contour.some(loin)) n++;
  for (const a of pose.arbres ?? []) if (loin(a.centre)) n++;
  for (const c of pose.chemins ?? []) if (c.points.some(loin)) n++;
  return n;
}

// ── T99 : caler le plan en deux taps sur la photo ────────────────────────────────────────────────

/**
 * Les deux repères du plan : ceux du fichier ; sinon les deux bouts du grand axe du plus grand bâtiment (aire longueur × largeur), « bout ouest
 * de … » (le plus petit x) et « bout est de … », ou « bout nord » (le plus petit y) et « bout sud » si l'écart nord-sud domine strictement ;
 * null sans bâtiment ni repères, ou si ces deux bouts sont à moins de 10 m l'un de l'autre.
 */
export function reperesDuPlan(plan: PlanPrepare): readonly [Repere, Repere] | null {
  if (plan.reperes !== undefined) return plan.reperes;
  let grand: PlanBatiment | null = null;
  for (const b of plan.batiments) if (grand === null || b.longueurM * b.largeurM > grand.longueurM * grand.largeurM) grand = b;
  if (grand === null) return null;
  const t = grand.orientationDeg * RAD;
  const [ux, uy] = [(Math.sin(t) * grand.longueurM) / 2, (-Math.cos(t) * grand.longueurM) / 2];
  const [p, q] = [{ x: grand.x - ux, y: grand.y - uy }, { x: grand.x + ux, y: grand.y + uy }];
  if (grand.longueurM < REPERES_DISTANCE_MIN_M) return null;
  // L'écart nord-sud domine strictement (à 45° : est-ouest) : « bout nord » (le plus petit y du plan) puis « bout sud ».
  const nordSud = Math.abs(q.y - p.y) > Math.abs(q.x - p.x);
  const [a, b] = (nordSud ? p.y <= q.y : p.x <= q.x) ? [p, q] : [q, p];
  const [n1, n2] = nordSud ? ['nord', 'sud'] : ['ouest', 'est'];
  return [
    { nom: `bout ${n1} de ${grand.nom}`, ...a },
    { nom: `bout ${n2} de ${grand.nom}`, ...b },
  ];
}

export type ResultatDeuxPoints =
  | {
      readonly ok: true;
      readonly pose: PlanPose;
      readonly echelle: number;
      readonly rotationDeg: number;
      /** Longueurs et largeurs multipliées par l'échelle, dans l'ordre du plan. */
      readonly dimensions: {
        readonly batiments: readonly { readonly longueurM: number; readonly largeurM: number }[];
        readonly planches: readonly { readonly longueurM: number; readonly largeurM: number }[];
        /** Largeur d'allée de la grille de chaque bâtiment × k (null sans grille), dans l'ordre du plan. */
        readonly allees: readonly (number | null)[];
      };
      /** « Plan mis à l'échelle ×1,05 » hors de ×0,98 à ×1,02 ; null sinon. */
      readonly avertissement: string | null;
    }
  | { readonly ok: false; readonly erreur: string };

/** ×k à la française : 2 décimales au plus, zéros inutiles retirés. */
const echelleEcrite = (k: number): string => String(Math.round(k * 100) / 100).replace('.', ',');

/**
 * T99 : la similitude (translation, rotation, échelle uniforme k) qui envoie le repère 1 sur la touche 1 et le repère 2 sur la touche 2 (touches dans
 * le repère de la ferme). Mêmes conventions que `poserPlan`. k hors de [0,8 ; 1,25] : refusé (« recommencez ») ; hors de [0,98 ; 1,02] : avertissement.
 */
export function poserPlanDeuxPoints(plan: PlanPrepare, touches: readonly [PointLocal, PointLocal], reperes: readonly [Repere, Repere] | null = reperesDuPlan(plan)): ResultatDeuxPoints {
  if (reperes === null) return { ok: false, erreur: 'Ce plan n’a ni repères ni bâtiment : posez-le au centre de la vue.' };
  const [r1, r2] = reperes;
  const [t1, t2] = touches;
  const dPlan = Math.hypot(r2.x - r1.x, r2.y - r1.y);
  const k = dPlan === 0 ? 0 : Math.hypot(t2.x - t1.x, t2.y - t1.y) / dPlan;
  if (!(k >= ECHELLE_MIN && k <= ECHELLE_MAX)) return { ok: false, erreur: `Les deux points touchés ne correspondent pas au plan (échelle ×${echelleEcrite(k)}) : recommencez` };
  // Après l'échelle, un bâtiment ne dépasse jamais le plafond de l'appli (le millième de mètre près : 400 m × 1,25 = 500 m est permis).
  for (const b of plan.batiments) {
    const trop = b.longueurM * k > PLAFONDS_BATIMENT.longueurM + 1e-6 ? ['de long', PLAFONDS_BATIMENT.longueurM] as const : b.largeurM * k > PLAFONDS_BATIMENT.largeurM + 1e-6 ? ['de large', PLAFONDS_BATIMENT.largeurM] as const : null;
    if (trop !== null) return { ok: false, erreur: `À l’échelle ×${echelleEcrite(k)}, « ${b.nom} » dépasserait ${String(trop[1])} m ${trop[0]}, la limite de l’appli : recommencez` };
  }
  // Caps (sens horaire depuis le nord) : dans la ferme, y vers le nord ; dans le plan, y vers le sud.
  const capFerme = Math.atan2(t2.x - t1.x, t2.y - t1.y) / RAD;
  const capPlan = Math.atan2(r2.x - r1.x, r1.y - r2.y) / RAD;
  const r = capDans360(capFerme - capPlan);
  const [s, c] = [Math.sin(r * RAD), Math.cos(r * RAD)];
  const point = (x: number, y: number): PointLocal => {
    const dx = x - r1.x;
    const dn = r1.y - y;
    return { x: t1.x + k * (dx * c + dn * s), y: t1.y + k * (-dx * s + dn * c) };
  };
  const rectangle = (e: { readonly x: number; readonly y: number; readonly orientationDeg: number }): RectanglePose => ({ centre: point(e.x, e.y), orientationDeg: capDans360(e.orientationDeg + r) });
  const fois = (e: { readonly longueurM: number; readonly largeurM: number }): { readonly longueurM: number; readonly largeurM: number } => ({ longueurM: e.longueurM * k, largeurM: e.largeurM * k });
  return {
    ok: true,
    pose: { batiments: plan.batiments.map(rectangle), zones: plan.zones.map((z) => ({ contour: z.contour.map(([x, y]) => point(x, y)) })), planches: plan.planches.map(rectangle), ...poserDecor(plan, point) },
    echelle: k,
    rotationDeg: r,
    dimensions: { batiments: plan.batiments.map(fois), planches: plan.planches.map(fois), allees: plan.batiments.map((b) => (b.grille === null ? null : b.grille.largeur_allee_m * k)) },
    avertissement: k >= 0.98 && k <= 1.02 ? null : `Plan mis à l’échelle ×${echelleEcrite(k)}`,
  };
}
