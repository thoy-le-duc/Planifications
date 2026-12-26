import { expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { suivreTemoin } from './temoin.ts';

suivreTemoin();

/**
 * T168 — au téléphone, hors ligne, sur le build de production : le rendement se règle dans
 * l'itinéraire, la récolte attendue change pendant la saisie de la série, la fiche et la liste de la
 * saison comparent, et la fin de culture propose de garder le rendement obtenu.
 * Ferme fictive du plan (`?jeu=serie`). Captures facultatives : T168_CAPTURES=<dossier>.
 */
const CAPTURES = process.env.T168_CAPTURES;
const capture = async (page: Page, nom: string) => {
  if (CAPTURES !== undefined) await page.screenshot({ path: `${CAPTURES}/T168-${nom}.png`, scale: 'css' });
};
test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, actionTimeout: 15_000 });

const onglet = (page: Page, nom: string) => page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: nom }).click();

test('récolte attendue et récolté sur prévu, hors ligne', async ({ page, context }) => {
  test.setTimeout(180_000);
  await page.clock.setFixedTime(new Date('2026-09-30T08:00:00Z'));
  await page.goto('/diagnostic/amorcer.html?jeu=serie');
  const poignee = await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage, undefined, { timeout: 60_000 });
  const { utilisateurId } = (await poignee.jsonValue()) as { readonly utilisateurId: string };
  await page.evaluate(
    ([cle, valeur]) => {
      localStorage.setItem(cle, valeur);
    },
    [CLE_SESSION, JSON.stringify({ utilisateurId, email: 'e2e@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) })] as const,
  );
  await page.goto('/');
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  await context.setOffline(true);
  await page.reload();

  // Le rendement, dans l'itinéraire.
  await onglet(page, 'Ferme');
  await page.getByRole('button', { name: 'Mes itinéraires' }).click();
  await page.getByRole('button', { name: 'Modifier Batavia de printemps' }).click();
  const itineraire = page.getByTestId('formulaire-itineraire');
  await itineraire.getByLabel('Rendement attendu').fill('10');
  await itineraire.getByLabel('Unité de récolte').selectOption('piece');
  await itineraire.getByTestId('aide-rendement').scrollIntoViewIfNeeded();
  await capture(page, '1-itineraire');
  await itineraire.getByRole('button', { name: 'Enregistrer' }).click();
  await page.getByRole('button', { name: 'Appliquer aux séries' }).click();
  await expect(itineraire).toHaveCount(0);

  // La fiche de la série, puis la saisie : l'attendu suit la longueur.
  await page.reload();
  await onglet(page, 'Planches');
  await page.getByRole('combobox', { name: 'Saison' }).selectOption({ label: '2027' });
  const barre = page.getByTestId('barre').filter({ hasText: 'Batavia' }).first();
  await barre.click();
  await expect(page.getByTestId('recolte-serie')).toContainText('rien de noté sur environ 300 pièces');
  await capture(page, '2-fiche');
  await page.getByRole('button', { name: 'Modifier la série' }).click();
  const serie = page.getByRole('dialog', { name: 'Modifier la série' });
  const ligne = serie.getByTestId('recolte-attendue');
  await expect(ligne).toContainText('environ 300 pièces');
  await serie.getByLabel('Longueur T2-P02').fill('20');
  await expect(ligne).toContainText('environ 200 pièces');
  await ligne.scrollIntoViewIfNeeded();
  await capture(page, '3-saisie');
  await serie.getByRole('button', { name: 'Fermer' }).click();
  await page.getByRole('button', { name: 'Abandonner' }).click();

  // Une récolte notée en fin de mai, puis la culture finie : la liste, et la proposition.
  await page.clock.setFixedTime(new Date('2027-05-25T08:00:00Z'));
  await page.reload();
  await onglet(page, 'Aujourd');
  await page.getByTestId('aujourdhui').getByRole('button', { name: /^Noter une récolte/ }).click();
  const recolte = page.getByRole('dialog', { name: /^Récolte/ });
  await recolte.getByTestId('choix-recolte').filter({ hasText: 'Batavia' }).first().click();
  for (const chiffre of ['3', '9', '0']) await recolte.getByRole('button', { name: chiffre, exact: true }).click();
  await recolte.getByRole('button', { name: /^Valider 390/ }).click();
  await expect(recolte).toHaveCount(0);

  await page.clock.setFixedTime(new Date('2027-07-01T08:00:00Z'));
  await page.reload();
  await onglet(page, 'Ferme');
  await page.getByRole('button', { name: 'Récolté sur prévu' }).click();
  await expect(page.getByTestId('recolte-culture').filter({ hasText: 'Batavia' })).toContainText('390 pièces sur environ 300 pièces');
  await capture(page, '4-saison');
  await page.getByRole('button', { name: 'Fermer' }).click();
  await onglet(page, 'Planches');
  await page.getByRole('combobox', { name: 'Saison' }).selectOption({ label: '2027' });
  await barre.click();
  await expect(page.getByTestId('recolte-serie')).toContainText('Garder 13 pièces/m pour l’an prochain ?');
  await capture(page, '5-proposition');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
