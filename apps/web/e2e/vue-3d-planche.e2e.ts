import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { creerPorte, SCHEMA_LOCAL, TABLES_LOCALES, type NomTableLocale } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire } from '../../../packages/sync/src/test/base-memoire.ts';
import { lignesDeLaDemo } from '../src/demo/remplir.ts';
import { FERME_DEMO, UTILISATEUR_DEMO } from '../src/demo/identite.ts';
import { chargerPlan, chargerSaisons, saisonParDefaut } from '../src/ecrans/plan/calculs.ts';
import { versScene, type VolumeScene } from '../src/ecrans/plan3d/scene.ts';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import type { Pose } from '../src/ecrans/plan3d/test/contrat-camera.ts';
import { TESTID_FICHE as F } from '../src/ecrans/plan3d/test/contrat-planche.ts';
import { projeter, versPixel } from '../src/ecrans/plan3d/test/projection.ts';
import { CLE_REGLAGE_QUALITE } from '../src/ecrans/plan3d/qualite-3d.ts';
import { cocherCalques } from './calques-3d.ts';
import { choisirSemaineEnCours } from './semaine-en-cours.ts';

/**
 * T119 — au téléphone, sur la démo et hors ligne : toucher une planche libre, planter des radis,
 * revoir la 3D avec les radis, annuler. `CAPTURES=1` écrit les images de docs/suivi/.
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

/** Les planches de la démo, calculées sous Node comme la vue les calcule. */
async function planchesDeLaDemo(): Promise<readonly VolumeScene[]> {
  const maintenant = new Date();
  const jour = `${String(maintenant.getFullYear())}-${String(maintenant.getMonth() + 1).padStart(2, '0')}-${String(maintenant.getDate()).padStart(2, '0')}`;
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  try {
    for (const [table, lignes] of lignesDeLaDemo(jour, maintenant)) {
      const colonnes = ['id', ...Object.keys(TABLES_LOCALES[table as NomTableLocale])];
      await base.writeTransaction(async (tx) => {
        for (const l of lignes) await tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, colonnes.map((c) => l[c] ?? null));
      });
    }
    const porte = creerPorte(base, { utilisateurId: UTILISATEUR_DEMO as Id<'Utilisateur'>, fermeId: FERME_DEMO as Id<'Ferme'> });
    const saison = saisonParDefaut(await chargerSaisons(porte, FERME_DEMO), jour);
    if (saison === null) throw new Error('démo sans saison');
    const plan = await chargerPlan(porte, FERME_DEMO, { saison, aujourdhui: jour });
    return versScene(plan, plan.semaineCourante ?? 0).volumes;
  } finally {
    base.fermer();
  }
}

const vue = (page: Page) => page.getByTestId(TESTID_3D.vue);
const toile = (page: Page) => page.getByTestId(TESTID_3D.toile);
const fiche = (page: Page) => page.getByTestId(F.fiche);

async function pose(page: Page): Promise<Pose> {
  return JSON.parse((await toile(page).getAttribute('data-camera')) ?? 'null') as Pose;
}

/** Pixel de la page où tombe le centre d'une planche, avec la caméra du moment. */
async function pixelDe(page: Page, v: VolumeScene): Promise<{ x: number; y: number; libre: boolean }> {
  const boite = await toile(page).boundingBox();
  if (boite === null) throw new Error('toile sans boîte');
  const champ = Number(await toile(page).getAttribute('data-champ'));
  const p = versPixel(projeter(await pose(page), champ, boite.width / boite.height, { x: v.x, y: v.hauteur, z: v.z }), boite.width, boite.height);
  const point = { x: boite.x + p.x, y: boite.y + p.y };
  // Rien de touchable (bouton, repère) ne doit être devant ce point.
  const libre = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.getAttribute('data-testid') === 'toile-3d', [point.x, point.y] as const);
  return { ...point, libre };
}

const immobile = async (page: Page): Promise<void> => {
  await expect(toile(page)).toHaveAttribute('data-vol', 'non', { timeout: DELAI_MS });
  await page.waitForTimeout(150);
};

/**
 * T122b : la dernière image demandée est à l'écran. Une image demandée avant cet appel est dessinée au plus tard à la première des deux
 * images de l'écran attendues ici : la caméra lue ensuite est celle qu'on voit, et le restera.
 */
const imageAffichee = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((fini) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            fini();
          });
        });
      }),
  );

async function capture(page: Page, nom: string): Promise<void> {
  if (process.env.CAPTURES === '1') await page.screenshot({ path: `${DOSSIER_CAPTURES}${nom}.png` });
}

/** Ouvre la démo sur la 3D, hors ligne, en plein jour (l'heure du téléphone est arrêtée à midi et demi). */
async function ouvrirLa3d(page: Page, context: BrowserContext): Promise<void> {
  const midi = new Date();
  midi.setHours(12, 30, 0, 0);
  await page.clock.setFixedTime(midi);
  // Les captures se font en qualité « Belle ».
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
  await immobile(page);
}

/** La première planche libre du tunnel 1 que rien ne masque. */
async function plancheLibre(page: Page, volumes: readonly VolumeScene[]): Promise<VolumeScene> {
  for (const v of volumes.filter((x) => x.culture === null && x.code.startsWith('T1-'))) if ((await pixelDe(page, v)).libre) return v;
  throw new Error('aucune planche libre touchable');
}

test('T119 : toucher une planche libre, planter des radis, les revoir dans la 3D, annuler (hors ligne)', async ({ page, context }) => {
  test.setTimeout(240_000);
  const volumes = await planchesDeLaDemo();
  await ouvrirLa3d(page, context);
  const semaine = await vue(page).getAttribute('data-semaine');

  // De loin : le tap sur une planche libre vole vers sa zone, sans rien choisir.
  const planche = await plancheLibre(page, volumes);
  const loin = await pixelDe(page, planche);
  await page.touchscreen.tap(loin.x, loin.y);
  await expect(toile(page)).toHaveAttribute('data-vols', '1');
  await immobile(page);
  await expect(fiche(page)).toHaveCount(0);

  // De près : la planche s'allume et sa fiche s'ouvre sans la cacher.
  const pres = await pixelDe(page, planche);
  await page.touchscreen.tap(pres.x, pres.y);
  await expect(fiche(page)).toBeVisible({ timeout: DELAI_MS });
  const choisie = await fiche(page).getAttribute('data-planche');
  const touchee = volumes.find((v) => v.id === choisie);
  if (touchee === undefined) throw new Error('fiche d’une planche inconnue');
  expect(touchee.id, 'la planche touchée').toBe(planche.id);
  await expect(toile(page)).toHaveAttribute('data-planche-choisie', planche.id);
  await expect(page.getByTestId(F.libre)).toContainText('Libre');
  await immobile(page);
  const boiteFiche = await fiche(page).boundingBox();
  expect((await pixelDe(page, planche)).y, 'planche au-dessus de la fiche').toBeLessThan(boiteFiche?.y ?? 0);
  for (const id of [F.planter, F.fermer]) {
    const b = await page.getByTestId(id).boundingBox();
    expect(Math.min(b?.width ?? 0, b?.height ?? 0), `cible ${id}`).toBeGreaterThanOrEqual(44);
  }
  await capture(page, 'T119-fiche');

  // Glisser ne choisit rien.
  await page.getByTestId(F.fermer).click();
  await expect(fiche(page)).toHaveCount(0);
  await expect(toile(page)).toHaveAttribute('data-planche-choisie', '');
  const depart = await pixelDe(page, planche);
  await page.mouse.move(depart.x, depart.y);
  await page.mouse.down();
  await page.mouse.move(depart.x + 60, depart.y, { steps: 5 });
  await page.mouse.up();
  await expect(fiche(page)).toHaveCount(0);

  // « Planter ici » : le formulaire existant, prérempli.
  await imageAffichee(page);
  const retour = await pixelDe(page, planche);
  await page.touchscreen.tap(retour.x, retour.y);
  await expect(fiche(page)).toHaveAttribute('data-planche', planche.id);
  await immobile(page);
  const avant = await toile(page).getAttribute('data-camera');
  await page.getByTestId(F.planter).click();
  const formulaire = page.getByTestId('formulaire-serie');
  await expect(formulaire.locator(`[data-testid="emplacement-serie"][data-emplacement="${planche.id}"]`)).toBeVisible({ timeout: DELAI_MS });

  // Fermé sans enregistrer : la 3D n'a pas bougé.
  await page.keyboard.press('Escape');
  await expect(formulaire).toHaveCount(0);
  expect(await toile(page).getAttribute('data-camera')).toBe(avant);

  await page.getByTestId(F.planter).click();
  await formulaire.getByRole('searchbox', { name: 'Culture' }).fill('radis');
  // Une variété au poids de mille graines renseigné : les grammes s'affichent.
  await formulaire.getByTestId('choix-culture').filter({ hasText: 'Flamboyant' }).click();
  // La 3D montre la semaine en cours : c'est elle qu'on plante.
  await choisirSemaineEnCours(formulaire);
  await formulaire.getByRole('button', { name: 'Planifier la série' }).click();
  const confirmer = page.getByRole('alertdialog').getByRole('button').last();
  if (await confirmer.isVisible().catch(() => false)) await confirmer.click();
  await expect(formulaire).toHaveCount(0, { timeout: DELAI_MS });

  await expect(vue(page)).toHaveAttribute('data-semaine', semaine ?? '');
  expect(await toile(page).getAttribute('data-camera'), 'même endroit').toBe(avant);
  await expect(page.getByTestId(F.culture)).toContainText('Radis', { timeout: DELAI_MS });
  await expect(page.getByTestId(F.besoins)).toBeVisible();
  await expect(page.locator('[data-testid="besoin"][data-cle="poidsDg"]')).toContainText('g de semences');
  const bandeau = page.getByTestId('saisie-annulable');
  await expect(bandeau).toBeVisible();
  // Rien de coupé : les besoins tiennent entiers dans la fiche, au-dessus du bouton.
  expect(await fiche(page).locator('.fiche-corps').evaluate((c) => c.scrollHeight - c.clientHeight), 'fiche coupée').toBeLessThanOrEqual(0);
  await capture(page, 'T119-plante');

  await bandeau.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByTestId(F.libre)).toContainText('Libre', { timeout: DELAI_MS });
  await expect(page.getByTestId(F.culture)).toHaveCount(0);
});

test('T119 : le doigt qui tremble choisit quand même ; une seule fiche ; la liste des planches ouvre la fiche au clavier', async ({ page, context }) => {
  test.setTimeout(240_000);
  const volumes = await planchesDeLaDemo();
  await ouvrirLa3d(page, context);
  const planche = await plancheLibre(page, volumes);
  const loin = await pixelDe(page, planche);
  await page.touchscreen.tap(loin.x, loin.y);
  await immobile(page);

  const doigts = await context.newCDPSession(page);
  const glisser = async (de: { x: number; y: number }, dx: number) => {
    await doigts.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: de.x, y: de.y }] });
    await doigts.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: de.x + dx, y: de.y }] });
    await doigts.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await glisser(await pixelDe(page, planche), 30);
  await expect(fiche(page)).toHaveCount(0);
  await immobile(page);
  await glisser(await pixelDe(page, planche), 8);
  await expect(fiche(page)).toHaveAttribute('data-planche', planche.id);

  // Une fiche de vanne ouverte par-dessus : la fiche de la planche se ferme, et l'inverse.
  await page.getByTestId(F.fermer).click();
  await cocherCalques(page, 'Vannes');
  const vanne = page.getByTestId('repere-vanne-3d').first();
  await vanne.dispatchEvent('click');
  await expect(page.getByTestId('fiche-vanne-3d')).toBeVisible();

  // Au clavier, depuis la liste des planches (l'alternative à la toile) : la fiche s'ouvre et c'est annoncé.
  const ligne = page.locator(`[data-testid="element-liste-3d"][data-id="${planche.id}"] button`);
  await ligne.focus();
  await page.keyboard.press('Enter');
  await expect(fiche(page)).toHaveAttribute('data-planche', planche.id);
  await expect(page.getByTestId('fiche-vanne-3d')).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: `Fiche de la planche ${planche.code}` })).toHaveCount(1);
  await expect(page.getByTestId(F.fermer)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(fiche(page)).toHaveCount(0);
  await expect(ligne).toBeFocused();
});
