import { expect, test, type Page } from '@playwright/test';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import { cocherCalques, deplierBarre } from './calques-3d.ts';

/**
 * T113 — la 3D plein écran, au téléphone (Pixel 7), sur la ferme de démo (`pnpm e2e:demo`).
 *   1. la scène occupe au moins 75 % de la hauteur visible ; ni bandeau « Planches », ni « Nouvelle série » ;
 *   2. « ‹ Plan » flottant en haut à gauche ramène au plan ;
 *   3. une barre fine en bas (Lecture, semaine, Plus), boutons d'au moins 44 px ; « Plus » ouvre le tiroir ;
 *   4. T117 : plus d'invitation « Essayez… » dans la 3D (elle reste dans l'éditeur) ;
 *   5. aucune étiquette de serre n'en recouvre une autre.
 * T117 : la barre s'ouvre repliée (une ligne fine) : on la déplie d'abord ; les étiquettes se montrent par le calque « Noms ».
 */
const DELAI_MS = 60_000;
test.use({ actionTimeout: 15_000 });

async function ouvrirLa3d(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId(TESTID_3D.bouton)).toBeEnabled({ timeout: DELAI_MS });
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
}

test('la scène occupe au moins 75 % de la hauteur visible, sans bandeau ni commandes du plan', async ({ page }) => {
  await ouvrirLa3d(page);
  const visible = page.viewportSize()?.height ?? 0;
  const boite = await page.getByTestId(TESTID_3D.toile).boundingBox();
  expect(boite).not.toBeNull();
  expect((boite?.height ?? 0) / visible, 'part de la hauteur visible').toBeGreaterThanOrEqual(0.75);
  await expect(page.getByRole('heading', { name: 'Planches', level: 1 })).toBeHidden();
  await expect(page.getByRole('button', { name: /Nouvelle série/ })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'pas de défilement horizontal').toBe(true);
});

test('« ‹ Plan » flottant en haut à gauche ramène au plan', async ({ page }) => {
  await ouvrirLa3d(page);
  const retour = page.getByTestId('retour-2d');
  const b = await retour.boundingBox();
  expect(b).not.toBeNull();
  expect(b?.x ?? 99).toBeLessThan(40);
  expect(b?.y ?? 999).toBeLessThan(160);
  expect(b?.height ?? 0).toBeGreaterThanOrEqual(44);
  await retour.click();
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveCount(0);
  await expect(page.getByTestId(TESTID_3D.bouton)).toBeVisible();
});

test('une barre fine en bas : Lecture, semaine, Plus ; « Plus » ouvre le tiroir ; boutons d’au moins 44 px', async ({ page }) => {
  await ouvrirLa3d(page);
  await deplierBarre(page);
  const hauteurFenetre = page.viewportSize()?.height ?? 0;
  const barre = await page.getByTestId('barre-3d').boundingBox();
  expect(barre).not.toBeNull();
  expect(barre?.height ?? 999, 'barre fine').toBeLessThanOrEqual(100);
  expect((barre?.y ?? 0) + (barre?.height ?? 0), 'collée au bas de la scène').toBeGreaterThan(hauteurFenetre * 0.8);
  for (const t of ['lecture-3d', 'plus-3d']) {
    const b = await page.getByTestId(t).boundingBox();
    expect(b?.height ?? 0, t).toBeGreaterThanOrEqual(44);
    expect(b?.width ?? 0, t).toBeGreaterThanOrEqual(44);
  }
  await expect(page.getByTestId('curseur-semaine')).toBeVisible();
  await expect(page.getByTestId('tiroir-3d')).toBeHidden();
  await page.getByTestId('plus-3d').click();
  await expect(page.getByTestId('tiroir-3d')).toBeVisible();
  for (const t of ['soleil-maintenant', 'curseur-heure', 'vitesse-3d', 'prevu-seul-3d', 'vue-ensemble-3d', 'filtres-bouton-3d', 'modifier-plan', 'qualite-3d']) await expect(page.getByTestId(t), t).toBeVisible();
  await page.getByTestId('plus-3d').click();
  await expect(page.getByTestId('tiroir-3d')).toBeHidden();
});

test('T117 : plus d’invitation « Essayez… » dans la 3D', async ({ page }) => {
  await ouvrirLa3d(page);
  await expect(page.getByTestId('invitation-demo')).toHaveCount(0);
  await expect(page.getByTestId('invitation-fermer')).toHaveCount(0);
});

test('les étiquettes de serres affichées ne se recouvrent jamais', async ({ page }) => {
  await ouvrirLa3d(page);
  await cocherCalques(page, 'Noms');
  await page.waitForTimeout(2500);
  const reperes = page.locator('[data-testid="repere-abri-3d"]:visible');
  expect(await reperes.count()).toBeGreaterThan(0);
  const boites = (await reperes.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }; })));
  for (let i = 0; i < boites.length; i += 1) {
    for (let j = i + 1; j < boites.length; j += 1) {
      const a = boites[i];
      const b = boites[j];
      if (a === undefined || b === undefined) continue;
      const recouvre = a.x0 < b.x1 - 1 && b.x0 < a.x1 - 1 && a.y0 < b.y1 - 1 && b.y0 < a.y1 - 1;
      expect(recouvre, `étiquettes ${String(i)} et ${String(j)}`).toBe(false);
    }
  }
});
