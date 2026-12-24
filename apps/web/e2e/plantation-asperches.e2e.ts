import { verifierProposition } from '@planif/core/dictee';
import { expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { A } from '../src/ecrans/dicter/test/ferme-asperges.ts';
import { fermeDicteeAsperges } from '../src/ecrans/dicter/test/serveur-asperges.ts';
import { fermeSerie } from '../src/ecrans/serie/test/ferme-serie.ts';

/**
 * T142 (relecture, bloquant) — « asperches, les 13 rangs à droite en 2019, le reste en 2022 » : la culture mal comprise se choisit dans la
 * liste, ni les planches ni les années ne se perdent. Route /api simulée par le cœur réel ; ferme `?jeu=asperges`.
 */
test.use({ actionTimeout: 15_000, viewport: { width: 1280, height: 2400 } });

const JETON = ['{"alg":"RS256"}', '{"exp":4102444800}', 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.');
const PHRASE = 'Pour les asperches, les 13 rangs à droite ont été plantés en 2019, les rangs restants en 2022';
const onglet = (page: Page, libelle: string) => page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: libelle });

test('« asperches » : choisir « Asperge » sur chaque ligne, valider, retrouver 2019 et 2022 dans Planches', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.setFixedTime(new Date('2027-04-05T08:00:00Z'));
  const dite = { type: 'planter', espece: 'asperches', zone: 'Asperges', temps: 'passe' };
  const r = verifierProposition({ actions: [{ ...dite, cote: 'droite', nombre: 13, annee: 2019 }, { ...dite, reste: true, annee: 2022 }] }, fermeDicteeAsperges(), { aujourdhui: '2027-04-05', ici: null });
  expect(r.ok).toBe(true);
  await page.route('**/api/fermes/*/dictee', (route) => route.fulfill({ json: { actions: r.ok ? r.actions : [] } }));
  await page.goto('/diagnostic/amorcer.html?jeu=asperges');
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 60_000 });
  const amorcage = await page.evaluate(() => (window as unknown as { __amorcage: { erreur?: string } }).__amorcage);
  expect(amorcage.erreur).toBeUndefined();
  const session = { utilisateurId: fermeSerie().utilisateurId, email: 'e2e@ferme.fr', jetonAcces: JETON, jetonRenouvellement: 'r'.repeat(43) };
  await page.evaluate(([cle, valeur]) => {
    localStorage.setItem(cle ?? '', valeur ?? '');
  }, [CLE_SESSION, JSON.stringify(session)]);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });

  await onglet(page, 'Dicter').click();
  await page.getByRole('button', { name: 'J’accepte' }).click();
  await page.getByRole('textbox', { name: 'Votre phrase' }).fill(PHRASE);
  await page.getByRole('button', { name: 'Envoyer' }).click();

  const lignes = page.getByTestId('ligne-dictee');
  await expect(lignes).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Valider' })).toBeDisabled();
  for (const i of [0, 1]) await lignes.nth(i).getByLabel('Culture', { exact: true }).selectOption(A.asperge);
  await expect(lignes.nth(0)).toHaveAttribute('data-plantation', '2019');
  await expect(lignes.nth(0)).toContainText('A-08');
  await expect(lignes.nth(0)).not.toContainText('A-07');
  await expect(lignes.nth(1)).toHaveAttribute('data-plantation', '2022');
  await expect(lignes.nth(1)).toContainText('A-07');
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(page.getByTestId('bandeau-dictee')).toBeVisible();

  await onglet(page, 'Planches').click();
  await page.locator(`[data-testid="ligne-plan"][data-id="${A.rangs[0] ?? ''}"]`).getByTestId('barre').click();
  await expect(page.getByRole('dialog', { name: 'Détail de la plantation' })).toContainText('plantée en 2022');
  await page.getByRole('button', { name: 'Supprimer cette plantation' }).click();
  await expect(page.getByTestId('confirmer-suppression')).toContainText('A-07');
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(page.locator(`[data-testid="ligne-plan"][data-id="${A.rangs[0] ?? ''}"]`).getByTestId('barre')).toHaveCount(0);
  await expect(page.locator(`[data-testid="ligne-plan"][data-id="${A.rangs[19] ?? ''}"]`).getByTestId('barre')).toHaveCount(1);
});
