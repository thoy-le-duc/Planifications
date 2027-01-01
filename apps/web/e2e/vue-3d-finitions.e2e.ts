import { expect, test, type Page } from '@playwright/test';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import { JOUR_ESSAIS } from './jour-essais.ts';

/**
 * T131 — finitions de la 3D, sur la démo (`pnpm e2e:demo`). `CAPTURES=1` écrit les images de docs/suivi/.
 */
const DELAI_MS = 60_000;
const executablePath = process.env.CHROMIUM_PATH;
const DOSSIER_CAPTURES = new URL('../../../docs/suivi/', import.meta.url).pathname;

test.skip(process.env.E2E_DEMO !== '1', 'ne tourne que sur la démo (pnpm e2e:demo)');

test.use({
  deviceScaleFactor: 2,
  launchOptions: {
    ...(executablePath ? { executablePath } : {}),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const toile = (page: Page) => page.getByTestId(TESTID_3D.toile);

async function capture(page: Page, nom: string): Promise<void> {
  if (process.env.CAPTURES === '1') await page.screenshot({ path: `${DOSSIER_CAPTURES}${nom}.png` });
}

async function ouvrirLa3d(page: Page): Promise<void> {
  // En plein jour, heure arrêtée.
  // T190 : au jour des essais, pas à celui de la machine (la démo se calcule depuis la date).
  const midi = new Date(`${JOUR_ESSAIS}T12:00:00`);
  midi.setHours(12, 30, 0, 0);
  await page.clock.setFixedTime(midi);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('barre').first()).toBeVisible({ timeout: DELAI_MS });
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
  await expect(toile(page)).toHaveAttribute('data-vol', 'non', { timeout: DELAI_MS });
}

test.describe('au téléphone', () => {
  test.use({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });

  test('T131 point 1 : ouvrir « À prévoir » cadre les planches marquées au-dessus du panneau', async ({ page }) => {
    test.setTimeout(240_000);
    await ouvrirLa3d(page);
    await page.getByTestId('temps-3d').click();
    await page.locator('[data-testid="mois-3d"][data-mois$="-04"]').last().click();
    await expect(page.getByTestId('temps-3d')).toContainText('avril', { timeout: DELAI_MS });
    await expect(toile(page)).toHaveAttribute('data-vol', 'non', { timeout: DELAI_MS });
    const avant = (await toile(page).getAttribute('data-camera')) ?? '';
    await page.getByTestId('ouvrir-a-prevoir').click();
    await expect(toile(page)).not.toHaveAttribute('data-planches-marquees', '0', { timeout: DELAI_MS });
    await expect(toile(page)).not.toHaveAttribute('data-camera', avant, { timeout: DELAI_MS });
    await expect(toile(page)).toHaveAttribute('data-vol', 'non', { timeout: DELAI_MS });
    // La partie visible, entre le bouton du haut (60 px) et le panneau, garde au moins 30 % de la toile.
    const [scene, panneau] = [await toile(page).boundingBox(), await page.getByTestId('a-prevoir-3d').boundingBox()];
    expect(((panneau?.y ?? 0) - (scene?.y ?? 0) - 60) / (scene?.height ?? 1)).toBeGreaterThanOrEqual(0.3);
    await page.waitForTimeout(500);
    await capture(page, 'T131-a-prevoir-telephone');
  });

  test('T131 point 1 : fiche d’une planche ouverte, « À prévoir » la ferme et montre le panneau', async ({ page }) => {
    test.setTimeout(240_000);
    await ouvrirLa3d(page);
    await page.locator('[data-testid="element-liste-3d"] button').first().dispatchEvent('click');
    await expect(page.getByTestId('fiche-planche')).toBeVisible({ timeout: DELAI_MS });
    await page.getByTestId('ouvrir-a-prevoir').click();
    await expect(page.getByTestId('a-prevoir-3d')).toBeVisible();
    await expect(page.getByTestId('fiche-planche')).toHaveCount(0);
  });
});

test.describe('sur ordinateur', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test('T131 point 2 : de 1 024 à 1 920 px, toute la barre de la 3D tient à l’écran', async ({ page }) => {
    test.setTimeout(240_000);
    await ouvrirLa3d(page);
    for (const largeur of [1024, 1180, 1280, 1440, 1600, 1920]) {
      await page.setViewportSize({ width: largeur, height: 800 });
      await expect(page.getByTestId('vue-ensemble-3d')).toBeVisible();
      const releve = await page.evaluate(() => {
        const tete = document.querySelector('.plan3d-tete');
        const vue = document.querySelector('.plan3d');
        if (tete === null || vue === null) return null;
        const bord = Math.min(vue.getBoundingClientRect().right, window.innerWidth);
        const commandes = [...tete.querySelectorAll('button, input, select, output, label')].flatMap((e) => {
          const r = e.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return [];
          return [{ nom: e.getAttribute('data-testid') ?? e.textContent.trim().slice(0, 20), gauche: r.left, droite: r.right }];
        });
        return { bord, commandes, scene: document.querySelector('.plan3d-scene')?.getBoundingClientRect().height ?? 0 };
      });
      expect(releve, `${String(largeur)} px`).not.toBeNull();
      expect(releve?.commandes.length ?? 0).toBeGreaterThan(8);
      const coupees = (releve?.commandes ?? []).filter((c) => c.gauche < 0 || c.droite > (releve?.bord ?? 0) + 0.5).map((c) => c.nom);
      expect(coupees, `${String(largeur)} px : commandes coupées`).toEqual([]);
      expect(releve?.scene ?? 0, `${String(largeur)} px : la scène garde de la place`).toBeGreaterThan(300);
      if (largeur === 1280) {
        await page.waitForTimeout(1500);
        await capture(page, 'T131-barre-ordinateur');
      }
    }
  });
});
