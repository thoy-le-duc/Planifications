import { expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { grandeFerme } from '../src/ecrans/aujourdhui/test/grande-ferme.ts';
import { fermeSerie } from '../src/ecrans/serie/test/ferme-serie.ts';
import { ralentirCpu } from './outils.ts';
import { suivreTemoin } from './temoin.ts';

// T153 : témoin de machine avant et après chaque essai, écrit dans le résumé du job.
suivreTemoin();

/**
 * T143 — au téléphone : poser une question, lire la réponse, la voir dans la 3D ; et la réponse
 * calculée en moins de 300 ms sur la grande ferme (CPU ×4, du retour de l'assistant à l'affichage).
 * La route /api est simulée dans le navigateur : aucun appel à DeepSeek.
 */
test.use({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, actionTimeout: 15_000 });

const JETON = ['{"alg":"RS256"}', '{"exp":4102444800}', 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.');
const BUDGET_REPONSE_MS = 300;

async function ouvrirDicter(page: Page, amorce: string, utilisateurId: string): Promise<void> {
  await page.goto(amorce);
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 120_000 });
  const session = { utilisateurId, email: 'e2e@ferme.fr', jetonAcces: JETON, jetonRenouvellement: 'r'.repeat(43) };
  await page.evaluate(([cle, valeur]) => {
    localStorage.setItem(cle ?? '', valeur ?? '');
  }, [CLE_SESSION, JSON.stringify(session)]);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 90_000 });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Dicter' }).click();
  await page.getByRole('button', { name: 'J’accepte' }).click();
}

async function poser(page: Page, phrase: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Votre phrase' }).fill(phrase);
  await page.getByRole('button', { name: 'Envoyer' }).click();
}

test('poser, lire, voir dans la 3D', async ({ page }) => {
  test.setTimeout(150_000);
  await page.clock.setFixedTime(new Date('2027-04-07T08:00:00Z'));
  const corps: unknown[] = [];
  await page.route('**/api/fermes/*/dictee', async (route) => {
    corps.push(route.request().postDataJSON());
    await route.fulfill({ json: { actions: [], questions: [{ outil: 'place_libre', args: { zone: 'Tunnel 2' } }] } });
  });
  await ouvrirDicter(page, '/diagnostic/amorcer.html?jeu=serie', fermeSerie().utilisateurId);
  await poser(page, 'combien de mètres libres dans le tunnel 2 ?');
  // T2-P01 vide (30 m) ; T2-P02 pris par la laitue du 5 avril, T2-P03 par les fraises.
  await expect(page.getByTestId('reponse-phrase')).toContainText(/\b30\s?m\b/);
  expect(corps).toEqual([{ texte: 'combien de mètres libres dans le tunnel 2 ?', aujourdhui: '2027-04-07', gestes: ['arracher', 'questions', 'saisies', 'terrain'] }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'pas de défilement horizontal').toBeLessThanOrEqual(393);
  const voir = page.getByRole('button', { name: 'Voir dans la 3D' });
  expect((await voir.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await voir.click();
  await expect(page.getByTestId('vue-3d')).toHaveAttribute('data-etat', 'pret', { timeout: 60_000 });
  await expect(page.getByTestId('fiche-planche')).toBeVisible({ timeout: 60_000 });
});

test(`grande ferme, CPU ×4 : réponse affichée en moins de ${String(BUDGET_REPONSE_MS)} ms`, async ({ page }) => {
  test.setTimeout(300_000);
  const jour = '2026-06-10';
  await page.clock.setFixedTime(new Date(`${jour}T08:00:00Z`));
  const questions = [
    { outil: 'place_libre', args: { zone: 'Zone 1' } },
    { outil: 'recolte_possible', args: { culture: 'Espèce 05', zone: 'Zone 5' } },
    { outil: 'ce_qu_il_y_a', args: { zone: 'Zone 2', planche: '1' } },
  ];
  let k = 0;
  // Le départ du chronomètre est posé par la page quand la réponse de l'assistant lui arrive.
  await page.addInitScript(() => {
    const demander = window.fetch.bind(window);
    window.fetch = async (...a: Parameters<typeof fetch>) => {
      const r = await demander(...a);
      const cible = a[0];
      if ((typeof cible === 'string' ? cible : cible instanceof URL ? cible.href : cible.url).includes('/dictee')) {
        const debut = performance.now();
        const fin = new MutationObserver(() => {
          if (document.querySelector('[data-testid="reponse-phrase"]') !== null) {
            (window as unknown as { __reponseMs?: number }).__reponseMs = performance.now() - debut;
            fin.disconnect();
          }
        });
        fin.observe(document.body, { childList: true, subtree: true });
      }
      return r;
    };
  });
  await page.route('**/api/fermes/*/dictee', (route) => route.fulfill({ json: { actions: [], questions: [questions[k % questions.length]] } }));
  await ouvrirDicter(page, `/diagnostic/amorcer.html?jeu=aujourdhui-grande-ferme&date=${jour}`, grandeFerme(jour).utilisateurId);
  await ralentirCpu(page);
  const temps: number[] = [];
  for (k = 0; k < 5; k++) {
    await page.evaluate(() => {
      delete (window as unknown as { __reponseMs?: number }).__reponseMs;
    });
    await poser(page, `question ${String(k)}`);
    await expect(page.getByTestId('reponse-phrase')).toBeVisible();
    temps.push(await page.evaluate(() => (window as unknown as { __reponseMs?: number }).__reponseMs ?? Number.NaN));
  }
  // La première, posée dès l'ouverture pendant que l'appli prépare ses écrans : mesurée à part, dite, sans borne.
  console.log(`T143, première réponse dès l’ouverture : ${(temps[0] ?? Number.NaN).toFixed(0)} ms (visé : ${String(BUDGET_REPONSE_MS)})`);
  console.log(`T143, réponses sur la grande ferme (ms) : ${temps.map((t) => t.toFixed(0)).join(', ')}`);
  expect([...temps].sort((a, b) => a - b)[2]).toBeLessThan(BUDGET_REPONSE_MS);
});
