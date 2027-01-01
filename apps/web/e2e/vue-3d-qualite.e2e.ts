import { devices, expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import { ATTRIBUTS_QUALITE, TESTID_QUALITE } from '../src/ecrans/plan3d/test/contrat-qualite.ts';
import { CLE_MESURE_FORCEE, CLE_REGLAGE_QUALITE } from '../src/ecrans/plan3d/qualite-3d.ts';
import { ralentirCpu, surveillerCsp } from './outils.ts';
import { figerJour } from './jour-essais.ts';

/**
 * T101 — les qualités « Champ » et « Belle » de la vue 3D, de bout en bout, sur la ferme de T07 placée (`?jeu=t07-place`).
 * Contrat : src/ecrans/plan3d/test/contrat-qualite.ts.
 *
 *   1. CPU ralenti ×4, premier lancement, mesure demandée : la qualité choisie est « Champ » ;
 *   2. le choix manuel « Belle » prime, se lit sur la vue et se retrouve à la réouverture ;
 *   3. aucune violation de la CSP (ombres, brume : rien de chargé du réseau).
 */

const DELAI_AMORCAGE_MS = 120_000;
const DELAI_MS = 60_000;
const executablePath = process.env.CHROMIUM_PATH;

test.use({
  ...devices['Desktop Chrome'],
  viewport: { width: 1280, height: 800 },
  launchOptions: {
    ...(executablePath ? { executablePath } : {}),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const vue = (page: Page) => page.getByTestId(TESTID_3D.vue);

async function ouvrir3d(page: Page, avant?: () => Promise<void>): Promise<void> {
  await figerJour(page);
  await page.goto('/diagnostic/amorcer.html?jeu=t07-place');
  const poignee = await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage, undefined, { timeout: DELAI_AMORCAGE_MS });
  const a = (await poignee.jsonValue()) as { erreur?: string; utilisateurId?: string };
  expect(a.erreur, 'la page d’amorçage a signalé une erreur').toBeUndefined();
  if (a.utilisateurId === undefined) throw new Error('amorçage sans utilisateur');
  await page.goto('/');
  await page.evaluate(
    ([cle, valeur]) => {
      localStorage.setItem(cle, valeur);
    },
    [CLE_SESSION, JSON.stringify({ utilisateurId: a.utilisateurId, email: 'theophane@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) })] as const,
  );
  if (avant !== undefined) await avant();
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('barre').first()).toBeVisible();
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(vue(page)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
}

test('T101 : CPU ralenti ×4, la mesure des 60 premières images choisit « Champ »', async ({ page }) => {
  test.setTimeout(300_000);
  const violations = await surveillerCsp(page);
  await ouvrir3d(page, async () => {
    await page.evaluate((cle) => {
      localStorage.setItem(cle, '1');
    }, CLE_MESURE_FORCEE);
  });
  await ralentirCpu(page);
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_QUALITE.mesure, 'faite', { timeout: DELAI_MS });
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_QUALITE.qualite, 'champ');
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_QUALITE.reglage, 'auto');
  expect(await violations(), 'violations de la CSP').toEqual([]);
});

test('T101 : le choix manuel « Belle » prime et reste mémorisé sur l’appareil', async ({ page }) => {
  test.setTimeout(300_000);
  const violations = await surveillerCsp(page);
  await ouvrir3d(page);
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_QUALITE.qualite, 'champ');
  await page.getByTestId(TESTID_QUALITE.liste).selectOption('belle');
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_QUALITE.qualite, 'belle', { timeout: DELAI_MS });
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_QUALITE.mesure, 'sans');
  expect(await page.evaluate((cle) => localStorage.getItem(cle), CLE_REGLAGE_QUALITE)).toBe('belle');
  // La scène reste dessinée après le changement de qualité.
  await expect(page.getByTestId(TESTID_3D.toile)).toHaveAttribute('data-volumes', /^[1-9]/);
  await page.getByTestId(TESTID_3D.retour2d).click();
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(vue(page)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_QUALITE.qualite, 'belle');
  await expect(page.getByTestId(TESTID_QUALITE.liste)).toHaveValue('belle');
  expect(await violations(), 'violations de la CSP').toEqual([]);
});
