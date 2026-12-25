import { expect, test } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { EMPLACEMENT, fermeSerie, SAISON, VARIETE } from '../src/ecrans/serie/test/ferme-serie.ts';
import { ralentirCpu } from './outils.ts';

/**
 * T157 — au téléphone, SANS RÉSEAU, CPU ×4 : la batavia de T2-P02 (prévue jusqu'au 7 juin) est
 * arrachée le 18 mai en un tap depuis Planches ; la place est libre, on y replante sans conflit,
 * et le prévu reste lisible.
 *
 * Contrat d'écran : le détail d'une série en place (mise en place passée, pas arrachée) porte le
 * bouton « Arraché ? » : un tap note l'arrachage du jour sur CETTE planche, avec le bandeau
 * « Annuler » (`saisie-annulable`). Une fin prévue dépassée : barre `data-a-verifier="oui"` et
 * « peut-être encore occupée » dans le détail.
 */
test.use({ actionTimeout: 15_000, viewport: { width: 390, height: 844 }, hasTouch: true });

test('arracher en avance, voir la place libre, y planter ; fin dépassée signalée', async ({ page, context }) => {
  test.setTimeout(180_000);
  await page.clock.setFixedTime(new Date('2027-05-18T08:00:00Z'));
  await page.goto('/diagnostic/amorcer.html?jeu=serie');
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 90_000 });
  await page.goto('/');
  await page.evaluate(
    ([cle, valeur]) => {
      localStorage.setItem(cle ?? '', valeur ?? '');
    },
    [CLE_SESSION, JSON.stringify({ utilisateurId: fermeSerie().utilisateurId, email: 'e2e@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) })],
  );
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  await context.setOffline(true);
  await ralentirCpu(page);
  const planches = async () => {
    await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
    await expect(page.getByTestId('plan-defilement')).toBeVisible({ timeout: 30_000 });
    await page.getByLabel('Saison').selectOption(SAISON.s2027);
  };
  await planches();
  const ligne = page.locator(`[data-testid="ligne-plan"][data-sorte="emplacement"][data-id="${EMPLACEMENT.t2p02}"]`);
  const barre = ligne.getByTestId('barre').filter({ hasText: 'Batavia' });
  const detail = page.getByRole('dialog', { name: 'Détail de la série' });
  const largeur = async () => (await barre.first().boundingBox())?.width ?? 0;

  await expect(barre).toHaveCount(1);
  const prevue = await largeur();
  await barre.click();
  await detail.getByRole('button', { name: 'Arraché ?' }).click();
  await expect(page.getByTestId('saisie-annulable')).toContainText('Batavia');
  await expect.poll(largeur).toBeLessThan(prevue);
  await expect(barre).toHaveCount(1);
  await barre.click();
  await expect(detail, 'le prévu reste visible').toContainText('7 juin 2027');
  await expect(detail.getByRole('button', { name: 'Arraché ?' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Nouvelle série' }).click();
  const f = page.getByRole('dialog', { name: 'Nouvelle série' });
  await f.getByLabel('Culture').fill('bat');
  await f.locator(`[data-testid="choix-culture"][data-variete="${VARIETE.grenobloise}"]`).click();
  await f.getByTestId('selecteur-semaine').getByRole('button', { name: /^Choisir la semaine/ }).click();
  await page.getByRole('dialog', { name: /^Choisir la semaine/ }).locator('[data-testid="choix-semaine"][data-semaine="2027-W21"]').click();
  await f.getByRole('button', { name: /Toute la zone Tunnel 2/ }).click();
  await f.getByLabel('Nombre de plants').fill('600');
  // T2-P01 était vide ; T2-P02, libérée par l'arrachage, prend les 300 autres plants.
  for (const id of [EMPLACEMENT.t2p01, EMPLACEMENT.t2p02]) await expect(f.locator(`[data-testid="apercu-planche"][data-emplacement="${id}"]`)).toContainText('300 plants');
  await expect(f.getByTestId('conflit-serie')).toHaveCount(0);
  await f.getByRole('button', { name: 'Planifier la série' }).click();
  // Même famille deux fois de suite : l'alerte de rotation demande sa confirmation.
  const confirmation = page.getByRole('alertdialog');
  await expect.poll(async () => (await confirmation.isVisible()) || (await f.count()) === 0).toBe(true);
  if (await confirmation.isVisible()) await confirmation.getByRole('button').last().click();
  await expect(f).toHaveCount(0);
  await expect(barre).toHaveCount(2);
  await expect(ligne.getByTestId('conflit')).toHaveCount(0);
});

test('fin prévue dépassée : « peut-être encore occupée », puis « Arraché ? » et annulation', async ({ page }) => {
  test.setTimeout(150_000);
  await page.clock.setFixedTime(new Date('2027-06-15T08:00:00Z'));
  await page.goto('/diagnostic/amorcer.html?jeu=serie');
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 90_000 });
  await page.goto('/');
  await page.evaluate(
    ([cle, valeur]) => {
      localStorage.setItem(cle ?? '', valeur ?? '');
    },
    [CLE_SESSION, JSON.stringify({ utilisateurId: fermeSerie().utilisateurId, email: 'e2e@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) })],
  );
  await page.reload();
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('plan-defilement')).toBeVisible({ timeout: 30_000 });
  await page.getByLabel('Saison').selectOption(SAISON.s2027);
  const barre = page.locator(`[data-testid="ligne-plan"][data-id="${EMPLACEMENT.t2p02}"]`).getByTestId('barre').filter({ hasText: 'Batavia' });
  await expect(barre).toHaveAttribute('data-a-verifier', 'oui');
  await barre.click();
  const detail = page.getByRole('dialog', { name: 'Détail de la série' });
  await expect(detail).toContainText('peut-être encore occupée');
  await detail.getByRole('button', { name: 'Arraché ?' }).click();
  // Relecture critique, B1 : jamais notée plantée, l'appli demande d'abord ce qu'il en est.
  const choix = page.getByRole('dialog', { name: 'Plantation jamais notée' });
  await choix.getByRole('button', { name: 'Plantée, arrachée depuis' }).click();
  await choix.getByRole('button', { name: 'Noter l’arrachage' }).click();
  await expect(choix).toHaveCount(0);
  await expect(barre).not.toHaveAttribute('data-a-verifier', 'oui');
  await page.getByTestId('saisie-annulable').getByRole('button', { name: 'Annuler' }).click();
  await expect(barre).toHaveAttribute('data-a-verifier', 'oui');
});
