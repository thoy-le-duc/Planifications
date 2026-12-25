/**
 * Contrat de T143b — tout saisir à la voix (docs/backlog/T143b-saisir-a-la-voix.md). Types et repères.
 *
 * COUPE PROPOSÉE (une PR chacune, les tests sont rangés ainsi) :
 *   A « traitement » : core/dictee/saisies-traitement.test.ts, web/dicter/saisies-traitement.test.tsx,
 *     web/aujourdhui/traitement/surface-morceaux.test.ts, api/dictee/saisies.integration.test.ts,
 *     web/e2e/dicter-traitement.e2e.ts
 *   B « irrigation, apport, serre, observation, travail » : core/dictee/saisies-terrain.test.ts,
 *     web/dicter/saisies-terrain.test.tsx
 *   C « MCP » : mcp/src/saisies.integration.test.ts, api/sync/proposition.integration.test.ts,
 *     web/dicter/propositions.test.tsx
 *
 * ── Ce que rend le modèle (ActionModele, schéma STRICT) ──────────────────────────────────────
 * `type` en plus : 'traiter' | 'irriguer' | 'fertiliser' | 'abri' | 'observer' (le travail reste 'fait').
 * Clés en plus, toutes facultatives (absente ou null : NON DIT), des mots ou des nombres dits :
 *   produit, cible, operateur, vanne, recette, note : textes (80 au plus)
 *   dose, surface (m²), volume (m³) : nombres finis > 0 ; doseUnite : texte court
 *   duree : minutes, entier de 1 à 1440
 *   equipement : EquipementAbri ; actif : booléen
 *   nature : 'ravageur'|'maladie'|'stade'|'autre' ; gravite : 'faible'|'moyenne'|'forte'
 * Aucune clé d'identifiant, de délai (dar), de date de récolte : elles font rejeter la réponse.
 *
 * ── Cœur ────────────────────────────────────────────────────────────────────────────────────
 *   verifierProposition : ActionProposee porte `mots: MotsDits` (les clés ci-dessus, null si non dit)
 *     pour les nouveaux gestes ; zone, planches et culture résolues comme avant. Jamais de valeur
 *     par défaut (ni dose, ni unité, ni durée, ni cible, ni surface).
 *   rapprocherNom(dit, candidats: {id, nom}[]) : { sorte: 'unique', id } seulement si le nom est dit
 *     entier (casse et accents ignorés) ou si ses mots ne désignent qu'UN candidat ; { sorte: 'choix',
 *     ids } si plusieurs, ou approchant (mot mal entendu : jamais retenu seul) ; { sorte: 'aucun' }.
 *   nomsNonRepris(phrase, repris: string[], noms: string[]) : les noms de la ferme (cultures, zones)
 *     dits dans la phrase et absents de `repris` (pluriel toléré).
 *   sansSaisies(actions) : pour un téléphone sans le geste 'saisies' (DemandeDictee.gestes), chaque
 *     nouveau geste devient un 'fait' illisible ('culture_manquante', 'emplacement_manquant'), `tache`
 *     = 'traitement' | 'irrigation' | 'apport' | 'état de serre' | 'observation'. Jamais retiré.
 *   CATALOGUE : six outils `acces: 'ecriture'` : noter_traitement, noter_irrigation, noter_apport,
 *     noter_etat_serre, noter_observation, noter_travail.
 *
 * ── Le téléphone (EcranDicter) ──────────────────────────────────────────────────────────────
 * Envoie gestes ['arracher', 'questions', 'saisies', 'terrain'] (« terrain » : T143d, le téléphone de T143b annonce déjà « saisies »). Les noms de produits, vannes et recettes ne
 * partent PAS chez DeepSeek : le rapprochement se fait ici. Prop en plus `chargerCatalogue?` (comme
 * SaisieTraitement). Une ligne par geste et par culture, data-type = type, data-problemes :
 *   produit_manquant, produit_inconnu, produit_a_choisir, dose_manquante, unite_manquante,
 *   surface_manquante, cible_manquante, dar_manquant, date_future, culture_introuvable,
 *   vanne_manquante, vanne_inconnue, duree_manquante, recette_a_choisir, volume_manquant,
 *   equipement_manquant, etat_manquant, zone_manquante, zone_inconnue, nature_manquante
 * data-alertes en plus : 'recolte_bloquee' (une récolte prévue devient interdite ; message avec JJ/MM).
 * Champs, nommés comme dans les formulaires : liste « Produit » (valeur = id), « Dose », « Unité »,
 * « Surface traitée (m²) », « Cible », « Délai avant récolte (jours) », liste « Vanne » (id),
 * « Durée (min) », « Volume (m³) », liste « Recette » (id), liste « Équipement », liste « État »
 * ('oui' | 'non'), liste « Nature », liste « Travail ».
 * Un nom dit non repris par les lignes : data-testid="dit-non-repris".
 * Écritures : les MÊMES fonctions que les formulaires (ecrireLotTraitement, ecrireApport,
 * detailFertirrigation, événements irrigation / etat_abri…), source 'voix', tout le lot en UNE
 * transaction ; « Annuler » (10 s) annule chaque événement.
 * Travail : prévu → chemin T13/T22 (inchangé) ; non prévu mais de TYPES_INTERVENTION_PAR_DEFAUT →
 * intervention de cette catégorie (sans occurrenceVisee) ; sinon 'travail_introuvable' (liste « Travail »).
 *
 * ── MCP (coupe C) ───────────────────────────────────────────────────────────────────────────
 * DependancesMcp.poolPropositions?: pg.Pool (rôle qui ne sait qu'INSÉRER dans `proposition` ; la
 * lecture reste `agent_lecture`). Absent : aucun outil d'écriture annoncé. Un appel = UNE ligne
 * `proposition` (ferme de la session, auteur du jeton, source 'agent', 'en_attente'),
 * changements = [ActionModele] (des mots ; readOnlyHint false, destructiveHint false).
 * Téléphone : « Propositions de l'assistant » dans Dicter, data-testid="proposition-agent", bouton
 * « Relire » → le même écran de lignes. Valider écrit et passe statut 'validee' + decide_le dans la
 * même transaction ; « Rejeter » → 'rejetee'. Plus de PROPOSITION_VALIDE_JOURS (7) jours :
 * data-testid="proposition-expiree", pas de « Relire ».
 * Serveur : PATCH proposition { statut, decide_le } accepté d'un membre actif de sa ferme, une seule
 * fois ; rien d'autre ne change ; PUT et DELETE refusés.
 */
export const NOMS_ECRITURES = ['noter_traitement', 'noter_irrigation', 'noter_apport', 'noter_etat_serre', 'noter_observation', 'noter_travail'] as const;
export const PROPOSITION_VALIDE_JOURS = 7;
