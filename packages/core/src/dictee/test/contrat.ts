/**
 * Contrat de T105 — « Jarvis » : dicter au champ, valider en un tap (docs/backlog/T105-jarvis-dictee.md
 * et décisions du chef d'équipe). Types et repères seuls : les tests chargent les modules par
 * import dynamique (chemin dans une variable).
 *
 * Tests : ../dictee.test.ts (cœur), apps/api/src/dictee/*.test.ts (route, faux DeepSeek local),
 * apps/web/src/ecrans/dicter/*.test.ts(x) (écran, client), apps/web/e2e/dicter.e2e.ts.
 *
 * ── Cœur : packages/core/src/dictee/index.ts (pur ; exporté par '@planif/core/dictee') ────────
 *
 *   verifierProposition(brut: unknown, ferme: FermeDictee, contexte: ContexteDictee): ResultatProposition
 *
 * `brut` = le JSON rendu par le modèle, déjà analysé. Schéma fixe et STRICT (ActionModele) :
 * { "actions": [ 0 à 20 actions ] } ; `type` obligatoire ('planter' | 'semer' | 'recolter' |
 * 'fait') ; les autres clés facultatives (absente = null) ; AUCUNE autre clé, à aucun niveau ;
 * textes de 80 caractères au plus ; rangs entiers ≥ 1 ; decalageJours entier de −366 à 366 ;
 * quantite nombre fini > 0 ; unite 'kg' | 'botte' | 'piece' | 'barquette' ; 40 planches ou rangs
 * au plus. Sinon { ok: false, erreur: 'hors_schema' } : tout est rejeté, rien de partiel.
 * Aucune action de suppression n'existe.
 *
 * Résolution (le modèle donne des NOMS, le code seul donne des identifiants) :
 *   - noms comparés sans accents ni casse, « œ » = « oe », article de tête ignoré pour les zones ;
 *   - espèce inconnue → 'espece_inconnue' ; variété inconnue pour l'espèce → 'variete_inconnue'
 *     (jamais créée ; varieteId null) ; variété seule → son espèce ; ni l'une ni l'autre →
 *     'culture_manquante' (sauf 'fait' d'un travail, où la culture peut rester à choisir) ;
 *   - zone inconnue → 'zone_inconnue', aucun emplacement ; planche absente de la zone →
 *     'planche_inconnue' ; une planche se désigne par son code exact ou par son numéro
 *     (« 3 » = « P3 » = « P03 ») ; sans zone, un code présent dans plusieurs zones →
 *     'planche_ambigue' (Q27 : un code n'est unique que dans sa zone) ;
 *   - zone seule → toutes les planches de la zone ;
 *   - rangs : si tous les itinéraires applicables à la culture (ceux de l'espèce, et ceux de la
 *     variété) ont rangsParPlanche = 1, « rang n » est la planche n° n de la zone ; sinon (plusieurs
 *     rangs, itinéraires en désaccord, aucun itinéraire, dose à la volée, culture inconnue) :
 *     'rangs_sans_planche', aucun emplacement (jamais deviné) ; rang sans zone → 'zone_manquante' ;
 *     numéro de planche absent → 'planche_inconnue' ;
 *   - rien de dit (ni zone, ni planches, ni rangs) : `ici` s'il est donné (une planche : elle ; une
 *     zone : ses planches), sinon 'emplacement_manquant'. Ce qui est dit prime sur `ici`. Avec
 *     `ici` zone et des rangs ou planches sans zone : ceux de cette zone ;
 *   - date = aujourd'hui + decalageJours (le modèle ne connaît pas la date du jour) ;
 *   - 'recolter' sans quantite → 'quantite_manquante'.
 *
 * ── Route : POST /fermes/:id/dictee (apps/api), jeton d'accès obligatoire ─────────────────────
 *
 * Le jeton ne dit que « qui » : la ferme est dans le chemin et l'appartenance relue en base,
 * comme toutes les routes /fermes/:id (sinon 404 ferme_introuvable). Corps (DemandeDictee) :
 * { texte, aujourdhui, ici? } et rien d'autre n'est lu.
 *
 * Ordre et réponses :
 *   401 { erreur: 'non_authentifie' }
 *   404 { erreur: 'ferme_introuvable' }        non membre, invité, retiré, ferme inconnue
 *   400 { erreur: 'requete_invalide' }         texte absent, pas une chaîne ou vide ; date invalide
 *   400 { erreur: 'texte_trop_long' }          plus de 1 000 caractères
 *   503 { erreur: 'assistant_non_configure' }  sans DependancesApp.assistant
 *   400 { erreur: 'ici_inconnu' }              `ici` n'est pas une planche ou zone de CETTE ferme (non supprimée)
 *   429 { erreur: 'trop_de_demandes' } + retry-after : 30 appels au modèle par compte et par heure
 *       glissante (toutes fermes confondues), comptés en base (plusieurs instances, redémarrage)
 *   504 { erreur: 'assistant_trop_lent' }      pas de réponse dans assistant.delaiMs (défaut ≤ 20 s)
 *   502 { erreur: 'assistant_indisponible' }   statut non 2xx (429, 500…), réseau
 *   502 { erreur: 'reponse_illisible' }        finish_reason ≠ 'stop', pas du JSON, hors schéma
 *   200 { actions: ActionProposee[] }          aucune écriture dans les tables de la ferme
 *
 * DependancesApp.assistant?: { cle: string; urlBase?: string (défaut https://api.deepseek.com);
 * delaiMs?: number }. lireConfig : DEEPSEEK_API_KEY non vide → config.assistant = { cle }, sinon
 * absent (l'API démarre quand même).
 *
 * Appel au modèle : POST {urlBase}/chat/completions, `authorization: Bearer <cle>`, corps
 * { model, messages: [system, user], response_format: { type: 'json_object' } }. Sortent : le
 * texte dicté et les NOMS de la ferme (zones, codes de planches, espèces, variétés, lignes non
 * supprimées de la ferme et de la bibliothèque commune). Rien d'autre : ni identifiant, ni date,
 * ni adresse, ni nom de personne ou de ferme, ni quantité, ni note. Le texte dicté et les noms
 * vont dans le message `user`, jamais dans le message `system`. Le journal du serveur ne reçoit
 * ni le texte, ni les noms, ni la clé.
 *
 * ── Client et écran : apps/web/src/ecrans/dicter/ (chargés à la demande, onglet « Dicter ») ───
 *
 * client.ts : creerClientDictee({ baseUrl, fetch, jeton }) → { envoyer(fermeId, demande):
 *   Promise<ResultatDictee> } ; POST {baseUrl}/fermes/{fermeId}/dictee, ne rejette jamais.
 *   401 → 'erreur' ; 404 (serveur d'avant la mise à jour) → 'non_disponible' ; fetch ou jeton
 *   rejeté → 'hors_ligne' ; 200 au corps illisible → 'illisible'.
 *
 * index.ts : EcranDicter (aussi default), ProprietesEcranDicter (apps/web/src/ecrans/dicter/test/contrat.ts).
 * App.tsx le charge à la demande à l'onglet « Dicter » (plus de « Bientôt ») et construit `envoyer`
 * avec la session. La fiche d'une planche de la 3D a un bouton data-testid="fiche-dicter"
 * « Dicter ici » (prop `surDicter(emplacementId)`), qui ouvre « Dicter » avec `ici`.
 *
 * Accord (avant tout envoi) : data-testid="accord-dictee", texte citant DeepSeek et « hors
 * d'Europe », bouton « J’accepte ». Retenu dans stockage[CLE_ACCORD]. Accordé : bouton « Retirer
 * mon accord » (efface la clé et la phrase en attente).
 * Saisie : <textarea> nommé « Votre phrase » (maxLength 1000), TOUJOURS présent une fois l'accord
 * donné, avec ou sans micro ; bouton « Envoyer ». Micro : bouton « Parler » seulement si
 * window.SpeechRecognition ou webkitSpeechRecognition existe ; le résultat s'ajoute au champ, sans
 * envoi ; erreur 'not-allowed' : message citant le micro et le clavier.
 * `ici` : data-testid="dictee-ici" montrant son nom, bouton « Ne pas préciser ».
 * Message d'échec ou d'attente : data-testid="message-dictee". La phrase reste dans le champ.
 * Hors ligne : la phrase est gardée dans le stockage (avec sa ferme et son utilisateur) et
 * renvoyée à l'événement `online` ou à la réouverture de l'écran de la MÊME ferme.
 *
 * Proposition : data-testid="proposition" ; une ligne par écriture, data-testid="ligne-dictee",
 * data-type, data-problemes (codes ProblemeLigne séparés par une espace, "" si aucun),
 * data-alertes ('conflit', 'rotation', 'deja_fait'). Deux planches d'une même culture = une ligne.
 * Ligne en clair : culture, zone, codes des planches, « planté le 30/09 » / « semé le… ».
 * Corrections dans la ligne : <select> nommé « Culture » ou « Variété » (valeur = identifiant ;
 * "" = choisir) ; une case à cocher par planche proposable, nommée « <zone> <code> » ;
 * champ « Quantité » ; bouton « Retirer ». Bouton « Valider » désactivé tant qu'une ligne a un
 * problème (ou qu'il n'y a aucune ligne) ; « Abandonner » ferme sans rien écrire.
 * Problèmes ajoutés par l'écran (base du téléphone) : identifiant inconnu ici →
 * 'planche_inconnue' / 'espece_inconnue' ; aucun itinéraire → 'itineraire_manquant' ; aucune
 * saison → 'saison_manquante' ; récolte sans culture sur ces planches → 'culture_introuvable'.
 *
 * Écritures (seulement au tap « Valider », chemins existants) :
 *   - planter / semer : série de même espèce et variété déjà prévue sur ces planches et pas encore
 *     mise en place → seulement le « Fait » (pas de doublon) ; déjà notée faite → alerte
 *     'deja_fait', rien d'écrit pour la ligne ; sinon UNE série (T12, creerSerie : ancre
 *     'plantation' ou 'semis' à la date, dates du cœur, planches entières) puis le « Fait »
 *     (realise 'plantation', 'semis_direct' ou 'semis_pepiniere') ;
 *   - recolter : noterRecolte (événement et stock) sur la culture présente sur ces planches ;
 *   - événements : source 'voix', date de la proposition.
 * Après validation : data-testid="bandeau-dictee" avec « Annuler » pendant 10 s : la série créée
 * est supprimée doucement, les événements annulés, le stock revient.
 */
export type TypeAction = 'planter' | 'semer' | 'recolter' | 'fait';
export type UniteDictee = 'kg' | 'botte' | 'piece' | 'barquette';

/** Une action telle que le modèle doit la rendre. */
export interface ActionModele {
  readonly type: TypeAction;
  readonly espece?: string | null;
  readonly variete?: string | null;
  readonly zone?: string | null;
  readonly planches?: readonly string[] | null;
  readonly rangs?: readonly number[] | null;
  readonly decalageJours?: number | null;
  readonly quantite?: number | null;
  readonly unite?: UniteDictee | null;
  /** 'fait' : ce qui est fait (« désherbage », « plantation »…). */
  readonly tache?: string | null;
}

export type ProblemeDictee =
  | 'espece_inconnue'
  | 'variete_inconnue'
  | 'culture_manquante'
  | 'zone_inconnue'
  | 'zone_manquante'
  | 'planche_inconnue'
  | 'planche_ambigue'
  | 'rangs_sans_planche'
  | 'emplacement_manquant'
  | 'quantite_manquante';

export type ProblemeLigne = ProblemeDictee | 'itineraire_manquant' | 'saison_manquante' | 'culture_introuvable';

export interface ActionProposee {
  readonly type: TypeAction;
  /** Les mots compris, pour l'écran quand rien ne correspond. */
  readonly dit: { readonly espece: string | null; readonly variete: string | null; readonly zone: string | null };
  readonly especeId: string | null;
  readonly varieteId: string | null;
  /** Triés par numéro de planche. */
  readonly emplacementIds: readonly string[];
  /** 'AAAA-MM-JJ'. */
  readonly date: string;
  readonly quantite: number | null;
  readonly unite: UniteDictee | null;
  readonly tache: string | null;
  readonly problemes: readonly ProblemeDictee[];
}

export interface FermeDictee {
  readonly zones: readonly { readonly id: string; readonly nom: string }[];
  readonly emplacements: readonly { readonly id: string; readonly zoneId: string; readonly code: string }[];
  readonly especes: readonly { readonly id: string; readonly nom: string }[];
  readonly varietes: readonly { readonly id: string; readonly especeId: string; readonly nom: string }[];
  /** rangsParPlanche null : densité sans rangs (à la volée). */
  readonly itineraires: readonly { readonly especeId: string; readonly varieteId: string | null; readonly rangsParPlanche: number | null }[];
}

export interface ContexteDictee {
  readonly aujourdhui: string;
  /** Identifiant d'une planche ou d'une zone de la ferme, ou null. */
  readonly ici: string | null;
}

export type ResultatProposition = { readonly ok: true; readonly actions: readonly ActionProposee[] } | { readonly ok: false; readonly erreur: 'hors_schema' };

export interface DemandeDictee {
  readonly texte: string;
  readonly aujourdhui: string;
  readonly ici?: string;
}

export type RaisonEchecDictee =
  | 'hors_ligne'
  | 'non_configure'
  | 'trop_de_demandes'
  | 'indisponible'
  | 'trop_lent'
  | 'illisible'
  | 'non_disponible'
  | 'texte_trop_long'
  | 'erreur';

export type ResultatDictee = { readonly ok: true; readonly actions: readonly ActionProposee[] } | { readonly ok: false; readonly raison: RaisonEchecDictee };
