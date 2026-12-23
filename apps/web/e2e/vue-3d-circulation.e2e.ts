import { devices, expect, test, type Page } from '@playwright/test';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import { ATTRIBUTS_SOLEIL, TESTID_SOLEIL } from '../src/ecrans/plan3d/test/contrat-soleil.ts';
import { attendreFigee } from './animation-3d.ts';
import { deplierBarre, fermerAfficher, ouvrirAfficher } from './calques-3d.ts';

/**
 * T118 — la ferme s'anime, sur la démo (`pnpm e2e:demo`, E2E_DEMO=1). La toile porte :
 *   `data-vehicules`   nombre de véhicules dessinés (0 si le calque « Circulation » est décoché) ;
 *   `data-vehicule`    position « x,z » (m) du dernier véhicule, réécrite à chaque image dessinée ;
 *   `data-animation`   'active' tant que l'animation tourne, 'figee' 10 s après le dernier geste (ou calque décoché) ;
 *   `data-eclairages`  'allumes' de nuit, 'eteints' de jour ; `data-lampadaires`, `data-fenetres` : leur nombre.
 * Sobriété : une fois figée, plus aucune image redessinée.
 */

const DELAI_MS = 60_000;
const executablePath = process.env.CHROMIUM_PATH;

test.skip(process.env.E2E_DEMO !== '1', 'ne tourne que sur la démo (pnpm e2e:demo)');

test.use({
  ...devices['Desktop Chrome'],
  viewport: { width: 1280, height: 800 },
  launchOptions: {
    ...(executablePath ? { executablePath } : {}),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

async function ouvrir3d(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('barre').first()).toBeVisible({ timeout: DELAI_MS });
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
}

const nombre = async (page: Page, attribut: string): Promise<number> => Number(await page.getByTestId('toile-3d').getAttribute(attribut));

test('T118 : des véhicules circulent pendant un geste, l’animation se fige 10 s après, « Circulation » décoché les retire', async ({ page }) => {
  test.setTimeout(240_000);
  await ouvrir3d(page);
  const toile = page.getByTestId('toile-3d');

  // « Circulation » est cochée par défaut : des véhicules sont là.
  await ouvrirAfficher(page);
  await expect(page.getByTestId('calques-3d').getByRole('checkbox', { name: 'Circulation', exact: true })).toBeChecked();
  await fermerAfficher(page);
  await expect.poll(() => nombre(page, 'data-vehicules'), { timeout: DELAI_MS }).toBeGreaterThanOrEqual(4);

  // Pendant un geste (glissé sur la scène), ils bougent et la scène est redessinée.
  const boite = await toile.boundingBox();
  if (boite === null) throw new Error('toile sans boîte');
  await page.mouse.move(boite.x + boite.width / 2, boite.y + boite.height / 2);
  await page.mouse.down();
  const p0 = await toile.getAttribute('data-vehicule');
  const rendus0 = await nombre(page, 'data-rendus');
  for (let i = 0; i < 12; i += 1) {
    await page.mouse.move(boite.x + boite.width / 2 + i * 4, boite.y + boite.height / 2);
    await page.waitForTimeout(150);
  }
  await page.mouse.up();
  expect(await nombre(page, 'data-rendus'), 'images dessinées pendant le geste').toBeGreaterThan(rendus0 + 10);
  expect(await toile.getAttribute('data-vehicule'), 'le dernier véhicule a bougé').not.toBe(p0);
  await expect(toile).toHaveAttribute('data-animation', 'active');

  // 10 s après le dernier geste : figée, et plus aucune image.
  await attendreFigee(page);
  const figees = await toile.getAttribute('data-rendus');
  await page.waitForTimeout(3000);
  expect(await toile.getAttribute('data-rendus'), 'aucune image redessinée une fois figée').toBe(figees);

  // Un geste (molette) la relance.
  await page.mouse.wheel(0, 120);
  await expect.poll(() => nombre(page, 'data-rendus'), { timeout: 10_000 }).toBeGreaterThan(Number(figees) + 3);
  await expect(toile).toHaveAttribute('data-animation', 'active');

  // La lecture de la saison suspend les véhicules : tant qu'elle tourne, l'animation est figée (même juste après un geste).
  await deplierBarre(page);
  await page.getByTestId('lecture-3d').click();
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute('data-lecture', 'lecture');
  await page.waitForTimeout(600);
  await expect(toile).toHaveAttribute('data-animation', 'figee');
  await page.getByTestId('lecture-3d').click();
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute('data-lecture', 'pause');

  // « Circulation » décoché : aucun véhicule, aucune animation.
  await ouvrirAfficher(page);
  await page.getByTestId('calques-3d').getByRole('checkbox', { name: 'Circulation', exact: true }).uncheck();
  await fermerAfficher(page);
  await expect(toile).toHaveAttribute('data-vehicules', '0');
  await expect(toile).toHaveAttribute('data-animation', 'figee');
  await page.waitForTimeout(1500);
  const sans = await toile.getAttribute('data-rendus');
  await page.waitForTimeout(2000);
  expect(await toile.getAttribute('data-rendus'), 'sans circulation, aucune image redessinée').toBe(sans);
});

test('T118 : de nuit (22 h), les éclairages sont allumés ; de jour (midi), ils sont éteints', async ({ page }) => {
  test.setTimeout(240_000);
  await ouvrir3d(page);
  const toile = page.getByTestId('toile-3d');
  const curseur = page.getByTestId(TESTID_SOLEIL.curseur);
  const allerAHeure = async (heure: number): Promise<void> => {
    await curseur.focus();
    await curseur.press('Home');
    for (let i = 0; i < heure * 4; i += 1) await curseur.press('ArrowRight');
    await expect(page.getByTestId(TESTID_SOLEIL.heure)).toHaveText(`${String(heure)} h 00`);
  };
  await allerAHeure(12);
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute(ATTRIBUTS_SOLEIL.nuit, 'non');
  await expect(toile).toHaveAttribute('data-eclairages', 'eteints');
  await allerAHeure(22);
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute(ATTRIBUTS_SOLEIL.nuit, 'oui');
  await expect(toile).toHaveAttribute('data-eclairages', 'allumes');
  expect(await nombre(page, 'data-fenetres'), 'fenêtres du magasin et du hangar').toBeGreaterThanOrEqual(4);
  expect(await nombre(page, 'data-lampadaires'), 'lampadaires contre le magasin et le hangar (T133 : aucun au bord des chemins)').toBeGreaterThanOrEqual(4);

  // Les éclairages (lampadaires, fenêtres) font partie du décor : ils restent là calque « Circulation » décoché.
  await ouvrirAfficher(page);
  await page.getByTestId('calques-3d').getByRole('checkbox', { name: 'Circulation', exact: true }).uncheck();
  await fermerAfficher(page);
  await expect(toile).toHaveAttribute('data-vehicules', '0');
  await expect(toile).toHaveAttribute('data-eclairages', 'allumes');
  expect(await nombre(page, 'data-lampadaires')).toBeGreaterThanOrEqual(4);
});

test.describe('T133 : le morceau de la ferme animée n’arrive pas', () => {
  // Sans service worker : la requête du morceau se refuse, comme sur un réseau qui coupe juste après la première image.
  test.use({ serviceWorkers: 'block' });
  test('les routes et les chemins s’affichent quand même, simplement, sans véhicule ni erreur', async ({ page }) => {
    test.setTimeout(240_000);
    await page.route(/\/ferme-animee-[^/]*\.js$/, (route) => route.abort());
    await ouvrir3d(page);
    const toile = page.getByTestId('toile-3d');
    await expect(toile).toHaveAttribute('data-chemins-simples', '4', { timeout: DELAI_MS });
    await expect(toile).not.toHaveAttribute('data-vehicules', /[1-9]/);
    await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute('data-etat', 'pret');
  });
});
