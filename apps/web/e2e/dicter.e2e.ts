import { expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { EMPLACEMENT, ESPECE, fermeSerie, SAISON, VARIETE } from '../src/ecrans/serie/test/ferme-serie.ts';

/**
 * T105 — dicter, confirmer, voir la série dans Planches, annuler ; sur le build des essais, ferme
 * du plan (`?jeu=serie`). La phrase est tapée (sans micro) et la route /api est simulée dans le
 * navigateur : aucun appel à DeepSeek. Contrat : packages/core/src/dictee/test/contrat.ts.
 */
test.use({ actionTimeout: 15_000 });

/** JWT factice non signé, valable jusqu'en 2100 : aucun renouvellement demandé. */
const JETON = ['{"alg":"RS256"}', '{"exp":4102444800}', 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.');

const onglet = (page: Page, libelle: string) => page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: libelle });
const barres = (page: Page) => page.locator(`[data-testid="ligne-plan"][data-sorte="emplacement"][data-id="${EMPLACEMENT.t2p01}"]`).getByTestId('barre');

async function voirPlanches2027(page: Page): Promise<void> {
  await onglet(page, 'Planches').click();
  await expect(page.getByTestId('plan-defilement')).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('Saison').selectOption(SAISON.s2027);
}

test('dicter, valider, voir dans Planches, annuler', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.setFixedTime(new Date('2027-04-05T08:00:00Z'));
  const corps: unknown[] = [];
  await page.route('**/api/fermes/*/dictee', async (route) => {
    corps.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        actions: [
          {
            type: 'planter',
            dit: { espece: 'batavia', variete: 'grenobloise', zone: 'Tunnel 2' },
            especeId: ESPECE.batavia,
            varieteId: VARIETE.grenobloise,
            emplacementIds: [EMPLACEMENT.t2p01],
            date: '2027-04-05',
            quantite: null,
            unite: null,
            tache: null,
            problemes: [],
          },
        ],
      },
    });
  });
  await page.goto('/diagnostic/amorcer.html?jeu=serie');
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 60_000 });
  const session = { utilisateurId: fermeSerie().utilisateurId, email: 'e2e@ferme.fr', jetonAcces: JETON, jetonRenouvellement: 'r'.repeat(43) };
  await page.evaluate(([cle, valeur]) => {
    localStorage.setItem(cle ?? '', valeur ?? '');
  }, [CLE_SESSION, JSON.stringify(session)]);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });

  await onglet(page, 'Dicter').click();
  await expect(page.getByTestId('accord-dictee')).toContainText('DeepSeek');
  await page.getByRole('button', { name: 'J’accepte' }).click();
  await page.getByRole('textbox', { name: 'Votre phrase' }).fill('En Tunnel 2, planche 1, planté batavia grenobloise');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByTestId('ligne-dictee')).toContainText('Batavia Grenobloise');
  expect(corps).toEqual([{ texte: 'En Tunnel 2, planche 1, planté batavia grenobloise', aujourdhui: '2027-04-05', gestes: ['arracher', 'questions', 'saisies', 'terrain'] }]);

  await voirPlanches2027(page);
  await expect(barres(page), 'rien avant « Valider »').toHaveCount(0);
  await onglet(page, 'Dicter').click();
  await page.getByRole('textbox', { name: 'Votre phrase' }).fill('En Tunnel 2, planche 1, planté batavia grenobloise');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(page.getByTestId('bandeau-dictee')).toBeVisible();
  await voirPlanches2027(page);
  await expect(barres(page)).toHaveCount(1);
  await expect(barres(page)).toContainText('Batavia');

  await onglet(page, 'Dicter').click();
  await page.getByRole('textbox', { name: 'Votre phrase' }).fill('En Tunnel 2, planche 1, planté batavia grenobloise');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  // Déjà plantée : rien à écrire de nouveau.
  await expect(page.getByTestId('ligne-dictee')).toHaveAttribute('data-alertes', /deja_fait/);
});

test('annuler après validation : la série disparaît de Planches', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.setFixedTime(new Date('2027-04-05T08:00:00Z'));
  await page.route('**/api/fermes/*/dictee', (route) =>
    route.fulfill({
      json: {
        actions: [{ type: 'planter', dit: { espece: 'batavia', variete: null, zone: null }, especeId: ESPECE.batavia, varieteId: VARIETE.grenobloise, emplacementIds: [EMPLACEMENT.t2p01], date: '2027-04-05', quantite: null, unite: null, tache: null, problemes: [] }],
      },
    }),
  );
  await page.goto('/diagnostic/amorcer.html?jeu=serie');
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 60_000 });
  const session = { utilisateurId: fermeSerie().utilisateurId, email: 'e2e@ferme.fr', jetonAcces: JETON, jetonRenouvellement: 'r'.repeat(43) };
  await page.evaluate(([cle, valeur]) => {
    localStorage.setItem(cle ?? '', valeur ?? '');
  }, [CLE_SESSION, JSON.stringify(session)]);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  await onglet(page, 'Dicter').click();
  await page.getByRole('button', { name: 'J’accepte' }).click();
  await page.getByRole('textbox', { name: 'Votre phrase' }).fill('planté de la batavia planche 1 du tunnel 2');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await page.getByRole('button', { name: 'Valider' }).click();
  await page.getByTestId('bandeau-dictee').getByRole('button', { name: 'Annuler' }).click();
  await voirPlanches2027(page);
  await expect(barres(page)).toHaveCount(0);
});
