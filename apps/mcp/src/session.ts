/**
 * Session du serveur MCP en stdio (T104), lue dans l'environnement au lancement :
 *   DATABASE_URL        base de la ferme (le serveur n'y écrit jamais : transactions READ ONLY ;
 *                       avant toute mise en service, un rôle Postgres en SELECT seul, voir
 *                       docs/modele-donnees.md)
 *   JWT_CLES_PUBLIQUES  JWKS PUBLIC de l'API, celui que sert GET /.well-known/jwks.json ; une clé
 *                       privée y est refusée, et JWT_CLES_PRIVEES n'est jamais lue ici
 *   JWT_EMETTEUR, JWT_AUDIENCE   claims iss et aud du jeton d'accès (mêmes valeurs que l'API)
 *   PLANIF_JETON        jeton d'accès de la personne connectée (celui de l'API)
 *   PLANIF_FERME_ID     la ferme de la session ; jamais un paramètre d'outil
 *
 * Durée : la session vaut ce que vaut le jeton d'accès, une heure (DUREE_JETON_ACCES_S). Passé
 * ce délai, chaque outil répond « Ferme introuvable. », comme pour tout refus ; c'est au client
 * (l'appli qui lance l'agent) de renouveler le jeton avec son jeton de renouvellement et de
 * relancer la session.
 */
import pg from 'pg';
import { trousseauPublicDepuisJwks } from '../../api/src/auth/cles.ts';
import type { DependancesMcp } from './serveur.ts';

export const VARIABLES_SESSION = ['DATABASE_URL', 'JWT_CLES_PUBLIQUES', 'JWT_EMETTEUR', 'JWT_AUDIENCE', 'PLANIF_JETON', 'PLANIF_FERME_ID'] as const;

/** Variables absentes ou vides, dans l'ordre de VARIABLES_SESSION. */
export function variablesManquantes(env: Readonly<Record<string, string | undefined>>): string[] {
  return VARIABLES_SESSION.filter((n) => (env[n] ?? '') === '');
}

/**
 * Dépendances du serveur d'après l'environnement, ou undefined s'il en manque (serveur sans
 * outil). Lève une erreur claire si JWT_CLES_PUBLIQUES est invalide ou contient une clé privée.
 */
export async function sessionDepuisEnv(env: Readonly<Record<string, string | undefined>>): Promise<DependancesMcp | undefined> {
  if (variablesManquantes(env).length > 0) return undefined;
  const lire = (n: (typeof VARIABLES_SESSION)[number]): string => env[n] ?? '';
  const cles = await trousseauPublicDepuisJwks(lire('JWT_CLES_PUBLIQUES'));
  return {
    pool: new pg.Pool({ connectionString: lire('DATABASE_URL'), max: 2 }),
    cles,
    emetteur: lire('JWT_EMETTEUR'),
    audience: lire('JWT_AUDIENCE'),
    jeton: lire('PLANIF_JETON'),
    fermeId: lire('PLANIF_FERME_ID'),
  };
}
