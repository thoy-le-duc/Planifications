/**
 * T184 — les e2e ne testent jamais l'appli d'un autre dossier.
 *
 * Contrat : en local, chaque dossier a son port par défaut, stable (E2E_PORT_APPLI et
 * E2E_PORT_DEMO prioritaires ; en CI, 4173 et 4175). Avant le premier test, le `globalSetup` de la
 * configuration demande au serveur trouvé quel dossier il sert (réponse de `vite preview` seul,
 * jamais un fichier du build) et refuse de démarrer si ce n'est pas le build de ce dossier.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { FullConfig, PlaywrightTestConfig } from '@playwright/test';
import { preview, type PreviewServer } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';

const WEB = resolve(import.meta.dirname, '..');

const JEUX = [
  { fichier: 'playwright.config.ts', dossier: 'dist-essais', variable: 'E2E_PORT_APPLI', portCi: 4173 },
  { fichier: 'playwright.demo.config.ts', dossier: 'dist-demo', variable: 'E2E_PORT_DEMO', portCi: 4175 },
] as const;

const aFermer: (() => Promise<unknown>)[] = [];
const dossiers: string[] = [];

afterEach(async () => {
  for (const fermer of aFermer.splice(0)) await fermer();
  for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

async function configDe(fichier: string, env: Record<string, string> = {}): Promise<PlaywrightTestConfig> {
  vi.resetModules();
  vi.stubEnv('CI', env.CI);
  vi.stubEnv('E2E_DEMO', undefined);
  for (const { variable } of JEUX) vi.stubEnv(variable, env[variable]);
  const module = (await import(/* @vite-ignore */ join(WEB, fichier))) as { default: PlaywrightTestConfig };
  return module.default;
}

const portDe = (config: PlaywrightTestConfig): number => Number(new URL(config.use?.baseURL ?? '').port);

/** Lance la vérification d'avant le premier test, comme Playwright, contre `adresse`. */
async function verifier(config: PlaywrightTestConfig, adresse: string): Promise<void> {
  const fichier = config.globalSetup;
  if (typeof fichier !== 'string') throw new Error('aucune vérification avant le premier test (globalSetup absent)');
  const module = (await import(/* @vite-ignore */ pathToFileURL(resolve(WEB, fichier)).href)) as { default: (c: FullConfig) => Promise<void> };
  await module.default({ metadata: config.metadata ?? {}, projects: [{ use: { baseURL: adresse } }] } as unknown as FullConfig);
}

const adresseDe = (serveur: Server): string => `http://localhost:${String((serveur.address() as AddressInfo).port)}`;

/** `vite preview` avec la vraie configuration de l'appli, sur le dossier de build donné. */
async function servirLAppli(dossierBuild: string): Promise<string> {
  const serveur: PreviewServer = await preview({
    root: WEB,
    configFile: join(WEB, 'vite.config.ts'),
    logLevel: 'silent',
    build: { outDir: dossierBuild },
    preview: { port: 0 },
  });
  aFermer.push(() => serveur.close());
  return adresseDe(serveur.httpServer as Server);
}

function buildFactice(): string {
  const dossier = realpathSync(mkdtempSync(join(tmpdir(), 'serveur-e2e-')));
  dossiers.push(dossier);
  mkdirSync(join(dossier, 'dist-essais'));
  writeFileSync(join(dossier, 'dist-essais', 'index.html'), '<!doctype html><title>autre</title>');
  return join(dossier, 'dist-essais');
}

describe.each(JEUX)('T184 : $fichier', ({ fichier, dossier, variable, portCi }) => {
  it('en CI, rien ne change : le port habituel', async () => {
    const config = await configDe(fichier, { CI: '1' });
    expect(portDe(config)).toBe(portCi);
  });

  it('en local, un port propre au dossier, le même d’un lancement à l’autre, et le serveur attendu là', async () => {
    const a = await configDe(fichier);
    const b = await configDe(fichier);
    expect(portDe(a)).not.toBe(portCi);
    expect(portDe(a)).toBe(portDe(b));
    expect(portDe(a)).toBeGreaterThanOrEqual(20_000);
    expect(portDe(a)).toBeLessThan(32_768);
    const webServer = Array.isArray(a.webServer) ? a.webServer[0] : a.webServer;
    expect(webServer?.url).toBe(a.use?.baseURL);
    expect(webServer?.command).toContain(`--port ${String(portDe(a))} --strictPort`);
  });

  it(`${variable} reste prioritaire`, async () => {
    expect(portDe(await configDe(fichier, { [variable]: '4321' }))).toBe(4321);
  });

  it(`le serveur de ce dossier (${dossier}) est accepté`, async () => {
    const config = await configDe(fichier);
    await expect(verifier(config, await servirLAppli(join(WEB, dossier)))).resolves.toBeUndefined();
  });

  it('le serveur d’un autre dossier est refusé, avec les deux dossiers, le port et quoi faire', async () => {
    const config = await configDe(fichier);
    const autre = buildFactice();
    const adresse = await servirLAppli(autre);
    const port = new URL(adresse).port;
    const erreur = await verifier(config, adresse).then(
      () => '',
      (e: unknown) => (e instanceof Error ? e.message : String(e)),
    );
    expect(erreur).toContain(autre);
    expect(erreur).toContain(join(WEB, dossier));
    expect(erreur).toContain(`port ${port}`);
    expect(erreur).toContain(variable);
    // Le serveur trouvé n'est pas le nôtre : il n'est pas arrêté.
    expect((await fetch(adresse)).status).toBe(200);
  });

  it('un serveur qui ne dit pas quel dossier il sert (ancien, ou autre programme) est refusé', async () => {
    const config = await configDe(fichier);
    const serveur = createServer((_q, r) => r.end('<!doctype html>'));
    await new Promise<void>((ok) => serveur.listen(0, ok));
    aFermer.push(() => new Promise((ok) => serveur.close(ok)));
    await expect(verifier(config, adresseDe(serveur))).rejects.toThrow(/ne dit pas quel dossier/);
  });
});

describe('T184 : un port par dossier', () => {
  it('deux dossiers, deux ports ; les deux jeux d’un même dossier ne se croisent pas', async () => {
    const { portDuJeu } = await import('./serveur-e2e.ts');
    const a = portDuJeu('appli', '/home/user/wt-T183/apps/web', {});
    expect(portDuJeu('appli', '/home/user/wt-T184/apps/web', {})).not.toBe(a);
    expect(portDuJeu('demo', '/home/user/wt-T183/apps/web', {})).not.toBe(a);
  });
});
