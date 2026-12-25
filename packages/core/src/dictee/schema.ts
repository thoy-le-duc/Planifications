/** T105 — lecture STRICTE de la réponse du modèle : une seule clé ou valeur hors schéma, et tout est rejeté. */
import { ANNEE_PLANTATION_MAX, ANNEE_PLANTATION_MIN } from '../plantation/index.ts';
import type { ActionModele, TypeAction, UniteDictee } from './types.ts';

const TYPES: readonly TypeAction[] = ['planter', 'semer', 'recolter', 'fait', 'arracher'];
const UNITES: readonly UniteDictee[] = ['kg', 'botte', 'piece', 'barquette'];
const ACTIONS_MAX = 20;
const TEXTE_MAX = 80;
const LISTE_MAX = 40;
const DECALAGE_MAX = 366;
/** Le plafond d'une série (PLAFONDS_SERIE). */
const PLANTS_MAX = 1_000_000;

const texteCourt = (v: unknown): boolean => typeof v === 'string' && v.length <= TEXTE_MAX;
const liste = (v: unknown, valide: (x: unknown) => boolean): boolean => Array.isArray(v) && v.length <= LISTE_MAX && v.every(valide);

/** Clés facultatives (absente ou nulle : non dit). */
const VALIDES: Readonly<Record<Exclude<keyof ActionModele, 'type'>, (v: unknown) => boolean>> = {
  espece: texteCourt,
  variete: texteCourt,
  zone: texteCourt,
  tache: texteCourt,
  quand: texteCourt,
  planches: (v) => liste(v, texteCourt),
  rangs: (v) => liste(v, (x) => Number.isSafeInteger(x) && (x as number) >= 1),
  decalageJours: (v) => Number.isInteger(v) && Math.abs(v as number) <= DECALAGE_MAX,
  temps: (v) => v === 'passe' || v === 'futur',
  semis: (v) => v === 'place' || v === 'pepiniere',
  quantite: (v) => typeof v === 'number' && Number.isFinite(v) && v > 0,
  // T142 : une plantation pérenne, « les 13 rangs à droite en 2019, le reste en 2022 ».
  annee: (v) => Number.isInteger(v) && (v as number) >= ANNEE_PLANTATION_MIN && (v as number) <= ANNEE_PLANTATION_MAX,
  cote: (v) => v === 'droite' || v === 'gauche',
  nombre: (v) => Number.isSafeInteger(v) && (v as number) >= 1,
  reste: (v) => typeof v === 'boolean',
  // T144 : « j'ai 300 plants de tomates à mettre en E1 ».
  plants: (v) => Number.isSafeInteger(v) && (v as number) >= 1 && (v as number) <= PLANTS_MAX,
  unite: (v) => UNITES.some((u) => u === v),
};

const objet = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === 'object' && v !== null && !Array.isArray(v);

function estAction(v: unknown): v is ActionModele {
  if (!objet(v) || !TYPES.some((t) => t === v.type)) return false;
  return Object.entries(v).every(([cle, x]) => cle === 'type' || (Object.hasOwn(VALIDES, cle) && (x === null || VALIDES[cle as keyof typeof VALIDES](x))));
}

/** Les actions du modèle, ou null si la réponse sort du schéma. */
export function lireReponse(brut: unknown): readonly ActionModele[] | null {
  if (!objet(brut) || Object.keys(brut).length !== 1 || !Array.isArray(brut.actions)) return null;
  const actions: readonly unknown[] = brut.actions;
  return actions.length <= ACTIONS_MAX && actions.every(estAction) ? actions : null;
}
