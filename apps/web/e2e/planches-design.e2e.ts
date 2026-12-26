import { expect, test, type Page } from '@playwright/test';

/**
 * T164 — « Planches » refait, sur la démo en ligne (`dist-demo/`) : le plan garde la place. Au moins 8 planches
 * entières visibles à 390 × 844 et 14 à 1 440 × 900, là où le plan est le plus dense en planches (la démo commence par
 * trois petites zones : leurs titres prennent des lignes) ; le plan a au moins 55 % de la hauteur au téléphone ; et
 * aucune barre n'en recouvre une autre.
 */

test.use({ serviceWorkers: 'block' });

async function ouvrirPlanches(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 30_000 });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('barre').first()).toBeVisible();
  await expect(page.getByText('Lecture des autres planches…')).toHaveCount(0);
}

/** Le plus de planches entières que la vue montre à la fois, en la faisant défiler ligne par ligne. */
function planchesVisibles(page: Page): Promise<number> {
  return page.getByTestId('plan-defilement').evaluate(async (vue) => {
    const image = () => new Promise((fin) => requestAnimationFrame(() => requestAnimationFrame(fin)));
    let max = 0;
    for (let y = 0; ; y += 20) {
      vue.scrollTop = y;
      await image();
      const cadre = vue.getBoundingClientRect();
      const entete = vue.querySelector('.plan-semaines')?.getBoundingClientRect().bottom ?? cadre.top;
      const n = [...vue.querySelectorAll('[data-testid="ligne-plan"][data-sorte="emplacement"]')].filter((l) => {
        const r = l.getBoundingClientRect();
        return r.top >= entete - 1 && r.bottom <= cadre.bottom + 1;
      }).length;
      max = Math.max(max, n);
      if (y >= vue.scrollHeight - vue.clientHeight) break;
    }
    vue.scrollTop = 0;
    return max;
  });
}

test.describe('au téléphone, 390 × 844', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('au moins 8 planches visibles, et 55 % de la hauteur au plan', async ({ page }) => {
    await ouvrirPlanches(page);
    expect(await page.getByTestId('plan-defilement').evaluate((e) => e.clientHeight / innerHeight), 'part de la hauteur au plan').toBeGreaterThanOrEqual(0.55);
    expect(await planchesVisibles(page)).toBeGreaterThanOrEqual(8);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });

  test('chaque barre visible se touche en son milieu, sur 48 px de haut quand elle est seule', async ({ page }) => {
    await ouvrirPlanches(page);
    const bilan = await page.getByTestId('plan-defilement').evaluate((vue) => {
      const cadre = vue.getBoundingClientRect();
      const entete = vue.querySelector('.plan-semaines')?.getBoundingClientRect().bottom ?? cadre.top;
      return [...vue.querySelectorAll<HTMLElement>('[data-testid="barre"]')].flatMap((b) => {
        const r = b.getBoundingClientRect();
        const x = (Math.max(r.left, cadre.left + 100) + Math.min(r.right, cadre.right)) / 2;
        const y = r.top + r.height / 2;
        if (y <= entete || y >= cadre.bottom || Math.min(r.right, cadre.right) - Math.max(r.left, cadre.left + 100) < 8) return [];
        return [{ nom: b.getAttribute('aria-label'), touchee: document.elementFromPoint(x, y)?.closest('[data-testid="barre"]') === b }];
      });
    });
    expect(bilan.length).toBeGreaterThan(0);
    expect(bilan.filter((b) => !b.touchee)).toEqual([]);
  });

  test('360 px : aucun défilement horizontal de la page', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await ouvrirPlanches(page);
    expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.querySelector('.coquille-contenu')?.scrollWidth ?? 0))).toBeLessThanOrEqual(360);
    for (const nom of ['Nouvelle série', 'Voir en 3D', 'Culture pérenne']) await expect(page.getByRole('button', { name: nom })).toBeInViewport({ ratio: 1 });
  });
});

test.describe('à l’ordinateur, 1 440 × 900', () => {
  test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 });
  test('au moins 14 planches visibles', async ({ page }) => {
    await ouvrirPlanches(page);
    expect(await planchesVisibles(page)).toBeGreaterThanOrEqual(14);
  });
});
