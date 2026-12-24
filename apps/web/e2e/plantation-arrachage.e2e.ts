import { expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { A } from '../src/ecrans/dicter/test/ferme-asperges.ts';
import { fermeSerie, SAISON } from '../src/ecrans/serie/test/ferme-serie.ts';

/**
 * T154 — au téléphone, SANS RÉSEAU : noter des asperges, corriger l'année, arracher un rang, annuler,
 * et retrouver le tout après réouverture. Build des essais, ferme `?jeu=asperges`. La synchro ensuite :
 * e2e-synchro/arrachage.e2e.ts. Contrat d'écran : src/ecrans/plantation/corriger-arracher.test.tsx.
 */
test.use({ actionTimeout: 15_000, viewport: { width: 390, height: 844 }, hasTouch: true });

const JETON = ['{"alg":"RS256"}', '{"exp":4102444800}', 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.');
const onglet = (page: Page, libelle: string) => page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: libelle });
const barre = (page: Page, i: number) => page.locator(`[data-testid="ligne-plan"][data-id="${A.rangs[i] ?? ''}"]`).getByTestId('barre');
const detail = (page: Page) => page.getByRole('dialog', { name: 'Détail de la plantation' });

async function planches(page: Page): Promise<void> {
  await onglet(page, 'Planches').click();
  await expect(page.getByTestId('plan-defilement')).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('Saison').selectOption(SAISON.s2027);
}

test('hors ligne : corriger l’année, arracher un rang, annuler, rouvrir', async ({ page, context }) => {
  test.setTimeout(150_000);
  await page.clock.setFixedTime(new Date('2027-04-05T08:00:00Z'));
  await page.goto('/diagnostic/amorcer.html?jeu=asperges');
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 60_000 });
  const session = { utilisateurId: fermeSerie().utilisateurId, email: 'e2e@ferme.fr', jetonAcces: JETON, jetonRenouvellement: 'r'.repeat(43) };
  await page.evaluate(([cle, valeur]) => {
    localStorage.setItem(cle ?? '', valeur ?? '');
  }, [CLE_SESSION, JSON.stringify(session)]);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  await context.setOffline(true);

  await planches(page);
  await page.getByRole('button', { name: 'Culture pérenne' }).filter({ visible: true }).first().click();
  await page.getByLabel('Culture', { exact: true }).selectOption(A.asperge);
  await page.getByLabel('Année de plantation').fill('2019');
  await page.getByLabel('Zone', { exact: true }).selectOption(A.zone);
  await page.getByRole('button', { name: 'Toute la zone' }).click();
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByTestId('plantation-notee')).toBeVisible();
  await page.getByRole('button', { name: 'Fermer', exact: true }).first().click();

  await barre(page, 0).click();
  await detail(page).getByRole('button', { name: 'Corriger' }).click();
  const correction = page.getByTestId('corriger-plantation');
  await correction.getByLabel('Année de plantation').fill('2020');
  await correction.getByRole('button', { name: 'Enregistrer la correction' }).click();
  await expect(page.getByTestId('saisie-annulable')).toBeVisible();

  await barre(page, 0).click();
  await expect(detail(page)).toContainText('plantée en 2020');
  await detail(page).getByRole('button', { name: 'Arracher' }).click();
  const arrachage = page.getByTestId('arracher-plantation');
  await arrachage.getByRole('button', { name: 'Certaines planches' }).click();
  await arrachage.getByLabel('Asperges A-01', { exact: true }).check();
  await arrachage.getByRole('button', { name: 'Valider l’arrachage' }).click();
  await expect(page.getByTestId('saisie-annulable')).toBeVisible();
  await barre(page, 0).click();
  await expect(detail(page)).toContainText('arrachée le');
  await page.keyboard.press('Escape');
  await barre(page, 1).click();
  await expect(detail(page)).not.toContainText('arrachée le');
  await page.keyboard.press('Escape');

  await page.getByTestId('saisie-annulable').getByRole('button', { name: 'Annuler' }).click();
  await barre(page, 0).click();
  await expect(detail(page)).not.toContainText('arrachée le');
  await page.keyboard.press('Escape');

  await page.reload();
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  await planches(page);
  await barre(page, 0).click();
  await expect(detail(page)).toContainText('plantée en 2020');
  await expect(detail(page)).not.toContainText('arrachée le');
});
