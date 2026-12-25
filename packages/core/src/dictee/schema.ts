/** T105 — lecture STRICTE de la réponse du modèle : une seule clé ou valeur hors schéma, et tout est rejeté. */
import { ANNEE_PLANTATION_MAX, ANNEE_PLANTATION_MIN } from '../plantation/index.ts';
import { lireQuestion, QUESTIONS_MAX, type Question } from '../outils/catalogue.ts';
import { EQUIPEMENTS_ABRI } from '../abris/index.ts';
import type { ActionModele, TypeAction, UniteDictee } from './types.ts';

const TYPES: readonly TypeAction[] = ['planter', 'semer', 'recolter', 'fait', 'arracher', 'traiter', 'irriguer', 'fertiliser', 'abri', 'observer'];
const UNITES: readonly UniteDictee[] = ['kg', 'botte', 'piece', 'barquette'];
const ACTIONS_MAX = 20;
const TEXTE_MAX = 80;
const LISTE_MAX = 40;
const DECALAGE_MAX = 366;
/** Le plafond d'une série (PLAFONDS_SERIE). */
const PLANTS_MAX = 1_000_000;
/** Une irrigation dure un jour au plus (PLAFONDS_SAISIES). */
const DUREE_MAX = 1440;

const texteCourt = (v: unknown): boolean => typeof v === 'string' && v.length <= TEXTE_MAX;
const liste = (v: unknown, valide: (x: unknown) => boolean): boolean => Array.isArray(v) && v.length <= LISTE_MAX && v.every(valide);

const positif = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v) && v > 0;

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
  quantite: positif,
  // T142 : une plantation pérenne, « les 13 rangs à droite en 2019, le reste en 2022 ».
  annee: (v) => Number.isInteger(v) && (v as number) >= ANNEE_PLANTATION_MIN && (v as number) <= ANNEE_PLANTATION_MAX,
  cote: (v) => v === 'droite' || v === 'gauche',
  nombre: (v) => Number.isSafeInteger(v) && (v as number) >= 1,
  reste: (v) => typeof v === 'boolean',
  // T144 : « j'ai 300 plants de tomates à mettre en E1 ».
  plants: (v) => Number.isSafeInteger(v) && (v as number) >= 1 && (v as number) <= PLANTS_MAX,
  // T143b : ce qui est dit d'un traitement. Un délai, une date de récolte ou un identifiant : hors schéma.
  produit: texteCourt,
  doseUnite: texteCourt,
  cible: texteCourt,
  operateur: texteCourt,
  dose: positif,
  surface: positif,
  // T143d : irrigation, état d'un abri, observation.
  vanne: texteCourt,
  recette: texteCourt,
  note: texteCourt,
  duree: (v) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= DUREE_MAX,
  volume: positif,
  equipement: (v) => EQUIPEMENTS_ABRI.some((e) => e === v),
  actif: (v) => typeof v === 'boolean',
  nature: (v) => v === 'ravageur' || v === 'maladie' || v === 'stade' || v === 'autre',
  gravite: (v) => v === 'faible' || v === 'moyenne' || v === 'forte',
  unite: (v) => UNITES.some((u) => u === v),
};

const objet = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === 'object' && v !== null && !Array.isArray(v);

function estAction(v: unknown): v is ActionModele {
  if (!objet(v) || !TYPES.some((t) => t === v.type)) return false;
  return Object.entries(v).every(([cle, x]) => cle === 'type' || (Object.hasOwn(VALIDES, cle) && (x === null || VALIDES[cle as keyof typeof VALIDES](x))));
}

export interface ReponseModele {
  readonly actions: readonly ActionModele[];
  /** T143 : les questions qui tiennent dans le registre des outils. */
  readonly questions: readonly Question[];
  /** Une question au moins n'y tient pas (outil ou argument inventé, question non prévue). */
  readonly incompris: boolean;
}

/** Ce que rend le modèle, ou null si la réponse sort du schéma. */
export function lireReponse(brut: unknown): ReponseModele | null {
  if (!objet(brut) || !Array.isArray(brut.actions) || !Object.keys(brut).every((c) => c === 'actions' || c === 'questions')) return null;
  const actions: readonly unknown[] = brut.actions;
  if (actions.length > ACTIONS_MAX || !actions.every(estAction)) return null;
  const dites: unknown = brut.questions ?? [];
  if (!Array.isArray(dites) || dites.length > QUESTIONS_MAX) return null;
  const questions = dites.flatMap((q: unknown) => lireQuestion(q) ?? []);
  return { actions, questions, incompris: questions.length < dites.length };
}
