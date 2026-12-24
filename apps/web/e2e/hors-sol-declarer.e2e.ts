import { expect, test, type Page } from '@playwright/test';
import { lignesDeLaDemo } from '../src/demo/remplir.ts';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import { TESTID_FICHE as F } from '../src/ecrans/plan3d/test/contrat-planche.ts';

/**
 * T152 — au téléphone, sur la démo et hors ligne : des fraises au sol sur une planche, « Fraises
 * hors-sol ? Le déclarer », les revoir en hauteur dans la 3D, annuler.
 *
 * Contrat en plus de celui de l'écran (src/ecrans/hors-sol/declarer.test.tsx) : la toile 3D porte
 * `data-hors-sol`, la liste JSON (texte) des ids des planches qui montrent un support surélevé.
 * La fiche se choisit au clavier par la liste des planches de la 3D (T119).
 * `CAPTURES=1` écrit les images de docs/suivi/.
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

/** Une planche du tunnel 1 de la démo sans aucune culture : rien d'autre à convertir. */
function plancheNue(): { readonly id: string; readonly code: string } {
  const maintenant = new Date();
  const jour = `${String(maintenant.getFullYear())}-${String(maintenant.getMonth() + 1).padStart(2, '0')}-${String(maintenant.getDate()).padStart(2, '0')}`;
  const tables = new Map(lignesDeLaDemo(jour, maintenant));
  const occupees = new Set((tables.get('occupation') ?? []).map((o) => o.emplacement_id));
  const p = (tables.get('emplacement') ?? []).find((e) => e.sorte === 'planche' && String(e.code).startsWith('T1-') && !occupees.has(e.id));
  if (p === undefined) throw new Error('démo sans planche nue en T1');
  return { id: String(p.id), code: String(p.code) };
}

const toile = (page: Page) => page.getByTestId(TESTID_3D.toile);
const fiche = (page: Page) => page.getByTestId(F.fiche);
const horsSol = async (page: Page): Promise<string[]> => JSON.parse((await toile(page).getAttribute('data-hors-sol')) ?? '[]') as string[];

async function capture(page: Page, nom: string): Promise<void> {
  if (process.env.CAPTURES === '1') await page.screenshot({ path: `${DOSSIER_CAPTURES}${nom}.png` });
}

test('T152 : du bouton jusqu’aux fraises en hauteur dans la 3D, puis annuler (hors ligne)', async ({ page, context }) => {
  test.setTimeout(240_000);
  const planche = plancheNue();
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: DELAI_MS });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('barre').first()).toBeVisible({ timeout: DELAI_MS });
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
  await context.setOffline(true);

  // La fiche de la planche nue, par la liste des planches (au clavier).
  const entree = page.locator(`[data-testid="element-liste-3d"][data-id="${planche.id}"] button`);
  await entree.focus();
  await page.keyboard.press('Enter');
  await expect(fiche(page)).toHaveAttribute('data-planche', planche.id, { timeout: DELAI_MS });

  // Des fraisiers au sol.
  await page.getByTestId('fiche-perenne').click();
  const saisie = page.getByRole('dialog').last();
  await saisie.getByLabel('Culture', { exact: true }).selectOption({ label: 'Fraise' });
  const annee = saisie.getByLabel('Année de plantation');
  if ((await annee.inputValue()) === '') await annee.fill(String(new Date().getFullYear() - 1));
  await saisie.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByTestId('plantation-notee')).toBeVisible({ timeout: DELAI_MS });
  await saisie.getByRole('button', { name: 'Fermer' }).last().click();
  await expect(page.getByTestId(F.culture)).toContainText('Fraise', { timeout: DELAI_MS });
  await expect.poll(async () => (await horsSol(page)).includes(planche.id), { timeout: DELAI_MS }).toBe(false);

  const bouton = page.getByTestId('fiche-hors-sol');
  await expect(bouton).toHaveText('Fraises hors-sol ? Le déclarer');
  expect((await bouton.boundingBox())?.height ?? 0, 'cible au doigt').toBeGreaterThanOrEqual(44);
  await bouton.tap();
  const declaration = page.getByRole('dialog', { name: /hors-sol/i });
  await expect(declaration.getByLabel(`Pains de ${planche.code}`)).not.toHaveValue('', { timeout: DELAI_MS });
  await expect(declaration.getByLabel('Plants par pain')).toHaveValue('12');
  await expect(page.getByTestId('apercu-hors-sol')).toContainText('pains');
  await page.getByTestId('apercu-hors-sol').scrollIntoViewIfNeeded();
  await capture(page, 'T152-apercu');
  await declaration.getByRole('button', { name: /^Déclarer/ }).tap();

  await expect(declaration).toHaveCount(0, { timeout: DELAI_MS });
  await expect.poll(async () => (await horsSol(page)).includes(planche.id), { timeout: DELAI_MS }).toBe(true);
  await expect(page.getByTestId(F.culture)).toContainText('Fraise');

  await page.getByTestId('saisie-annulable').getByRole('button', { name: 'Annuler' }).tap();
  await expect.poll(async () => (await horsSol(page)).includes(planche.id), { timeout: DELAI_MS }).toBe(false);
  await expect(page.getByTestId(F.culture)).toContainText('Fraise');
});
