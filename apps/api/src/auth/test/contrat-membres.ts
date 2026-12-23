/**
 * T125 — contrat du retrait d'un membre, du changement de rôle, du créateur de la ferme et du
 * changement de son propre mot de passe (fixé par le testeur ; décisions du chef dans le ticket).
 * Tests : ../membres.integration.test.ts, ../changer-mot-de-passe.integration.test.ts,
 * ../../sync/membre-retire.integration.test.ts, ../../sync/membre-retire-flux.integration.test.ts
 * (vrai PowerSync), apps/web/src/ecrans/ferme/{membres,mot-de-passe}.test.tsx,
 * apps/web/src/App.acces-retire.test.tsx, apps/web/e2e-synchro/membre.e2e.ts.
 *
 * ── Créateur de la ferme ────────────────────────────────────────────────────────────────────
 * La base ne le garde pas aujourd'hui (ni colonne sur `ferme`, ni marque sur `membre`), et la
 * transmission du statut ne peut pas se déduire des adhésions : une MIGRATION est nécessaire
 * (forme libre ; les tests ne lisent que l'API). Tant que rien n'est enregistré pour une ferme,
 * le créateur est l'auteur de l'adhésion de rôle 'gerant' au plus petit (cree_le, id), adhésions
 * supprimées comprises. Il se détermine AVANT tout changement de rôle et s'enregistre alors : un
 * membre plus ancien passé gérant ensuite ne le devient pas. Une transmission remplace la valeur.
 * Créateur retiré ou compte supprimé : la ferme n'a plus de créateur actif, personne n'est protégé
 * et rien n'est réattribué tout seul.
 *
 * ── Routes du gérant (Authorization: Bearer) ────────────────────────────────────────────────
 * GET /fermes/:id/membres → chaque membre a en plus `createur: boolean` (voir Membre).
 *
 * DELETE /fermes/:id/membres/:membreId[?successeur=<membreId>] → 204, sans corps.
 * PATCH  /fermes/:id/membres/:membreId { role, successeur? } → 200 { membreId, role }.
 *
 * Ordre des réponses, rôle de l'appelant relu DANS la transaction :
 *   404 ferme_introuvable    appelant non membre, ferme inconnue ;
 *   403 reserve_au_gerant    équipier (y compris sur lui-même : quitter est hors périmètre) ;
 *   400 requete_invalide     PATCH : rôle absent ou inconnu ;
 *   404 membre_introuvable   id invalide, inconnu, d'une autre ferme, invité ; en PATCH, retiré.
 *                            DELETE d'un membre DÉJÀ retiré de cette ferme : 204, rien ne change
 *                            et rien n'est révoqué (règle 9, qui l'emporte ici sur la règle 1) ;
 *   200/204                  PATCH avec le rôle déjà porté : rien ne change, rien n'est révoqué ;
 *   403 createur_protege     retirer ou rétrograder le créateur quand on n'est pas lui ;
 *   409 dernier_gerant       il ne resterait aucun gérant actif (compte supprimé : ne compte pas) ;
 *   409 successeur_requis    le créateur se retire ou se rétrograde sans `successeur` ;
 *   409 successeur_invalide  `successeur` n'est pas un AUTRE gérant actif de cette ferme.
 * `successeur` donné par un appelant qui n'est pas le créateur, ou pour une cible qui ne l'est
 * pas : ignoré (le statut ne bouge pas).
 *
 * Effets, dans la même transaction : retrait = `membre.supprime_le` (ligne et historique gardés ;
 * `personne`, `attribution` et sessions intactes) ; les liens en attente de CETTE ferme qui visent
 * son adresse sont révoqués, et ceux qu'il a créés (retrait ou rétrogradation d'un gérant).
 *
 * Verrous : `pg_advisory_xact_lock(hashtextextended('ferme:<id>', 0))`, PUIS les comptes
 * (`utilisateur`, par id), PUIS les adhésions. /liens/accepter ne prend pas le verrou de la ferme.
 *
 * ── Envois (POST /sync/upload) ──────────────────────────────────────────────────────────────
 * Dans la transaction de CHAQUE lot : verrou de ferme s'il y a lieu, puis le compte
 * (FOR KEY SHARE), puis les adhésions relues FOR SHARE. Un envoi en cours finit avant le retrait
 * ou la rétrogradation, ou est refusé en entier ; rien ne s'écrit après la réponse 204/200.
 * Ancien membre (adhésion supprimée) de la ferme visée, en création comme en modification (ferme
 * trouvée par la ligne visée) : motif 'ferme_interdite', ferme_id NULL, aucun résumé de culture,
 * message MESSAGE_ANCIEN_MEMBRE. Qui n'a JAMAIS été membre garde la réponse d'aujourd'hui
 * (une ligne d'une autre ferme répond comme un id inexistant). Redevenu membre avant l'envoi :
 * ses saisies en attente sont acceptées, avec les droits de son rôle du moment.
 *
 * ── Changer son mot de passe ────────────────────────────────────────────────────────────────
 * POST /auth/changer-mot-de-passe (Bearer) { motDePasseActuel, nouveauMotDePasse }
 *   200 { jetonAcces, jetonRenouvellement } : mot de passe remplacé, TOUTES les sessions fermées
 *     puis une neuve pour ce téléphone ; échecs de l'adresse effacés ; liens 'remise_a_zero' en
 *     attente de son adresse révoqués. Les jetons d'accès déjà émis vivent 1 h au plus.
 *   401 non_authentifie ; 400 requete_invalide ;
 *   400 mot_de_passe_trop_court / _trop_long (nouveau, vérifié avant l'actuel, non compté) ;
 *   403 mot_de_passe_actuel_incorrect : faux, ou compte sans mot de passe (403 et pas 401 :
 *     l'appli réessaie un 401 avec un jeton neuf, l'échec serait compté deux fois) ;
 *   429 trop_de_demandes + retry-after : mêmes compteurs que /auth/mot-de-passe (échecs par
 *     adresse, partagés ; limite par IP, action 'mot_de_passe').
 *
 * ── Appli ───────────────────────────────────────────────────────────────────────────────────
 * « Accès à la ferme » (EcranAcces), « Qui a accès ». Boutons (nom accessible) :
 *   « Retirer <email> », « Passer <email> gérant », « Passer <email> équipier ».
 *   Ligne du créateur : texte « Créateur de la ferme » ; si ce n'est pas moi, aucun de ces
 *   boutons. Ma ligne : boutons seulement s'il y a un autre gérant.
 *   Un tap n'envoie rien : bloc data-testid="confirmation-acces" avec « Confirmer » et
 *   « Annuler », qui nomme l'adresse et dit ce qui va se passer. Retrait d'un autre : contient
 *   « Équipe » (sa fiche d'équipe et ses travaux restent, à retirer à part). Sur soi : contient
 *   « Vous perdrez ». Créateur qui part : select étiqueté « Nouveau créateur » (les autres
 *   gérants, valeurs = membreId), « Confirmer » désactivé tant que rien n'est choisi.
 *   Après un retrait ou une rétrogradation de soi : `surFermer()`.
 *   Alertes : hors ligne « réseau » ; dernier_gerant « au moins un gérant » ; createur_protege
 *   « créateur ».
 * apps/web/src/ecrans/ferme/compte/index.ts : EcranMotDePasse({ appeler, surSession, surFermer? }),
 *   ouvert depuis « Ferme » (tous les rôles) par « Changer mon mot de passe ». Champs
 *   « Mot de passe actuel », « Nouveau mot de passe », bouton « Changer mon mot de passe ».
 *   200 : surSession({ jetonAcces, jetonRenouvellement }) (la session rangée est remplacée,
 *   saisies en attente gardées) et un status « Mot de passe changé ». 403 : alerte « incorrect ».
 * Téléphone qui avait une ferme et n'en a plus : « Vous n’avez plus accès à cette ferme » (avant
 *   « Créer ma ferme », qui reste proposé), y compris après rechargement.
 */
export interface Membre {
  readonly membreId: string;
  readonly email: string;
  readonly role: 'gerant' | 'equipier';
  readonly moi: boolean;
  readonly createur: boolean;
}

export interface SessionNeuve {
  readonly jetonAcces: string;
  readonly jetonRenouvellement: string;
}

export const MESSAGE_ANCIEN_MEMBRE = 'Vous ne faites plus partie de cette ferme : saisie non enregistrée.';
