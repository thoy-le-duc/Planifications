import { expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { ralentirCpu } from './outils.ts';
import { suivreTemoin } from './temoin.ts';

suivreTemoin();

/**
 * T157 — une ferme qui n'a jamais noté d'arrachage (jeu de T07, des centaines de cultures finies), hors ligne, CPU ×4 :
 * une seule ligne en tête de Planches, la liste tout cochée, un enregistrement, puis tout annulé.
 */
test.use({ actionTimeout: 20_000, viewport: { width: 390, height: 844 }, hasTouch: true });

const ligne = (page: Page) => page.getByTestId('cultures-finies');
const nombre = async (page: Page): Promise<number> => Number(/(\d+) sur la ferme/.exec((await ligne(page).textContent()) ?? '')?.[1] ?? Number.NaN);

test('noter d’un coup les cultures finies de toute la ferme, puis tout annuler', async ({ page, context }) => {
  test.setTimeout(300_000);
  await page.goto('/diagnostic/amorcer.html');
  const poignee = await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage, undefined, { timeout: 120_000 });
  const { utilisateurId } = (await poignee.jsonValue()) as { readonly utilisateurId: string };
  await page.goto('/');
  await page.evaluate(
    ([cle, valeur]) => {
      localStorage.setItem(cle ?? '', valeur ?? '');
    },
    [CLE_SESSION, JSON.stringify({ utilisateurId, email: 'e2e@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) })],
  );
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  await context.setOffline(true);
  await ralentirCpu(page);
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(ligne(page)).toBeEnabled({ timeout: 30_000 });
  await expect(ligne(page)).toHaveCount(1);
  const total = await nombre(page);
  expect(total, 'des centaines de cultures finies').toBeGreaterThan(300);

  await ligne(page).click();
  const liste = page.getByRole('dialog', { name: 'Cultures finies, arrachage pas noté' });
  await expect(liste.getByTestId('culture-finie').first()).toBeVisible();
  const ouverture = await page.evaluate(async () => {
    const debut = performance.now();
    [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Toute la ferme'))?.click();
    await new Promise((f) => requestAnimationFrame(() => setTimeout(f, 0)));
    return performance.now() - debut;
  });
  await expect(liste.getByTestId('culture-finie')).toHaveCount(total);
  console.log(`cultures finies : liste de ${String(total)} en ${ouverture.toFixed(0)} ms (budget 300 ms)`);
  expect(ouverture).toBeLessThan(300);
  await expect(liste.getByRole('button', { name: 'Fermer' })).toBeInViewport();

  const debut = Date.now();
  await liste.getByRole('button', { name: `Noter ${String(total)} arrachages` }).click();
  await expect(page.getByTestId('saisie-annulable')).toContainText(`${String(total)} arrachages notés`, { timeout: 60_000 });
  console.log(`cultures finies : ${String(total)} arrachages notés en ${String(Date.now() - debut)} ms`);
  await expect(ligne(page)).toHaveCount(0, { timeout: 30_000 });
  await page.getByTestId('saisie-annulable').getByRole('button', { name: 'Annuler' }).click();
  await expect(ligne(page)).toBeEnabled({ timeout: 60_000 });
  await expect.poll(() => nombre(page), { timeout: 60_000 }).toBe(total);
});
