import { expect, test, type Page } from '@playwright/test';
import { CLE_REGLAGE_QUALITE } from '../src/ecrans/plan3d/qualite-3d.ts';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';

/**
 * T120 — au téléphone, sur la démo et hors ligne : aller en avril depuis la 3D, ouvrir « À
 * prévoir », toucher les carottes, lire les grammes ; la caméra reste, les planches sont
 * marquées ; passer la dernière semaine. `CAPTURES=1` écrit les images de docs/suivi/.
 */
const DELAI_MS = 60_000;
const executablePath = process.env.CHROMIUM_PATH;
const DOSSIER_CAPTURES = new URL('../../../docs/suivi/', import.meta.url).pathname;

test.skip(process.env.E2E_DEMO !== '1', 'ne tourne que sur la démo (pnpm e2e:demo)');

test.use({
  viewport: { width: 393, height: 852 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  launchOptions: {
    ...(executablePath ? { executablePath } : {}),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

/** Le prochain avril qui n'a pas commencé, comme la démo. */
function prochainAvril(): number {
  const d = new Date();
  return d.getMonth() < 3 ? d.getFullYear() : d.getFullYear() + 1;
}

const vue = (page: Page) => page.getByTestId(TESTID_3D.vue);
const toile = (page: Page) => page.getByTestId(TESTID_3D.toile);
const temps = (page: Page) => page.getByTestId('temps-3d');
const panneau = (page: Page) => page.getByTestId('a-prevoir-3d');

async function capture(page: Page, nom: string): Promise<void> {
  if (process.env.CAPTURES === '1') await page.screenshot({ path: `${DOSSIER_CAPTURES}${nom}.png` });
}

test('T120 : aller en avril, ouvrir « À prévoir », toucher les carottes, lire les grammes (hors ligne)', async ({ page, context }) => {
  test.setTimeout(240_000);
  const annee = prochainAvril();
  // En plein jour (heure arrêtée à midi et demi) ; les captures en qualité « Belle ».
  const midi = new Date();
  midi.setHours(12, 30, 0, 0);
  await page.clock.setFixedTime(midi);
  if (process.env.CAPTURES === '1') {
    await page.addInitScript((cle) => {
      localStorage.setItem(cle, 'belle');
    }, CLE_REGLAGE_QUALITE);
  }
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: DELAI_MS });
  await context.setOffline(true);
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('barre').first()).toBeVisible({ timeout: DELAI_MS });
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(vue(page)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
  await expect(temps(page)).toContainText(/(janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre) \d{4} · S\d\d/, { timeout: DELAI_MS });
  await expect(toile(page)).toHaveAttribute('data-vol', 'non', { timeout: DELAI_MS });
  const camera = await toile(page).getAttribute('data-camera');
  // Les cultures de la semaine de départ (formes et hauteurs dessinées).
  await expect(toile(page)).toHaveAttribute('data-semaine-plants', /^\d+$/, { timeout: DELAI_MS });
  const cultures = async (): Promise<string> => `${(await toile(page).getAttribute('data-plants')) ?? ''} ${(await toile(page).getAttribute('data-hauteurs-plants')) ?? ''}`;
  const enDecembre = await cultures();

  await capture(page, 'T120-barre');
  // Aller en avril : un tap sur le mois.
  await temps(page).click();
  await page.getByTestId('mois-3d').and(page.locator(`[data-mois="${String(annee)}-04"]`)).click();
  await expect(temps(page)).toContainText(`avril ${String(annee)} · S`, { timeout: DELAI_MS });
  expect(await toile(page).getAttribute('data-camera'), 'la caméra ne bouge pas').toBe(camera);
  // En avril, les plants ont changé avec la saison.
  await expect(toile(page)).toHaveAttribute('data-semaine-plants', (await vue(page).getAttribute('data-semaine')) ?? '', { timeout: DELAI_MS });
  await expect.poll(cultures, { timeout: DELAI_MS, message: 'les cultures dessinées suivent le mois' }).not.toBe(enDecembre);
  // Un seul libellé de temps à l'écran, en bas : la ligne repliée ne redit pas la semaine.
  await expect(page.getByTestId('deplier-3d')).toBeVisible();
  expect((await page.locator('.plan3d-ligne-semaine').boundingBox())?.width ?? 0, 'libellé replié masqué').toBeLessThanOrEqual(1);
  const [bas, scene] = [await temps(page).boundingBox(), await toile(page).boundingBox()];
  expect((bas?.y ?? 0) - (scene?.y ?? 0), 'barre du mois en bas de la scène').toBeGreaterThan((scene?.height ?? 0) * 0.75);

  await page.getByTestId('ouvrir-a-prevoir').click();
  await expect(panneau(page)).toContainText(`avril ${String(annee)}`);
  const carottes = panneau(page).getByTestId('a-prevoir-culture').filter({ hasText: 'Carotte' });
  await expect(carottes).toContainText(/\d+,\d g/, { timeout: DELAI_MS });
  await expect(panneau(page).getByTestId('a-prevoir-culture').filter({ hasText: 'Tomate' })).toContainText(/\d+ mottes à planter \(marge comprise\).*plants maison/);
  await expect(toile(page)).not.toHaveAttribute('data-planches-marquees', '0');
  for (const b of await panneau(page).getByRole('button').all()) expect((await b.boundingBox())?.height ?? 0, 'cible au doigt').toBeGreaterThanOrEqual(44);
  await capture(page, 'T120-a-prevoir');

  await carottes.click();
  await expect(toile(page)).not.toHaveAttribute('data-camera', camera ?? '', { timeout: DELAI_MS });
  await expect(toile(page)).toHaveAttribute('data-vol', 'non', { timeout: DELAI_MS });
  await expect(carottes).toHaveAttribute('aria-pressed', 'true');
  // La culture choisie ressort seule : ses deux planches.
  await expect(toile(page)).toHaveAttribute('data-planches-marquees', '2');
  await page.waitForTimeout(300);
  await capture(page, 'T120-carottes');

  // Panneau fermé : plus de marques.
  await page.getByTestId('fermer-a-prevoir').click();
  await expect(panneau(page)).toHaveCount(0);
  await expect(toile(page)).toHaveAttribute('data-planches-marquees', '0');

  // La dernière semaine de la dernière saison : l'appli le dit et propose de créer la suivante.
  await temps(page).click();
  await capture(page, 'T120-mois');
  await page.getByTestId('mois-3d').last().click();
  for (let i = 0; i < 6 && (await page.getByTestId('saison-absente-3d').count()) === 0; i++) await page.getByTestId('semaine-suivante-3d').click();
  await expect(page.getByTestId('saison-absente-3d')).toContainText('Aucune saison');
  await expect(page.getByTestId('creer-saison-3d')).toBeVisible();
});
