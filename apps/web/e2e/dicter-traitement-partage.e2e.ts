/**
 * T143b — au téléphone : « 2 kilos de soufre » sur deux cultures, avec un produit sans fiche. La fiche se crée sans
 * quitter la phrase, le total se répartit selon la surface, deux traitements entrent au registre. La route /api est
 * simulée. `CAPTURES=1` écrit les images de docs/suivi/.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { EMPLACEMENT, ESPECE, fermeSerie } from '../src/ecrans/serie/test/ferme-serie.ts';

test.use({ actionTimeout: 15_000 });
const JETON = ['{"alg":"RS256"}', '{"exp":4102444800}', 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.');
const PHRASE = 'Ce matin 2 kilos de soufre sur les fraises et la batavia, contre l’oïdium';

async function capturer(page: Page, nom: string): Promise<void> {
  if (process.env.CAPTURES !== '1') return;
  const dossier = new URL('../../../docs/suivi/', import.meta.url).pathname;
  mkdirSync(dossier, { recursive: true });
  await page.screenshot({ path: `${dossier}${nom}.png` });
}

test('2 kilos au total sur deux cultures, un produit sans fiche, hors ligne après la réponse', async ({ page, context }) => {
  test.setTimeout(150_000);
  await page.clock.setFixedTime(new Date('2027-04-05T08:00:00Z'));
  const traiter = (especeId: string, espece: string, emplacementIds: readonly string[]) => ({
    type: 'traiter', dit: { espece, variete: null, zone: null }, especeId, varieteId: null, emplacementIds, date: '2027-04-05', quantite: null, unite: null, tache: null, temps: 'passe', semis: null, problemes: [],
    mots: { produit: 'soufre', dose: 2, doseUnite: 'kg', cible: 'oïdium', surface: null, operateur: null },
  });
  await page.route('**/api/fermes/*/dictee', (route) => route.fulfill({ json: { actions: [traiter(ESPECE.fraise, 'fraises', [EMPLACEMENT.t2p03]), traiter(ESPECE.batavia, 'batavia', [])] } }));
  await page.goto('/diagnostic/amorcer.html?jeu=serie');
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 60_000 });
  const session = { utilisateurId: fermeSerie().utilisateurId, email: 'e2e@ferme.fr', jetonAcces: JETON, jetonRenouvellement: 'r'.repeat(43) };
  await page.evaluate(([cle, v]) => {
    localStorage.setItem(cle ?? '', v ?? '');
  }, [CLE_SESSION, JSON.stringify(session)]);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  const onglet = (l: string) => page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: l });

  await onglet('Dicter').click();
  await page.getByRole('button', { name: 'J’accepte' }).click();
  await page.getByRole('textbox', { name: 'Votre phrase' }).fill(PHRASE);
  await page.getByRole('button', { name: 'Envoyer' }).click();
  const lignes = page.getByTestId('ligne-dictee');
  await expect(lignes).toHaveCount(2);
  await expect(lignes.first()).toHaveAttribute('data-problemes', 'produit_inconnu repartition_a_choisir');
  await capturer(page, 'T143b-a-completer');

  await lignes.first().getByRole('button', { name: 'Créer la fiche du produit' }).click();
  const fiche = page.getByRole('dialog', { name: 'Nouveau produit' });
  await expect(fiche.getByLabel('Nom commercial')).toHaveValue('soufre');
  await fiche.getByLabel('Délai avant récolte (jours)').fill('5');
  await capturer(page, 'T143b-fiche');
  await fiche.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fiche).toHaveCount(0);
  // Le même mot, la même fiche : les deux lignes l'ont.
  await expect(lignes.first()).toHaveAttribute('data-problemes', 'repartition_a_choisir');
  await expect(lignes.nth(1)).toHaveAttribute('data-problemes', 'repartition_a_choisir');
  await expect(page.getByRole('textbox', { name: 'Votre phrase' })).toHaveValue(PHRASE);

  await context.setOffline(true);
  await expect(page.getByRole('button', { name: 'Valider' })).toBeDisabled();
  // La batavia n'a été traitée que sur la moitié de sa planche : la part suit la surface.
  await lignes.nth(1).getByLabel('Surface traitée (m²)').fill('12');
  await page.getByRole('button', { name: 'Au total' }).click();
  await page.getByTestId('proposition').evaluate((e) => {
    e.scrollIntoView({ block: 'start' });
  });
  await expect(page.getByTestId('partage-quantite')).toContainText('Réparti selon la surface');
  const doses = await lignes.getByLabel('Dose', { exact: true }).evaluateAll((l) => l.map((e) => Number((e as HTMLInputElement).value.replace(',', '.'))));
  expect(doses).toEqual([1.333, 0.667]);
  await capturer(page, 'T143b-reparti');
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(page.getByTestId('bandeau-dictee')).toContainText('récolte permise à partir du 10/04');
  await context.setOffline(false);

  await onglet('Ferme').click();
  await page.getByRole('button', { name: /Registre phyto/ }).click();
  await expect(page.getByTestId('ligne-registre')).toHaveCount(2);
  await capturer(page, 'T143b-registre');
});
