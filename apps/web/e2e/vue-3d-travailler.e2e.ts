import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { cleTravail, EMPLACEMENT, fermeDuJour, SERIE } from '../src/ecrans/aujourdhui/test/ferme-du-jour.ts';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import { figerJour, JOUR_ESSAIS } from './jour-essais.ts';

/**
 * T148 — au téléphone, hors ligne, en compte `equipier`, sur le build de production : toucher une
 * planche dans la 3D, « Fait » en un tap, « Annuler », une récolte, un traitement. `CAPTURES=1` écrit
 * les images de docs/suivi/.
 */
const DELAI_MS = 60_000;
const executablePath = process.env.CHROMIUM_PATH;
const DOSSIER_CAPTURES = new URL('../../../docs/suivi/', import.meta.url).pathname;

test.skip(process.env.E2E_DEMO === '1', 'ne tourne pas sur la démo');

test.use({
  ...devices['Pixel 7'],
  viewport: { width: 360, height: 780 },
  deviceScaleFactor: 2,
  actionTimeout: 30_000,
  launchOptions: {
    ...(executablePath ? { executablePath } : {}),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const toile = (page: Page) => page.getByTestId(TESTID_3D.toile);
const fiche = (page: Page) => page.getByTestId('fiche-planche');
const bandeau = (page: Page) => page.getByTestId('saisie-annulable');

/** Ouvre la fiche d'une planche par la liste des planches (le même chemin que le doigt sur la toile). */
async function toucherLaPlanche(page: Page, id: string): Promise<void> {
  await page.locator(`[data-testid="element-liste-3d"][data-id="${id}"] button`).dispatchEvent('click');
  await expect(fiche(page)).toHaveAttribute('data-planche', id);
}

/** Numéros des travaux posés sur la planche dans la 3D. */
async function numerosSur(page: Page, id: string): Promise<number> {
  const pastilles = JSON.parse((await toile(page).getAttribute('data-pastilles')) ?? '[]') as { planche: string; numeros: number[] }[];
  return pastilles.find((p) => p.planche === id)?.numeros.length ?? 0;
}

async function assezGrand(bouton: Locator): Promise<void> {
  expect((await bouton.boundingBox())?.height ?? 0, 'au moins 48 px').toBeGreaterThanOrEqual(48);
}

test('T148 : un ouvrier travaille dans la 3D, hors ligne : fait, annuler, récolte, traitement', async ({ page, context }) => {
  test.setTimeout(300_000);
  await figerJour(page);
  await page.goto(`/diagnostic/amorcer.html?jeu=aujourdhui-travaux&date=${JOUR_ESSAIS}&place=1&role=equipier`);
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 120_000 });
  const session = { utilisateurId: fermeDuJour(JOUR_ESSAIS).utilisateurId, email: 'e2e@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) };
  await page.evaluate(([cle, v]) => {
    localStorage.setItem(cle ?? '', v ?? '');
  }, [CLE_SESSION, JSON.stringify(session)]);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: DELAI_MS });
  await context.setOffline(true);

  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('barre').first()).toBeVisible({ timeout: DELAI_MS });
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
  // Il ouvre la 3D sur ses travaux : la pastille est là sans rien cocher, la grelinette du collègue n'y est pas.
  await expect.poll(() => numerosSur(page, EMPLACEMENT.t2p07), { timeout: DELAI_MS }).toBe(2);
  const travaux = Number(await toile(page).getAttribute('data-travaux'));

  await toucherLaPlanche(page, EMPLACEMENT.t2p07);
  const desherbage = page.locator(`[data-testid="travail-planche-tache"][data-cle="${cleTravail(SERIE.tomate, 0, jourMoins(6))}"]`);
  const fait = desherbage.getByRole('button', { name: /^Marquer fait/ });
  await assezGrand(fait);
  // À 360 px, deux travaux sur la planche : « Récolte » et « Traitement » entiers, sans défiler.
  for (const nom of [/^Récolte/, /^Traitement/]) await expect(page.getByTestId('travail-planche').getByRole('button', { name: nom })).toBeInViewport({ ratio: 1 });
  if (process.env.CAPTURES === '1') await page.screenshot({ path: `${DOSSIER_CAPTURES}T148-a-faire.png` });

  // « Fait » en un tap : la planche change d'aspect tout de suite.
  await fait.tap();
  await expect(desherbage).toHaveCount(0);
  await expect.poll(() => numerosSur(page, EMPLACEMENT.t2p07)).toBe(1);
  await expect(bandeau(page)).toBeVisible();
  if (process.env.CAPTURES === '1') {
    // Le bandeau entre en fondu.
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${DOSSIER_CAPTURES}T148-fait.png` });
  }
  const annuler = bandeau(page).getByRole('button', { name: 'Annuler' });
  await assezGrand(annuler);
  await annuler.tap();
  await expect(desherbage).toHaveCount(1);
  await expect.poll(() => numerosSur(page, EMPLACEMENT.t2p07)).toBe(2);
  await expect(toile(page)).toHaveAttribute('data-travaux', String(travaux));

  // Récolte : culture et planche déjà remplies.
  const tomate = page.locator(`[data-testid="travail-planche-culture"][data-cible="${SERIE.tomate}"]`);
  const recolte = tomate.getByRole('button', { name: /Récolte/ });
  await assezGrand(recolte);
  const camera = await toile(page).getAttribute('data-camera');
  await recolte.tap();
  const pave = page.getByRole('dialog', { name: /^Récolte : Tomate/ });
  await expect(pave).toContainText('T2-P07');
  await pave.getByRole('button', { name: '3', exact: true }).tap();
  await pave.getByRole('button', { name: /^Valider/ }).tap();
  await expect(pave).toHaveCount(0);
  await expect(bandeau(page)).toContainText('Récolte notée');
  await bandeau(page).getByRole('button', { name: 'Annuler' }).tap();
  await expect(bandeau(page)).toHaveCount(0);
  // La 3D est à la même place.
  await expect(toile(page)).toHaveAttribute('data-camera', camera ?? '');

  // Traitement : la culture et la planche déjà remplies.
  const traitement = tomate.getByRole('button', { name: /Traitement/ });
  await assezGrand(traitement);
  await traitement.tap();
  const dialogue = page.getByRole('dialog', { name: 'Traitement' });
  await expect(dialogue.getByLabel('T2-P07')).toBeChecked();
  await dialogue.getByLabel('Produit').selectOption({ label: 'Soufre test' });
  await dialogue.getByLabel('Dose', { exact: true }).fill('2');
  await dialogue.getByLabel('Cible').fill('mildiou');
  await dialogue.getByRole('button', { name: 'Enregistrer' }).tap();
  await expect(dialogue).toContainText('Récolte autorisée le');
  await dialogue.getByRole('button', { name: 'Fermer' }).last().tap();
  await expect(tomate).toContainText('Récolte interdite jusqu’au');
  await expect(page.getByTestId(TESTID_3D.vue)).toBeVisible();
});

function jourMoins(n: number): string {
  const d = new Date(`${JOUR_ESSAIS}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}
