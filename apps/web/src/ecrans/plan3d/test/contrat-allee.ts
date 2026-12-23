/**
 * Contrat de T122c — « descendre dans la ferme, à hauteur d'homme »
 * (docs/backlog/T122c-camera-allee.md). Types et constantes seuls : les tests chargent les modules
 * par import dynamique.
 *
 * plan3d/allee.ts — pur (ni three, ni React, ni DOM), chargé à la demande hors du morceau 3D :
 *   le monde vu du sol (parois, bâtiments, cultures hautes, arbres), le pas, où se poser pour voir
 *   une planche ou une zone, le vol pour y descendre et en remonter, la planche au bout du doigt.
 * plan3d/gestes-a-pied.ts — pur : un doigt tourne la tête, un glissé vers le haut ou deux doigts
 *   font avancer ; un appui qui bouge de moins que le seuil reste un tap.
 * plan3d/APied.tsx — le branchement : gestes, clavier, bouton « Remonter », bouton retour du navigateur.
 *
 * DOM : la toile porte `data-a-pied` (« oui », ou absent) et `data-champ` (le champ du moment).
 */
import type { Point3, Pose } from './contrat-camera.ts';

export const TESTID_A_PIED = { voir: 'voir-de-pres', remonter: 'remonter-3d', fondu: 'fondu-3d', message: 'message-a-pied-3d', aide: 'aide-a-pied-3d' } as const;

export interface PointSol {
  readonly x: number;
  readonly z: number;
}

export interface PlancheMonde {
  readonly id: string;
  readonly zoneId: string;
  readonly x: number;
  readonly z: number;
  readonly longueur: number;
  readonly largeur: number;
  readonly angle: number;
  /** Haut de ce qui y pousse (m) ; au-delà de 1 m, on contourne. */
  readonly haut: number;
}

export interface BatimentMonde {
  readonly id: string;
  readonly zoneId: string | null;
  readonly x: number;
  readonly z: number;
  readonly largeur: number;
  readonly profondeur: number;
  readonly hauteur: number;
  readonly angle: number;
  readonly forme: 'tunnel' | 'chapelles' | 'volume';
  readonly nefs: number;
  /** T127 : grille détaillée : les vraies parties de la serre (repère de la serre) ; absent : tout le rectangle. */
  readonly pans?: readonly { readonly nef: number; readonly x: number; readonly z: number; readonly largeur: number; readonly profondeur: number }[];
}

export interface DonneesMonde {
  readonly planches: readonly PlancheMonde[];
  readonly batiments: readonly BatimentMonde[];
  readonly arbres?: readonly { readonly x: number; readonly z: number; readonly rayon: number; readonly hauteur: number }[];
}

/** Où l'on se tient et où l'on regarde : cap (x = sin, z = cos) et inclinaison (positive : vers le haut), en radians. */
export interface Regard extends PointSol {
  readonly cap: number;
  readonly inclinaison: number;
}

export interface PoseVue extends Pose {
  /** Champ vertical (degrés) ; absent : celui de la vue d'en haut. */
  readonly champ?: number;
}

export interface Trajet {
  readonly dureeMs: number;
  readonly au: (ecouleMs: number) => PoseVue;
  /** Le chemin passerait à travers une bâche : on change de place au milieu d'un fondu, sans rien traverser. */
  readonly fondu?: boolean;
}

export interface ModuleAllee<M = unknown> {
  readonly HAUTEUR_OEIL_M: number;
  mondeDe(d: DonneesMonde): M;
  /** Hauteur des yeux en un point : 1,65 m au-dessus du sol, un peu moins sous un tunnel bas. */
  hauteurOeil(monde: M, p: PointSol): number;
  avancer(monde: M, de: PointSol, dx: number, dz: number): PointSol;
  /** Dans l'allée d'une planche ; `cap` : celui de la vue du moment (on arrive sans faire demi-tour). `null` : planche inconnue ou sans abord. */
  regardPlanche(monde: M, id: string, cap: number): Regard | null;
  regardZone(monde: M, zoneId: string, cap: number): Regard | null;
  poseDe(monde: M, r: Regard): PoseVue;
  /** Le vol de `depart` à `arrivee` ; durée nulle (saut) quand le chemin traverserait un bâtiment, ou une paroi au ras du sol. */
  trajet(monde: M, depart: PoseVue, arrivee: PoseVue, dureeMs: number): Trajet;
  /** La planche (ses plants compris) touchée en premier par le regard ; un bâtiment plein cache ce qui est derrière. */
  plancheVisee(monde: M, origine: Point3, direction: Point3): string | null;
}

export interface Mouvement {
  /** Mètres vers l'avant (négatif : à reculons). */
  readonly avance: number;
  /** Radians à ajouter au cap et à l'inclinaison. */
  readonly tourne: number;
  readonly penche: number;
}

export interface GesteAPied {
  pose(id: number, x: number, y: number, seuil: number): void;
  bouge(id: number, x: number, y: number): Mouvement | null;
  /** Le doigt se lève ; vrai : c'était un tap. */
  leve(id: number): boolean;
  annule(): void;
  /** Mètres à faire à cette image (`dtS` secondes après la précédente) : ce que le doigt a demandé et la marche, plafonnés. */
  image(dtS: number): number;
  /** Vitesse (m/s) tant que le doigt reste loin de son départ, après un glissé vers le haut ou le bas. */
  readonly vitesse: number;
}

export interface ModuleGestesAPied {
  creerGeste(): GesteAPied;
}
