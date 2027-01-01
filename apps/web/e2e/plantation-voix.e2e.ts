import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { EMPLACEMENT, ESPECE, fermeSerie, VARIETE } from '../src/ecrans/serie/test/ferme-serie.ts';

/**
 * T183c — au téléphone (360 px) : l'assistant se trompe de planche, la ligne suit la phrase et le dit ; « Valider »
 * écrit sur la planche dite. Route /api simulée, ferme fictive `?jeu=serie`. `CAPTURES=1` écrit l'image de docs/suivi/.
 */
test.use({ actionTimeout: 15_000, viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

const DOSSIER_CAPTURES = new URL('../../../docs/suivi/', import.meta.url).pathname;
const JETON = ['{"alg":"RS256"}', '{"exp":4102444800}', 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.');
const JOUR = '2027-04-05';

test('planche 1 dite, planche 2 rendue : la ligne dit planche 1, et l’écart', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.setFixedTime(new Date(`${JOUR}T08:00:00Z`));
  await page.route('**/api/fermes/*/dictee', (route) =>
    route.fulfill({ json: { actions: [{ type: 'planter', dit: { espece: 'batavia', variete: 'grenobloise', zone: 'Tunnel 2', quand: null }, especeId: ESPECE.batavia, varieteId: VARIETE.grenobloise, emplacementIds: [EMPLACEMENT.t2p02], date: JOUR, quantite: null, unite: null, tache: null, temps: 'passe', semis: null, problemes: [] }] } }),
  );
  await page.goto('/diagnostic/amorcer.html?jeu=serie');
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 60_000 });
  const session = { utilisateurId: fermeSerie().utilisateurId, email: 'e2e@ferme.fr', jetonAcces: JETON, jetonRenouvellement: 'r'.repeat(43) };
  await page.evaluate(([cle, valeur]) => {
    localStorage.setItem(cle ?? '', valeur ?? '');
  }, [CLE_SESSION, JSON.stringify(session)]);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Dicter' }).click();
  await page.getByRole('button', { name: 'J’accepte' }).click();
  await page.getByRole('textbox', { name: 'Votre phrase' }).fill('planté de la batavia grenobloise planche 1 du tunnel 2');
  await page.getByRole('button', { name: 'Envoyer' }).click();

  const ligne = page.getByTestId('ligne-dictee');
  await expect(ligne).toContainText('T2-P01');
  await expect(ligne).toContainText('L’assistant avait compris autre chose : T2-P02.');
  await expect(page.getByRole('button', { name: 'Valider' })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  if (process.env.CAPTURES === '1') {
    mkdirSync(DOSSIER_CAPTURES, { recursive: true });
    await ligne.evaluate((e) => {
      e.scrollIntoView({ block: 'center' });
    });
    await page.screenshot({ path: `${DOSSIER_CAPTURES}T183c-ecart.png` });
  }
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(page.getByTestId('bandeau-dictee')).toContainText('Batavia Grenobloise');
});
