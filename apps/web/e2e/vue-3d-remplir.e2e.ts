import { expect, test, type Page } from '@playwright/test';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import { TESTID_FICHE as F } from '../src/ecrans/plan3d/test/contrat-planche.ts';
import { CLE_REGLAGE_QUALITE } from '../src/ecrans/plan3d/qualite-3d.ts';
import { choisirSemaineEnCours } from './semaine-en-cours.ts';

/**
 * T144 — au téléphone, sur la démo et hors ligne : un nombre de plants réparti sur le Tunnel 1, revu dans la 3D,
 * puis « Planter à la suite » depuis la fiche de la planche entamée, et « Annuler ». `CAPTURES=1` écrit les images de docs/suivi/.
 */
const DELAI_MS = 60_000;
const executablePath = process.env.CHROMIUM_PATH;
const DOSSIER_CAPTURES = new URL('../../../docs/suivi/', import.meta.url).pathname;
const ZONE = /Toute la zone Tunnel 1/;

test.skip(process.env.E2E_DEMO !== '1', 'ne tourne que sur la démo (pnpm e2e:demo)');
test.use({
  viewport: { width: 393, height: 852 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  launchOptions: { ...(executablePath ? { executablePath } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
});

const formulaire = (page: Page) => page.getByTestId('formulaire-serie');
const fiche = (page: Page) => page.getByTestId(F.fiche);

async function choisir(page: Page, culture: string): Promise<void> {
  await formulaire(page).getByRole('searchbox', { name: 'Culture' }).fill(culture);
  await formulaire(page).getByTestId('choix-culture').first().click();
}
async function enregistrer(page: Page): Promise<void> {
  await formulaire(page).getByRole('button', { name: 'Planifier la série' }).click();
  const confirmer = page.getByRole('alertdialog').getByRole('button').last();
  if (await confirmer.isVisible().catch(() => false)) await confirmer.click();
  await expect(formulaire(page)).toHaveCount(0, { timeout: DELAI_MS });
}

async function ouvrirFiche(page: Page, id: string): Promise<void> {
  await expect(page.getByTestId(TESTID_3D.toile)).toHaveAttribute('data-vol', 'non', { timeout: DELAI_MS });
  await page.locator(`[data-testid="element-liste-3d"][data-id="${id}"] button`).focus();
  await page.keyboard.press('Enter');
  await expect(fiche(page)).toHaveAttribute('data-planche', id, { timeout: DELAI_MS });
  await expect(page.getByTestId('bande-libre').first()).toBeVisible();
}

test('T144 : des plants répartis sur le Tunnel 1, à leur place dans la 3D, puis « Planter à la suite »', async ({ page, context }) => {
  test.setTimeout(240_000);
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

  await page.getByRole('button', { name: 'Nouvelle série' }).click();
  await choisir(page, 'bat');
  // Il y a trois semaines : les plants se voient aujourd'hui dans la 3D.
  for (let k = 0; k < 3; k += 1) await formulaire(page).getByRole('button', { name: /^Semaine précédente/ }).click();
  await formulaire(page).getByRole('button', { name: ZONE }).click();
  await formulaire(page).getByLabel('Nombre de plants').fill('500');
  // Entamée : une planche avec des plants et encore de la place derrière.
  const apercus = await formulaire(page).getByTestId('apercu-planche').evaluateAll((l) => l.map((e) => ({ id: e.getAttribute('data-emplacement') ?? '', texte: e.textContent })));
  const entamee = apercus.find((x) => x.texte.includes('plants') && x.texte.includes('m libres') && !x.texte.includes('Rien ici'));
  expect(entamee, `une planche entamée : ${JSON.stringify(apercus)}`).toBeDefined();
  const id = entamee?.id ?? '';
  await expect(formulaire(page).getByTestId('resume-plants')).toContainText('500 plants sur');
  if (process.env.CAPTURES === '1') {
    await formulaire(page).getByLabel('Nombre de plants').evaluate((e) => {
      e.scrollIntoView({ block: 'start' });
    });
    await page.screenshot({ path: `${DOSSIER_CAPTURES}T144-remplir.png` });
  }
  await enregistrer(page);
  await page.getByTestId('saisie-annulable').waitFor({ state: 'visible' });

  // La 3D : la fiche de la planche entamée dit ce qui est pris et ce qui reste.
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
  await expect(page.getByTestId(TESTID_3D.toile)).toHaveAttribute('data-vol', 'non', { timeout: DELAI_MS });
  await ouvrirFiche(page, id);
  await expect(page.getByTestId('bande-pris')).not.toHaveCount(0);
  const libre = page.getByTestId('bande-libre').first();
  await expect(libre).toBeVisible();
  const debut = Number(await libre.getAttribute('data-de'));
  expect(debut).toBeGreaterThan(0);
  await expect(page.getByTestId('planter-ici'), 'un seul bouton pour planter').toBeHidden();
  if (process.env.CAPTURES === '1') {
    await page.getByTestId('voir-de-pres').click();
    await expect(page.getByTestId(TESTID_3D.toile)).toHaveAttribute('data-vol', 'non', { timeout: DELAI_MS });
    // Le bandeau « Annuler » et le mode d'emploi s'effacent d'eux-mêmes.
    await expect(page.getByTestId('saisie-annulable')).toHaveCount(0, { timeout: DELAI_MS });
    await page.screenshot({ path: `${DOSSIER_CAPTURES}T144-3d.png`, scale: 'css' });
    await page.getByTestId('remonter-3d').click();
    await ouvrirFiche(page, id);
    await page.screenshot({ path: `${DOSSIER_CAPTURES}T144-fiche.png`, scale: 'css' });
  }

  // « Planter à la suite » : la seconde culture commence où la première s'arrête.
  await page.getByTestId('planter-a-la-suite').click();
  await choisir(page, 'radis');
  // La fiche montre la semaine en cours : c'est elle qu'on plante (midi, comme l'horloge figée).
  await choisirSemaineEnCours(formulaire(page), midi);
  await expect(formulaire(page).getByTestId('conflit-serie')).toHaveCount(0);
  await enregistrer(page);
  await expect(page.getByTestId(F.culture)).toContainText(/Radis/, { timeout: DELAI_MS });
  await expect(page.locator(`[data-testid="bande-pris"][data-de="${String(debut)}"]`)).toHaveCount(1, { timeout: DELAI_MS });
  await page.getByTestId('saisie-annulable').getByRole('button', { name: 'Annuler' }).click();
  await expect(page.locator(`[data-testid="bande-libre"][data-de="${String(debut)}"]`)).toHaveCount(1, { timeout: DELAI_MS });
});
