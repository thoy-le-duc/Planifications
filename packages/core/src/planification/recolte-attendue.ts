/**
 * T168 — la récolte attendue d'une culture : rendement × mètres, ou × plants, d'après son instantané.
 * UNE règle, pour le formulaire, la fiche, la liste de la saison, l'export et la question de T162.
 * Rendement ou taille inconnus : rien, jamais zéro ni une valeur inventée.
 */
import type { RendementAttendu, UniteRecolte } from '../domaine/index.ts';
import { plantsEnPlace } from './besoins.ts';
import { avecDensiteNotee, lirePlantsNotes } from './plants-notes.ts';

type Objet = Readonly<Record<string, unknown>>;
const objet = (v: unknown): Objet => (typeof v === 'object' && v !== null ? (v as Objet) : {});

export const UNITES_RECOLTE: Readonly<Record<UniteRecolte, readonly [string, string]>> = { kg: ['kg', 'kg'], botte: ['botte', 'bottes'], piece: ['pièce', 'pièces'], barquette: ['barquette', 'barquettes'] };

export const nombreEnClair = (n: number): string => String(Math.round(n * 100) / 100).replace('.', ',');
export const avecUnite = (n: number, unite: UniteRecolte): string => `${nombreEnClair(n)} ${UNITES_RECOLTE[unite][n >= 2 ? 1 : 0]}`;

/** Arrondi d'un ordre de grandeur : entier à partir de 10, sinon deux chiffres. */
export const arrondiAttendu = (n: number): number => (n >= 10 ? Math.round(n) : Number(n.toPrecision(2)));
/** « environ 150 kg ». */
export const enEnviron = (quantite: number, unite: UniteRecolte): string => {
  const n = arrondiAttendu(quantite);
  return `environ ${String(n).replace('.', ',')} ${UNITES_RECOLTE[unite][n >= 2 ? 1 : 0]}`;
};

/** Un rendement lu du JSON sans confiance, ou null. */
export function lireRendement(v: unknown): RendementAttendu | null {
  const { par, quantite, unite } = objet(v);
  if ((par !== 'metre' && par !== 'plant') || typeof quantite !== 'number' || !(quantite > 0) || !Number.isFinite(quantite)) return null;
  if (typeof unite !== 'string' || !Object.hasOwn(UNITES_RECOLTE, unite)) return null;
  return { par, quantite, unite: unite as UniteRecolte };
}

/** Un rendement peut avoir plus de deux décimales (0,125 kg par plant). */
const FIN = 10_000;

/** L'attendu en unités de 1 / (FIN × 100), pour comparer en entiers ; 0 : pas d'attendu. */
export function attenduFin(rendement: RendementAttendu | null, metres: number | null, plants: number | null): number {
  const taille = rendement === null ? null : rendement.par === 'metre' ? metres : plants;
  return rendement === null || taille === null ? 0 : Math.round(rendement.quantite * FIN) * Math.round(taille * 100);
}

export const UNITE_FINE = FIN * 100;

export function recolteAttendue(rendement: RendementAttendu | null, metres: number | null, plants: number | null): { readonly quantite: number; readonly unite: UniteRecolte } | null {
  const fin = attenduFin(rendement, metres, plants);
  return rendement === null || !(fin > 0) ? null : { quantite: fin / UNITE_FINE, unite: rendement.unite };
}

/**
 * Les plants d'une série : ceux dits à la plantation (sans ceux restés sans place), sinon ceux que
 * porte la série, sinon ceux que la densité met sur ses mètres. Rien de tout cela : null.
 */
function plantsDeSerie(parametres: unknown, metres: number | null, nombrePlants: number | null): number | null {
  const notes = lirePlantsNotes(parametres);
  if (notes?.nombre != null && notes.nombre > notes.sansPlace) return notes.nombre - notes.sansPlace;
  if (nombrePlants !== null && nombrePlants > 0) return nombrePlants;
  if (metres === null || !(metres > 0)) return null;
  return plantsEnPlace(avecDensiteNotee(objet(parametres)), Math.round(metres * 100));
}

export interface SerieAttendue {
  /** L'instantané `serie.parametres`, déjà lu du JSON. */
  readonly parametres: unknown;
  /** Mètres occupés, ou null. */
  readonly metres: number | null;
  readonly nombrePlants: number | null;
}

export function attenduDeSerie(s: SerieAttendue) {
  const rendement = lireRendement(objet(s.parametres).rendementAttendu);
  const plants = plantsDeSerie(s.parametres, s.metres, s.nombrePlants);
  return { rendement, metres: s.metres, plants, attendu: recolteAttendue(rendement, s.metres, plants) };
}

/** Une occupation d'une série, pour ses mètres : de `du` (compris) à `au` (le jour où elle se libère). */
export interface OccupationDeSerie {
  readonly metres: number | null;
  readonly du: string;
  readonly au: string | null;
}

/** La ligne `occupation` telle qu'elle est rangée : les dates réelles priment. */
export function occupationDeSerie(l: Readonly<Record<string, unknown>>): OccupationDeSerie {
  const texte = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
  return { metres: typeof l.longueur_m === 'number' ? l.longueur_m : null, du: texte(l.reel_du) ?? texte(l.prevu_du) ?? '', au: texte(l.reel_au) ?? texte(l.prevu_au) };
}

/**
 * Les mètres d'une série : ceux occupés à un même moment (déplacée, elle garde son ancienne
 * occupation), jamais plus que sa longueur. Sans longueur, des occupations qui se recouvrent sans
 * avoir commencé ensemble ne disent pas s'il s'agit d'un déplacement : on ne sait pas (null),
 * plutôt que de compter deux fois.
 */
export function metresDeSerie(occupations: readonly OccupationDeSerie[], longueur: number | null): number | null {
  const mesurees = occupations.filter((o) => o.metres !== null);
  let max = 0;
  let douteux = false;
  for (const { du } of mesurees) {
    const ensemble = mesurees.filter((o) => o.du <= du && (o.au === null || du < o.au || o.du === du));
    max = Math.max(max, ensemble.reduce((t, o) => t + Math.round((o.metres ?? 0) * 100), 0) / 100);
    if (new Set(ensemble.map((o) => o.du)).size > 1) douteux = true;
  }
  if (longueur !== null) return max > 0 ? Math.min(max, longueur) : longueur;
  return max > 0 && !douteux ? max : null;
}

const ORDRE: readonly UniteRecolte[] = ['kg', 'botte', 'piece', 'barquette'];
export interface QuantiteRecolte {
  readonly quantite: number;
  readonly unite: UniteRecolte;
}

/**
 * Récolté sur prévu, une ligne par unité, jamais additionnées entre elles : « 580 kg sur environ
 * 450 kg ». Sommes en centièmes.
 */
export function recolteSurPrevu(recoltes: readonly QuantiteRecolte[], prevus: readonly QuantiteRecolte[]): string[] {
  const somme = (liste: readonly QuantiteRecolte[], unite: UniteRecolte): number => liste.reduce((t, q) => (q.unite === unite ? t + Math.round(q.quantite * 100) : t), 0) / 100;
  return ORDRE.flatMap((unite) => {
    const recolte = somme(recoltes, unite);
    const prevu = somme(prevus, unite);
    if (!(prevu > 0)) return recolte > 0 ? [avecUnite(recolte, unite)] : [];
    return [`${recolte > 0 ? avecUnite(recolte, unite) : 'rien de noté'} sur ${enEnviron(prevu, unite)}`];
  });
}

export interface Obtenu {
  readonly rendement: RendementAttendu | null;
  readonly metres: number | null;
  readonly plants: number | null;
  /** Récoltes en vigueur de la série. */
  readonly recoltes: readonly QuantiteRecolte[];
}

/**
 * Le rendement obtenu, à deux chiffres, quand il s'écarte du prévu : ce que l'écran propose de
 * garder. Null sans rendement, sans récolte dans son unité, ou sans écart à cette précision.
 */
export function propositionRendement({ rendement, metres, plants, recoltes }: Obtenu): RendementAttendu | null {
  // Récoltée en plusieurs unités : le total dans l'une ne dit pas ce que la série a donné.
  if (rendement === null || recoltes.some((r) => r.unite !== rendement.unite)) return null;
  const taille = rendement.par === 'metre' ? metres : plants;
  const total = recoltes.reduce((t, r) => (r.unite === rendement.unite ? t + Math.round(r.quantite * 100) : t), 0) / 100;
  if (taille === null || !(taille > 0) || !(total > 0)) return null;
  const quantite = Number((total / taille).toPrecision(2));
  return quantite === Number(rendement.quantite.toPrecision(2)) ? null : { ...rendement, quantite };
}
