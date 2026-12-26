import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { portDuJeu } from './scripts/serveur-e2e.ts';

/**
 * T25 — e2e de la démo en ligne (e2e/demo.e2e.ts), sur `dist-demo/` (`pnpm build:demo`) servi par
 * `vite preview`, à part de `pnpm e2e` (qui sert `dist-essais/` et ignore demo.e2e.ts).
 * Port : E2E_PORT_DEMO ; sinon 4175 en CI, et en local un port propre à ce dossier (T184).
 */
const executablePath = process.env.CHROMIUM_PATH;
const port = String(portDuJeu('demo', import.meta.dirname, process.env));
// T27b : vue-3d-filtres.e2e.ts a un test pour la démo (il ne tourne que si E2E_DEMO=1) ; ses autres tests visent la grande ferme de T07.
process.env.E2E_DEMO = '1';

export default defineConfig({
  testDir: 'e2e',
  testMatch: ['**/demo.e2e.ts', '**/vue-3d-filtres.e2e.ts', '**/vue-3d-jumeau.e2e.ts', '**/vue-3d-editeur.e2e.ts', '**/vue-3d-travaux.e2e.ts', '**/vue-3d-recolte.e2e.ts', '**/demo-placement.e2e.ts', '**/vue-3d-filtres-telephone.e2e.ts', '**/vue-3d-fraises-pres.e2e.ts', '**/vue-3d-filtres-telephone-cibles.e2e.ts', '**/vue-3d-liste-lecteur.e2e.ts', '**/vue-3d-plein-ecran.e2e.ts', '**/vue-3d-ferme-vivante.e2e.ts', '**/vue-3d-epuree.e2e.ts', '**/vue-3d-circulation.e2e.ts', '**/vue-3d-arbres.e2e.ts', '**/vue-3d-planche.e2e.ts', '**/vue-3d-lumiere.e2e.ts', '**/vue-3d-allee.e2e.ts', '**/vue-3d-tap.e2e.ts', '**/dicter-demo.e2e.ts', '**/vue-3d-a-prevoir.e2e.ts', '**/hors-sol-declarer.e2e.ts', '**/vue-3d-remplir.e2e.ts', '**/vue-3d-finitions.e2e.ts', '**/planches-design.e2e.ts'],
  // T28f : vue-3d-editeur.e2e.ts a un test pour la démo ; ses autres tests s'ignorent d'eux-mêmes (E2E_DEMO).
  // T164 : planches-design.e2e.ts (« Planches » refait : capacité de l’écran, barres touchables).
  // T28c : vue-3d-jumeau.e2e.ts a un test pour la démo ; ses autres tests visent la grande ferme de T07.
  // T32e : vue-3d-recolte.e2e.ts (la récolte se voit dans la 3D de la démo : balises, fruits, « N planches à récolter »).
  // T28i : demo-placement.e2e.ts (essayer le placement d'une serre dans la démo, en ligne simulé et hors ligne).
  // T37b : vue-3d-filtres-telephone.e2e.ts (bouton « Filtres » au téléphone) et vue-3d-fraises-pres.e2e.ts (gouttière de fraises de près, donnée d'origine) ; vue-3d-filtres-telephone-cibles.e2e.ts (relecture : un seul ascenseur, cibles de 48 px).
  // T119 : vue-3d-planche.e2e.ts (toucher une planche et planter, au téléphone).
  // T122c : vue-3d-allee.e2e.ts (descendre dans l’allée, avancer, remonter, au téléphone).
  // T120 : vue-3d-a-prevoir.e2e.ts (aller en avril dans la 3D et voir les semis à prévoir).
  // T105 : dicter-demo.e2e.ts (exemple fictif, valider, voir dans la 3D, dicter ici).
  // T37c : vue-3d-liste-lecteur.e2e.ts (panneau replié : la liste des planches reste dans l’arbre d’accessibilité).
  grepInvert: /grande ferme de T07|ferme sans placement/,
  workers: 1,
  globalSetup: './scripts/serveur-e2e.ts',
  metadata: { dossierServi: resolve(import.meta.dirname, 'dist-demo'), variablePort: 'E2E_PORT_DEMO' },
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    ...devices['Pixel 7'],
    baseURL: `http://localhost:${port}`,
    launchOptions: executablePath ? { executablePath } : {},
  },
  webServer: {
    command: `pnpm preview --outDir dist-demo --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
  },
});
