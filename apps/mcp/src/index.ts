/**
 * Serveur MCP en stdio (T104). La session est fixée au lancement, par l'environnement :
 *   DATABASE_URL       base de la ferme (le serveur n'y écrit jamais)
 *   JWT_CLES_PRIVEES   trousseau de l'API (mêmes variables que apps/api : voir config.ts)
 *   JWT_EMETTEUR, JWT_AUDIENCE
 *   PLANIF_JETON       jeton d'accès de la personne connectée (celui de l'API)
 *   PLANIF_FERME_ID    la ferme de la session ; jamais un paramètre d'outil
 * Sans ces variables, le serveur démarre sans outil (et le dit sur stderr).
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import pg from 'pg';
import { trousseauDepuisJwks } from '../../api/src/auth/cles.ts';
import { creerServeur, type DependancesMcp } from './serveur.ts';

const NOMS = ['DATABASE_URL', 'JWT_CLES_PRIVEES', 'JWT_EMETTEUR', 'JWT_AUDIENCE', 'PLANIF_JETON', 'PLANIF_FERME_ID'] as const;

async function dependances(env: NodeJS.ProcessEnv): Promise<DependancesMcp | undefined> {
  const manquantes = NOMS.filter((n) => (env[n] ?? '') === '');
  if (manquantes.length > 0) {
    console.error(`Serveur MCP sans outil : variables absentes (${manquantes.join(', ')}).`);
    return undefined;
  }
  const lire = (n: (typeof NOMS)[number]): string => env[n] ?? '';
  return {
    pool: new pg.Pool({ connectionString: lire('DATABASE_URL'), max: 2 }),
    cles: await trousseauDepuisJwks(lire('JWT_CLES_PRIVEES')),
    emetteur: lire('JWT_EMETTEUR'),
    audience: lire('JWT_AUDIENCE'),
    jeton: lire('PLANIF_JETON'),
    fermeId: lire('PLANIF_FERME_ID'),
  };
}

await creerServeur(await dependances(process.env)).connect(new StdioServerTransport());
