import { expect, test } from '@playwright/test';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import { arreterImages, BORNES_DEMO, demarrerImages, instrumenter3d, verifierGardeFous } from './fluidite-3d.ts';

/**
 * T111 — la 3D de la démo montre des arbres, au téléphone (`pnpm e2e:demo`). La toile `toile-3d` porte `data-arbres` (instances
 * d'arbres dessinées) et `data-surfaces` (bassins et cours dessinés). Fluidité : garde-fous de BORNES_DEMO, dont les appels de
 * dessin ne montent que de 2 au plus avec les arbres et les surfaces.
 */
const DELAI_MS = 60_000;
test.skip(process.env.E2E_DEMO !== '1', 'ne tourne que sur la démo (pnpm e2e:demo)');
test.use({ launchOptions: { ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } });

test('T111 : arbres, bassin et cour visibles dans la 3D de la démo, sans régression de fluidité', async ({ page }) => {
  await instrumenter3d(page);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('barre').first()).toBeVisible({ timeout: DELAI_MS });
  await demarrerImages(page);
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
  const toile = page.getByTestId('toile-3d');
  await expect.poll(async () => Number(await toile.getAttribute('data-arbres')), { timeout: DELAI_MS }).toBeGreaterThanOrEqual(20);
  expect(Number(await toile.getAttribute('data-surfaces'))).toBeGreaterThanOrEqual(2);
  // Un glissé sur la toile pour mesurer des images dessinées.
  await demarrerImages(page);
  const boite = await toile.boundingBox();
  if (boite === null) throw new Error('toile sans boîte');
  await page.mouse.move(boite.x + boite.width / 3, boite.y + boite.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 30; i++) await page.mouse.move(boite.x + boite.width / 3 + i * 4, boite.y + boite.height / 2);
  await page.mouse.up();
  verifierGardeFous('démo 3D avec arbres, au téléphone', await arreterImages(page), BORNES_DEMO, 10);
});
