import { devices, expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { MARQUES_3D, TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import { ATTRIBUTS_DEROULE, MARQUE_LECTURE, TESTID_DEROULE } from '../src/ecrans/plan3d/test/contrat-deroule.ts';
import { ralentirCpu, RALENTISSEMENT_CPU } from './outils.ts';
import { suivreTemoin } from './temoin.ts';
import { figerJour } from './jour-essais.ts';

// T153 : témoin de machine avant et après chaque essai, écrit dans le résumé du job.
suivreTemoin();

/**
 * T135 — ce qui arrive après la première image (routes, décor, véhicules, éclairages : le morceau `ferme-animee`) ne bloque pas l'écran.
 * Le morceau est retenu exprès, puis lâché processeur ralenti ×4 : vue au repos (T07 placée, avec sa route, et `ferme-240`), puis
 * pendant la lecture de la saison.
 *
 * Bornes :
 *   - script d'un seul tenant (images longues, LoAF), vue au repos : 50 ms au plus (T07 : médiane de trois
 *     ouvertures ; machine chargée exprès, une seule a atteint 53 ms, contre 96 à 112 avant T135) ;
 *   - image d'un changement de semaine pendant la lecture : 50 ms au plus en moyenne.
 *
 * Affiché, pas borné : le plus long écart entre deux images du navigateur. Il compte aussi les programmes graphiques à compiler, que le
 * WebGL logiciel compile plus ou moins vite selon la machine.
 *   - T07 : comparé à la même arrivée d'un seul coup, dans le même lancement (médiane de trois ouvertures de chaque). Une borne à 0,7 fois
 *     celle-ci a été essayée : mesuré 0,57 à 0,83 sur machine calme, donc pas stable. Les écarts vont par pas de 17 ms, et une image
 *     ordinaire en prend déjà 50 à 83.
 *   - `ferme-240` : ni route, ni décor, ni véhicule ; le morceau n'y montre rien et ne compile rien. Ses écarts sont ceux d'images
 *     ordinaires de la grande ferme, relevés avant l'arrivée et affichés à côté.
 * Service worker coupé : la requête du morceau passe par le réseau, où le test la retient.
 */

const DELAI_AMORCAGE_MS = 120_000;
const DELAI_MS = 60_000;
const SCRIPT_MAX_MS = 50;
const IMAGE_MOYENNE_MAX_MS = 50;
const OUVERTURES = 3;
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

/** Remplit la base locale de la ferme `jeu` et ouvre la session. */
async function amorcer(page: Page, jeu: string): Promise<void> {
  await figerJour(page);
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
}

/** Ouvre la 3D, morceau retenu ; rend de quoi le lâcher. */
async function ouvrirSansLeMorceau(page: Page): Promise<() => void> {
  let lacher = (): void => undefined;
  const retenu = new Promise<void>((r) => {
    lacher = r;
  });
  let demande = false;
  await page.unroute('**/ferme-animee-*.js');
  await page.route('**/ferme-animee-*.js', async (route) => {
    demande = true;
    await retenu;
    await route.continue();
  });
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

/**
 * L'arrivée d'un seul coup, comme avant T135 : la vue croit la ferme déjà posée (`posees` de FermeAnimee.tsx, un WeakSet de scènes). Fait
 * depuis le test, pour que l'appli n'ait aucun réglage caché.
 */
async function toutDUnCoup(page: Page): Promise<void> {
  await page.evaluate(() => {
    const natif = Object.getOwnPropertyDescriptor(WeakSet.prototype, 'has')?.value as (this: WeakSet<object>, o: object) => boolean;
    WeakSet.prototype.has = function (this: WeakSet<object>, o: object): boolean {
      if (typeof o === 'object' && 'socles' in o && 'volumes' in o) {
        (window as unknown as { __dUnCoupT135?: boolean }).__dUnCoupT135 = true;
        return true;
      }
      return natif.call(this, o);
    };
  });
}

/** Ouvre la vue, lâche le morceau processeur ralenti, et relève son arrivée. */
async function arrivee(page: Page, dUnCoup: boolean): Promise<Releve> {
  const lacher = await ouvrirSansLeMorceau(page);
  if (dUnCoup) await toutDUnCoup(page);
  await ralentirCpu(page);
  const finir = await relever(page);
  lacher();
  await page.waitForTimeout(OBSERVATION_MS);
  const r = await finir();
  await expect(toile(page), 'le décor est posé').toHaveAttribute('data-arbres', /\d+/);
  expect(await page.evaluate(() => (window as unknown as { __dUnCoupT135?: boolean }).__dUnCoupT135 === true), 'arrivée d’un seul coup').toBe(dUnCoup);
  return r;
}

const mediane = (v: readonly number[]): number => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? Number.NaN;

test(`T135 : t07-place, vue au repos, CPU ×${String(RALENTISSEMENT_CPU)} : l’arrivée des routes et des véhicules ne bloque pas l’écran`, async ({ page }) => {
  test.setTimeout(DELAI_AMORCAGE_MS + 480_000);
  await amorcer(page, 't07-place');
  const etalees: Releve[] = [];
  const dUnCoup: Releve[] = [];
  for (let i = 0; i < OUVERTURES; i += 1) {
    dUnCoup.push(await arrivee(page, true));
    etalees.push(await arrivee(page, false));
    expect(Number(await toile(page).getAttribute('data-vehicules')), 'les véhicules sont là').toBeGreaterThanOrEqual(4);
  }
  const [etale, coup] = [etalees, dUnCoup].map((l) => mediane(l.map((r) => r.ecartMax))) as [number, number];
  const script = mediane(etalees.map((r) => r.script));
  const ecarts = (l: readonly Releve[]): string => l.map((r) => r.ecartMax.toFixed(0)).join(', ');
  console.log(`arrivée du morceau (t07-place) : écart entre images étalée ${ecarts(etalees)} ms, d’un seul coup ${ecarts(dUnCoup)} ms, rapport des médianes ${(etale / coup).toFixed(2)} ; script le plus long ${etalees.map((r) => `${r.script.toFixed(0)} (${r.source})`).join(', ')} ms`);
  expect(script, 'script d’un seul tenant, médiane des trois ouvertures').toBeLessThanOrEqual(SCRIPT_MAX_MS);
});

test(`T135 : ferme-240, vue au repos, CPU ×${String(RALENTISSEMENT_CPU)} : l’arrivée du morceau ne bloque pas l’écran`, async ({ page }) => {
  test.setTimeout(DELAI_AMORCAGE_MS + 180_000);
  await amorcer(page, 'ferme-240');
  const lacher = await ouvrirSansLeMorceau(page);
  await ralentirCpu(page);
  // Des images ordinaires : la caméra tourne un peu, au clavier.
  const finirOrdinaires = await relever(page);
  await toile(page).focus();
  for (let i = 0; i < 8; i += 1) {
    await page.keyboard.press(i % 2 === 0 ? 'ArrowRight' : 'ArrowLeft');
    await page.waitForTimeout(200);
  }
  const ordinaires = await finirOrdinaires();
  await page.waitForTimeout(500);
  const finir = await relever(page);
  lacher();
  await page.waitForTimeout(OBSERVATION_MS);
  const r = await finir();
  console.log(`arrivée du morceau (ferme-240) : ${dire(r)} ; images ordinaires avant l’arrivée : ${ordinaires.ecartMax.toFixed(0)} ms au plus`);
  await expect(toile(page), 'le décor est posé').toHaveAttribute('data-arbres', /\d+/);
  expect(r.script, `script d’un seul tenant (${r.source})`).toBeLessThanOrEqual(SCRIPT_MAX_MS);
});

// T128 : huit serres en verre et panneaux, un hangar solaire : la toiture remplace la bâche, sans long script.
test(`T128 : ferme-240 en verre, vue au repos, CPU ×${String(RALENTISSEMENT_CPU)} : l’arrivée des toitures ne bloque pas l’écran`, async ({ page }) => {
  test.setTimeout(DELAI_AMORCAGE_MS + 300_000);
  await amorcer(page, 'ferme-240&couverture=verre_solaire');
  const releves: Releve[] = [];
  for (let i = 0; i < OUVERTURES; i += 1) releves.push(await arrivee(page, false));
  console.log(`arrivée des toitures (ferme-240 en verre) : ${releves.map(dire).join(' | ')}`);
  expect(mediane(releves.map((r) => r.script)), 'script d’un seul tenant, médiane des trois ouvertures').toBeLessThanOrEqual(SCRIPT_MAX_MS);
});

test(`T135 : le morceau arrive pendant la lecture, CPU ×${String(RALENTISSEMENT_CPU)} : ${String(IMAGE_MOYENNE_MAX_MS)} ms au plus par semaine en moyenne`, async ({ page }) => {
  test.setTimeout(DELAI_AMORCAGE_MS + 180_000);
  await amorcer(page, 't07-place');
  const lacher = await ouvrirSansLeMorceau(page);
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
});
