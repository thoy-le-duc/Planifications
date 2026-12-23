import { devices, expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { MARQUES_3D, TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import { ATTRIBUTS_DEROULE, MARQUE_LECTURE, TESTID_DEROULE } from '../src/ecrans/plan3d/test/contrat-deroule.ts';
import { ralentirCpu, RALENTISSEMENT_CPU } from './outils.ts';

/**
 * T135 — ce qui arrive après la première image (routes, décor, véhicules, éclairages : le morceau `ferme-animee`) ne bloque pas l'écran.
 * Le morceau est retenu exprès, puis lâché processeur ralenti ×4 : vue au repos (T07 placée, avec sa route, et `ferme-240`), puis
 * pendant la lecture de la saison.
 *
 * Deux mesures, relevées dans la page :
 *   - la plus longue exécution de script d'un seul tenant (images longues, LoAF) : 50 ms au plus ;
 *   - le plus long écart entre deux images du navigateur : il compte aussi ce que le script ne montre pas (programmes graphiques à
 *     compiler, envoi des formes). 150 ms au plus (mesuré 67 à 100 ; 317 à 400 avant T135). Au repos seulement, si la machine met plus de 50 ms à une image ordinaire (WebGL
 *     logiciel, processeur partagé), deux de ces images.
 * Service worker coupé : la requête du morceau passe par le réseau, où le test la retient.
 */

const DELAI_AMORCAGE_MS = 120_000;
const DELAI_MS = 60_000;
const SCRIPT_MAX_MS = 50;
const IMAGE_MOYENNE_MAX_MS = 50;
const IMAGE_MAX_MS = 150;
/** Le morceau lâché, tout ce qu'il apporte est à l'écran bien avant. */
const OBSERVATION_MS = 5_000;
const SEMAINES_LUES = 8;

const executablePath = process.env.CHROMIUM_PATH;

test.skip(process.env.E2E_DEMO === '1', 'grandes fermes : essais seulement');

test.use({
  ...devices['Desktop Chrome'],
  viewport: { width: 1280, height: 800 },
  serviceWorkers: 'block',
  launchOptions: {
    ...(executablePath ? { executablePath } : {}),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

const toile = (page: Page) => page.getByTestId(TESTID_3D.toile);
const vue = (page: Page) => page.getByTestId(TESTID_3D.vue);

/** Ouvre la 3D de la ferme `jeu`, morceau retenu ; rend de quoi le lâcher. */
async function ouvrirSansLeMorceau(page: Page, jeu: string): Promise<() => void> {
  let lacher = (): void => undefined;
  const retenu = new Promise<void>((r) => {
    lacher = r;
  });
  let demande = false;
  await page.route('**/ferme-animee-*.js', async (route) => {
    demande = true;
    await retenu;
    await route.continue();
  });
  await page.goto(`/diagnostic/amorcer.html?jeu=${jeu}`);
  const poignee = await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage, undefined, { timeout: DELAI_AMORCAGE_MS });
  const a = (await poignee.jsonValue()) as { erreur?: string; utilisateurId?: string };
  expect(a.erreur, 'la page d’amorçage a signalé une erreur').toBeUndefined();
  if (a.utilisateurId === undefined) throw new Error('amorçage sans utilisateur');
  await page.goto('/');
  await page.evaluate(
    ([cle, valeur]) => {
      localStorage.setItem(cle, valeur);
    },
    [CLE_SESSION, JSON.stringify({ utilisateurId: a.utilisateurId, email: 'theophane@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) })] as const,
  );
  await page.reload();
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('barre').first()).toBeVisible({ timeout: DELAI_MS });
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(vue(page)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
  await expect.poll(() => demande, { message: 'le morceau est demandé après la première image' }).toBe(true);
  await expect(toile(page)).toHaveAttribute('data-vehicules', '0');
  // Les panneaux de la vue finissent d'arriver : seul le morceau retenu reste à venir.
  await page.waitForTimeout(3_000);
  return lacher;
}

interface Releve {
  /** La plus longue exécution de script d'un seul tenant (ms), et d'où elle part. */
  readonly script: number;
  readonly source: string;
  readonly ecartMax: number;
  readonly ecartMedian: number;
}

/** Relève scripts et images jusqu'à l'appel de la fonction rendue. */
async function relever(page: Page): Promise<() => Promise<Releve>> {
  await page.evaluate(() => {
    interface Script {
      readonly duration: number;
      readonly invoker: string;
    }
    const f = window as unknown as { __finT135?: () => Releve };
    let script = 0;
    let source = 'aucun';
    const lire = (entrees: PerformanceEntryList): void => {
      for (const e of entrees) {
        for (const s of (e as unknown as { scripts: readonly Script[] }).scripts) {
          if (s.duration > script) [script, source] = [s.duration, s.invoker];
        }
      }
    };
    const observateur = new PerformanceObserver((l) => {
      lire(l.getEntries());
    });
    observateur.observe({ type: 'long-animation-frame' });
    const ecarts: number[] = [];
    let precedent = -1;
    let fini = false;
    const image = (t: number): void => {
      if (precedent >= 0) ecarts.push(t - precedent);
      precedent = t;
      if (!fini) requestAnimationFrame(image);
    };
    requestAnimationFrame(image);
    f.__finT135 = () => {
      fini = true;
      lire(observateur.takeRecords());
      observateur.disconnect();
      const tries = [...ecarts].sort((a, b) => a - b);
      return { script, source, ecartMax: tries.at(-1) ?? Number.POSITIVE_INFINITY, ecartMedian: tries[Math.floor(tries.length / 2)] ?? Number.POSITIVE_INFINITY };
    };
  });
  return () =>
    page.evaluate(() => {
      const fin = (window as unknown as { __finT135?: () => Releve }).__finT135;
      if (fin === undefined) throw new Error('relevé non commencé');
      return fin();
    });
}

const dire = (r: Releve): string => `script le plus long ${r.script.toFixed(0)} ms (${r.source}), écart entre images ${r.ecartMax.toFixed(0)} ms au plus, ${r.ecartMedian.toFixed(0)} ms en médiane`;

for (const { jeu, vehicules } of [
  { jeu: 't07-place', vehicules: true },
  { jeu: 'ferme-240', vehicules: false },
  // T128 : huit serres en verre et panneaux, un hangar solaire : la toiture remplace la bâche sans à-coup.
  { jeu: 'ferme-240&couverture=verre_solaire', vehicules: false },
]) {
  test(`T135 : ${jeu}, vue au repos, CPU ×${String(RALENTISSEMENT_CPU)} : l’arrivée des routes et des véhicules ne bloque pas l’écran`, async ({ page }) => {
    test.setTimeout(DELAI_AMORCAGE_MS + 180_000);
    const lacher = await ouvrirSansLeMorceau(page, jeu);
    await ralentirCpu(page);
    const finir = await relever(page);
    lacher();
    await page.waitForTimeout(OBSERVATION_MS);
    const r = await finir();
    console.log(`arrivée du morceau (${jeu}) : ${dire(r)}`);
    await expect(toile(page), 'le décor est posé').toHaveAttribute('data-arbres', /\d+/);
    if (vehicules) expect(Number(await toile(page).getAttribute('data-vehicules')), 'les véhicules sont là').toBeGreaterThanOrEqual(4);
    expect(r.script, `script d’un seul tenant (${r.source})`).toBeLessThanOrEqual(SCRIPT_MAX_MS);
    expect(r.ecartMax, 'écart entre deux images').toBeLessThanOrEqual(Math.max(IMAGE_MAX_MS, 2 * r.ecartMedian));
  });
}

test(`T135 : le morceau arrive pendant la lecture, CPU ×${String(RALENTISSEMENT_CPU)} : ${String(IMAGE_MOYENNE_MAX_MS)} ms au plus par semaine en moyenne, aucune image au-delà de ${String(IMAGE_MAX_MS)} ms`, async ({ page }) => {
  test.setTimeout(DELAI_AMORCAGE_MS + 180_000);
  const lacher = await ouvrirSansLeMorceau(page, 't07-place');
  const curseur = page.getByTestId(TESTID_3D.curseur);
  const max = Number(await curseur.getAttribute('max'));
  const depart = max - SEMAINES_LUES;
  await curseur.focus();
  await curseur.press('End');
  for (let i = 0; i < SEMAINES_LUES; i += 1) await curseur.press('ArrowLeft');
  await expect(toile(page)).toHaveAttribute('data-semaine-plants', String(depart));
  await page.getByTestId(TESTID_DEROULE.vitesse).selectOption('4');
  await ralentirCpu(page);
  await page.evaluate((noms) => {
    for (const n of noms) performance.clearMarks(n);
  }, [MARQUE_LECTURE, MARQUES_3D.semaine]);
  const finir = await relever(page);
  await page.getByTestId(TESTID_DEROULE.lecture).click();
  await page.waitForFunction((nom) => performance.getEntriesByName(nom, 'mark').length > 0, MARQUE_LECTURE);
  lacher();
  await page.waitForFunction(([testid, attribut]) => document.querySelector(`[data-testid="${testid}"]`)?.getAttribute(attribut) === 'pause', [TESTID_3D.vue, ATTRIBUTS_DEROULE.lecture] as const, { timeout: DELAI_MS, polling: 250 });
  await page.waitForTimeout(300);
  const r = await finir();
  const temps = await page.evaluate(
    ([l, i]) => {
      const lire = (nom: string) => performance.getEntriesByName(nom, 'mark').map((m) => ({ t: m.startTime, semaine: ((m as PerformanceMark).detail as { semaine: number }).semaine }));
      const images = lire(i);
      return lire(l).map((x) => (images.find((y) => y.semaine === x.semaine && y.t >= x.t)?.t ?? Number.POSITIVE_INFINITY) - x.t);
    },
    [MARQUE_LECTURE, MARQUES_3D.semaine] as const,
  );
  const moyenne = temps.reduce((s, t) => s + t, 0) / temps.length;
  console.log(`arrivée du morceau pendant la lecture : semaines ${temps.map((t) => t.toFixed(0)).join(', ')} ms, moyenne ${moyenne.toFixed(1)} ms ; ${dire(r)}`);
  await expect(toile(page), 'le décor est posé').toHaveAttribute('data-arbres', /\d+/);
  expect(Number(await toile(page).getAttribute('data-vehicules')), 'les véhicules sont là').toBeGreaterThanOrEqual(4);
  expect(temps).toHaveLength(SEMAINES_LUES);
  expect(moyenne, 'image d’un changement de semaine, moyenne (ms)').toBeLessThanOrEqual(IMAGE_MOYENNE_MAX_MS);
  expect(Math.max(...temps), 'image d’un changement de semaine, la plus longue (ms)').toBeLessThanOrEqual(IMAGE_MAX_MS);
  expect(r.ecartMax, 'écart entre deux images (ms)').toBeLessThanOrEqual(IMAGE_MAX_MS);
});
