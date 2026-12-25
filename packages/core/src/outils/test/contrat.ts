/**
 * T143 — contrat des questions à la voix (docs/backlog/T143-demander-a-la-voix.md). Les tests font foi.
 *
 * ── Cœur : `@planif/core/outils` (packages/core/src/outils/index.ts, export à ajouter) ──────────
 *
 * OUTILS : le registre unique. Pour chaque outil : `nom`, `description` (français), `entree` (schéma
 *   JSON : type 'object', `properties` de chaînes, `additionalProperties: false`), `acces`
 *   ('lecture' | 'ecriture'), `executer` (fonction pure : ni réseau, ni base, ni horloge).
 *   Cette livraison : les cinq questions de NOMS_QUESTIONS, toutes en lecture. Entrées, toutes
 *   facultatives sauf mention : place_libre {zone, planche, quand} ; ce_qu_il_y_a {zone, planche,
 *   culture, quand} ; a_faire {zone, quand} ; total_recolte {culture, zone, planche, quand} ; recolte_possible {culture,
 *   zone, planche, quand}. Des MOTS seulement : jamais d'identifiant, de ferme ni de date calculée.
 *
 * periodeDite(quand, aujourdhui) → {du, au} (bornes comprises) | null si la phrase ne se lit pas.
 *   Absent (null, undefined, '') : aujourd'hui.
 *
 * placeLibre(emplacement, occupations, {du, au}) → sur les types du domaine (T01) :
 *   planche ou rang : {unite:'cm', libreCm, plusGrandTrouCm} ; gouttière : {unite:'places', libre}
 *   (en pains). Libre = libre TOUS les jours de la période. Occupation en [du, au[. Centimètres
 *   entiers, jamais arrondis vers le haut. `plusGrandTrouCm` : null dès qu'une occupation présente
 *   n'a pas de position (on ne sait pas où est le trou). Quantité illisible, ou gouttière occupée en
 *   mètres : rien n'est dit libre. Année seule (plantation) : occupée dès le 1er janvier.
 *
 * recoltePossible(entree) → {verdict, recolteAutoriseeLe, emplacementIds (les interdits)}.
 *   verdict : 'interdite' | 'doute' | 'aucun_delai_note'. Il n'existe pas de verdict « oui ».
 *   'doute' : délai inconnu ou illisible (traitement des DAR_MAX_JOURS derniers jours), ou données du
 *   téléphone pas à jour. 'interdite' l'emporte sur 'doute'. Règle de T52/T69 (`interdictionRecolte`).
 *
 * ── Dictée : `verifierProposition` (@planif/core/dictee) ────────────────────────────────────────
 *
 * Le modèle rend {"actions":[…], "questions":[{"outil": nom, "args": {…}}]}. Résultat :
 *   {ok:true, actions, questions?: [{outil, args}], incompris?: true}. `args` sans les clés nulles.
 *   `questions` et `incompris` ABSENTS quand il n'y a rien à dire. Outil inconnu ou d'écriture,
 *   argument inconnu ou pas une chaîne : la question est écartée et `incompris` posé ; les actions
 *   restent. Plus de 5 questions, ou `questions` pas une liste : hors schéma.
 *
 * ── API : POST /fermes/:id/dictee ───────────────────────────────────────────────────────────────
 *
 * `gestes` contient 'questions' : la réponse porte `questions` / `incompris`. Sinon (téléphone
 * d'avant) : `actions` seules. Ce qui part chez DeepSeek ne change pas, hors consigne (qui nomme les
 * cinq outils). Un seul appel par phrase. Aucune réponse calculée côté serveur, aucun chiffre.
 *
 * ── Téléphone : apps/web/src/ecrans/dicter/repondre.ts ──────────────────────────────────────────
 *
 * repondre(porte, fermeId, question, {aujourdhui, synchro}) → Promise<ReponseOutil>. `synchro` :
 *   {aJour, le: instant ISO de la dernière synchro | null}. Lit la base locale, filtrée par la ferme,
 *   et appelle le registre. MCP (outils de mêmes noms, mêmes entrées) rend la même réponse dans
 *   `structuredContent.reponse`.
 *
 * ── Écran (EcranDicter) ─────────────────────────────────────────────────────────────────────────
 *
 * Nouvelle propriété `synchro?` (absente : pas à jour). `gestes` = ['arracher', 'questions'], puis 'saisies' (T143b).
 * `[data-testid="reponse-question"][data-outil]` contient `reponse-phrase`, `reponse-detail`,
 * `reponse-date-donnees` (seulement si pas à jour), les boutons « Voir dans la 3D » (s'il y a des
 * planches ; `surVoir3d`) et « Lire à voix haute » (si le téléphone sait parler ; jamais seul).
 * Question non comprise : `[data-testid="question-incomprise"]`, avec deux exemples entre « ».
 */
export const NOMS_QUESTIONS = ['place_libre', 'ce_qu_il_y_a', 'a_faire', 'total_recolte', 'recolte_possible'] as const;
export type NomQuestion = (typeof NOMS_QUESTIONS)[number];

export interface Question {
  readonly outil: NomQuestion;
  readonly args: Readonly<Record<string, string>>;
}

export interface ReponseOutil {
  /** false : question, zone ou culture pas comprise ; `detail` porte alors deux exemples. */
  readonly compris: boolean;
  /** Une phrase courte. */
  readonly phrase: string;
  readonly detail: readonly string[];
  readonly emplacementIds: readonly string[];
  /** Le jour dont on parle ('AAAA-MM-JJ'). */
  readonly date: string;
  /** Présent seulement si le téléphone n'est pas à jour : la dernière synchro, ou null. */
  readonly donneesDu?: string | null;
}

export interface Outil {
  readonly nom: string;
  readonly description: string;
  readonly entree: { readonly type: 'object'; readonly properties: Readonly<Record<string, { readonly type: string }>>; readonly additionalProperties: false };
  readonly acces: 'lecture' | 'ecriture';
  readonly executer: (...args: never[]) => unknown;
}
