import { expect, test, type Page } from '@playwright/test';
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
import { TESTID_QUALITE } from '../src/ecrans/plan3d/test/contrat-qualite.ts';
import { projeter, versPixel } from '../src/ecrans/plan3d/test/projection.ts';

/**
 * T122b — un tap vise ce qui est AFFICHÉ au moment où le doigt se pose, et rien ne recadre ni ne refait la vue tant qu'il touche
 * l'écran : planter dans la planche voisine serait pire que ne rien faire. Trois mouvements qui pourraient le tromper :
 *   1. la qualité change (toile refaite) pendant que le doigt est posé ;
 *   2. la caméra a bougé mais l'image n'est pas encore dessinée ;
 *   3. un vol est en cours.
 */
const DELAI_MS = 60_000;
const executablePath = process.env.CHROMIUM_PATH;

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
const camera = async (page: Page): Promise<string> => (await toile(page).getAttribute('data-camera')) ?? '';

/** La vue ne dessine plus rien : ce que dit `data-camera` est ce qui est affiché, et le restera. */
async function auRepos(page: Page): Promise<void> {
  let avant = '';
  await expect
    .poll(async () => {
      const n = `${(await toile(page).getAttribute('data-vol')) ?? ''}/${(await toile(page).getAttribute('data-rendus')) ?? ''}`;
      const pareil = n === avant && n.startsWith('non');
      avant = n;
      return pareil;
    }, { timeout: DELAI_MS, intervals: [400] })
    .toBe(true);
}

async function pixelDe(page: Page, v: VolumeScene): Promise<{ x: number; y: number }> {
  const boite = await toile(page).boundingBox();
  if (boite === null) throw new Error('toile sans boîte');
  const champ = Number(await toile(page).getAttribute('data-champ'));
  const p = versPixel(projeter(JSON.parse(await camera(page)) as Pose, champ, boite.width / boite.height, { x: v.x, y: v.hauteur, z: v.z }), boite.width, boite.height);
  return { x: boite.x + p.x, y: boite.y + p.y };
}

/** Ouvre la démo sur la 3D et approche du tunnel 1 ; rend une planche libre du tunnel : celle du milieu, ou la première (au bord). */
async function presDuTunnel(page: Page, bord = false): Promise<VolumeScene> {
  const volumes = await planchesDeLaDemo();
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('barre').first()).toBeVisible({ timeout: DELAI_MS });
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(vue(page)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
  await auRepos(page);
  const planches = volumes.filter((v) => v.culture === null && v.code.startsWith('T1-'));
  const planche = planches[bord ? 0 : Math.floor(planches.length / 2)];
  if (planche === undefined) throw new Error('aucune planche libre dans le tunnel 1');
  const loin = await pixelDe(page, planche);
  await page.touchscreen.tap(loin.x, loin.y);
  await expect(toile(page)).toHaveAttribute('data-vols', '1');
  await auRepos(page);
  await expect(fiche(page)).toHaveCount(0);
  return planche;
}

test('T122b : la qualité change pendant que le doigt est posé : la vue ne bouge pas, et la planche touchée est la bonne', async ({ page }) => {
  test.setTimeout(240_000);
  const planche = await presDuTunnel(page);
  const p = await pixelDe(page, planche);
  const avant = await camera(page);
  await toile(page).evaluate((t) => {
    (t as HTMLElement).dataset.ancienne = 'oui';
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
  // Changement forcé, sans autre geste : ce que fait un verdict de fluidité tombé à ce moment-là.
  await page.getByTestId(TESTID_QUALITE.liste).evaluate((s) => {
    (s as HTMLSelectElement).value = 'belle';
    s.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(1500);
  await expect(toile(page), 'la toile n’est pas refaite sous le doigt').toHaveAttribute('data-ancienne', 'oui');
  expect(await camera(page)).toBe(avant);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(fiche(page)).toHaveAttribute('data-planche', planche.id, { timeout: DELAI_MS });
  // Le doigt levé, la nouvelle qualité s'installe, la fiche reste ouverte.
  await expect(toile(page)).not.toHaveAttribute('data-ancienne', 'oui', { timeout: DELAI_MS });
  await expect(vue(page)).toHaveAttribute('data-qualite', 'belle');
  await expect(fiche(page)).toHaveAttribute('data-planche', planche.id);
});

test('T122b : la caméra a tourné mais l’image n’est pas encore dessinée : le tap vise l’image affichée', async ({ page }) => {
  test.setTimeout(240_000);
  // Au bord : la vue tourne autour du milieu de la zone, qui ne bouge pas à l'écran.
  const planche = await presDuTunnel(page, true);
  const p = await pixelDe(page, planche);
  // Un glissé puis un tap dans la même tâche : aucune image ne peut être dessinée entre les deux.
  await toile(page).evaluate((t, { x, y }) => {
    const e = (type: string, dx: number, boutons: number): void => {
      t.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1, pointerType: 'mouse', button: 0, buttons: boutons, clientX: x + dx, clientY: y }));
    };
    e('pointerdown', 0, 1);
    for (const dx of [40, 80, 120]) e('pointermove', dx, 1);
    e('pointerup', 120, 0);
    e('pointerdown', 0, 1);
    e('pointerup', 0, 0);
  }, p);
  await expect(fiche(page)).toHaveAttribute('data-planche', planche.id, { timeout: DELAI_MS });
});

test('T122b : le doigt posé pendant un vol l’arrête sur ce qui est affiché ; un appui annulé par le système ne choisit rien', async ({ page }) => {
  test.setTimeout(240_000);
  const planche = await presDuTunnel(page);
  const p = await pixelDe(page, planche);
  const cdp = await page.context().newCDPSession(page);
  // Appui annulé (geste du système) : ni fiche, ni vol.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await page.waitForTimeout(500);
  await expect(fiche(page)).toHaveCount(0);
  await expect(toile(page)).toHaveAttribute('data-vols', '1');
  // Un vol part, le doigt se pose avant sa fin.
  await page.getByTestId('vue-ensemble-3d').evaluate((b) => {
    (b as HTMLButtonElement).click();
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
  await expect(toile(page)).toHaveAttribute('data-vol', 'non', { timeout: DELAI_MS });
  await page.waitForTimeout(300);
  const posee = await camera(page);
  await page.waitForTimeout(900);
  expect(await camera(page), 'la vue ne bouge plus sous le doigt').toBe(posee);
  const { position, cible } = JSON.parse(posee) as Pose;
  const distance = Math.hypot(position.x - cible.x, position.y - cible.y, position.z - cible.z);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await page.getByTestId('vue-ensemble-3d').evaluate((b) => {
    (b as HTMLButtonElement).click();
  });
  await auRepos(page);
  const fin = JSON.parse(await camera(page)) as Pose;
  expect(distance, 'arrêté avant la vue d’ensemble').toBeLessThan(Math.hypot(fin.position.x - fin.cible.x, fin.position.y - fin.cible.y, fin.position.z - fin.cible.z) - 1);
});
