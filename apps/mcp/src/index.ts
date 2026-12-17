/**
 * Serveur MCP en stdio (T104). Session lue dans l'environnement : voir session.ts.
 *
 * La session dure la vie du jeton d'accès (une heure) : passé ce délai, chaque outil répond
 * « Ferme introuvable. » (même message que tout refus) ; le client renouvelle le jeton et
 * relance le serveur. Seules les clés PUBLIQUES de l'API sont chargées (JWT_CLES_PUBLIQUES),
 * jamais JWT_CLES_PRIVEES.
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { creerServeur } from './serveur.ts';
import { sessionDepuisEnv, variablesManquantes } from './session.ts';

const manquantes = variablesManquantes(process.env);
if (manquantes.length > 0) console.error(`Serveur MCP sans outil : variables absentes (${manquantes.join(', ')}).`);
await creerServeur(await sessionDepuisEnv(process.env)).connect(new StdioServerTransport());
