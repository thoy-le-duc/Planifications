/**
 * Données du serveur seul (T09b), dans le schéma `securite` : jamais publiées vers PowerSync (la
 * publication `powersync` est une liste explicite de tables, qui n'en contient aucune de ce
 * schéma), jamais sur un téléphone. Hors du point d'entrée de @planif/db
 * (qui décrit le modèle et les comptes, et dont @planif/sync dérive le schéma local) :
 * `import { demandeIp } from '@planif/db/securite'`. Migrations : drizzle.config.ts lit aussi
 * ce fichier.
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { ferme, utilisateur } from './schema.ts';
import { ROLES_MEMBRE } from './valeurs.ts';

export const securite = pgSchema('securite');

/** Actions limitées par adresse IP. */
export const ACTIONS_LIMITEES_IP = ['code', 'verifier', 'mot_de_passe'] as const;

/**
 * Demande reçue d'une adresse IP sur /auth/code, /auth/verifier ou /auth/mot-de-passe (limite par IP, fenêtre
 * glissante d'une heure). Donnée personnelle : l'API efface les lignes de plus de 24 heures à
 * chaque insertion.
 */
export const demandeIp = securite.table(
  'demande_ip',
  {
    id: uuid('id').primaryKey(),
    ip: text('ip').notNull(),
    action: text('action', { enum: ACTIONS_LIMITEES_IP }).notNull(),
    creeLe: timestamp('cree_le', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    check('demande_ip_action', sql`${t.action} IN ('code', 'verifier', 'mot_de_passe')`),
    index('demande_ip_action_ip_cree_idx').on(t.action, t.ip, t.creeLe),
    index('demande_ip_cree_idx').on(t.creeLe),
  ],
);

/**
 * Mot de passe d'un compte (T94), hors de `utilisateur` : cette table-là est publiée vers PowerSync
 * Cloud, celle-ci ne l'est jamais. `hache` : empreinte scrypt « scrypt$N$r$p$sel$empreinte »
 * (apps/api/src/auth/mot-de-passe.ts). Pas de ligne = compte sans mot de passe (créé par code
 * avant T94, ou par une invitation). Une ligne par compte au plus : le premier mot de passe
 * s'écrit par INSERT … ON CONFLICT DO NOTHING, jamais par écrasement. Jamais dans une réponse ni
 * un journal.
 */
export const motDePasse = securite.table('mot_de_passe', {
  utilisateurId: uuid('utilisateur_id')
    .primaryKey()
    .references(() => utilisateur.id),
  hache: text('hache').notNull(),
  creeLe: timestamp('cree_le', { withTimezone: true, mode: 'date' }).notNull(),
  modifieLe: timestamp('modifie_le', { withTimezone: true, mode: 'date' }).notNull(),
});

/**
 * Échec de connexion par mot de passe (T94, règle 4) : une ligne par refus 401 sur
 * /auth/mot-de-passe, pour l'adresse normalisée. À ECHECS_MOT_DE_PASSE_PAR_JOUR lignes de moins de
 * 24 h, l'adresse est bloquée. Sans clé étrangère vers `utilisateur` : une adresse inconnue ou un
 * compte supprimé comptent pareil (rien n'est révélé). `cree_le` vient de l'horloge de l'API.
 * Donnée personnelle : effacée par un succès, et au-delà de 24 h à chaque tentative.
 */
export const echecMotDePasse = securite.table(
  'echec_mot_de_passe',
  {
    id: uuid('id').primaryKey(),
    email: text('email').notNull(),
    creeLe: timestamp('cree_le', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => [index('echec_mot_de_passe_email_cree_idx').on(t.email, t.creeLe), index('echec_mot_de_passe_cree_idx').on(t.creeLe)],
);

/**
 * Débit de la synchro (T10f, T38a) : derniers envois POST /sync/upload acceptés d'un utilisateur,
 * dans la fenêtre glissante d'une minute. Une ligne par utilisateur, tenue par une seule écriture
 * atomique (`INSERT … ON CONFLICT … DO UPDATE … RETURNING`) : la limite tient d'un processus
 * d'API ou d'une fonction Vercel à l'autre. `instants` garde au plus ENVOIS_MAX_PAR_MINUTE
 * valeurs, toutes dans la fenêtre ; `maj_le` est le dernier envoi accepté. L'API efface au passage
 * les lignes dont la fenêtre est passée. Sans clé étrangère : une ligne vit une minute.
 */
export const debitSynchro = securite.table(
  'debit_synchro',
  {
    utilisateurId: uuid('utilisateur_id').primaryKey(),
    instants: timestamp('instants', { withTimezone: true, mode: 'date' }).array().notNull(),
    majLe: timestamp('maj_le', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => [index('debit_synchro_maj_idx').on(t.majLe)],
);

/**
 * Appel au modèle de langage pour une phrase dictée (T105) : sert à la limite par compte (fenêtre
 * glissante d'une heure, comptée ici pour valoir d'une fonction Vercel à l'autre) et à suivre le
 * coût. Le NOMBRE de jetons seulement, jamais la phrase, la réponse, la ferme ni un nom ; nuls quand
 * le modèle n'a pas répondu. L'API efface au passage les lignes de plus de 400 jours. Sans clé
 * étrangère, comme les autres limites.
 */
export const appelAssistant = securite.table(
  'appel_assistant',
  {
    id: uuid('id').primaryKey(),
    utilisateurId: uuid('utilisateur_id').notNull(),
    creeLe: timestamp('cree_le', { withTimezone: true, mode: 'date' }).notNull(),
    jetonsEntree: integer('jetons_entree'),
    jetonsSortie: integer('jetons_sortie'),
  },
  (t) => [index('appel_assistant_utilisateur_cree_idx').on(t.utilisateurId, t.creeLe), index('appel_assistant_cree_idx').on(t.creeLe)],
);

/** Ce que permet un lien d'accès : rejoindre une ferme, ou choisir un nouveau mot de passe. */
export const SORTES_LIEN_ACCES = ['invitation', 'remise_a_zero'] as const;
export type SorteLienAcces = (typeof SORTES_LIEN_ACCES)[number];

/**
 * Lien d'accès (T124) créé par le gérant et envoyé par lui : invitation d'une adresse dans la ferme
 * avec un rôle (7 jours), ou remise à zéro du mot de passe d'un équipier (24 h). Usage unique.
 * `jeton_hache` : empreinte SHA-256 du jeton ; le jeton lui-même n'est rendu qu'une fois, à la
 * création, et n'est gardé nulle part. `cree_le` et `expire_le` viennent de l'horloge de l'API.
 * Un lien en attente a `utilise_le` et `revoque_le` nuls et `expire_le` à venir ; ce qu'il permet
 * est revérifié au moment de l'usage (apps/api/src/auth/liens.ts). Donnée personnelle (`email`) :
 * effacé 30 jours après son échéance, à la création suivante. Jamais publiée ni exportée.
 */
export const lienAcces = securite.table(
  'lien_acces',
  {
    id: uuid('id').primaryKey(),
    sorte: text('sorte', { enum: SORTES_LIEN_ACCES }).notNull(),
    fermeId: uuid('ferme_id')
      .notNull()
      .references(() => ferme.id),
    /** Adresse normalisée (minuscules), comme `utilisateur.email`. */
    email: text('email').notNull(),
    role: text('role', { enum: ROLES_MEMBRE }).notNull(),
    jetonHache: text('jeton_hache').notNull().unique(),
    creePar: uuid('cree_par')
      .notNull()
      .references(() => utilisateur.id),
    creeLe: timestamp('cree_le', { withTimezone: true, mode: 'date' }).notNull(),
    expireLe: timestamp('expire_le', { withTimezone: true, mode: 'date' }).notNull(),
    utiliseLe: timestamp('utilise_le', { withTimezone: true, mode: 'date' }),
    revoqueLe: timestamp('revoque_le', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    check('lien_acces_sorte', sql`${t.sorte} IN ('invitation', 'remise_a_zero')`),
    check('lien_acces_role', sql`${t.role} IN ('gerant', 'equipier')`),
    index('lien_acces_ferme_idx').on(t.fermeId),
    index('lien_acces_cree_par_idx').on(t.creePar, t.creeLe),
    index('lien_acces_expire_idx').on(t.expireLe),
  ],
);

/**
 * Créateur de chaque ferme (T125) : un autre gérant ne peut ni le retirer ni le rétrograder ; il
 * transmet ce statut s'il part. Hors de `ferme`, qui descend sur les téléphones. Sans ligne ici,
 * c'est l'auteur de la plus ancienne adhésion de gérant : apps/api/src/auth/createur.ts l'enregistre
 * avant tout changement de rôle. Jamais publiée ni exportée.
 */
export const fermeCreateur = securite.table('ferme_createur', {
  fermeId: uuid('ferme_id')
    .primaryKey()
    .references(() => ferme.id),
  utilisateurId: uuid('utilisateur_id')
    .notNull()
    .references(() => utilisateur.id),
  modifieLe: timestamp('modifie_le', { withTimezone: true, mode: 'date' }).notNull(),
});
