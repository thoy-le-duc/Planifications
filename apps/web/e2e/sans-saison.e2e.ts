/**
 * T190 — le 4 janvier sans saison de l'année (ferme de T07, saisons 2022 à 2026), au téléphone de 360 px : Planches et
 * la 3D le disent avec le même message, la 3D montre la dernière semaine de la saison finie (et son mois), « Créer la
 * saison » est à 48 px au moins et rien ne déborde. La date est figée : l'essai ne dépend pas du jour où il tourne.
 */
import { expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';

test.use({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });

const MESSAGE = 'Aucune saison pour 2027. Saison 2026 affichée, terminée le 31 décembre 2026.';

async function cibleDe48SansDebordement(page: Page, nom: string): Promise<void> {
  const boite = await page.getByRole('button', { name: nom, exact: true }).boundingBox();
  expect(boite?.height ?? 0, `hauteur de « ${nom} »`).toBeGreaterThanOrEqual(48);
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'pas de défilement horizontal').toBeLessThanOrEqual(360);
}

test('4 janvier sans saison de l’année : Planches et la 3D le disent', async ({ page }) => {
  test.setTimeout(150_000);
  await page.clock.setFixedTime(new Date('2027-01-04T08:00:00Z'));
  await page.goto('/diagnostic/amorcer.html?jeu=t07-place');
  const poignee = await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage, undefined, { timeout: 90_000 });
  const a = (await poignee.jsonValue()) as { utilisateurId: string };
  await page.goto('/');
  await page.evaluate(
    ([cle, v]) => {
      localStorage.setItem(cle ?? '', v ?? '');
    },
    [CLE_SESSION, JSON.stringify({ utilisateurId: a.utilisateurId, email: 'e2e@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) })],
  );
  await page.reload();
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();

  await expect(page.getByTestId('sans-saison').locator('p')).toHaveText(MESSAGE, { timeout: 30_000 });
  // Le message n'est recouvert par rien (le paysage de l'entête se peint par-dessus ce qui n'est pas au-dessus de lui).
  expect(await page.getByTestId('sans-saison').locator('p').evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }), 'message visible').toBe(true);
  await cibleDe48SansDebordement(page, 'Créer la saison');
  const defilement = page.getByTestId('plan-defilement');
  await expect.poll(() => defilement.evaluate((el) => el.scrollWidth - el.clientWidth - el.scrollLeft), { message: 'la fin de la saison est à l’écran' }).toBeLessThanOrEqual(1);

  await page.getByTestId('voir-en-3d').click();
  await expect(page.getByTestId('saison-absente-3d').locator('span')).toHaveText(MESSAGE, { timeout: 60_000 });
  await expect(page.getByTestId('temps-3d')).toHaveText('décembre 2026 · S53');
  await cibleDe48SansDebordement(page, 'Créer la saison');
  // Relecture : avec un mois long, « À prévoir » tient dans son bouton.
  expect(await page.getByTestId('ouvrir-a-prevoir').evaluate((el) => el.scrollWidth - el.clientWidth), '« À prévoir » ne déborde pas').toBeLessThanOrEqual(0);
});
