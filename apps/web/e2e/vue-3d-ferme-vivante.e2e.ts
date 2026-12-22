import { devices, expect, test } from '@playwright/test';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import { TESTID_VANNES_3D } from '../src/ecrans/plan3d/test/contrat-vannes.ts';
import { TESTID_ABRIS_3D } from '../src/ecrans/plan3d/test/contrat-abris.ts';
import { cocherCalques } from './calques-3d.ts';
import { attendreFigee } from './animation-3d.ts';

/**
 * T103 — la ferme vit, sur la démo (`pnpm e2e:demo`, E2E_DEMO=1) : le chauffage de la serre des fraises est en marche et son voile
 * est tiré (lueur et voile dessinés, `data-lueurs` et `data-voiles` de la toile), la vanne des fraises arrose (repère allumé).
 * Sobriété : la scène immobile, avec ces états, ne redessine aucune image pendant 2 s (`data-rendus` de la toile ne bouge pas).
 */

const DELAI_MS = 60_000;
const executablePath = process.env.CHROMIUM_PATH;

test.skip(process.env.E2E_DEMO !== '1', 'ne tourne que sur la démo (pnpm e2e:demo)');

test.use({
  ...devices['Desktop Chrome'],
  viewport: { width: 1280, height: 800 },
  launchOptions: {
    ...(executablePath ? { executablePath } : {}),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

test('T103 : la démo montre le chauffage, le voile et la vanne qui arrose, et la scène immobile ne redessine rien pendant 2 s', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('barre').first()).toBeVisible({ timeout: DELAI_MS });
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
  const toile = page.getByTestId('toile-3d');
  // T117 : la 3D s'ouvre épurée ; les états de la ferme se montrent avec les calques « Noms », « Vannes » et « Arrosage et chauffage ».
  await cocherCalques(page, 'Noms', 'Vannes', 'Arrosage et chauffage');

  // Les états saisis se voient dans la scène.
  await expect.poll(async () => Number(await toile.getAttribute('data-lueurs')), { timeout: DELAI_MS, message: 'lueur du chauffage dessinée' }).toBeGreaterThanOrEqual(1);
  expect(Number(await toile.getAttribute('data-voiles')), 'voile tiré dessiné').toBeGreaterThanOrEqual(1);
  await expect(page.getByTestId(TESTID_ABRIS_3D.repere).and(page.locator('[data-chauffage="oui"]')).first()).toBeAttached();
  await expect(page.getByTestId(TESTID_VANNES_3D.repere).and(page.locator('[data-en-cours="oui"]')).first()).toBeAttached({ timeout: DELAI_MS });

  // Sobriété : plus aucune image quand rien ne change et que la caméra est immobile. T118 : les véhicules s'animent jusqu'à 10 s après
  // le dernier geste ; la scène immobile commence quand l'animation est figée.
  await attendreFigee(page);
  await page.waitForTimeout(4000);
  const avant = await toile.getAttribute('data-rendus');
  await page.waitForTimeout(2000);
  expect(await toile.getAttribute('data-rendus')).toBe(avant);
});
