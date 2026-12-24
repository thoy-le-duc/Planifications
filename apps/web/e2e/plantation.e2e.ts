import { expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { A } from '../src/ecrans/dicter/test/ferme-asperges.ts';
import { fermeSerie, SAISON } from '../src/ecrans/serie/test/ferme-serie.ts';

/**
 * T142 — dicter « les 13 rangs à droite en 2019, le reste en 2022 », voir les deux groupes, valider,
 * les voir dans Planches, annuler ; build des essais, ferme `?jeu=asperges`, route /api simulée
 * (ce que rend le serveur : apps/api/src/dictee/plantation.integration.test.ts). Contrat de l'écran :
 * src/ecrans/dicter/plantation.test.tsx.
 */
test.use({ actionTimeout: 15_000, viewport: { width: 1280, height: 2400 } });

const JETON = ['{"alg":"RS256"}', '{"exp":4102444800}', 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.');
const PHRASE = 'Pour le champ d’asperges, les 13 rangs à droite ont été plantés en 2019, les rangs restants en 2022';

const groupe = (ids: readonly string[], annee: number, g: unknown) => ({
  type: 'planter',
  dit: { espece: 'asperge', variete: null, zone: 'Asperges' },
  especeId: A.asperge,
  varieteId: null,
  emplacementIds: ids,
  date: `${String(annee)}-01-01`,
  quantite: null,
  unite: null,
  tache: null,
  temps: 'passe',
  semis: null,
  problemes: [],
  plantation: { precisionDate: 'annee', datePlantation: `${String(annee)}-01-01`, zoneId: A.zone, groupe: g },
});

const onglet = (page: Page, libelle: string) => page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: libelle });
const barres = (page: Page, emplacement: string) => page.locator(`[data-testid="ligne-plan"][data-sorte="emplacement"][data-id="${emplacement}"]`).getByTestId('barre');

async function voirPlanches(page: Page): Promise<void> {
  await onglet(page, 'Planches').click();
  await expect(page.getByTestId('plan-defilement')).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('Saison').selectOption(SAISON.s2027);
}

async function dicter(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date('2027-04-05T08:00:00Z'));
  await page.route('**/api/fermes/*/dictee', (route) =>
    route.fulfill({ json: { actions: [groupe(A.rangs.slice(7), 2019, { sorte: 'cote', cote: 'droite', nombre: 13 }), groupe(A.rangs.slice(0, 7), 2022, { sorte: 'reste' })] } }),
  );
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

  const en2019 = page.locator('[data-testid="ligne-dictee"][data-plantation="2019"]');
  const en2022 = page.locator('[data-testid="ligne-dictee"][data-plantation="2022"]');
  await expect(en2019).toContainText('A-08');
  await expect(en2019).toContainText('A-20');
  await expect(en2019).not.toContainText('A-07');
  await expect(en2022).toContainText('A-01');
  await expect(en2022).toContainText('A-07');
  await expect(page.getByRole('button', { name: 'Inverser droite et gauche' })).toBeVisible();
}

test('les 13 rangs à droite en 2019, le reste en 2022 : valider, voir dans Planches', async ({ page }) => {
  test.setTimeout(120_000);
  await dicter(page);
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(page.getByTestId('bandeau-dictee')).toBeVisible();
  await voirPlanches(page);
  await expect(barres(page, A.rangs[19] ?? '')).toContainText('Asperge');
  await expect(barres(page, A.rangs[0] ?? '')).toContainText('Asperge');
  await barres(page, A.rangs[19] ?? '').click();
  await expect(page.getByText(/plantée en 2019/i)).toBeVisible();
  await expect(page.getByText(/01\/01\/2019|1er janvier 2019/i)).toHaveCount(0);
});

test('annuler après validation : les asperges disparaissent de Planches', async ({ page }) => {
  test.setTimeout(120_000);
  await dicter(page);
  await page.getByRole('button', { name: 'Valider' }).click();
  await page.getByTestId('bandeau-dictee').getByRole('button', { name: 'Annuler' }).click();
  await voirPlanches(page);
  await expect(barres(page, A.rangs[19] ?? '')).toHaveCount(0);
  await expect(barres(page, A.rangs[0] ?? '')).toHaveCount(0);
});
