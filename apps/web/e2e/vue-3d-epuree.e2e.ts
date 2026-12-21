import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import { cocherCalques, deplierBarre, lireCamera, ouvrirAfficher } from './calques-3d.ts';

/**
 * T117 — la 3D épurée, au téléphone (Pixel 7), sur la ferme de démo (`pnpm e2e:demo`).
 *   1. à l'ouverture : la ferme seule (ni nom, ni pastille, ni repère de vanne, ni bouton « Irrigation », ni invitation),
 *      la toile occupe au moins 80 % de la hauteur entre l'en-tête et le menu du bas, hors la ligne repliée ;
 *   2. un seul bouton « Afficher » ouvre la liste à cocher ; le choix est retenu à la réouverture ;
 *   3. vue d'ouverture de trois quarts (35 à 45° au-dessus de l'horizon) ;
 *   4. un pincement et un glissé qui commencent sur un nom changent la caméra ; un tap franc sur le même nom ouvre sa fiche ;
 *   5. les noms disparaissent quand la caméra est loin ;
 *   6. la ligne repliée (semaine + dépliage) et la barre dépliée.
 */
const DELAI_MS = 60_000;
test.use({ actionTimeout: 15_000 });

const navigation = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });

async function ouvrirLa3d(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await navigation(page).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId(TESTID_3D.bouton)).toBeEnabled({ timeout: DELAI_MS });
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
}

const noms = (page: Page) => page.locator('[data-testid="repere-abri-3d"]:visible');

test('ouverture épurée : la ferme seule, la toile occupe au moins 80 % de la hauteur utile', async ({ page }) => {
  await ouvrirLa3d(page);
  await page.waitForTimeout(2500);
  await test.step('aucune étiquette, pastille, repère ni bouton « Irrigation » ; pas d’invitation', async () => {
    for (const t of ['repere-abri-3d', 'repere-vanne-3d', 'etiquette-3d', 'filtre-irrigation-3d', 'filtre-serres-3d', 'bascule-etiquettes-3d', 'invitation-demo']) {
      await expect(page.locator(`[data-testid="${t}"]:visible`), t).toHaveCount(0);
    }
    await expect(page.locator('.plan3d-pastille:visible'), 'pastilles de travaux').toHaveCount(0);
    await expect(page.getByTestId('toile-3d')).toHaveAttribute('data-lueurs', '0');
    await expect(page.getByTestId('toile-3d'), 'aucune balise de récolte').toHaveAttribute('data-balises', '0');
  });
  await test.step('la toile occupe au moins 80 % entre l’en-tête de l’appli et le menu du bas', async () => {
    const entete = await page.getByTestId('demo-bandeau').boundingBox();
    const menu = await navigation(page).boundingBox();
    const toile = await page.getByTestId(TESTID_3D.toile).boundingBox();
    const ligne = await page.getByTestId('deplier-3d').boundingBox();
    expect(entete && menu && toile && ligne).toBeTruthy();
    if (!entete || !menu || !toile || !ligne) return;
    const utile = menu.y - (entete.y + entete.height);
    expect(toile.height / utile, 'part de la hauteur utile').toBeGreaterThanOrEqual(0.8);
    expect(ligne.height, 'ligne repliée fine').toBeLessThanOrEqual(56);
    await expect(page.getByTestId('barre-3d')).toBeHidden();
  });
  await test.step('vue d’ouverture de trois quarts : 35 à 45° au-dessus de l’horizon', async () => {
    const { plongee } = await lireCamera(page);
    expect(plongee).toBeGreaterThanOrEqual(35);
    expect(plongee).toBeLessThanOrEqual(45.5);
  });
});

test('un seul bouton « Afficher » ; la liste à cocher ; le choix est retenu à la réouverture', async ({ page }) => {
  await ouvrirLa3d(page);
  const bouton = page.getByTestId('afficher-3d');
  await expect(bouton).toBeVisible();
  await expect(bouton).toContainText('Afficher');
  expect((await bouton.boundingBox())?.height ?? 0, 'cible tactile').toBeGreaterThanOrEqual(40);
  await ouvrirAfficher(page);
  const liste = page.getByTestId('calques-3d');
  for (const n of ['Noms', 'Travaux', 'Vannes', 'Arrosage et chauffage']) await expect(liste.getByRole('checkbox', { name: n, exact: true })).not.toBeChecked();
  await liste.getByRole('checkbox', { name: 'Noms', exact: true }).check();
  await expect.poll(async () => noms(page).count(), { timeout: 10_000 }).toBeGreaterThan(0);
  await bouton.click();
  // Réouverture : la page est rechargée, le choix revient.
  await ouvrirLa3d(page);
  await ouvrirAfficher(page);
  await expect(page.getByTestId('calques-3d').getByRole('checkbox', { name: 'Noms', exact: true })).toBeChecked();
  await expect(page.getByTestId('calques-3d').getByRole('checkbox', { name: 'Vannes', exact: true })).not.toBeChecked();
});

test('Travaux : les pastilles et les balises « à récolter » apparaissent avec le calque', async ({ page }) => {
  await ouvrirLa3d(page);
  await expect(page.getByTestId('toile-3d')).toHaveAttribute('data-balises', '0');
  await cocherCalques(page, 'Travaux');
  await expect.poll(async () => Number(await page.getByTestId('toile-3d').getAttribute('data-balises')), { timeout: 15_000 }).toBeGreaterThan(0);
  await expect.poll(async () => page.locator('.plan3d-pastille:visible').count(), { timeout: 10_000 }).toBeGreaterThan(0);
});

test('Vannes : les repères et le bouton « Irrigation » (rangé dans la liste) apparaissent', async ({ page }) => {
  await ouvrirLa3d(page);
  await cocherCalques(page, 'Vannes');
  await expect.poll(async () => page.locator('[data-testid="repere-vanne-3d"]:visible').count(), { timeout: 10_000 }).toBeGreaterThan(0);
  await ouvrirAfficher(page);
  await expect(page.getByTestId('calques-3d').getByTestId('filtre-irrigation-3d')).toBeVisible();
});

/** Un geste à doigts, envoyé tel quel au navigateur (CDP) : `trajets[i]` = points successifs du doigt i. */
async function geste(cdp: CDPSession, trajets: readonly (readonly { x: number; y: number }[])[]): Promise<void> {
  const pas = Math.max(...trajets.map((t) => t.length));
  const points = (i: number) => trajets.map((t, id) => ({ ...(t[Math.min(i, t.length - 1)] ?? { x: 0, y: 0 }), id }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(0) });
  for (let i = 1; i < pas; i += 1) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(i) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

const milieu = async (l: Locator) => {
  const b = await l.boundingBox();
  if (b === null) throw new Error('élément sans boîte');
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const droite = (a: { x: number; y: number }, b: { x: number; y: number }, n: number) => Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }));

test('les gestes passent sur un nom : pincer, glisser ; un tap franc ouvre sa fiche ; loin, les noms disparaissent', async ({ page }) => {
  test.setTimeout(180_000);
  await ouvrirLa3d(page);
  await cocherCalques(page, 'Noms');
  await page.waitForTimeout(2500);
  const nom = noms(page).first();
  await expect(nom).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const ouverture = await lireCamera(page);

  await test.step('un glissé qui commence sur le nom tourne la caméra', async () => {
    const a = await milieu(nom);
    await geste(cdp, [droite(a, { x: a.x + 90, y: a.y + 10 }, 12)]);
    await expect.poll(async () => Math.abs((await lireCamera(page)).azimut - ouverture.azimut), { timeout: 10_000 }).toBeGreaterThan(0.2);
    await expect(page.getByTestId('fiche-abri-3d'), 'un glissé n’ouvre pas la fiche').toHaveCount(0);
  });

  await test.step('un pincement dont un doigt commence sur le nom rapproche la caméra', async () => {
    const avant = await lireCamera(page);
    await page.waitForTimeout(1200);
    const n = noms(page).first();
    await expect(n).toBeVisible();
    const a = await milieu(n);
    const b = { x: Math.min(380, a.x + 40), y: Math.min(a.y + 160, 700) };
    const centre = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    await geste(cdp, [droite(a, { x: centre.x - (b.x - a.x), y: centre.y - (b.y - a.y) }, 12), droite(b, { x: centre.x + (b.x - a.x), y: centre.y + (b.y - a.y) }, 12)]);
    await expect.poll(async () => (await lireCamera(page)).distance, { timeout: 10_000 }).toBeLessThan(avant.distance * 0.8);
    const apres = await lireCamera(page);
    expect(Math.abs(apres.azimut - avant.azimut), 'le pincement ne fait pas tourner la vue').toBeLessThan(0.02);
    expect(Math.abs(apres.plongee - avant.plongee), 'le pincement ne change pas la plongée').toBeLessThan(0.5);
    await expect(page.getByTestId('fiche-abri-3d'), 'un pincement n’ouvre pas la fiche').toHaveCount(0);
  });

  await test.step('un pincement inverse éloigne la caméra : au-delà de 1,5 fois la vue d’ouverture, les noms disparaissent', async () => {
    for (let i = 0; i < 3; i += 1) {
      const c = { x: 206, y: 420 };
      await geste(cdp, [droite({ x: c.x - 30, y: c.y }, { x: c.x - 150, y: c.y }, 10), droite({ x: c.x + 30, y: c.y }, { x: c.x + 150, y: c.y }, 10)].map((t) => [...t].reverse()));
    }
    await expect.poll(async () => (await lireCamera(page)).distance, { timeout: 10_000 }).toBeGreaterThan(ouverture.distance * 1.5);
    await expect.poll(async () => noms(page).count(), { timeout: 10_000 }).toBe(0);
  });

  await test.step('revenu de près, un tap franc sur un nom ouvre sa fiche', async () => {
    await deplierBarre(page);
    await page.getByTestId('plus-3d').click();
    await page.getByTestId('vue-ensemble-3d').click();
    await page.getByTestId('plus-3d').click();
    await expect.poll(async () => (await lireCamera(page)).distance, { timeout: 10_000 }).toBeLessThan(ouverture.distance * 1.1);
    await page.waitForTimeout(1500);
    const n = noms(page).first();
    await expect(n).toBeVisible();
    const avant = await lireCamera(page);
    await n.tap();
    await expect(page.getByTestId('fiche-abri-3d')).toBeVisible();
    const apres = await lireCamera(page);
    expect(Math.abs(apres.azimut - avant.azimut), 'le tap ne bouge pas la caméra').toBeLessThan(0.01);
  });
});

test('la ligne repliée (semaine + bouton) se déplie en barre, et se replie', async ({ page }) => {
  await ouvrirLa3d(page);
  const ligne = page.getByTestId('deplier-3d');
  await expect(ligne).toBeVisible();
  await expect(ligne).toContainText(/S\d+/);
  expect((await ligne.boundingBox())?.height ?? 0, 'cible tactile').toBeGreaterThanOrEqual(40);
  await expect(page.getByTestId('barre-3d')).toBeHidden();
  await ligne.click();
  await expect(page.getByTestId('barre-3d')).toBeVisible();
  await expect(page.getByTestId('curseur-semaine')).toBeVisible();
  await expect(page.getByTestId('lecture-3d')).toBeVisible();
  await expect(ligne).toBeHidden();
  await page.getByTestId('replier-3d').click();
  await expect(page.getByTestId('barre-3d')).toBeHidden();
  await expect(page.getByTestId('deplier-3d')).toBeVisible();
});
