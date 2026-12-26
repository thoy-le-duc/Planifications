/**
 * T184 — les e2e ne testent jamais l'appli d'un autre dossier (plusieurs copies du dépôt sur la
 * même machine, et `reuseExistingServer` qui reprend en silence le serveur déjà ouvert).
 *
 * - `portDuJeu` : en local, un port par dossier ; en CI, le port habituel.
 * - `identiteDuDossierServi` : `vite preview` dit quel dossier il sert. Rien n'entre dans le build.
 * - export par défaut : `globalSetup` de Playwright, lancé après `webServer` et avant le premier
 *   test ; il refuse un serveur qui ne sert pas le build de ce dossier, sans l'arrêter.
 */
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FullConfig } from '@playwright/test';
import type { Plugin } from 'vite';

const CHEMIN = '/__planif/dossier-servi';

// Sous 32768 (au-dessus : ports éphémères de Linux), une plage de 5000 ports par jeu.
const JEUX = {
  appli: { variable: 'E2E_PORT_APPLI', portCi: 4173, debut: 20_000 },
  demo: { variable: 'E2E_PORT_DEMO', portCi: 4175, debut: 25_000 },
} as const;

/** Port du serveur d'un jeu e2e pour la copie de l'appli rangée dans `dossierWeb`. */
export function portDuJeu(jeu: keyof typeof JEUX, dossierWeb: string, env: Readonly<Record<string, string | undefined>>): number {
  const { variable, portCi, debut } = JEUX[jeu];
  const choisi = env[variable];
  if (choisi !== undefined && choisi !== '') return Number(choisi);
  if (env.CI !== undefined && env.CI !== '') return portCi;
  return debut + (createHash('sha256').update(dossierWeb).digest().readUInt32BE(0) % 5000);
}

function cheminReel(dossier: string): string {
  try {
    return realpathSync(dossier);
  } catch {
    return resolve(dossier);
  }
}

/** Réponse ajoutée à `vite preview` seul (ni `vite build`, ni site publié). */
export function identiteDuDossierServi(): Plugin {
  return {
    name: 'planif:dossier-servi',
    configurePreviewServer(serveur) {
      const dossier = cheminReel(resolve(serveur.config.root, serveur.config.build.outDir));
      serveur.middlewares.use(CHEMIN, (_requete, reponse) => {
        reponse.setHeader('Content-Type', 'application/json; charset=utf-8');
        reponse.setHeader('Cache-Control', 'no-store');
        reponse.end(JSON.stringify({ dossier }));
      });
    },
  };
}

async function dossierServiPar(adresse: string): Promise<string | undefined> {
  const reponse = await fetch(new URL(CHEMIN, adresse), { signal: AbortSignal.timeout(10_000) });
  const corps: unknown = await reponse.json().catch(() => undefined);
  if (typeof corps !== 'object' || corps === null || !('dossier' in corps)) return undefined;
  return typeof corps.dossier === 'string' ? corps.dossier : undefined;
}

export default async function verifierLeServeur(config: FullConfig): Promise<void> {
  const metadonnees: Record<string, unknown> = config.metadata;
  const { dossierServi, variablePort } = metadonnees;
  const adresse = config.projects[0]?.use.baseURL;
  if (typeof dossierServi !== 'string' || typeof variablePort !== 'string' || adresse === undefined) {
    throw new Error('e2e : `metadata.dossierServi`, `metadata.variablePort` ou `use.baseURL` manque dans la configuration Playwright.');
  }
  const attendu = cheminReel(dossierServi);
  const trouve = await dossierServiPar(adresse);
  if (trouve === attendu) return;
  const port = new URL(adresse).port;
  throw new Error(
    [
      `Les e2e ne démarrent pas : le serveur trouvé sur le port ${port} (${adresse}) n'est pas celui de ce dossier.`,
      trouve === undefined ? '  Il sert : on ne sait pas (il ne dit pas quel dossier : ancien serveur ou autre programme).' : `  Il sert     : ${trouve}`,
      `  Il faudrait : ${attendu}`,
      'Que faire : arrêter ce serveur depuis la copie qui l’a lancé (s’il n’est pas à vous, le laisser),',
      `ou relancer sur un autre port libre : ${variablePort}=<port> pnpm …`,
    ].join('\n'),
  );
}
