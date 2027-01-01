/** T183c — ce qu'une ligne de plantation ou de semis garde de la phrase, et ce qu'elle en montre. Pur. */
import { comptePlanches } from '../plantation/calculs.ts';
import type { PlancheLue } from '../serie/calculs.ts';
import type { Ligne } from './analyse.ts';

export interface PlantationProposee {
  readonly libelle: string;
  readonly ligne: Partial<Ligne>;
}
export interface MiseEnPlaceLigne {
  /** Chaque mot a son sens, et il n'y a qu'une façon de le lire. */
  readonly comprise: boolean;
  /** Un geste de la phrase n'est sur aucune ligne : ses mots restent à relire. */
  readonly relue: boolean;
  /** L'écart avec l'assistant, ou ce que la fiche demande ; tu dès que la ligne ne suit plus la phrase. */
  readonly annonce: string;
  /** « Salade : notée comme Laitue ». */
  readonly note?: string;
  /** Une zone dite, sans planche : toutes les siennes, et c'est dit avant « Valider ». */
  readonly zoneEntiere?: true;
  /** Seul le nombre de plants diffère ; les deux se proposent, aucun n'est choisi. */
  readonly auChoix?: { readonly phrase: number; readonly assistant: number };
  /** Ce qui est compris au milieu du reste, ou chacune des deux lectures : un bouton par choix. */
  readonly propose?: readonly PlantationProposee[];
  /** Un nombre est dit, et on ne sait pas si ce sont des plants : il se tape. */
  readonly plantsADire?: true;
}

/** La ligne dit encore ce que la phrase disait. */
const suit = ({ action, ...l }: Ligne): boolean =>
  l.especeId === action.especeId && l.varieteId === action.varieteId && l.emplacementIds.join() === action.emplacementIds.join() && l.date === action.date && l.reponse === null && (l.plants === (action.plants ?? null) || l.miseEnPlace?.auChoix !== undefined);

export const plantsDits = (n: number): string => `${String(n)} plant${n > 1 ? 's' : ''}`;

export function annoncesPlantation(l: Ligne): readonly string[] {
  const { miseEnPlace: m } = l;
  if (m === undefined || !suit(l)) return [];
  const choix = m.auChoix === undefined || l.plants !== null ? [] : [`Votre phrase dit ${plantsDits(m.auChoix.phrase)}, l’assistant a compris ${plantsDits(m.auChoix.assistant)}. Touchez le bon.`];
  return [...choix, ...(m.annonce === '' ? [] : [m.annonce]), ...(m.note === undefined ? [] : [m.note])];
}

/** « Toute la zone Jardin : 4 planches, 120 m. » Un nombre de plants se répartit : sa place se montre déjà. */
export function zoneEntiere(l: Ligne, planches: readonly PlancheLue[]): string | undefined {
  const [premiere] = planches;
  if (l.miseEnPlace?.zoneEntiere !== true || l.plants !== null || premiere === undefined || !suit(l)) return undefined;
  const enPains = planches.every((p) => p.sorte === 'gouttiere');
  const taille = planches.reduce((n, p) => n + (enPains ? (p.nombrePains ?? 0) : p.longueurM), 0);
  return `Toute la zone ${premiere.nomZone} : ${comptePlanches(planches)}, ${String(Number(taille.toFixed(1))).replace('.', ',')} ${enPains ? 'pains' : 'm'}.`;
}
