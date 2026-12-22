/**
 * Contrat de T111 — arbres, haies, bassins et cours (docs/backlog/T111-arbres-haies-bassins.md), côté cœur (`@planif/core`,
 * `@planif/core/placement`). Ce que les tests importent ICI est le contrat du développeur. Le reste du contrat :
 *   base        packages/db/src/arbres.integration.test.ts (tables, colonnes, CHECK), arbres-publication.test.ts
 *   porte       packages/sync/src/porte-arbres.test.ts
 *   serveur     apps/api/src/sync/arbres.integration.test.ts
 *   export      packages/core/src/export/arbres.test.ts
 *   écran       apps/web/src/ecrans/placement/test/contrat-arbres.ts
 *   3D, démo    apps/web/src/ecrans/plan3d/arbres-3d.test.ts, src/demo/arbres-demo.test.ts, e2e/vue-3d-arbres.e2e.ts
 *
 * Exports attendus de `placement/index.ts` (donc de `@planif/core`) :
 *   SORTES_ARBRE = ['feuillu', 'conifere', 'fruitier', 'noyer', 'arbuste']   GENRES_SURFACE = ['bassin', 'cour']
 *   ARBRE_RAYON_MIN_M = 0.3, ARBRE_RAYON_MAX_M = 15, ARBRE_HAUTEUR_MIN_M = 0.5, ARBRE_HAUTEUR_MAX_M = 40 (bornes comprises)
 *   ARBRES_MAX_PAR_FERME = 2000, NOM_GROUPE_ARBRE_MAX = 80, NOM_SURFACE_MAX = 80
 *   ELEMENTS_DECOR_MAX_PLAN = 1000  (arbres + surfaces par fichier, à part des 500 ECRITURES_MAX_PLAN)
 *   validerArbre(ligne)       ligne aux noms de la base ; `groupe` absent ou null → null ; texte 1 à 80 après trim.
 *   validerSurfacePlan(ligne) genre, nom (1 à 80 après trim), contour : règles de validerContour (3 à 200 points, sans
 *                             croisement, 5 km au plus), rendu comme lui (antihoraire, x et y seuls).
 *   Aucune exception ; messages en français (ResultatPlacement, comme les chemins de T61).
 *
 * Plan préparé (plan-prepare.ts) :
 *   - clés facultatives `arbres` (`{ x, y, rayonM, hauteurM, sorte, groupe? }`) et `surfaces` (`{ genre, nom, contour }`,
 *     contour en [x, y] comme les zones), repère du fichier (y vers le sud). Absentes du fichier : absentes du plan lu
 *     (un ancien fichier se lit à l'identique). Erreurs « arbres[3].rayonM : … », « surfaces[0].contour : … ».
 *   - poserPlan / poserPlanCale / poserPlanDeuxPoints : `pose.arbres[i].centre` et `pose.surfaces[i].contour` (repère de la ferme).
 *   - decorDejaPresent(plan, pose, ferme) → { arbres: number[], surfaces: number[] } : indices du plan déjà dans la ferme.
 *     Surface : même genre et même nom (nomDePlan). Arbre : même sorte et centre posé à MOINS de 0,5 m d'un arbre de la ferme.
 */
import type { PointLocal } from '../../domaine/entites.ts';
import type { PlanPose, PlanPrepare } from '../plan-prepare.ts';

export interface ErreurLue {
  readonly code: string;
  readonly champ: string | null;
  readonly message: string;
}
export type Resultat<T> = { readonly ok: true; readonly valeur: T } | { readonly ok: false; readonly erreur: ErreurLue };

export interface ArbreValide {
  readonly x_m: number;
  readonly y_m: number;
  readonly rayon_m: number;
  readonly hauteur_m: number;
  readonly sorte: string;
  readonly groupe: string | null;
}
export interface SurfaceValide {
  readonly genre: string;
  readonly nom: string;
  readonly contour: readonly PointLocal[];
}

export interface ArbreDuPlan {
  readonly x: number;
  readonly y: number;
  readonly rayonM: number;
  readonly hauteurM: number;
  readonly sorte: string;
  readonly groupe?: string;
}
export interface SurfaceDuPlan {
  readonly genre: string;
  readonly nom: string;
  readonly contour: readonly (readonly [number, number])[];
}
export type PlanAvecDecor = PlanPrepare & { readonly arbres?: readonly ArbreDuPlan[]; readonly surfaces?: readonly SurfaceDuPlan[] };
export type PoseAvecDecor = PlanPose & {
  readonly arbres?: readonly { readonly centre: PointLocal }[];
  readonly surfaces?: readonly { readonly contour: readonly PointLocal[] }[];
};
export interface DecorDeLaFerme {
  readonly arbres: readonly { readonly x: number; readonly y: number; readonly sorte: string }[];
  readonly surfaces: readonly { readonly genre: string; readonly nom: string }[];
}

export interface ModuleArbres {
  readonly SORTES_ARBRE: readonly string[];
  readonly GENRES_SURFACE: readonly string[];
  readonly ARBRE_RAYON_MIN_M: number;
  readonly ARBRE_RAYON_MAX_M: number;
  readonly ARBRE_HAUTEUR_MIN_M: number;
  readonly ARBRE_HAUTEUR_MAX_M: number;
  readonly ARBRES_MAX_PAR_FERME: number;
  readonly NOM_GROUPE_ARBRE_MAX: number;
  readonly NOM_SURFACE_MAX: number;
  readonly ELEMENTS_DECOR_MAX_PLAN: number;
  validerArbre(ligne: unknown): Resultat<ArbreValide>;
  validerSurfacePlan(ligne: unknown): Resultat<SurfaceValide>;
  decorDejaPresent(plan: PlanAvecDecor, pose: PoseAvecDecor, ferme: DecorDeLaFerme): { readonly arbres: readonly number[]; readonly surfaces: readonly number[] };
}

const CHEMIN = '../index.ts';

/** Le module du placement ; chaque nom de T111 absent échoue sur « n'exporte pas encore » au lieu de « is not a function ». */
export async function chargerArbres(): Promise<ModuleArbres> {
  const module = (await import(/* @vite-ignore */ CHEMIN)) as Record<string, unknown>;
  return new Proxy({} as ModuleArbres, {
    get(_c, nom) {
      if (typeof nom !== 'string' || nom === 'then') return undefined;
      const v = module[nom];
      if (v === undefined) throw new Error(`@planif/core/placement n’exporte pas encore ${nom} (T111)`);
      return v;
    },
  });
}
