import { devices, expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import { CLE_QUALITE_AUTO } from '../src/ecrans/plan3d/qualite-3d.ts';
import { attendreFigee } from './animation-3d.ts';
import { figerJour } from './jour-essais.ts';

/**
 * T102 (relecture) — le balancement des plants en « Belle » ne maintient pas la vue éveillée : en Belle auto, des plants en détail,
 * à l'arrêt, la qualité reste Belle au bout de 4 s et plus aucune image n'est dessinée après le délai de 2 s. Contrat : ./balancement.ts.
 *
 * (reprise de T101 — les qualités « Champ » et « Belle » de la vue 3D, de bout en bout, sur la ferme de T07 placée (`?jeu=t07-place`).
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


test('T102 : Belle auto, plants en détail, à l’arrêt : reste Belle après 4 s et la vue ne redessine plus rien', async ({ page }) => {
  test.setTimeout(300_000);
  await ouvrir3d(page, async () => {
    await page.evaluate((cle) => { localStorage.setItem(cle, 'belle'); }, CLE_QUALITE_AUTO);
  });
  await expect(vue(page)).toHaveAttribute('data-qualite', 'belle');
  await expect(vue(page)).toHaveAttribute('data-qualite-reglage', 'auto');
  await page.getByTestId('curseur-semaine').fill('25');
  await page.getByTestId('aller-zone-3d').filter({ hasText: 'Tunnel' }).first().click();
  const toile = page.getByTestId('toile-3d');
  await page.waitForTimeout(3000); // le vol de la caméra
  await toile.focus();
  // Un geste à la fois, avec une pause entre deux : aucune suite continue de 3 s d'images lentes (le navigateur logiciel du test) ne peut
  // faire replier la qualité ; seul le balancement le ferait.
  for (const t of ['ArrowDown', 'ArrowDown', '+', '+', '+', '+', '+', '+', '+', '+', '+', '+']) {
    await page.keyboard.press(t);
    await page.waitForTimeout(700);
  }
  // Des plants sont dessinés en détail.
  await expect.poll(async () => Number(await toile.getAttribute('data-plants')), { timeout: 20_000 }).toBeGreaterThan(0);
  // À l'arrêt : 4 s de plus, la qualité reste Belle, aucun message de repli.
  await page.waitForTimeout(4000);
  await expect(vue(page)).toHaveAttribute('data-qualite', 'belle');
  await expect(page.getByTestId('message-qualite-3d')).toHaveCount(0);
  // Le délai de balancement est passé : plus aucune image n'est redemandée. T118 : une fois les véhicules figés (10 s après le dernier geste).
  await attendreFigee(page);
  await page.waitForTimeout(2500);
  const avant = await toile.getAttribute('data-rendus');
  await page.waitForTimeout(1500);
  expect(await toile.getAttribute('data-rendus')).toBe(avant);
});
