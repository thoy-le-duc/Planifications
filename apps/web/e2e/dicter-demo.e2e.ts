import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * T105 — l'onglet Dicter dans la démo, au téléphone et HORS LIGNE : l'exemple fictif annoncé, la
 * proposition, « Valider », « Voir dans la 3D », puis « Dicter ici » depuis la fiche de la planche.
 * Aucune requête ne part. `CAPTURES=1` écrit les images de docs/suivi/.
 */
const DELAI_MS = 60_000;
const executablePath = process.env.CHROMIUM_PATH;
const DOSSIER_CAPTURES = new URL('../../../docs/suivi/', import.meta.url).pathname;

test.skip(process.env.E2E_DEMO !== '1', 'ne tourne que sur la démo (pnpm e2e:demo)');

test.use({
  viewport: { width: 393, height: 852 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  launchOptions: {
    ...(executablePath ? { executablePath } : {}),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

async function capture(page: Page, nom: string): Promise<void> {
  if (process.env.CAPTURES !== '1') return;
  mkdirSync(DOSSIER_CAPTURES, { recursive: true });
  await page.screenshot({ path: `${DOSSIER_CAPTURES}${nom}.png` });
}
const onglet = (page: Page, nom: string) => page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: nom });

test('T105 : exemple fictif, valider, voir dans la 3D, dicter ici (hors ligne)', async ({ page, context }) => {
  test.setTimeout(240_000);
  // En plein jour : la 3D suit le vrai soleil.
  const midi = new Date();
  midi.setHours(12, 30, 0, 0);
  await page.clock.setFixedTime(midi);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: DELAI_MS });
  await context.setOffline(true);
  const appels: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api') || r.url().includes('deepseek')) appels.push(r.url());
  });

  await onglet(page, 'Dicter').click();
  await expect(page.getByTestId('exemple-dictee')).toContainText('Exemple fictif', { timeout: DELAI_MS });
  await capture(page, 'T105-exemple');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByTestId('ligne-dictee')).toHaveCount(2);
  await expect(page.getByTestId('ligne-dictee').first()).toContainText('planté aujourd’hui');
  await expect(page.getByTestId('ligne-dictee').last()).toContainText('à semer en place le');
  for (const nom of ['Valider', 'Abandonner', 'Retirer', 'Corriger']) {
    const boite = await page.getByRole('button', { name: nom }).first().boundingBox();
    expect(Math.min(boite?.width ?? 0, boite?.height ?? 0), nom).toBeGreaterThanOrEqual(48);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);
  await capture(page, 'T105-proposition');
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(page.getByTestId('bandeau-dictee')).toContainText('C’est noté');
  await expect(page.getByTestId('bandeau-dictee').getByRole('button', { name: 'Annuler' })).toBeVisible();
  await capture(page, 'T105-valide');

  await page.getByRole('button', { name: 'Voir dans la 3D' }).click();
  await expect(page.getByTestId('vue-3d')).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
  const fiche = page.getByTestId('fiche-planche');
  await expect(fiche).toBeVisible({ timeout: DELAI_MS });
  await expect(page.getByTestId('fiche-culture')).toBeVisible();
  const planche = await fiche.getAttribute('data-planche');
  await expect(page.getByTestId('toile-3d')).toHaveAttribute('data-planche-choisie', planche ?? '');
  await expect(page.getByTestId('toile-3d')).toHaveAttribute('data-vol', 'non', { timeout: DELAI_MS });
  await page.waitForTimeout(500);
  await capture(page, 'T105-3d');

  // « Dicter ici » : la même planche, maintenant occupée ; le conflit est dit, la semaine libre proposée.
  const code = await fiche.locator('h2 strong').textContent();
  await page.getByTestId('fiche-dicter').click();
  await expect(page.getByTestId('dictee-ici')).toContainText(code ?? '?', { timeout: DELAI_MS });
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByTestId('ligne-dictee')).toHaveCount(1);
  await expect(page.getByTestId('ligne-dictee')).toContainText(code ?? '?');
  await capture(page, 'T105-dicter-ici');
  expect(appels).toEqual([]);
});
