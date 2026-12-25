import { expect, test } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { EMPLACEMENT, ESPECE, fermeSerie } from '../src/ecrans/serie/test/ferme-serie.ts';

/**
 * T143b (coupe A) — dicter un traitement, le corriger, valider, le retrouver au registre, annuler. Ferme
 * du plan (`?jeu=serie`, fraises plantées sur T2-P03 depuis 2024) ; la route /api est simulée : aucun
 * appel à DeepSeek. Le produit est saisi à la main dans Ferme › Produits phyto avant de dicter.
 */
test.use({ actionTimeout: 15_000 });
const JETON = ['{"alg":"RS256"}', '{"exp":4102444800}', 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.');

test('dicter un traitement, le corriger, valider, le voir au registre, annuler', async ({ page }) => {
  test.setTimeout(150_000);
  await page.clock.setFixedTime(new Date('2027-04-05T08:00:00Z'));
  await page.route('**/api/fermes/*/dictee', (route) =>
    route.fulfill({
      json: {
        actions: [
          {
            type: 'traiter', dit: { espece: 'fraise', variete: null, zone: null }, especeId: ESPECE.fraise, varieteId: null, emplacementIds: [EMPLACEMENT.t2p03],
            date: '2027-04-05', quantite: null, unite: null, tache: null, temps: 'passe', semis: null, problemes: [],
            mots: { produit: 'soufre test', dose: 2, doseUnite: 'kg/ha', cible: null, surface: null, operateur: null },
          },
        ],
      },
    }),
  );
  await page.goto('/diagnostic/amorcer.html?jeu=serie');
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 60_000 });
  const session = { utilisateurId: fermeSerie().utilisateurId, email: 'e2e@ferme.fr', jetonAcces: JETON, jetonRenouvellement: 'r'.repeat(43) };
  await page.evaluate(([cle, v]) => {
    localStorage.setItem(cle ?? '', v ?? '');
  }, [CLE_SESSION, JSON.stringify(session)]);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  const onglet = (l: string) => page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: l });
  // Libellés de la saisie manuelle : ceux de la carte « Produits phyto » (T52).
  await onglet('Ferme').click();
  await page.getByRole('button', { name: /Produits phyto/ }).click();
  await page.getByRole('button', { name: 'Nouveau produit' }).click();
  await page.getByLabel(/Nom commercial/).fill('Soufre test');
  await page.getByLabel(/Délai avant récolte|DAR/).fill('5');
  await page.getByRole('button', { name: /^Enregistrer/ }).click();
  await expect(page.getByRole('dialog', { name: /Nouveau produit/ })).toHaveCount(0);
  const fermer = () => page.getByRole('dialog').getByRole('button', { name: 'Fermer' }).first().click();
  await fermer();

  await onglet('Dicter').click();
  await page.getByRole('button', { name: 'J’accepte' }).click();
  await page.getByRole('textbox', { name: 'Votre phrase' }).fill('soufre sur les fraises, 2 kilos hectare');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  const ligne = page.getByTestId('ligne-dictee');
  await expect(ligne).toHaveAttribute('data-problemes', 'cible_manquante');
  await expect(page.getByRole('button', { name: 'Valider' })).toBeDisabled();
  await ligne.getByLabel('Cible').fill('oïdium');
  await ligne.getByLabel('Dose', { exact: true }).fill('3');
  await page.getByRole('button', { name: 'Valider' }).click();
  const bandeau = page.getByTestId('bandeau-dictee');
  await expect(bandeau).toBeVisible();

  const registre = async () => {
    await onglet('Ferme').click();
    await page.getByRole('button', { name: /Registre phyto/ }).click();
  };
  await registre();
  await expect(page.getByText('Soufre test').first()).toBeVisible();
  await expect(page.getByText('oïdium').first()).toBeVisible();
  await expect(page.getByText(/3 kg\/ha/).first()).toBeVisible();
  await fermer();

  // « Annuler » du bandeau tant qu'il est là (10 s), sinon l'annulation du registre.
  await onglet('Dicter').click();
  if (await bandeau.isVisible()) await bandeau.getByRole('button', { name: 'Annuler' }).click();
  else {
    await registre();
    await page.getByRole('button', { name: 'Annuler ce traitement' }).first().click();
    await page.getByRole('button', { name: 'Annuler le traitement' }).click();
    await fermer();
  }
  await registre();
  await expect(page.getByText('oïdium')).toHaveCount(0);
});
