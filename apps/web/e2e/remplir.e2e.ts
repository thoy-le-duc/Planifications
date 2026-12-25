import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { EMPLACEMENT, fermeSerie, SAISON, VARIETE } from '../src/ecrans/serie/test/ferme-serie.ts';
import { decrireSerie, jugerSerie, ralentirCpu, REPETITIONS_MESURE, repeterMesure } from './outils.ts';
import { suivreTemoin } from './temoin.ts';

// T153 : témoin de machine avant et après chaque essai, écrit dans le résumé du job.
suivreTemoin();

/**
 * T144 — au téléphone, hors ligne, CPU ×4 : « j'ai 400 plants » sur le Tunnel 2 (deux planches de 30 m
 * libres, une prise par des fraises), aperçu, confirmation de ce qui ne rentre pas, barres sur le plan,
 * « Annuler » ; puis l'aperçu sur la grande ferme (240 planches, 2 400 occupations) en moins de 300 ms.
 * Batavia d'été : 3 rangs tous les 30 cm, 300 plants par planche de 30 m.
 */
const BUDGET_APERCU_MS = 300;

test.use({ actionTimeout: 15_000 });

async function ouvrir(page: Page, context: BrowserContext, jeu: string): Promise<void> {
  const ferme = fermeSerie();
  await page.goto(`/diagnostic/amorcer.html?${jeu}`);
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 90_000 });
  await page.goto('/');
  await page.evaluate(
    ([cle, valeur]) => {
      localStorage.setItem(cle, valeur);
    },
    [CLE_SESSION, JSON.stringify({ utilisateurId: ferme.utilisateurId, email: 'theophane@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) })] as const,
  );
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 30_000 });
  await context.setOffline(true);
  await ralentirCpu(page);
  await page.reload();
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 30_000 });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('plan-defilement')).toBeVisible({ timeout: 30_000 });
  await page.getByLabel('Saison').selectOption(SAISON.s2027);
}

/** « Nouvelle série » de batavia, semaine proposée remplacée par juillet (planches libres). */
async function batavia(page: Page) {
  await page.getByRole('button', { name: 'Nouvelle série' }).click();
  const f = page.getByRole('dialog', { name: 'Nouvelle série' });
  await f.getByLabel('Culture').fill('bat');
  await f.locator(`[data-testid="choix-culture"][data-variete="${VARIETE.grenobloise}"]`).click();
  await f.getByTestId('selecteur-semaine').getByRole('button', { name: /^Choisir la semaine/ }).click();
  await page.getByRole('dialog', { name: /^Choisir la semaine/ }).locator('[data-testid="choix-semaine"][data-semaine="2027-W30"]').click();
  return f;
}

test('T144 : 700 plants sur le Tunnel 2, aperçu, ce qui ne rentre pas, puis « Annuler »', async ({ page, context }) => {
  test.setTimeout(180_000);
  await ouvrir(page, context, 'jeu=serie');
  const f = await batavia(page);
  await f.getByRole('button', { name: /Toute la zone Tunnel 2/ }).click();
  await f.getByLabel('Nombre de plants').fill('700');
  await expect(f.getByTestId('apercu-manquants')).toContainText('100 plants ne rentrent pas');
  await expect(f.locator(`[data-testid="apercu-planche"][data-emplacement="${EMPLACEMENT.t2p01}"]`)).toContainText('300 plants');
  await expect(f.getByTestId('bande-planche')).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'pas de défilement horizontal').toBeLessThanOrEqual(0);
  if (process.env.CAPTURES === '1') await page.screenshot({ path: new URL('../../../docs/suivi/T144-remplir.png', import.meta.url).pathname });
  await f.getByRole('button', { name: 'Planifier la série' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Planter quand même' }).click();
  // La batavia de printemps de T2-P02 : l'alerte de rotation demande aussi sa confirmation.
  const rotation = page.getByRole('alertdialog');
  if (await rotation.isVisible().catch(() => false)) await rotation.getByRole('button').last().click();
  await expect(f).toHaveCount(0);
  const ligne = (id: string) => page.locator(`[data-testid="ligne-plan"][data-sorte="emplacement"][data-id="${id}"]`);
  await expect(ligne(EMPLACEMENT.t2p01).getByTestId('barre').filter({ hasText: 'Batavia' })).toHaveCount(1);
  const annulable = page.getByTestId('saisie-annulable');
  await expect(annulable).toContainText('Batavia');
  await annulable.getByRole('button', { name: 'Annuler' }).click();
  await expect(ligne(EMPLACEMENT.t2p01).getByTestId('barre').filter({ hasText: 'Batavia' })).toHaveCount(0);
});

test('T144 : grande ferme, aperçu du remplissage en moins de 300 ms (CPU ×4), médiane de 5', async ({ page, context }) => {
  test.setTimeout(300_000);
  await ouvrir(page, context, 'jeu=serie&grande=1');
  const f = await batavia(page);
  await f.getByRole('button', { name: /Toute la zone Grand champ/ }).click();
  const champ = f.getByLabel('Nombre de plants');
  const serie = await repeterMesure(REPETITIONS_MESURE, async (i) => {
    await champ.fill('');
    await expect(f.getByTestId('apercu-planche')).toHaveCount(0);
    const debut = await page.evaluate(() => performance.now());
    // 300 plants par planche : 60 000 et plus, pour que les 240 planches se calculent.
    const n = 60_000 + i * 300;
    await champ.fill(String(n));
    await page.waitForFunction(() => document.querySelector('[data-testid="apercu-planche"]') !== null, undefined, { polling: 'raf' });
    return (await page.evaluate(() => performance.now())) - debut;
  });
  console.log(decrireSerie('aperçu du remplissage, 240 planches', serie, BUDGET_APERCU_MS));
  expect(jugerSerie(serie, BUDGET_APERCU_MS).raisons).toEqual([]);
});
