import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import type { Pose } from '../src/ecrans/plan3d/test/contrat-camera.ts';
import { TESTID_A_PIED as A } from '../src/ecrans/plan3d/test/contrat-allee.ts';
import { TESTID_FICHE as F } from '../src/ecrans/plan3d/test/contrat-planche.ts';
import { cocherCalques } from './calques-3d.ts';
import { JOUR_ESSAIS } from './jour-essais.ts';
import { CLE_REGLAGE_QUALITE } from '../src/ecrans/plan3d/qualite-3d.ts';

/**
 * T122c — au téléphone, sur la démo : planche → « Voir de près » → avancer → toucher une planche →
 * remonter. `CAPTURES=1` écrit les images de docs/suivi/ (iPhone 15, qualité « Belle »).
 */
const DELAI_MS = 60_000;
const CAPTURES = process.env.CAPTURES === '1';
const executablePath = process.env.CHROMIUM_PATH;
const DOSSIER_CAPTURES = new URL('../../../docs/suivi/', import.meta.url).pathname;

test.skip(process.env.E2E_DEMO !== '1', 'ne tourne que sur la démo (pnpm e2e:demo)');
test.use({
  viewport: { width: 393, height: 852 },
  deviceScaleFactor: CAPTURES ? 3 : 2,
  isMobile: true,
  hasTouch: true,
  launchOptions: {
    ...(executablePath ? { executablePath } : {}),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const toile = (page: Page) => page.getByTestId(TESTID_3D.toile);
/** La dernière image demandée est à l'écran (T122b, comme ./vue-3d-planche.e2e.ts) : la caméra lue ensuite est celle qu'on voit. */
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
const pose = async (page: Page): Promise<Pose> => {
  await imageAffichee(page);
  return JSON.parse((await toile(page).getAttribute('data-camera')) ?? 'null') as Pose;
};
const ecart = (a: Pose, b: Pose): number => Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
const immobile = async (page: Page): Promise<void> => {
  await expect(toile(page)).toHaveAttribute('data-vol', 'non', { timeout: DELAI_MS });
  await page.waitForTimeout(300);
};
const capture = async (page: Page, nom: string): Promise<void> => {
  if (CAPTURES) await page.screenshot({ path: `${DOSSIER_CAPTURES}T122c-${nom}.png`, timeout: DELAI_MS });
};

async function ouvrirLa3d(page: Page, semaine?: number): Promise<void> {
  // T190 : au jour des essais, pas à celui de la machine (la démo se calcule depuis la date).
  const midi = new Date(`${JOUR_ESSAIS}T12:00:00`);
  midi.setHours(12, 30, 0, 0);
  await page.clock.setFixedTime(midi);
  if (CAPTURES) {
    await page.addInitScript((cle) => {
      localStorage.setItem(cle, 'belle');
    }, CLE_REGLAGE_QUALITE);
  }
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('barre').first()).toBeVisible({ timeout: DELAI_MS });
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
  if (semaine !== undefined) {
    await page.getByTestId('deplier-3d').click();
    await page.getByTestId('curseur-semaine').fill(String(semaine));
    await page.getByTestId('replier-3d').click();
  }
  await immobile(page);
}

/** Ouvre la fiche d'une planche par la liste, puis « Voir de près ». */
async function descendre(page: Page, code: string): Promise<void> {
  await page.locator('[data-testid="element-liste-3d"]').filter({ hasText: code }).first().locator('button').dispatchEvent('click');
  await expect(page.getByTestId(F.fiche)).toBeVisible({ timeout: DELAI_MS });
  await immobile(page);
  const bouton = page.getByTestId(A.voir);
  const b = await bouton.boundingBox();
  expect(Math.min(b?.width ?? 0, b?.height ?? 0), 'cible « Voir de près »').toBeGreaterThanOrEqual(44);
  await bouton.tap();
  await expect(toile(page)).toHaveAttribute('data-a-pied', 'oui');
  await immobile(page);
  expect((await pose(page)).position.y).toBeCloseTo(1.65, 2);
}

async function glisser(page: Page, context: BrowserContext, dx: number, dy: number, tenuMs = 0): Promise<void> {
  const doigts = await context.newCDPSession(page);
  const [x, y] = [196, 500];
  await doigts.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 8; i += 1) await doigts.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }] });
  if (tenuMs > 0) await page.waitForTimeout(tenuMs);
  await doigts.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(200);
}

test('T122c : voir de près, regarder, avancer, toucher une planche, remonter', async ({ page, context }) => {
  test.setTimeout(240_000);
  await ouvrirLa3d(page);
  const enHaut = await pose(page);
  await descendre(page, 'T1-');
  await expect(page.getByTestId(F.fiche)).toHaveCount(0);

  // Tourner la tête : la caméra ne se déplace pas, aucune fiche ne s'ouvre.
  const a = await pose(page);
  await glisser(page, context, 120, 0);
  const b = await pose(page);
  expect(ecart(a, b)).toBeLessThan(0.001);
  expect(Math.hypot(a.cible.x - b.cible.x, a.cible.z - b.cible.z)).toBeGreaterThan(0.5);
  await expect(page.getByTestId(F.fiche)).toHaveCount(0);
  await glisser(page, context, -120, 0);

  // Avancer, et s'arrêter dès que le doigt se lève.
  await glisser(page, context, 0, -200, 900);
  const c = await pose(page);
  expect(ecart(b, c)).toBeGreaterThan(1);
  expect(c.position.y).toBeCloseTo(1.65, 2);
  await page.waitForTimeout(400);
  expect(ecart(c, await pose(page))).toBe(0);

  // Toucher la planche à côté : sa fiche, comme d'en haut ; la caméra ne bouge pas ; « Remonter » reste à portée.
  let ouverte = false;
  for (const [x, y] of [[196, 560], [120, 560], [280, 560], [60, 600], [330, 600]] as const) {
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(300);
    ouverte = (await page.getByTestId(F.fiche).count()) > 0;
    if (ouverte) break;
  }
  expect(ouverte, 'fiche ouverte au sol').toBe(true);
  expect(ecart(c, await pose(page))).toBe(0);
  await capture(page, 'fiche-au-sol');
  const remonter = page.getByTestId(A.remonter);
  const boite = await remonter.boundingBox();
  expect(Math.min(boite?.width ?? 0, boite?.height ?? 0), 'cible « Remonter »').toBeGreaterThanOrEqual(44);
  await remonter.tap();
  await expect(toile(page)).not.toHaveAttribute('data-a-pied', 'oui');
  await immobile(page);
  expect((await pose(page)).position.y).toBeCloseTo(enHaut.position.y, 0);
  await expect(remonter).toHaveCount(0);

  // Le bouton retour du téléphone remonte aussi, sans quitter la 3D.
  await descendre(page, 'T1-');
  await page.evaluate(() => {
    window.history.back();
  });
  await expect(toile(page)).not.toHaveAttribute('data-a-pied', 'oui');
  await immobile(page);
  await expect(page.getByTestId(TESTID_3D.vue)).toBeVisible();
  expect((await pose(page)).position.y).toBeCloseTo(enHaut.position.y, 0);
});

test('T122c : au sol, ni une autre semaine ni une autre qualité ne déplacent ; animations réduites : aucun vol', async ({ page }) => {
  test.setTimeout(240_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ouvrirLa3d(page);
  // Tout passage de `data-vol` à « oui » serait un vol.
  await toile(page).evaluate((t) => {
    new MutationObserver(() => {
      if (t.dataset.vol === 'oui') document.body.dataset.volVu = 'oui';
    }).observe(t, { attributeFilter: ['data-vol'] });
  });
  await descendre(page, 'PC-');
  expect(await page.evaluate(() => document.body.dataset.volVu)).toBeUndefined();
  const avant = await pose(page);
  await page.getByTestId('deplier-3d').click();
  await page.getByTestId('curseur-semaine').fill('50');
  await page.getByTestId('plus-3d').click();
  const rendu = await page.getByTestId(TESTID_3D.vue).getAttribute('data-qualite');
  await page.getByTestId('qualite-3d').selectOption(rendu === 'belle' ? 'champ' : 'belle');
  await expect(page.getByTestId(TESTID_3D.vue)).not.toHaveAttribute('data-qualite', rendu ?? '');
  await expect(toile(page)).toHaveAttribute('data-camera', /position/, { timeout: DELAI_MS });
  await expect.poll(async () => ecart(avant, await pose(page)), { timeout: DELAI_MS }).toBeLessThan(0.001);
  expect((await pose(page)).position.y).toBeCloseTo(1.65, 2);
  await expect(toile(page)).toHaveAttribute('data-a-pied', 'oui');

  // « Voir de près » dans la fiche d'une serre : dedans, sur une autre place.
  await page.getByTestId('plus-3d').click();
  await page.getByTestId('replier-3d').click();
  await cocherCalques(page, 'Noms');
  await page.locator('[data-testid="repere-abri-3d"][aria-label^="Tunnel 1"]').dispatchEvent('click');
  await page.getByTestId('fiche-abri-3d').getByTestId(A.voir).tap();
  await expect.poll(async () => ecart(avant, await pose(page)), { timeout: DELAI_MS }).toBeGreaterThan(5);
  expect((await pose(page)).position.y).toBeCloseTo(1.65, 2);
  expect(await page.evaluate(() => document.body.dataset.volVu)).toBeUndefined();

  // « Plan » referme la 3D, et l'historique revient où il était.
  await page.getByTestId('retour-2d').click();
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => JSON.stringify(window.history.state))).not.toContain('planifAPied');
});

test('T122c : un geste pendant la remontée ne fige pas la vue ; sous serre, un fondu ; à 320 px, « Remonter » ne chevauche rien', async ({ page }) => {
  test.setTimeout(240_000);
  await ouvrirLa3d(page);
  const enHaut = await pose(page);
  // Le fondu est bref : on note son passage.
  await page.evaluate((id) => {
    new MutationObserver(() => {
      if (document.querySelector(`[data-testid="${id}"]`) !== null) document.body.dataset.fonduVu = 'oui';
    }).observe(document.body, { childList: true, subtree: true });
  }, A.fondu);
  await descendre(page, 'PC-');
  expect(await page.evaluate(() => document.body.dataset.fonduVu)).toBeUndefined();

  await page.setViewportSize({ width: 320, height: 640 });
  const boites = await Promise.all([page.getByTestId(A.remonter), page.getByTestId('retour-2d'), page.getByTestId('afficher-3d')].map((l) => l.boundingBox()));
  const [r] = boites;
  for (const b of boites.slice(1)) {
    if (r === undefined || r === null || b === null) throw new Error('bouton absent');
    expect(r.x + r.width <= b.x || b.x + b.width <= r.x || r.y + r.height <= b.y || b.y + b.height <= r.y, 'boutons séparés').toBe(true);
  }
  await page.setViewportSize({ width: 393, height: 852 });
  await page.waitForTimeout(500);

  // Un doigt glisse, puis pince, pendant que la caméra monte.
  await page.evaluate(
    async ([remonter, id]) => {
      document.querySelector<HTMLElement>(`[data-testid="${remonter}"]`)?.click();
      await new Promise((fini) => setTimeout(fini, 80));
      const t = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
      const evenement = (type: string, pointerId: number, clientY: number) => t?.dispatchEvent(new PointerEvent(type, { pointerId, pointerType: 'touch', isPrimary: pointerId === 1, button: 0, clientX: 150 + pointerId * 40, clientY, bubbles: true }));
      evenement('pointerdown', 1, 400);
      evenement('pointermove', 1, 300);
      evenement('pointerdown', 2, 500);
      evenement('pointermove', 2, 600);
      evenement('pointerup', 1, 300);
      evenement('pointerup', 2, 600);
    },
    [A.remonter, TESTID_3D.toile] as const,
  );
  await immobile(page);
  expect((await pose(page)).position.y, 'la remontée va au bout').toBeCloseTo(enHaut.position.y, 0);

  await descendre(page, 'T1-');
  expect(await page.evaluate(() => document.body.dataset.fonduVu)).toBe('oui');
  await expect(page.getByTestId(A.fondu)).toHaveCount(0);
});

/** Rien de ce qui est affiché parmi `reperes` ne se recouvre, et tout tient dans l'écran. */
async function sansRecouvrement(page: Page, reperes: readonly string[], cas: string): Promise<void> {
  const boites: { readonly nom: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number }[] = [];
  for (const nom of reperes) {
    const e = page.locator(nom);
    if ((await e.count()) === 0 || !(await e.first().isVisible())) continue;
    const b = await e.first().boundingBox();
    if (b !== null) boites.push({ nom, ...b });
  }
  const largeur = page.viewportSize()?.width ?? 0;
  boites.forEach((a, i) => {
    expect(a.x >= -0.5 && a.x + a.width <= largeur + 0.5, `${cas} : ${a.nom} dans l’écran`).toBe(true);
    for (const b of boites.slice(i + 1)) {
      const separes = a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5;
      expect(separes, `${cas} : ${a.nom} et ${b.nom}`).toBe(true);
    }
  });
}

test('T122c et T120 : au sol, ni la barre du mois ni « À prévoir » ne cachent « Remonter » ou la fiche ; une culture à prévoir fait remonter, puis voler vers ses planches', async ({ page }) => {
  test.setTimeout(300_000);
  await ouvrirLa3d(page);
  await expect(page.getByTestId('temps-3d')).toBeVisible({ timeout: DELAI_MS });
  await descendre(page, 'PC-');
  const reperes = [A.remonter, 'retour-2d', 'afficher-3d', 'semaine-precedente-3d', 'temps-3d', 'semaine-suivante-3d', 'ouvrir-a-prevoir', 'deplier-3d', 'barre-3d', F.fiche, 'a-prevoir-3d', A.aide].map((t) => `[data-testid="${t}"]`).concat('.temps-grille');
  for (const [width, height] of [[320, 640], [393, 852]] as const) {
    const taille = String(width);
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    await sansRecouvrement(page, reperes, `${taille}, au sol`);
    await page.getByTestId('temps-3d').click();
    await sansRecouvrement(page, reperes, `${taille}, les mois`);
    await page.getByTestId('temps-3d').click();
    await page.getByTestId('ouvrir-a-prevoir').click();
    await expect(page.getByTestId('a-prevoir-3d')).toBeVisible();
    await sansRecouvrement(page, reperes, `${taille}, « À prévoir »`);
    if (width === 393) await capture(page, 'a-prevoir-au-sol');
    await page.getByTestId('fermer-a-prevoir').click();
    await page.getByTestId('deplier-3d').click();
    await sansRecouvrement(page, reperes, `${taille}, barre dépliée`);
    let ouverte = false;
    for (let y = height * 0.35; y < height * 0.75 && !ouverte; y += 40) {
      await page.touchscreen.tap(width * 0.4, y);
      await page.waitForTimeout(300);
      ouverte = (await page.getByTestId(F.fiche).count()) > 0;
    }
    expect(ouverte, 'fiche ouverte au sol').toBe(true);
    await sansRecouvrement(page, reperes, `${taille}, barre dépliée et fiche`);
    await page.getByTestId('replier-3d').click();
    await sansRecouvrement(page, reperes, `${taille}, fiche`);
    await page.getByTestId(F.fermer).click();
  }
  expect((await pose(page)).position.y, 'toujours au sol').toBeCloseTo(1.65, 2);

  // Avril : des carottes à prévoir ; les toucher fait remonter, et la caméra se pose au-dessus de leurs planches.
  await page.getByTestId('temps-3d').click();
  await page.locator('[data-testid="mois-3d"][data-mois$="-04"]').last().click();
  await expect(page.getByTestId('temps-3d')).toContainText('avril', { timeout: DELAI_MS });
  await expect(toile(page), 'changer de mois ne fait pas remonter').toHaveAttribute('data-a-pied', 'oui');
  await page.getByTestId('ouvrir-a-prevoir').click();
  await page.getByTestId('a-prevoir-culture').filter({ hasText: 'Carotte' }).click({ timeout: DELAI_MS });
  await expect(toile(page)).not.toHaveAttribute('data-a-pied', 'oui');
  await expect(page.getByTestId(A.remonter)).toHaveCount(0);
  await immobile(page);
  const haut = await pose(page);
  expect(haut.position.y).toBeGreaterThan(5);
  // On est bien en haut : un doigt fait tourner autour de la planche, sans retomber au sol ; l'historique est rendu.
  await page.mouse.move(200, 300);
  await page.mouse.down();
  await page.mouse.move(260, 300, { steps: 4 });
  await page.mouse.up();
  const tournee = await pose(page);
  expect(tournee.position.y).toBeCloseTo(haut.position.y, 0);
  expect(tournee).not.toEqual(haut);
  await expect.poll(() => page.evaluate(() => JSON.stringify(window.history.state))).not.toContain('planifAPied');
});

test('T122c : captures au sol', async ({ page }) => {
  test.skip(!CAPTURES, 'CAPTURES=1');
  test.setTimeout(400_000);
  await ouvrirLa3d(page, Number(process.env.SEMAINE ?? '50'));
  for (const [code, nom] of (process.env.PLANCHES ?? 'PC-P03:allee-plein-champ,T2-P07:interieur-serre,S1-G01:fraises').split(',').map((s) => s.split(':') as [string, string])) {
    await descendre(page, code);
    await page.waitForTimeout(3000);
    await capture(page, nom);
    await page.getByTestId(A.remonter).tap();
    await immobile(page);
  }
});

/**
 * T180 — l'écran vient de changer de taille (téléphone tourné, barre du navigateur) et la toile n'a pas encore suivi : « Remonter » cadre
 * quand même la ferme pour l'écran d'aujourd'hui. En CI, la remontée arrivait à 108 m au lieu de 117 : la vue d'ensemble de l'ancien
 * écran (run 53009537824). La retenue du `ResizeObserver` joue la machine chargée, qui le livre tard.
 */
test('T180 : la toile en retard sur l’écran, « Remonter » cadre pour la taille du moment', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => {
    const Natif = window.ResizeObserver;
    const retenues: (() => void)[] = [];
    let retenir = false;
    Object.assign(window, {
      __toileEnRetard: (oui: boolean) => {
        retenir = oui;
        if (!oui) for (const suite of retenues.splice(0)) suite();
      },
    });
    window.ResizeObserver = class extends Natif {
      constructor(rappel: ResizeObserverCallback) {
        super((entrees, observateur) => {
          const suite = (): void => {
            rappel(entrees, observateur);
          };
          if (retenir) retenues.push(suite);
          else suite();
        });
      }
    };
  });
  const retarder = (oui: boolean) =>
    page.evaluate((o) => {
      (window as unknown as { __toileEnRetard: (o: boolean) => void }).__toileEnRetard(o);
    }, oui);
  const largeurToile = async (): Promise<number> => Math.round((await toile(page).boundingBox())?.width ?? 0);

  await ouvrirLa3d(page);
  const enHaut = await pose(page);
  await descendre(page, 'PC-');
  await page.setViewportSize({ width: 320, height: 640 });
  await expect.poll(largeurToile).toBe(320);
  await retarder(true);
  await page.setViewportSize({ width: 393, height: 852 });
  expect(await largeurToile(), 'la toile n’a pas encore suivi l’écran').toBe(320);
  await page.getByTestId(A.remonter).dispatchEvent('click');
  await immobile(page);
  await retarder(false);
  await expect.poll(largeurToile).toBe(393);
  expect((await pose(page)).position.y, 'la vue d’ensemble de l’écran du moment').toBeCloseTo(enHaut.position.y, 0);
});
