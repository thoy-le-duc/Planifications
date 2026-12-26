import { mkdirSync } from 'node:fs';
import { verifierProposition, type ActionModele, type FermeDictee } from '@planif/core/dictee';
import { expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { A } from '../src/ecrans/dicter/test/ferme-asperges.ts';
import { fermeDicteeAsperges } from '../src/ecrans/dicter/test/serveur-asperges.ts';
import { fermeSerie } from '../src/ecrans/serie/test/ferme-serie.ts';

/**
 * T182 — au téléphone (360 px) : « 30 kilos d'asperges » se note sur la plantation en place ; avec une deuxième
 * plantation, la culture se choisit. Route /api simulée par le cœur réel, ferme fictive `?jeu=asperges`.
 * `CAPTURES=1` écrit les images de docs/suivi/.
 */
test.use({ actionTimeout: 15_000, viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

const DOSSIER_CAPTURES = new URL('../../../docs/suivi/', import.meta.url).pathname;
const JETON = ['{"alg":"RS256"}', '{"exp":4102444800}', 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.');
const JOUR = '2027-04-05';

async function capture(page: Page, nom: string): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth), `${nom} : pas de défilement horizontal`).toBeLessThanOrEqual(360);
  if (process.env.CAPTURES !== '1') return;
  mkdirSync(DOSSIER_CAPTURES, { recursive: true });
  await page.screenshot({ path: `${DOSSIER_CAPTURES}T182-${nom}-360.png` });
}

test('« 30 kilos d’asperges » : une plantation, un tap ; deux plantations, on choisit ; « Annuler »', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.setFixedTime(new Date(`${JOUR}T08:00:00Z`));
  let plantes = 0;
  let modele: readonly ActionModele[] = [];
  await page.route('**/api/fermes/*/dictee', (route) => {
    const lue = fermeDicteeAsperges();
    const ferme: FermeDictee = { ...lue, emplacements: lue.emplacements.map((e, i) => (i < plantes ? { ...e, occupee: true, especesEnPlace: [A.asperge] } : e)) };
    const r = verifierProposition({ actions: modele }, ferme, { aujourdhui: JOUR, ici: null });
    return route.fulfill({ json: { actions: r.ok ? r.actions : [] } });
  });
  await page.goto('/diagnostic/amorcer.html?jeu=asperges');
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 60_000 });
  const session = { utilisateurId: fermeSerie().utilisateurId, email: 'e2e@ferme.fr', jetonAcces: JETON, jetonRenouvellement: 'r'.repeat(43) };
  await page.evaluate(([cle, valeur]) => {
    localStorage.setItem(cle ?? '', valeur ?? '');
  }, [CLE_SESSION, JSON.stringify(session)]);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Dicter' }).click();
  await page.getByRole('button', { name: 'J’accepte' }).click();

  const ligne = page.getByTestId('ligne-dictee');
  const valider = page.getByRole('button', { name: 'Valider' });
  const noter = async (): Promise<void> => {
    await valider.click();
    await expect(page.getByTestId('bandeau-dictee')).toBeVisible();
  };
  const dicter = async (phrase: string, actions: readonly ActionModele[]): Promise<void> => {
    modele = actions;
    await page.getByRole('textbox', { name: 'Votre phrase' }).fill(phrase);
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await expect(ligne).toHaveCount(1);
  };
  const recolte: readonly ActionModele[] = [{ type: 'recolter', espece: 'asperges', quantite: 30, unite: 'kg', temps: 'passe' }];

  await dicter('planté les asperges rangs 1 à 8 en 2019', [{ type: 'planter', espece: 'asperges', zone: 'Asperges', rangs: [1, 2, 3, 4, 5, 6, 7, 8], annee: 2019, temps: 'passe' }]);
  await noter();
  plantes = 8;
  await dicter('ce matin j’ai ramassé 30 kilos d’asperges', recolte);
  await expect(ligne).toHaveAttribute('data-problemes', '');
  await expect(ligne).toContainText('A-01, A-02, A-03, A-04, A-05, A-06, A-07, A-08');
  await expect(valider).toBeEnabled();
  await capture(page, 'une-plantation');
  await noter();
  await expect(page.getByTestId('bandeau-dictee')).toContainText('Asperge : 30 kg');
  await page.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByTestId('message-dictee')).toContainText('Annulé');

  await dicter('planté les asperges rangs 13 à 16 en 2022', [{ type: 'planter', espece: 'asperges', zone: 'Asperges', rangs: [13, 14, 15, 16], annee: 2022, temps: 'passe' }]);
  await noter();
  plantes = 16;
  await dicter('ce matin j’ai ramassé 30 kilos d’asperges', recolte);
  await expect(ligne).toHaveAttribute('data-problemes', 'culture_a_choisir');
  await expect(valider).toBeDisabled();
  await expect(ligne).toContainText('Asperge : 30 kg');
  const culture = ligne.getByLabel('Culture récoltée');
  await expect(culture).toHaveValue('');
  expect((await culture.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await capture(page, 'deux-plantations');
  await culture.selectOption({ label: 'Asperge (A-13, A-14, A-15, A-16)' });
  await expect(ligne).toHaveAttribute('data-problemes', '');
  await expect(ligne).toContainText('A-13, A-14, A-15, A-16');
  await noter();
});
