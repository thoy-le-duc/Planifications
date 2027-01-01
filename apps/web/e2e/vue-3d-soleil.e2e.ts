import { devices, expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import { ATTRIBUTS_SOLEIL, TESTID_SOLEIL } from '../src/ecrans/plan3d/test/contrat-soleil.ts';
import { surveillerCsp } from './outils.ts';
import { figerJour } from './jour-essais.ts';

/**
 * T100 — le vrai soleil dans la vue 3D, de bout en bout, sur la ferme de T07 placée (`?jeu=t07-place`),
 * Chromium 1280 × 800, WebGL logiciel. Contrat : src/ecrans/plan3d/test/contrat-soleil.ts.
 *
 *   1. à l'ouverture : la lumière du jour, quelle que soit l'heure (T122b, règle 1) ; « Maintenant » touché, elle suit l'heure réelle, et le
 *      toucher encore ramène au jour ;
 *   2. le curseur à 6 h, 12 h puis 21 h change la lumière (hauteur du soleil, ciel, nuit) et la scène est redessinée ;
 *   3. aucune tâche longue de plus de 50 ms pendant ces changements ;
 *   4. « Maintenant » ramène à l'heure réelle ; aucune violation de la CSP.
 */

const DELAI_AMORCAGE_MS = 120_000;
const DELAI_MS = 30_000;
const executablePath = process.env.CHROMIUM_PATH;

test.use({
  ...devices['Desktop Chrome'],
  viewport: { width: 1280, height: 800 },
  launchOptions: {
    ...(executablePath ? { executablePath } : {}),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const vue = (page: Page) => page.getByTestId(TESTID_3D.vue);
const toile = (page: Page) => page.getByTestId(TESTID_3D.toile);
const curseurHeure = (page: Page) => page.getByTestId(TESTID_SOLEIL.curseur);

async function ouvrir3d(page: Page): Promise<void> {
  await figerJour(page);
  await page.goto('/diagnostic/amorcer.html?jeu=t07-place');
  const poignee = await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage, undefined, { timeout: DELAI_AMORCAGE_MS });
  const a = (await poignee.jsonValue()) as { erreur?: string; utilisateurId?: string };
  expect(a.erreur, 'la page d’amorçage a signalé une erreur').toBeUndefined();
  if (a.utilisateurId === undefined) throw new Error('amorçage sans utilisateur');
  await page.goto('/');
  await page.evaluate(
    ([cle, valeur]) => {
      localStorage.setItem(cle, valeur);
    },
    [CLE_SESSION, JSON.stringify({ utilisateurId: a.utilisateurId, email: 'theophane@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) })] as const,
  );
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('barre').first()).toBeVisible();
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(vue(page)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
}

/** Place le curseur d'heure (clavier : début, puis flèches ; 4 pas = 1 h). */
async function allerAHeure(page: Page, heure: number): Promise<void> {
  await curseurHeure(page).focus();
  await curseurHeure(page).press('Home');
  for (let i = 0; i < heure * 4; i += 1) await curseurHeure(page).press('ArrowRight');
  await expect(page.getByTestId(TESTID_SOLEIL.heure)).toHaveText(`${String(heure)} h 00`);
}

const rendus = async (page: Page): Promise<number> => Number(await toile(page).getAttribute('data-rendus'));
const hauteur = async (page: Page): Promise<number> => Number(await vue(page).getAttribute(ATTRIBUTS_SOLEIL.hauteur));

test('T100 : « Maintenant » puis le curseur à 6 h, 12 h et 21 h changent la lumière, sans tâche longue de plus de 50 ms', async ({ page }) => {
  test.setTimeout(300_000);
  const violations = await surveillerCsp(page);
  await ouvrir3d(page);
  await page.evaluate(() => {
    const w = window as unknown as { __taches?: number[] };
    const taches: number[] = [];
    w.__taches = taches;
    new PerformanceObserver((liste) => {
      for (const e of liste.getEntries()) taches.push(e.duration);
    }).observe({ type: 'longtask', buffered: false });
  });

  // T122b : on ouvre de jour ; « Maintenant » se touche, et se quitte pour revenir au jour.
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_SOLEIL.mode, 'jour');
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_SOLEIL.nuit, 'non');
  await expect(page.getByTestId(TESTID_SOLEIL.maintenant)).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId(TESTID_SOLEIL.maintenant).click();
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_SOLEIL.mode, 'maintenant');
  await page.getByTestId(TESTID_SOLEIL.maintenant).click();
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_SOLEIL.mode, 'jour');
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_SOLEIL.nuit, 'non');
  await page.getByTestId(TESTID_SOLEIL.maintenant).click();

  await expect(page.getByTestId(TESTID_SOLEIL.maintenant)).toHaveAttribute('aria-pressed', 'true');
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_SOLEIL.mode, 'maintenant');

  const vues: Record<number, { hauteur: number; ciel: string | null; nuit: string | null }> = {};
  // T101 : la scène n'est redessinée que si la lumière a changé (6 h et l'heure d'un essai de nuit sont la même nuit : rien à redessiner).
  let cielAvant = await vue(page).getAttribute(ATTRIBUTS_SOLEIL.cielHaut);
  for (const h of [6, 12, 21]) {
    const avant = await rendus(page);
    await allerAHeure(page, h);
    await expect(vue(page)).toHaveAttribute(ATTRIBUTS_SOLEIL.mode, 'curseur');
    await expect(page.getByTestId(TESTID_SOLEIL.maintenant)).toHaveAttribute('aria-pressed', 'false');
    const ciel = await vue(page).getAttribute(ATTRIBUTS_SOLEIL.cielHaut);
    if (ciel !== cielAvant) await expect.poll(() => rendus(page), { timeout: DELAI_MS }).toBeGreaterThan(avant);
    cielAvant = ciel;
    vues[h] = { hauteur: await hauteur(page), ciel, nuit: await vue(page).getAttribute(ATTRIBUTS_SOLEIL.nuit) };
  }
  const [six, midi, vingtEtUn] = [vues[6], vues[12], vues[21]];
  expect(midi?.hauteur ?? 0).toBeGreaterThan(six?.hauteur ?? 90);
  expect(midi?.nuit).toBe('non');
  expect(vingtEtUn?.nuit).toBe('oui');
  // Le ciel de midi diffère de celui de 6 h et de 21 h (en décembre, 6 h et 21 h sont deux nuits : même ciel, selon la saison).
  expect(midi?.ciel).not.toBe(six?.ciel);
  expect(midi?.ciel).not.toBe(vingtEtUn?.ciel);

  const taches = await page.evaluate(() => (window as unknown as { __taches?: number[] }).__taches ?? []);
  expect(taches.filter((t) => t > 50), `tâches longues pendant les changements de lumière : ${taches.join(', ')} ms`).toEqual([]);

  await page.getByTestId(TESTID_SOLEIL.maintenant).click();
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_SOLEIL.mode, 'maintenant');
  await expect(page.getByTestId(TESTID_SOLEIL.maintenant)).toHaveAttribute('aria-pressed', 'true');
  expect(await violations(), 'violations de la CSP').toEqual([]);
});
