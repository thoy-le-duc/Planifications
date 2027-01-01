import { expect, test, type Page } from '@playwright/test';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import { ATTRIBUTS_QUALITE, TESTID_QUALITE } from '../src/ecrans/plan3d/test/contrat-qualite.ts';
import { ATTRIBUTS_SOLEIL, TESTID_SOLEIL } from '../src/ecrans/plan3d/test/contrat-soleil.ts';
import { CLE_REGLAGE_QUALITE } from '../src/ecrans/plan3d/qualite-3d.ts';
import { touchesSemaine } from './touches-semaine.ts';

/**
 * T122b — la 3D sur l'iPhone de Théophane (393 × 852, densité 3), sur la démo : on ouvre de jour même à 21 h, « Maintenant » montre la
 * vraie nuit, changer de semaine garde la lumière ; « Belle » est fine et l'image ne se redessine pas au repos ; un contexte WebGL perdu
 * revient sans quitter la 3D. `CAPTURES=1` écrit les images de docs/suivi/. (Chromium : WebKit ne s'installe pas dans la boucle.)
 */
const DELAI_MS = 60_000;
const executablePath = process.env.CHROMIUM_PATH;
const DOSSIER_CAPTURES = new URL('../../../docs/suivi/', import.meta.url).pathname;

test.skip(process.env.E2E_DEMO !== '1', 'ne tourne que sur la démo (pnpm e2e:demo)');

test.use({
  viewport: { width: 393, height: 852 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  launchOptions: {
    ...(executablePath ? { executablePath } : {}),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const vue = (page: Page) => page.getByTestId(TESTID_3D.vue);
const toile = (page: Page) => page.getByTestId(TESTID_3D.toile);
const rendus = async (page: Page): Promise<number> => Number(await toile(page).getAttribute('data-rendus'));

/** Il est 21 h à Paris, le même jour que la machine : la nuit en hiver comme (presque) en été. */
async function ouvrir(page: Page, qualite?: 'belle'): Promise<void> {
  const soir = new Date();
  soir.setUTCHours(21, 0, 0, 0);
  await page.addInitScript((cible: number) => {
    const Reelle = Date;
    const decalage = cible - Reelle.now();
    class Decalee extends Reelle {
      constructor(...a: unknown[]) {
        if (a.length === 0) super(Reelle.now() + decalage);
        else super(...(a as [number]));
      }
      static override now(): number {
        return Reelle.now() + decalage;
      }
    }
    window.Date = Decalee as unknown as DateConstructor;
  }, soir.getTime());
  await page.goto('/');
  if (qualite !== undefined) {
    await page.evaluate(([c, v]) => { localStorage.setItem(c, v); }, [CLE_REGLAGE_QUALITE, qualite] as const);
    await page.reload();
  }
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('barre').first()).toBeVisible({ timeout: DELAI_MS });
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(vue(page)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
}

/**
 * T122c : la ferme animée (véhicules, fenêtres, lampadaires : un seul morceau) arrive après la vue, parfois tard, et roule alors 10 s.
 * Une seconde sans image avant son arrivée n'est pas le repos : on attend qu'elle soit là, puis arrêtée. Sans aucun véhicule, rien ne
 * roule : les fenêtres disent son arrivée, et l'attente s'arrête là.
 */
async function fermeAnimeeArretee(page: Page): Promise<void> {
  await expect
    .poll(() => toile(page).evaluate((t) => [t.dataset.vehicules, t.dataset.fenetres, t.dataset.lampadaires].some((n) => Number(n) > 0)), { timeout: DELAI_MS, message: 'ferme animée arrivée' })
    .toBe(true);
  if ((await toile(page).getAttribute('data-vehicules')) === '0') return;
  // Sa première image, puis la fin de sa course.
  await page.waitForTimeout(500);
  await expect(toile(page)).toHaveAttribute('data-animation', 'figee', { timeout: DELAI_MS });
}

/** Attend que la vue ne dessine plus rien, et rend le compte d'images. */
async function auRepos(page: Page): Promise<number> {
  let avant = -1;
  await expect
    .poll(async () => {
      const n = await rendus(page);
      const pareil = n === avant;
      avant = n;
      return pareil;
    }, { timeout: DELAI_MS, intervals: [1000] })
    .toBe(true);
  return avant;
}

async function capture(page: Page, nom: string): Promise<void> {
  if (process.env.CAPTURES === '1') await page.screenshot({ path: `${DOSSIER_CAPTURES}${nom}.png` });
}

test('T122b : à 21 h la 3D s’ouvre de jour ; « Maintenant » montre la nuit ; la semaine garde la lumière ; on revient au jour', async ({ page }) => {
  test.setTimeout(240_000);
  await ouvrir(page);
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_SOLEIL.mode, 'jour');
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_SOLEIL.nuit, 'non');
  await expect(toile(page)).toHaveAttribute('data-eclairages', 'eteints');
  const ciel = await vue(page).getAttribute(ATTRIBUTS_SOLEIL.cielHaut);
  await page.getByTestId('deplier-3d').click();
  const semaine = await vue(page).getAttribute('data-semaine');
  // Une flèche qui bouge : le 1er janvier, la semaine du jour est la première de la saison.
  const derniere = Number(await page.getByTestId(TESTID_3D.curseur).getAttribute('max'));
  const [touche = 'ArrowLeft'] = touchesSemaine(Number(semaine), derniere, ['ArrowLeft']);
  await page.getByTestId(TESTID_3D.curseur).press(touche);
  await expect(vue(page)).not.toHaveAttribute('data-semaine', semaine ?? '');
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_SOLEIL.cielHaut, ciel ?? '');
  await page.getByTestId('plus-3d').click();
  const maintenant = page.getByTestId(TESTID_SOLEIL.maintenant);
  await expect(maintenant).toHaveAttribute('aria-pressed', 'false');
  await maintenant.click();
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_SOLEIL.mode, 'maintenant');
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_SOLEIL.nuit, 'oui');
  await maintenant.click();
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_SOLEIL.mode, 'jour');
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_SOLEIL.nuit, 'non');
});

test('T122b : « Belle » est fine sur un écran de densité 3, et rien ne se dessine au repos', async ({ page }) => {
  test.setTimeout(240_000);
  await ouvrir(page, 'belle');
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_QUALITE.qualite, 'belle');
  const ratio = await toile(page).evaluate((t) => (t as HTMLCanvasElement).width / t.clientWidth);
  expect(ratio).toBeGreaterThan(2);
  await fermeAnimeeArretee(page);
  const n = await auRepos(page);
  await page.waitForTimeout(2000);
  expect(await rendus(page), 'images dessinées sans que rien ne change').toBe(n);
  await capture(page, 'T122b-jour');
});

test('T122b : passer de « Champ » à « Belle » ne montre jamais une scène vide', async ({ page }) => {
  test.setTimeout(240_000);
  await ouvrir(page);
  await page.getByTestId('deplier-3d').click();
  await page.getByTestId('plus-3d').click();
  await page.getByTestId(TESTID_QUALITE.liste).selectOption('belle');
  // L'ancienne image reste dessous jusqu'à la première image de la nouvelle toile, puis s'en va.
  await expect(vue(page)).toHaveAttribute(ATTRIBUTS_QUALITE.qualite, 'belle');
  await expect.poll(() => rendus(page), { timeout: DELAI_MS }).toBeGreaterThan(0);
  await expect(page.getByTestId('image-figee-3d')).toHaveCount(0, { timeout: DELAI_MS });
});

test('T122b : le contexte WebGL perdu puis rendu, ou jamais rendu : la 3D revient, sans retour forcé au plan', async ({ page }) => {
  test.setTimeout(240_000);
  await ouvrir(page, 'belle');
  await auRepos(page);
  const perdre = (rendre: boolean): Promise<void> =>
    toile(page).evaluate((t, r) => {
      const ext = (t as HTMLCanvasElement).getContext('webgl2')?.getExtension('WEBGL_lose_context');
      if (ext === null || ext === undefined) throw new Error('WEBGL_lose_context absent');
      ext.loseContext();
      if (r) setTimeout(() => { ext.restoreContext(); }, 200);
    }, rendre);
  const n = await rendus(page);
  await perdre(true);
  // Une image demandée pendant la perte compte aussi : on attend que le contexte soit rendu, sur la même toile.
  await expect.poll(() => toile(page).evaluate((t) => (t as HTMLCanvasElement).getContext('webgl2')?.isContextLost()), { timeout: DELAI_MS }).toBe(false);
  await expect.poll(() => rendus(page), { timeout: DELAI_MS }).toBeGreaterThan(n);
  await expect(vue(page)).toBeVisible();
  // La caméra bouge, puis le navigateur ne rend pas le contexte : une toile neuve prend sa place, et regarde au même endroit.
  await toile(page).press('ArrowLeft');
  await toile(page).press('ArrowUp');
  await auRepos(page);
  const camera = await toile(page).getAttribute('data-camera');
  await toile(page).evaluate((t) => { (t as HTMLElement).dataset.ancienne = 'oui'; });
  await perdre(false);
  await expect(toile(page)).not.toHaveAttribute('data-ancienne', 'oui', { timeout: DELAI_MS });
  await expect.poll(() => rendus(page), { timeout: DELAI_MS }).toBeGreaterThan(0);
  await expect.poll(() => toile(page).getAttribute('data-camera'), { timeout: DELAI_MS }).toBe(camera);
  await expect(page.getByTestId(TESTID_3D.repli)).toHaveCount(0);
});
