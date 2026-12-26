import { expect, test } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { decrireSerie, jugerSerie, ralentirCpu, repeterMesures, REPETITIONS_MESURE } from './outils.ts';
import { suivreTemoin } from './temoin.ts';

suivreTemoin();

/**
 * T174, point 6 — la liste des cultures finies d'une zone s'ouvre en 300 ms au plus sur la grande ferme (jeu de T07,
 * des centaines de cultures finies), hors ligne, CPU ×4 : du tap sur la ligne en tête de Planches à l'image qui montre la
 * première culture. Mesuré dans la page. Chaque répétition repart d'un rechargement : la liste se lit à froid.
 */
const BUDGET_MS = 300;

test.use({ actionTimeout: 20_000, viewport: { width: 390, height: 844 }, hasTouch: true });

test('grande ferme : la liste d’une zone en 300 ms', async ({ page, context }) => {
  test.setTimeout(480_000);
  await page.clock.setSystemTime(new Date('2026-12-25T08:00:00Z'));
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

  const { zone } = await repeterMesures(REPETITIONS_MESURE, async () => {
    await page.reload();
    await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
    await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
    const ligne = page.getByTestId('cultures-finies');
    await expect(ligne).toBeEnabled({ timeout: 30_000 });
    // La ligne d'une zone, pas de toute la ferme : c'est elle qu'on ouvre.
    await expect(ligne).toContainText('sur la ferme');
    return {
      zone: await page.evaluate(
        () =>
          new Promise<number>((finir) => {
            const debut = performance.now();
            const guet = new MutationObserver(() => {
              if (document.querySelector('[data-testid="culture-finie"]') === null) return;
              guet.disconnect();
              requestAnimationFrame(() => setTimeout(() => {
                finir(performance.now() - debut);
              }, 0));
            });
            guet.observe(document.body, { childList: true, subtree: true });
            document.querySelector<HTMLElement>('[data-testid="cultures-finies"]')?.click();
          }),
      ),
    };
  });
  console.log(decrireSerie('cultures finies, liste d’une zone', zone, BUDGET_MS));
  expect(jugerSerie(zone, BUDGET_MS).raisons).toEqual([]);
});
