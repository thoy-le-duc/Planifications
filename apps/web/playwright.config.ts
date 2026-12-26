import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { portDuJeu } from './scripts/serveur-e2e.ts';

// Chromium déjà installé sur la machine (facultatif) ; sinon celui de Playwright.
const executablePath = process.env.CHROMIUM_PATH;
// Port de la préversion : E2E_PORT_APPLI (T20) ; sinon 4173 en CI, et en local un port propre à
// ce dossier (T184).
const port = String(portDuJeu('appli', import.meta.dirname, process.env));

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  // T25 : la démo se teste sur dist-demo/ (playwright.demo.config.ts, `pnpm e2e:demo`).
  testIgnore: ['**/demo.e2e.ts', '**/demo-placement.e2e.ts', '**/vue-3d-plein-ecran.e2e.ts', '**/vue-3d-epuree.e2e.ts', '**/vue-3d-planche.e2e.ts', '**/vue-3d-lumiere.e2e.ts', '**/vue-3d-allee.e2e.ts', '**/vue-3d-tap.e2e.ts', '**/dicter-demo.e2e.ts', '**/vue-3d-a-prevoir.e2e.ts', '**/hors-sol-declarer.e2e.ts', '**/vue-3d-finitions.e2e.ts', '**/planches-design.e2e.ts'],
  // Un seul navigateur à la fois : les mesures de temps ne doivent pas se gêner.
  workers: 1,
  // T184 : refuse le serveur d'un autre dossier avant le premier test.
  globalSetup: './scripts/serveur-e2e.ts',
  metadata: { dossierServi: resolve(import.meta.dirname, 'dist-essais'), variablePort: 'E2E_PORT_APPLI' },
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    ...devices['Pixel 7'],
    baseURL: `http://localhost:${port}`,
    launchOptions: executablePath ? { executablePath } : {},
  },
  // T11c : le build des essais (dist-essais/ : l'appli de production et les pages de test),
  // construit par `pnpm build` puis `pnpm build:essais`.
  webServer: {
    command: `pnpm preview --outDir dist-essais --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
  },
});
