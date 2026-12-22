/**
 * Contrat de T119 — « toucher une planche, voir ce qui y pousse, planter ici »
 * (docs/backlog/T119-3d-toucher-planche.md). Types et constantes seuls : les tests chargent les
 * modules par import dynamique.
 *
 * ── Modules attendus (tous à la demande, hors du morceau 3D) ─────────────────────────────────
 *
 * plan3d/choix-planche.ts — pointage, pur.
 *   `plancheAuDoigt(doigt, volumes, projeter)` : la planche touchée, en pixels d'écran. `projeter`
 *   donne le pixel d'un point de la scène, `null` derrière la caméra. Sur la planche, ou à moins
 *   de RAYON_DOIGT_PX d'elle : la plus proche du doigt. Une planche dessinée plus étroite que
 *   LARGEUR_CHOISISSABLE_PX est « de loin » : jamais choisie (le tap vole vers la zone). Seules les
 *   planches comptent : serres, arbres et étiquettes ne cachent rien.
 *
 * plan3d/fiche-planche.ts — contenu de la fiche, pur, tiré du plan de la 2D (aucun calcul).
 *   `contenuFiche(plan, plancheId, semaine, occupationId)` : `occupationId` est la culture que la
 *   scène montre sur la planche (nul : libre).
 *
 * plan3d/FichePlanche.tsx — la fiche (DOM seul, ni three ni fiber).
 *
 * serie/besoins-serie.ts — `lireBesoinsSerie(porte, serieId)` : les besoins que le formulaire
 *   afficherait pour cette série (même fonction), et les données manquantes, nommées.
 *
 * ── DOM de la fiche ──────────────────────────────────────────────────────────────────────────
 * data-testid : voir TESTID_FICHE. La toile porte `data-planche-choisie` (id, ou vide).
 */
import type { PorteDonnees } from '@planif/sync';
import type { Plan } from '../../plan/calculs.ts';

export const TESTID_FICHE = {
  fiche: 'fiche-planche',
  culture: 'fiche-culture',
  libre: 'fiche-libre',
  suivante: 'fiche-suivante',
  besoins: 'fiche-besoins',
  manque: 'fiche-manque',
  planter: 'planter-ici',
  fermer: 'fiche-fermer',
} as const;

export interface PointEcran {
  readonly x: number;
  readonly y: number;
}

export interface VolumeTouchable {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly longueur: number;
  readonly largeur: number;
  readonly angle: number;
  readonly hauteur: number;
}

export interface ModuleChoixPlanche {
  readonly RAYON_DOIGT_PX: number;
  readonly LARGEUR_CHOISISSABLE_PX: number;
  plancheAuDoigt(doigt: PointEcran, volumes: readonly VolumeTouchable[], projeter: (x: number, y: number, z: number) => PointEcran | null): string | null;
}

export interface CultureFiche {
  readonly occupationId: string;
  readonly serieId: string | null;
  readonly libelle: string;
  /** 'AAAA-MM-JJ' : mise en place. */
  readonly du: string;
  /** 'AAAA-MM-JJ' : jour où la planche se libère ; null : sans fin. */
  readonly au: string | null;
  readonly etat: 'reel' | 'prevu';
}

export interface ContenuFiche {
  readonly code: string;
  readonly zone: string;
  /** La culture de la semaine ; null : planche libre. */
  readonly actuelle: CultureFiche | null;
  /** Autres cultures présentes la même semaine (planche partagée, gouttière). */
  readonly aussi: readonly CultureFiche[];
  /** La culture d'après (libre : la prochaine à venir) ; null : rien de prévu dans la saison. */
  readonly suivante: CultureFiche | null;
}

export interface ModuleFichePlanche {
  contenuFiche(plan: Plan, plancheId: string, semaine: number, occupationId: string | null): ContenuFiche | null;
}

export interface DemandePlantation {
  readonly emplacementId: string;
  /** 'AAAA-Www' : la semaine affichée, ou la première libre ; absente : la planche n'est libre aucune semaine de la saison. */
  readonly semaine?: string;
  readonly saisonId: string;
  /** Ce qui reste libre (mètres ou pains), quand la planche ne l'est qu'en partie. */
  readonly quantite?: number;
}

export interface ProprietesFichePlanche {
  readonly porte: PorteDonnees;
  readonly plan: Plan;
  readonly plancheId: string;
  readonly semaine: number;
  readonly occupationId: string | null;
  /** « Planter ici » ; absent (ouvrier, lecture seule) : pas de bouton. */
  readonly surPlanter?: ((d: DemandePlantation) => void) | undefined;
  readonly surFermer: () => void;
}

/** Relecture : la première semaine, à partir de `depuis`, où il reste de la place, et combien ; null : aucune dans la saison. */
export interface ModulePlaceLibre {
  premierCreneau(
    plan: Plan,
    plancheId: string,
    depuis: number,
    quantites: ReadonlyMap<string, number | null>,
    capacite: number,
  ): { readonly semaine: number; readonly libre: number } | null;
}
