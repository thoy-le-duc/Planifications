import { expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { ralentirCpu } from './outils.ts';
import { suivreTemoin } from './temoin.ts';

suivreTemoin();

/**
 * T157 — une ferme qui n'a jamais noté d'arrachage (jeu de T07, des centaines de cultures finies), hors ligne, CPU ×4 :
 * une seule ligne en tête de Planches, la liste tout cochée, un enregistrement, puis tout annulé ; deux fois.
 * Le jour est figé : le jeu est tiré avec une graine fixe, les nombres le sont donc aussi.
 * Qu'aucun arrachage ne reste en base après chaque annulation se vérifie sur le même jeu dans
 * src/ecrans/plan/finies-t07.test.ts.
 */
const JOUR = new Date('2026-12-25T08:00:00Z');
/** À l'ouverture : 977 plantées d'après le journal, cochées, dont 8 par un traitement ou une irrigation seulement (T174), et une que rien ne dit plantée, à part. */
const PLANTEES = 977;
const JAMAIS = 1;
/**
 * Après la première annulation : le jeu n'avait pas rangé toutes ses dates réelles ; noter puis annuler range celles des
 * séries touchées d'après leurs saisies (T157 ; le rattrapage d'ensemble : T157b). Les autres n'étaient « finies » que
 * d'après le prévu : plantées en retard, ou suivies d'une plantation notée. Le deuxième tour
 * range les voisines apparues au premier, et une culture passe pour suivie (finies-t07.test.ts, stable au troisième).
 */
const PLANTEES_ENSUITE = 704;
const PLANTEES_ENFIN = 703;

test.use({ actionTimeout: 20_000, viewport: { width: 390, height: 844 }, hasTouch: true });

const ligne = (page: Page) => page.getByTestId('cultures-finies');
const nombre = async (page: Page): Promise<number> => Number(/(\d+) sur la ferme/.exec((await ligne(page).textContent()) ?? '')?.[1] ?? Number.NaN);

test('noter d’un coup les cultures finies de toute la ferme, puis tout annuler', async ({ page, context }) => {
  test.setTimeout(480_000);
  await page.clock.setFixedTime(JOUR);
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
  expect(total).toBe(PLANTEES + JAMAIS);

  await ligne(page).click();
  const liste = page.getByRole('dialog', { name: 'Cultures finies, arrachage pas noté' });
  const appui = Date.now();
  await expect(liste.getByTestId('culture-finie').first()).toBeVisible();
  console.log(`cultures finies : zone affichée en ${String(Date.now() - appui)} ms`);
  const toute = liste.getByRole('button', { name: /^Toute la ferme/ });
  await expect(toute).toBeEnabled({ timeout: 30_000 });
  console.log(`cultures finies : journal de ${String(total)} cultures lu et trié en ${String(Date.now() - appui)} ms`);
  const ouverture = await page.evaluate(async () => {
    const debut = performance.now();
    [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Toute la ferme'))?.click();
    await new Promise((f) => requestAnimationFrame(() => setTimeout(f, 0)));
    return performance.now() - debut;
  });
  await expect(liste.getByTestId('culture-finie')).toHaveCount(PLANTEES);
  await expect(liste.getByTestId('jamais-plantee')).toHaveCount(JAMAIS);
  console.log(`cultures finies : liste de ${String(total)} en ${ouverture.toFixed(0)} ms (budget 300 ms)`);
  expect(ouverture).toBeLessThan(300);
  await expect(liste.getByRole('button', { name: 'Fermer' })).toBeInViewport();

  const noterPuisAnnuler = async (n: number, ensuite: number) => {
    const debut = Date.now();
    await liste.getByRole('button', { name: `Noter ${String(n)} arrachages` }).click();
    await expect(page.getByTestId('saisie-annulable')).toContainText(`${String(n)} arrachages notés`, { timeout: 90_000 });
    console.log(`cultures finies : ${String(n)} arrachages notés en ${String(Date.now() - debut)} ms`);
    // Restent celles que rien ne dit plantées : sans réponse, elles ne changent pas.
    await expect.poll(async () => /(\d+) cultures? finies?/.exec((await ligne(page).textContent()) ?? '')?.[1], { timeout: 30_000 }).toBe(String(JAMAIS));
    await page.getByTestId('saisie-annulable').getByRole('button', { name: 'Annuler' }).click();
    await expect.poll(() => nombre(page), { timeout: 90_000 }).toBe(ensuite + JAMAIS);
  };
  await noterPuisAnnuler(PLANTEES, PLANTEES_ENSUITE);
  await ligne(page).click();
  await toute.click();
  await noterPuisAnnuler(PLANTEES_ENSUITE, PLANTEES_ENFIN);
});
