/**
 * T124 — contrat des liens d'invitation et de remise à zéro (fixé par le testeur).
 * Tests : ../lien.integration.test.ts (API), packages/db/src/lien-acces.integration.test.ts (base),
 * apps/web/src/connexion/lien.test.tsx et apps/web/src/ecrans/ferme/acces.test.tsx (écrans),
 * apps/web/e2e-synchro/lien.e2e.ts (de bout en bout).
 *
 * « Propriétaire » du ticket = rôle `gerant` (il n'existe que 'gerant' et 'equipier').
 *
 * ── Table `securite.lien_acces` (export `lienAcces` de @planif/db/securite ; migration : numéro
 *    suivant de packages/db/migrations/) ─────────────────────────────────────────────────────
 * id uuid PK ; sorte text ('invitation' | 'remise_a_zero') ; ferme_id uuid → ferme ; email text
 * (normalisée) ; role text ('gerant' | 'equipier') ; jeton_hache text UNIQUE ; cree_par uuid →
 * utilisateur ; cree_le, expire_le timestamptz ; utilise_le, revoque_le timestamptz nullables.
 * Tout NOT NULL sauf les deux derniers. CHECK sur sorte et role. Jamais publiée ni exportée.
 *
 * ── Jeton ──────────────────────────────────────────────────────────────────────────────────
 * 32 octets aléatoires au moins, base64url. Rendu UNE fois, à la création ; seule son empreinte
 * est gardée. Jamais dans un chemin d'URL (toujours dans le corps), un journal ou une liste.
 *
 * ── Routes du gérant (Authorization: Bearer) ───────────────────────────────────────────────
 * Non membre ou ferme inconnue : 404 ferme_introuvable. Équipier : 403 reserve_au_gerant.
 *
 * POST /fermes/:id/liens { email, role } → 201 LienCree (sorte 'invitation', 7 jours).
 *   400 email_invalide ; rôle inconnu : 400 requete_invalide. Ne crée NI compte NI membre ;
 *   réponse de même forme que l'adresse ait un compte ou non.
 * GET /fermes/:id/liens → 200 { liens: [{ id, sorte, email, role, expireLe }] } : en attente
 *   seulement (ni utilisés, ni révoqués, ni expirés), sans jeton ni empreinte.
 * DELETE /fermes/:id/liens/:lienId → 204 (déjà révoqué : 204) ; lien d'une autre ferme ou
 *   inconnu : 404 lien_introuvable.
 * GET /fermes/:id/membres → 200 { membres: [{ membreId, email, role, moi, createur }] } : acceptés et
 *   non retirés (`createur` : T125, contrat-membres.ts). Rien sur leurs autres fermes.
 * POST /fermes/:id/membres/:membreId/lien (sans corps) → 201 LienCree (sorte 'remise_a_zero',
 *   24 h). Membre inconnu, d'une autre ferme, retiré ou seulement invité : 404
 *   membre_introuvable. Soi-même, un gérant, ou un compte membre accepté d'une autre ferme :
 *   403 remise_a_zero_refusee (même réponse pour les trois).
 * La route existante POST /fermes/:id/membres ne change pas.
 *
 * ── Routes publiques ───────────────────────────────────────────────────────────────────────
 * POST /liens/voir { jeton } → 200 LienVu. Ne consomme pas le lien.
 * POST /liens/accepter { jeton, motDePasse } → 200 { utilisateurId, jetonAcces,
 *   jetonRenouvellement }. Tout autre champ (email, role, fermeId) est ignoré.
 *
 *   410 lien_invalide : faux, expiré (maintenant >= expire_le), utilisé, révoqué, ou devenu
 *     invalide : créateur plus gérant actif de la ferme ; ferme supprimée ; membre retiré APRÈS
 *     la création du lien ; en remise à zéro, cible retirée, devenue gérante, ou devenue membre
 *     accepté d'une autre ferme. Même corps et même statut dans tous les cas.
 *   400 requete_invalide : jeton absent ou pas une chaîne.
 *   400 mot_de_passe_trop_court / _trop_long (règles de T94) : le lien reste utilisable.
 *   401 identifiants_invalides (lien non consommé) : invitation pour un compte existant et mot
 *     de passe faux, compte supprimé, ou compte sans mot de passe qui a déjà servi.
 *   429 trop_de_demandes + retry-after : mêmes compteurs que /auth/mot-de-passe (IP, action
 *     'mot_de_passe', pour les deux routes /liens ; échecs par adresse du lien pour accepter).
 *
 * INVITATION. « Compte existant » : il a un mot de passe, ou a déjà servi (une adhésion
 *   acceptée, même retirée, ou une session). Alors le mot de passe n'est JAMAIS écrit, il doit
 *   correspondre. Sinon (adresse inconnue, ou compte créé par la seule ancienne invitation) : le
 *   mot de passe saisi devient le sien. Ensuite : membre accepté de la ferme avec le rôle du
 *   lien (ligne invitée ou retirée reprise). Déjà membre actif : son rôle ne change pas et
 *   ses sessions restent. Compte existant qui REJOINT la ferme : ses autres sessions sont fermées
 *   (relecture). N'accepte aucune autre invitation.
 * REMISE À ZÉRO. Écrit le mot de passe (créé ou remplacé), révoque toutes les sessions du
 *   compte, efface les échecs de l'adresse, puis ouvre une session neuve. Rôle inchangé.
 * Accepter est atomique : un lien sert au plus une fois, même en parallèle.
 *
 * ── Appli ──────────────────────────────────────────────────────────────────────────────────
 * apps/web/src/connexion/lien.ts : jetonDuFragment(hash): string | null ('#lien=<jeton>') ;
 *   lienAPartager(origine, jeton): string = `${origine}/#lien=${jeton}`.
 * `appeler(chemin, init)` : fetch vers l'API (chemin relatif à l'API, authentifié côté gérant).
 * apps/web/src/connexion/EcranLien.tsx : EcranLien({ jeton, appeler, surConnexion }),
 *   data-testid="ecran-lien". Appli ouverte sur /#lien=… : cet écran, chargé à la demande ; le
 *   fragment est retiré de la barre d'adresse (history.replaceState). Invitation : titre avec le
 *   nom de la ferme, l'adresse, champ « Choisissez un mot de passe » (compte neuf) ou « Votre mot
 *   de passe actuel » (compte existant), bouton « Rejoindre la ferme ». Remise à zéro : champ
 *   « Nouveau mot de passe », bouton « Changer mon mot de passe ». Messages (role="alert") :
 *   « Ce lien n’est plus valable. Demandez-en un nouveau au gérant. » ; « Pas de réseau… » ;
 *   identifiants_invalides : contient « incorrect ».
 * apps/web/src/ecrans/ferme/acces/index.ts : EcranAcces({ fermeId, appeler, origine }),
 *   ouvert depuis « Ferme » par une ligne « Accès à la ferme » (gérant seul). Champs « Adresse
 *   e-mail », « Rôle » (select : valeurs 'equipier' par défaut, 'gerant'), bouton « Créer le
 *   lien » ; lien créé dans un champ en lecture seule data-testid="lien-a-partager" (bouton
 *   « Partager » libre). Liens en attente : adresse + bouton « Révoquer ». Membres : adresse +
 *   bouton « Nouveau mot de passe » (équipiers autres que soi). Hors ligne : alerte avec
 *   « réseau ». 403 remise_a_zero_refusee : alerte avec « Impossible ». Le jeton n'est rangé
 *   nulle part sur le téléphone.
 */
export interface LienCree {
  readonly id: string;
  readonly sorte: 'invitation' | 'remise_a_zero';
  readonly jeton: string;
  readonly email: string;
  readonly role: 'gerant' | 'equipier';
  /** ISO 8601. */
  readonly expireLe: string;
}

export interface LienVu {
  readonly sorte: 'invitation' | 'remise_a_zero';
  readonly nomFerme: string;
  readonly email: string;
  readonly role: 'gerant' | 'equipier';
  readonly compteExistant: boolean;
  readonly expireLe: string;
}
