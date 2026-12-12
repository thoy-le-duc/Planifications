import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * T09, T94 — connexion au doigt, avec des gants (Q9) : une seule étape, adresse et mot de passe
 * (sans aucun mail), cibles d'au moins 48 px, focus déjà dans le champ de l'adresse, et plus
 * aucune saisie au retour (session gardée sur le téléphone).
 *
 * L'API est simulée (page.route) : l'appli appelle `${VITE_API_URL ou '/api'}/auth/mot-de-passe`
 * (contrat : apps/web/src/connexion/connexion-mot-de-passe.test.tsx).
 */

/** Taille minimale d'une cible tactile (Material : 48 dp). */
const CIBLE_MIN_PX = 48;

const SESSION_API = {
  utilisateurId: '0192f0c1-7a6e-7cc3-9b1e-3f6a2d4c5b10',
  jetonAcces: 'aaa.bbb.ccc',
  jetonRenouvellement: 'r'.repeat(43),
};

// Le service worker intercepterait les requêtes avant page.route.
test.use({ serviceWorkers: 'block' });

async function assezGrand(cible: Locator, nom: string): Promise<void> {
  const boite = await cible.boundingBox();
  expect(boite, `${nom} visible`).not.toBeNull();
  expect(boite?.height ?? 0, `${nom} : hauteur`).toBeGreaterThanOrEqual(CIBLE_MIN_PX);
  expect(boite?.width ?? 0, `${nom} : largeur`).toBeGreaterThanOrEqual(CIBLE_MIN_PX);
}

async function toutesAssezGrandes(page: Page): Promise<void> {
  for (const [i, cible] of (await page.locator('main input:visible, main button:visible').all()).entries()) {
    await assezGrand(cible, `cible ${String(i + 1)}`);
  }
}

test('connexion par mot de passe : une seule étape, gros boutons, puis plus rien à saisir', async ({ page }) => {
  const connexions: unknown[] = [];
  await page.route('**/auth/mot-de-passe', async (route) => {
    connexions.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, json: SESSION_API });
  });

  await page.goto('/');

  // Une seule étape : l'adresse (focus déjà dedans) et le mot de passe, masqué.
  const email = page.getByLabel(/adresse e-mail/i);
  await expect(email).toBeVisible();
  await expect(email).toBeFocused();
  await expect(page.locator('main input:visible')).toHaveCount(2);
  const motDePasse = page.getByLabel(/^mot de passe$/i);
  await expect(motDePasse).toHaveAttribute('type', 'password');
  await expect(page.getByText('Première fois ? Tapez votre adresse et choisissez un mot de passe (10 caractères au moins).')).toBeVisible();
  await toutesAssezGrandes(page);

  // « Afficher » montre le mot de passe saisi, sans envoyer le formulaire.
  await email.fill('theophane@ferme.fr');
  await motDePasse.fill('cheval-de-labour-42');
  await page.getByRole('button', { name: 'Afficher', exact: true }).click();
  await expect(motDePasse).toHaveAttribute('type', 'text');
  expect(connexions).toEqual([]);

  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(email).toBeHidden();
  expect(connexions).toEqual([{ email: 'theophane@ferme.fr', motDePasse: 'cheval-de-labour-42' }]);

  // Retour dans l'appli : session gardée, aucune saisie.
  await page.reload();
  await expect(page.getByTestId('app')).toBeVisible();
  await expect(page.getByLabel(/adresse e-mail/i)).toHaveCount(0);
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
});

test('identifiants refusés : message clair, mot de passe effacé, adresse gardée', async ({ page }) => {
  await page.route('**/auth/mot-de-passe', (route) => route.fulfill({ status: 401, json: { erreur: 'identifiants_invalides' } }));
  await page.goto('/');
  const email = page.getByLabel(/adresse e-mail/i);
  await email.fill('theophane@ferme.fr');
  await page.getByLabel(/^mot de passe$/i).fill('pas-le-bon-mot');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Adresse ou mot de passe incorrect.');
  await expect(page.getByLabel(/^mot de passe$/i)).toHaveValue('');
  await expect(email).toHaveValue('theophane@ferme.fr');
  await toutesAssezGrandes(page);
});
