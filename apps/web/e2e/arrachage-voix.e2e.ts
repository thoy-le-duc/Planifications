import { mkdirSync } from 'node:fs';
import { verifierProposition, type ActionModele, type FermeDictee } from '@planif/core/dictee';
import { expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { A } from '../src/ecrans/dicter/test/ferme-asperges.ts';
import { fermeDicteeAsperges } from '../src/ecrans/dicter/test/serveur-asperges.ts';
import { fermeSerie } from '../src/ecrans/serie/test/ferme-serie.ts';

/**
 * T183 — au téléphone (360 px) : « j'ai arraché les asperges » annonce toute la plantation, avec son nombre de rangs,
 * avant « Valider » ; un rang oublié par l'assistant bloque. Route /api simulée par le cœur réel, ferme fictive
 * `?jeu=asperges`. `CAPTURES=1` écrit l'image de docs/suivi/.
 */
test.use({ actionTimeout: 15_000, viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

const DOSSIER_CAPTURES = new URL('../../../docs/suivi/', import.meta.url).pathname;
const JETON = ['{"alg":"RS256"}', '{"exp":4102444800}', 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.');
const JOUR = '2027-04-05';

async function capture(page: Page, nom: string): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth), `${nom} : pas de défilement horizontal`).toBeLessThanOrEqual(360);
  if (process.env.CAPTURES !== '1') return;
  mkdirSync(DOSSIER_CAPTURES, { recursive: true });
  await page.screenshot({ path: `${DOSSIER_CAPTURES}T183-${nom}-360.png` });
}

test('un rang oublié bloque ; toute la plantation s’annonce avec ses 8 rangs ; « Annuler »', async ({ page }) => {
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
  await dicter('planté les asperges rangs 1 à 8 en 2019', [{ type: 'planter', espece: 'asperges', zone: 'Asperges', rangs: [1, 2, 3, 4, 5, 6, 7, 8], annee: 2019, temps: 'passe' }]);
  await noter();
  plantes = 8;
  await dicter('arraché le rang 1 d’asperges', [{ type: 'arracher', espece: 'asperges', temps: 'passe' }]);
  // Rien de coché : on touche le rang, puis « Valider ».
  await expect(ligne).toContainText('La phrase dit A-01');
  await expect(valider).toBeDisabled();
  await expect(ligne.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await capture(page, 'a-toucher');
  await ligne.getByRole('checkbox', { name: 'Asperges A-01' }).check();
  await expect(ligne).toContainText('7 autres restent');
  await expect(valider).toBeEnabled();
  await ligne.getByRole('button', { name: 'Tout : 8 rangs' }).click();
  await expect(ligne).toContainText('Toute la plantation : 8 rangs.');
  await page.getByRole('button', { name: 'Abandonner' }).click();

  await dicter('ce matin j’ai arraché les asperges', [{ type: 'arracher', espece: 'asperges', decalageJours: 0, temps: 'passe' }]);
  await expect(ligne).toHaveAttribute('data-problemes', '');
  await expect(ligne).toContainText('Toute la plantation : 8 rangs.');
  await expect(valider).toBeEnabled();
  await capture(page, 'toute-la-plantation');
  await noter();
  await page.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByTestId('message-dictee')).toContainText('Annulé');
});
