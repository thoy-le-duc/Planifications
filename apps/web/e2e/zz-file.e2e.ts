import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import type { Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL } from '@planif/sync';
import { creerBaseMemoire } from '../../../packages/sync/src/test/base-memoire.ts';
import { remplirJeuT07 } from '../../../packages/sync/src/test/jeu-t07.ts';
import { placerJeuT07 } from '../../../packages/sync/src/test/placement-t07.ts';
import { CLE_SESSION } from '../src/connexion/session.ts';
import type { ModuleCalculsPlan } from '../src/ecrans/plan/test/contrat.ts';
import { MARQUES_3D, TESTID_3D, type ModuleScene, type Plan3d } from '../src/ecrans/plan3d/test/contrat.ts';
import { MARQUES_3D_FILTRES, TESTID_3D_FILTRES as T, type DimensionFiltre, type FiltresScene, type ModuleFiltres } from '../src/ecrans/plan3d/test/contrat-filtres.ts';
import { decrireSerie, repeterMesures, REPETITIONS_MESURE, surveillerCsp, jugerSerie } from './outils.ts';
import { suivreTemoin } from './temoin.ts';
import { journaliserImages, lireJournalImages } from './journal-images.ts';

// T153 : témoin de machine avant et après chaque essai, écrit dans le résumé du job.
suivreTemoin();

/**
 * T27b — vue 3D : filtres et légende, de bout en bout, sur ordinateur (Chromium 1280 × 800, WebGL
 * logiciel), avec la grande ferme de T07 (400 emplacements). Contrat du DOM et des marques :
 * src/ecrans/plan3d/test/contrat-filtres.ts. Les mesures de T27 (ouverture, changement de semaine,
 * navigation) restent celles de vue-3d.e2e.ts, qui ne change pas et doit rester vert.
 *
 * ── Ce que vérifie ce test ───────────────────────────────────────────────────────────────────
 *   1. la légende et les filtres sont dans un panneau À CÔTÉ de la scène : aucune légende ne
 *      recouvre un pixel de la scène (boîtes disjointes) ;
 *   2. la légende liste les familles présentes la semaine affichée, toutes cochées au départ ;
 *   3. cocher / décocher une famille change les couleurs en moins de 100 ms (médiane de 5, aucune
 *      au-delà de 150 ms), sans reconstruire la géométrie, et l'état estompé suit exactement
 *      `appliquerFiltres` (scene.ts) pour la même semaine ;
 *   4. « tout » / « rien », filtres par culture et par zone, et leur combinaison ;
 *   5. l'alternative texte garde toutes les planches et marque les estompées ;
 *   6. l'état est local : retour au plan puis nouvelle ouverture → tout est coché.
 */

const CHEMIN_CALCULS = '../src/ecrans/plan/calculs.ts';
const CHEMIN_SCENE = '../src/ecrans/plan3d/scene.ts';
const DELAI_AMORCAGE_MS = 120_000;
const BUDGET_FILTRE_MS = 100;

const executablePath = process.env.CHROMIUM_PATH;

test.use({
  ...devices['Desktop Chrome'],
  viewport: { width: 1280, height: 800 },
  launchOptions: {
    ...(executablePath ? { executablePath } : {}),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

function jourLocal(d: Date): string {
  const deux = (n: number) => String(n).padStart(2, '0');
  return `${String(d.getFullYear())}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}

interface Attendu {
  readonly plan: Plan3d;
  readonly m: ModuleScene & ModuleFiltres;
  readonly utilisateurId: string;
  readonly fermeId: string;
}

async function planAttendu(): Promise<Attendu> {
  const calculs = (await import(/* @vite-ignore */ CHEMIN_CALCULS)) as ModuleCalculsPlan;
  const m = (await import(/* @vite-ignore */ CHEMIN_SCENE)) as ModuleScene & ModuleFiltres;
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  try {
    const jeu = await remplirJeuT07(base);
    // T91 : la 3D ne dessine que ce qui est placé : la grande ferme de T07 est placée (comme `?jeu=t07-place` dans le navigateur).
    await placerJeuT07(base, jeu.principale.fermeId);
    const porte = creerPorte(base, { utilisateurId: jeu.utilisateurId as Id<'Utilisateur'>, fermeId: jeu.principale.fermeId as Id<'Ferme'> });
    const aujourdhui = jourLocal(new Date());
    const saison = calculs.saisonParDefaut(await calculs.chargerSaisons(porte, jeu.principale.fermeId), aujourdhui);
    if (saison === null) throw new Error('jeu de T07 sans saison');
    const plan = (await calculs.chargerPlan(porte, jeu.principale.fermeId, { saison, aujourdhui })) as unknown as Plan3d;
    return { plan, m, utilisateurId: jeu.utilisateurId, fermeId: jeu.principale.fermeId };
  } finally {
    base.fermer();
  }
}

const navigation = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });
const onglet = (page: Page, libelle: string) => navigation(page).locator('button').filter({ hasText: libelle });
const vue = (page: Page) => page.getByTestId(TESTID_3D.vue);
const toile = (page: Page) => page.getByTestId(TESTID_3D.toile);
const panneau = (page: Page) => page.getByTestId(T.panneau);
const cases = (page: Page, testid: string) => page.getByTestId(testid);
const caseDe = (page: Page, testid: string, valeur: string): Locator => page.locator(`[data-testid="${testid}"][data-valeur="${valeur.replace(/"/g, '\\"')}"]`);
const boutonTout = (page: Page, dimension: DimensionFiltre) => page.locator(`[data-testid="${T.tout}"][data-dimension="${dimension}"]`);
const boutonRien = (page: Page, dimension: DimensionFiltre) => page.locator(`[data-testid="${T.rien}"][data-dimension="${dimension}"]`);

async function ouvrirPlanches(page: Page, attendu: Attendu): Promise<void> {
  await page.goto('/diagnostic/amorcer.html?jeu=t07-place');
  await expect(page).toHaveTitle('Amorçage de la base locale (tests)');
  const poignee = await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage, undefined, { timeout: DELAI_AMORCAGE_MS });
  const a = (await poignee.jsonValue()) as { erreur?: string; fermeId?: string };
  expect(a.erreur, 'la page d’amorçage a signalé une erreur').toBeUndefined();
  expect(a.fermeId).toBe(attendu.fermeId);

  await page.goto('/');
  await page.evaluate(
    ([cle, valeur]) => {
      localStorage.setItem(cle, valeur);
    },
    [CLE_SESSION, JSON.stringify({ utilisateurId: attendu.utilisateurId, email: 'theophane@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) })] as const,
  );
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 30_000 });
  await onglet(page, 'Planches').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Planches' })).toBeVisible();
  await expect(page.getByTestId('barre').first()).toBeVisible();
}

async function ouvrirEn3d(page: Page, nbPlanches: number): Promise<void> {
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(vue(page)).toHaveAttribute('data-etat', 'pret', { timeout: 30_000 });
  await expect(toile(page)).toHaveAttribute('data-volumes', String(nbPlanches));
}

const nombreAttr = async (l: Locator, nom: string): Promise<number> => Number(await l.getAttribute(nom));

/** Planches estompées selon la vue : ids, dans l'ordre de la liste texte. */
async function estompeesDansLaListe(page: Page): Promise<{ tous: string[]; estompes: string[] }> {
  const lignes = await page.getByTestId(TESTID_3D.elementListe).evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-id') ?? '', estompe: e.getAttribute('data-estompe') ?? '' })));
  for (const l of lignes) expect(['oui', 'non'], `data-estompe de ${l.id}`).toContain(l.estompe);
  return { tous: lignes.map((l) => l.id), estompes: lignes.filter((l) => l.estompe === 'oui').map((l) => l.id) };
}

/** Clique `cible` et renvoie le temps (ms) entre le clic et la marque « image dessinée avec les nouveaux filtres ». */
async function cliquerEtMesurer(page: Page, cible: Locator): Promise<{ ms: number; estompes: number; depart: number }> {
  await page.evaluate((marque) => {
    performance.clearMarks(marque);
    const f = window as unknown as { __clic?: number };
    delete f.__clic;
    document.addEventListener(
      'click',
      (e) => {
        f.__clic = e.timeStamp;
      },
      { capture: true, once: true },
    );
  }, MARQUES_3D_FILTRES.filtre);
  await cible.click();
  await page.waitForFunction((m) => performance.getEntriesByName(m, 'mark').length > 0, MARQUES_3D_FILTRES.filtre, { timeout: 10_000 });
  return page.evaluate((marque) => {
    const clic = (window as unknown as { __clic?: number }).__clic ?? Number.NaN;
    const m = performance.getEntriesByName(marque, 'mark').at(-1) as PerformanceMark | undefined;
    const detail = m?.detail as { estompes?: number } | null | undefined;
    return { ms: (m?.startTime ?? Number.NaN) - clic, estompes: detail?.estompes ?? -1, depart: clic };
  }, MARQUES_3D_FILTRES.filtre);
}

function boitesDisjointes(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): boolean {
  const e = 0.5;
  return a.x + a.width <= b.x + e || b.x + b.width <= a.x + e || a.y + a.height <= b.y + e || b.y + b.height <= a.y + e;
}

test('file T180', async ({ page }) => {
  test.setTimeout(400_000);
  const attendu = await planAttendu();
  const scene = attendu.m.versScene(attendu.plan, attendu.plan.semaineCourante ?? 0);
  await page.addInitScript((n) => {
    const P = WebGL2RenderingContext.prototype as any;
    const src = P.shaderSource;
    P.shaderSource = function (this: any, sh: any, code: string) {
      if (n > 0 && this.getShaderParameter(sh, this.SHADER_TYPE) === this.FRAGMENT_SHADER) {
        const i = code.lastIndexOf('}');
        code = code.slice(0, i) + `{ float lest = 0.0; for (int i = 0; i < ${n}; i++) lest += sin(float(i) + gl_FragCoord.x); if (lest > 1.0e9) discard; }\n` + code.slice(i);
      }
      return src.call(this, sh, code);
    };
  }, Number(process.env.LEST ?? 0));
  await ouvrirPlanches(page, attendu);
  await ouvrirEn3d(page, scene.volumes.length);
  if (process.env.CACHE) await toile(page).evaluate((c) => { c.style.setProperty('visibility', 'hidden'); });
  await page.keyboard.press('Shift');
  const s = await page.evaluate(async () => {
    const c = document.querySelector<HTMLCanvasElement>('[data-testid="toile-3d"]')!;
    const gl = c.getContext('webgl2')!;
    const res: { r: number; l: number }[] = [];
    const t0 = performance.now(); const r0 = Number(c.dataset.rendus);
    for (let i = 0; i < 12; i++) {
      await new Promise((ok) => setTimeout(ok, 500));
      const d = performance.now(); const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!; gl.flush();
      const x = { r: Number(c.dataset.rendus), l: -1 }; res.push(x);
      const voir = () => { if (gl.clientWaitSync(f, 0, 0) === gl.TIMEOUT_EXPIRED) setTimeout(voir, 4); else x.l = Math.round(performance.now() - d); };
      setTimeout(voir, 4);
    }
    await new Promise((ok) => setTimeout(ok, 100));
    return { lat: res.map((x) => x.l), ips: ((res.at(-1)!.r - r0) / ((performance.now() - t0) / 1000)).toFixed(1) };
  });
  console.log(`MESURE lest=${process.env.LEST ?? 0} cache=${process.env.CACHE ?? ''} images/s=${s.ips} latence=${s.lat.join(',')}`);
});
