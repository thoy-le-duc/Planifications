import { expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';

/**
 * T174 — dans le détail d'une culture, ce qui se lit après l'ouverture (l'arrachage noté, sa date, « Annuler l'arrachage »)
 * ne déplace aucun bouton déjà affiché : un tap ne tombe jamais sur un autre bouton. Le morceau de cette lecture est retenu
 * le temps de mesurer, puis lâché : aucune course. Ferme fictive du plan (`?jeu=serie`), téléphone de 360 px.
 */
test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, serviceWorkers: 'block' });

const ouvrirPlanches = async (page: Page): Promise<void> => {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
};
const barre = (page: Page) => page.getByTestId('barre').filter({ hasText: 'Batavia' }).first();

test('l’arrachage lu après coup ne déplace aucun bouton', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-06-20T08:00:00Z'));
  await page.goto('/diagnostic/amorcer.html?jeu=serie');
  const poignee = await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage, undefined, { timeout: 60_000 });
  const { utilisateurId } = (await poignee.jsonValue()) as { readonly utilisateurId: string };
  await page.evaluate(
    ([cle, valeur]) => {
      localStorage.setItem(cle ?? '', valeur ?? '');
    },
    [CLE_SESSION, JSON.stringify({ utilisateurId, email: 'e2e@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) })],
  );
  await ouvrirPlanches(page);
  await barre(page).click();
  await page.getByRole('button', { name: 'Arraché ?' }).click();
  await page.getByRole('button', { name: 'Plantée, arrachée depuis' }).click();
  await page.getByRole('button', { name: 'Noter l’arrachage' }).click();
  await expect(page.getByTestId('saisie-annulable')).toBeVisible();

  let lacher = (): void => undefined;
  const retenue = new Promise<void>((servir) => {
    lacher = servir;
  });
  await page.route('**/ArrachageNote-*.js', async (route) => {
    await retenue;
    await route.continue();
  });
  await ouvrirPlanches(page);
  await barre(page).click();
  const feuille = page.locator('.plan-detail');
  const places = async () => ({ modifier: await feuille.getByRole('button', { name: 'Modifier la série' }).boundingBox(), fermer: await feuille.getByRole('button', { name: 'Fermer' }).boundingBox() });
  await expect(feuille.getByRole('button', { name: 'Modifier la série' })).toBeVisible();
  const avant = await places();
  await expect(feuille.getByRole('button', { name: 'Annuler l’arrachage' })).toHaveCount(0);
  lacher();
  await expect(feuille.getByRole('button', { name: 'Annuler l’arrachage' })).toBeEnabled();
  expect(await places()).toEqual(avant);
});
