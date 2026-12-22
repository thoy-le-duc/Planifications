/**
 * T111 : les arbres et les surfaces du plan (bassins, cours), docs/modele-donnees.md, « Arbres, bassins et cours ». Règles d'une
 * ligne, rejouées par la porte du téléphone (packages/sync) et par le serveur (apps/api/src/sync/plan-chemins.ts) ; la base en
 * rejoue les bornes simples (packages/db, contraintes CHECK).
 *
 * Un arbre et une surface sont du décor : ni planche, ni série, ni récolte. Pures, sans exception ; messages en français.
 */
import type { PointLocal } from '../domaine/entites.ts';
import { estNombre, refus, tropLoin, validerContour, type ResultatPlacement } from './validation.ts';

export const SORTES_ARBRE = ['feuillu', 'conifere', 'fruitier', 'noyer', 'arbuste'] as const;
export type SorteArbre = (typeof SORTES_ARBRE)[number];
export const GENRES_SURFACE = ['bassin', 'cour'] as const;
export type GenreSurface = (typeof GENRES_SURFACE)[number];

/** Rayon de la couronne et hauteur, en mètres, bornes comprises. */
export const ARBRE_RAYON_MIN_M = 0.3;
export const ARBRE_RAYON_MAX_M = 15;
export const ARBRE_HAUTEUR_MIN_M = 0.5;
export const ARBRE_HAUTEUR_MAX_M = 40;
/** Arbres non supprimés, au plus, dans une ferme : compté par la porte en fin d'appel et par le serveur en fin de lot. */
export const ARBRES_MAX_PAR_FERME = 2_000;
export const NOM_GROUPE_ARBRE_MAX = 80;
export const NOM_SURFACE_MAX = 80;

export interface ArbreValide {
  readonly x_m: number;
  readonly y_m: number;
  readonly rayon_m: number;
  readonly hauteur_m: number;
  readonly sorte: SorteArbre;
  readonly groupe: string | null;
}
export interface SurfacePlanValide {
  readonly genre: GenreSurface;
  readonly nom: string;
  readonly contour: readonly PointLocal[];
}

type Objet = Readonly<Record<string, unknown>>;
const estObjet = (v: unknown): v is Objet => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Texte de 1 à `max` caractères après trim, sans espaces autour ; null sinon. */
function texteValide(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length >= 1 && t.length <= max && !t.includes('\u0000') ? t : null;
}

const fr = (v: number): string => String(v).replace('.', ',');

function validerArbreSansGarde(l: unknown): ResultatPlacement<ArbreValide> {
  if (!estObjet(l)) return refus('entree_invalide', null, 'L’arbre est illisible.');
  const { x_m: x, y_m: y, rayon_m: rayon, hauteur_m: hauteur, sorte } = l;
  if (!estNombre(x)) return refus('coordonnee_invalide', 'x_m', 'La position est-ouest de l’arbre doit être un nombre de mètres.');
  if (!estNombre(y)) return refus('coordonnee_invalide', 'y_m', 'La position nord-sud de l’arbre doit être un nombre de mètres.');
  if (tropLoin(x, y)) return refus('trop_loin', 'x_m', 'L’arbre est à plus de 5 km de l’origine du plan.');
  if (!estNombre(rayon) || rayon < ARBRE_RAYON_MIN_M || rayon > ARBRE_RAYON_MAX_M) {
    return refus('dimension_invalide', 'rayon_m', `Le rayon de couronne d’un arbre va de ${fr(ARBRE_RAYON_MIN_M)} à ${fr(ARBRE_RAYON_MAX_M)} m.`);
  }
  if (!estNombre(hauteur) || hauteur < ARBRE_HAUTEUR_MIN_M || hauteur > ARBRE_HAUTEUR_MAX_M) {
    return refus('dimension_invalide', 'hauteur_m', `La hauteur d’un arbre va de ${fr(ARBRE_HAUTEUR_MIN_M)} à ${fr(ARBRE_HAUTEUR_MAX_M)} m.`);
  }
  if (!(SORTES_ARBRE as readonly unknown[]).includes(sorte)) return refus('entree_invalide', 'sorte', 'Sorte d’arbre inconnue : feuillu, conifère, fruitier, noyer ou arbuste.');
  const groupe = l.groupe == null ? null : texteValide(l.groupe, NOM_GROUPE_ARBRE_MAX);
  if (groupe === null && l.groupe != null) return refus('incomplet', 'groupe', `Le groupe d’un arbre a de 1 à ${String(NOM_GROUPE_ARBRE_MAX)} caractères, ou pas de groupe.`);
  return { ok: true, valeur: { x_m: x, y_m: y, rayon_m: rayon, hauteur_m: hauteur, sorte: sorte as SorteArbre, groupe } };
}

/** Un arbre : position à 5 km au plus de l'origine, couronne, hauteur, sorte, groupe facultatif (rendu null s'il manque). */
export function validerArbre(ligne: unknown): ResultatPlacement<ArbreValide> {
  try {
    return validerArbreSansGarde(ligne);
  } catch {
    // Entrée hostile (accesseur qui lève…) : refusée, jamais d'exception.
    return refus('entree_invalide', null, 'L’arbre est illisible.');
  }
}

/** Un bassin ou une cour : un nom et un contour aux règles d'une zone (`validerContour`, rendu en sens antihoraire). */
export function validerSurfacePlan(ligne: unknown): ResultatPlacement<SurfacePlanValide> {
  try {
    if (!estObjet(ligne)) return refus('entree_invalide', null, 'La surface du plan est illisible.');
    const { genre } = ligne;
    if (!(GENRES_SURFACE as readonly unknown[]).includes(genre)) return refus('entree_invalide', 'genre', 'Genre de surface inconnu : un bassin ou une cour.');
    const nom = texteValide(ligne.nom, NOM_SURFACE_MAX);
    if (nom === null) return refus('incomplet', 'nom', `Un bassin ou une cour a un nom, de ${String(NOM_SURFACE_MAX)} caractères au plus.`);
    const contour = validerContour(ligne.contour);
    if (!contour.ok) return refus(contour.erreur.code, 'contour', contour.erreur.message);
    return { ok: true, valeur: { genre: genre as GenreSurface, nom, contour: contour.valeur } };
  } catch {
    return refus('entree_invalide', null, 'La surface du plan est illisible.');
  }
}
