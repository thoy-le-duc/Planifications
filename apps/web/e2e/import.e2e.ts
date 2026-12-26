import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { preparerExport } from '@planif/core';
import { fermeComplete, VOLUMES } from '../../../packages/core/src/import/test/jeu-ferme.ts';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { espece, fermeImport } from '../src/ecrans/import/test/ferme-import.ts';
import { decrireSerie, jugerSerie, ralentirCpu, REPETITIONS_MESURE, repeterMesures, surveillerCsp } from './outils.ts';
import { suivreTemoin } from './temoin.ts';

// T153 : témoin de machine avant et après chaque essai, écrit dans le résumé du job.
suivreTemoin();

/**
 * T14b — l'import d'un tableur de bout en bout, sur le build des essais servi par `vite preview`
 * (dist-essais/), HORS LIGNE, CPU ralenti ×4. Contrat : src/ecrans/import/test/contrat.ts.
 *
 * Amorçage : /diagnostic/amorcer.html?jeu=import remplit la base locale de l'utilisateur de test
 * avec la ferme de l'import (src/ecrans/import/test/ferme-import.ts). Mêmes garde-fous que les
 * autres jeux.
 *
 * Critères du ticket :
 *   1. chaque fichier du jeu de T14 importé de bout en bout (déposer, dire ce que c'est,
 *      colonnes, valeurs, aperçu, importer), dont quatre (ici neuf) sans correction manuelle ;
 *      la préparation tourne dans un Web Worker (URL /preparation/) ;
 *   3. ferme complète (jeu de T07 exporté en tableur par T15 : emplacement.csv puis serie.csv)
 *      importée en moins de 60 s, CPU ×4, sans geler l'écran : aucune tâche longue de plus de
 *      50 ms sur le fil principal (PerformanceObserver « longtask », comme e2e/export.e2e.ts).
 * Ce que l'import écrit, table par table, et l'annulation : src/ecrans/import/*.test.tsx.
 */

const DELAI_AMORCAGE_MS = 120_000;
/** Critère 3 du ticket. */
const DUREE_MAX_FERME_COMPLETE_MS = 60_000;
/** « Sans geler l'écran » : même borne que l'export (T16b). */
const TACHE_MAX_MS = 50;
const CIBLE_GANT_PX = 56;

interface Amorcage {
  readonly utilisateurId?: string;
  readonly fermeId?: string;
  readonly lignes?: number;
  readonly erreur?: string;
}

const DOSSIER_FIXTURES = new URL('../../../packages/core/src/import/__fixtures__/', import.meta.url);
const fixture = (nom: string): Buffer => readFileSync(new URL(nom, DOSSIER_FIXTURES));

const navigation = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });
const ecran = (page: Page) => page.getByTestId('ecran-import');
const statut = (page: Page) => ecran(page).getByRole('status');

async function amorcerEtConnecter(page: Page): Promise<void> {
  const ferme = fermeImport();
  await test.step('amorcer la base locale avec la ferme de l’import', async () => {
    await page.goto('/diagnostic/amorcer.html?jeu=import');
    await expect(page).toHaveTitle('Amorçage de la base locale (tests)');
    const poignee = await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage, undefined, { timeout: DELAI_AMORCAGE_MS });
    const a = (await poignee.jsonValue()) as Amorcage;
    expect(a.erreur, 'la page d’amorçage a signalé une erreur').toBeUndefined();
    expect(a.utilisateurId).toBe(ferme.utilisateurId);
    expect(a.fermeId).toBe(ferme.fermeId);
    expect(a.lignes).toBe(ferme.total);
  });
  await test.step('connexion (session rangée), service worker, puis hors ligne et CPU ×4', async () => {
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
    await page.context().setOffline(true);
    await ralentirCpu(page);
    await page.reload();
    await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 30_000 });
    await expect(page.getByTestId('etat-synchro')).toContainText('Hors ligne');
  });
}

async function ouvrirImport(page: Page): Promise<void> {
  await navigation(page).locator('button').filter({ hasText: 'Ferme' }).click();
  const entree = page.getByRole('button', { name: 'Importer un tableur' });
  await expect(entree).toBeEnabled();
  expect((await entree.boundingBox())?.height ?? 0, 'cible au gant').toBeGreaterThanOrEqual(CIBLE_GANT_PX);
  await entree.click();
  await expect(page.getByRole('dialog', { name: 'Importer un tableur' })).toBeVisible();
  await expect(ecran(page)).toHaveAttribute('data-etape', 'depot');
}

async function deposer(page: Page, nom: string, octets: Buffer | string): Promise<void> {
  await expect(ecran(page)).toHaveAttribute('data-etape', 'depot');
  // Fichier temporaire passé par son CHEMIN : avec un `buffer`, Playwright envoie le contenu en
  // base64 et le décode dans la page (≈ 0,5 s de fil principal pour 1 Mo à CPU ×4), ce qui
  // compterait comme une tâche longue de l'appli. Par chemin, le navigateur lit le disque.
  const chemin = join(mkdtempSync(join(tmpdir(), 'planif-import-')), nom);
  writeFileSync(chemin, typeof octets === 'string' ? Buffer.from(octets, 'utf8') : octets);
  await ecran(page).getByLabel('Choisir un fichier').setInputFiles(chemin);
  await expect(ecran(page)).toHaveAttribute('data-etape', 'type', { timeout: 30_000 });
  // Année proposée (décision du chef) : celle du téléphone, la suivante à partir de septembre.
  // Les fichiers du jeu sont en 2027 : si le jour de l'essai propose une autre année, on la
  // remet à 2027 (réglage de l'essai, pas une correction du maraîcher).
  const annee = ecran(page).getByLabel('Année de la saison');
  const ajd = new Date();
  await expect(annee).toHaveValue(String(ajd.getMonth() >= 8 ? ajd.getFullYear() + 1 : ajd.getFullYear()));
  if ((await annee.inputValue()) !== '2027') await annee.fill('2027');
}

async function continuer(page: Page): Promise<void> {
  const b = ecran(page).getByRole('button', { name: 'Continuer', exact: true });
  await expect(b).toBeEnabled();
  expect((await b.boundingBox())?.height ?? 0, '« Continuer » : cible au gant').toBeGreaterThanOrEqual(CIBLE_GANT_PX);
  await b.click();
}

const etape = (page: Page) => ecran(page).getAttribute('data-etape');

/** Va de l'étape 2 à l'aperçu ; `corriger` agit aux étapes 2 à 4 (sinon : aucun geste). */
async function jusquApercu(page: Page, corriger: { type?: (e: Locator) => Promise<void>; colonnes?: (e: Locator) => Promise<void>; valeurs?: (e: Locator) => Promise<void> } = {}): Promise<void> {
  await corriger.type?.(ecran(page));
  await continuer(page);
  await expect(ecran(page)).toHaveAttribute('data-etape', 'colonnes', { timeout: 30_000 });
  await corriger.colonnes?.(ecran(page));
  await continuer(page);
  await expect(ecran(page)).toHaveAttribute('data-etape', /^(valeurs|apercu)$/, { timeout: 60_000 });
  if ((await etape(page)) === 'valeurs') {
    await corriger.valeurs?.(ecran(page));
    await continuer(page);
  }
  await expect(ecran(page)).toHaveAttribute('data-etape', 'apercu', { timeout: 60_000 });
}

/** « Importer … », attend « N lignes importées » ; rend N. */
async function importer(page: Page): Promise<number> {
  const b = ecran(page)
    .getByRole('button', { name: /^Importer/ })
    .filter({ hasNotText: 'Importer un autre fichier' });
  await expect(b).toBeEnabled();
  await b.click();
  await expect(ecran(page)).toHaveAttribute('data-etape', 'fini', { timeout: 60_000 });
  const t = (await statut(page).textContent()) ?? '';
  const m = /(\d[\d\s\u202f\u00a0]*)\s+lignes?\s+import/i.exec(t);
  return m === null ? Number.NaN : Number((m[1] ?? '').replace(/[\s\u202f\u00a0]/g, ''));
}

async function autreFichier(page: Page): Promise<void> {
  await ecran(page).getByRole('button', { name: 'Importer un autre fichier' }).click();
  await expect(ecran(page)).toHaveAttribute('data-etape', 'depot');
}

/** Sondes du fil principal : tâches longues depuis la pose (comme e2e/export.e2e.ts). */
async function poserSondes(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __sondes?: { taches: number[]; arreter: () => void } };
    w.__sondes?.arreter();
    const taches: number[] = [];
    const debut = performance.now();
    const obs = new PerformanceObserver((liste) => {
      for (const e of liste.getEntries()) if (e.startTime >= debut) taches.push(e.duration);
    });
    obs.observe({ type: 'longtask', buffered: false });
    w.__sondes = {
      taches,
      arreter: () => {
        obs.disconnect();
      },
    };
  });
}

async function lireSondes(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const s = (window as unknown as { __sondes?: { taches: number[]; arreter: () => void } }).__sondes;
    s?.arreter();
    return [...(s?.taches ?? [])];
  });
}

/**
 * Témoin : la sonde voit bien une tâche longue de la page dans ces conditions (CPU ×4, hors
 * ligne). Sans lui, « 0 tâche longue » pourrait venir d'une sonde muette.
 */
async function verifierSondes(page: Page): Promise<void> {
  await poserSondes(page);
  // Tâche ordinaire de la page (setTimeout), pas un appel de Playwright : c'est ce que l'appli fait.
  await page.evaluate(() => {
    setTimeout(() => {
      const fin = performance.now() + 120;
      while (performance.now() < fin) {
        // occupe le fil principal
      }
    }, 0);
  });
  await page.waitForTimeout(500);
  expect(Math.max(0, ...(await lireSondes(page))), 'témoin : la sonde voit une tâche de 120 ms').toBeGreaterThanOrEqual(100);
}

test.use({ actionTimeout: 30_000 });

test('critère 1 : les dix fichiers du jeu de T14, de bout en bout, dont neuf sans correction ; préparation dans un Worker', async ({ page }) => {
  test.setTimeout(DELAI_AMORCAGE_MS + 300_000);
  const workers: string[] = [];
  page.on('worker', (w) => workers.push(w.url()));
  await amorcerEtConnecter(page);
  const violations = await surveillerCsp(page);
  await ouvrirImport(page);

  const SANS_CORRECTION: readonly (readonly [string, number])[] = [
    ['parcellaire-anglais.csv', 4],
    ['parcellaire-3-niveaux-cp1252.csv', 5],
    ['t15-emplacement.csv', 3],
    ['cultures-itineraires.csv', 4],
    ['assolement-passe.csv', 4],
    ['series-semaines.tsv', 3],
    ['series-titre.xlsx', 3],
    // Radis N3 et tomate TA2 sont déjà en base (series-titre.xlsx) : doublons contre la base.
    ['series-anglais.csv', 1],
  ];
  for (const [nom, attendu] of SANS_CORRECTION) {
    await test.step(`${nom} : sans correction, ${String(attendu)} lignes`, async () => {
      await deposer(page, nom, fixture(nom));
      await jusquApercu(page);
      expect(await importer(page), nom).toBe(attendu);
      await autreFichier(page);
    });
  }

  await test.step('modele-a.csv : type, deux colonnes et une culture corrigés', async () => {
    await deposer(page, 'modele-a.csv', fixture('modele-a.csv'));
    await jusquApercu(page, {
      type: async (e) => {
        await e.getByRole('radio', { name: 'Séries', exact: true }).check();
      },
      colonnes: async (e) => {
        await e.getByLabel('Champ pour « Semaine de plantation »').selectOption('date_plantation');
        await e.getByLabel('Champ pour « Mètres »').selectOption('longueur_m');
      },
      valeurs: async (e) => {
        await e.getByLabel('Culture pour « Salade du jardin »').selectOption(espece('Laitue'));
      },
    });
    expect(await importer(page)).toBe(2);
    await autreFichier(page);
  });

  await test.step('modele-b.csv : le modèle de la ferme s’applique, aucune correction', async () => {
    await deposer(page, 'modele-b.csv', fixture('modele-b.csv'));
    await expect(ecran(page).getByRole('radio', { name: 'Séries', exact: true })).toBeChecked();
    await continuer(page);
    await expect(ecran(page).getByTestId('modele-applique')).toBeVisible();
    await continuer(page);
    await expect(ecran(page)).toHaveAttribute('data-etape', 'apercu', { timeout: 60_000 });
    expect(await importer(page)).toBe(3);
  });

  expect(
    workers.filter((u) => /preparation/i.test(u)).length,
    `Worker de préparation créé (workers vus : ${workers.join(', ')})`,
  ).toBeGreaterThan(0);
  expect(await violations()).toEqual([]);
});

/**
 * Critère 3, une répétition : contexte NEUF (base locale vide, service worker neuf), amorçage, import des
 * deux fichiers de la ferme complète ; rend la durée (ms) et la plus longue tâche du fil principal (ms).
 */
async function importerFermeComplete(page: Page, contenu: (chemin: string) => string): Promise<{ duree: number; pire: number; taches: number }> {
  await amorcerEtConnecter(page);
  await ouvrirImport(page);

  await verifierSondes(page);

  await poserSondes(page);
  const debut = Date.now();
  await deposer(page, 'emplacement.csv', contenu('emplacement.csv'));
  await jusquApercu(page);
  expect(await importer(page), 'emplacement.csv').toBe(VOLUMES.emplacements);
  await autreFichier(page);
  await deposer(page, 'serie.csv', contenu('serie.csv'));
  await jusquApercu(page);
  const valides = Number(((await ecran(page).getByTestId('compteur-valides').textContent()) ?? '').replace(/\D/g, ''));
  const doublons = Number(((await ecran(page).getByTestId('compteur-doublons').textContent()) ?? '').replace(/\D/g, ''));
  expect(valides + doublons, 'les 3 000 séries lues').toBe(VOLUMES.series);
  expect(await importer(page), 'serie.csv').toBe(valides);
  const duree = Date.now() - debut;
  const taches = await lireSondes(page);
  return { duree, pire: Math.max(0, ...taches), taches: taches.length };
}

/**
 * T98 — méthode de T20 / T11b : une tâche de 56 ms (limite 50) est apparue une fois en passe complète, sans
 * que l'appli y soit pour rien (ramasse-miettes, machine partagée) ; une mesure isolée ne distingue pas le
 * bruit de la machine d'un vrai gel. L'import est donc rejoué REPETITIONS_MESURE fois, chaque fois dans un
 * contexte neuf, et jugé comme les autres temps : la MÉDIANE des plus longues tâches reste sous 50 ms (limite
 * inchangée) et aucune répétition ne dépasse 1,5 × 50 ms (FACTEUR_MAX_BUDGET). Un gel réel de l'appli se
 * répète à chaque passe et fait échouer la médiane ; seule une tâche isolée entre 50 et 75 ms est tolérée.
 */
test('critère 3 : ferme complète (T07 exportée par T15) en moins de 60 s, CPU ×4, sans tâche longue de plus de 50 ms (médiane de plusieurs essais)', async ({ browser, baseURL }) => {
  test.setTimeout(REPETITIONS_MESURE * (DELAI_AMORCAGE_MS + 240_000));
  const ferme = fermeComplete();
  const fichiers = preparerExport({ fermeId: ferme.fermeId, genereLe: '2026-09-29T06:30:00.000Z', tables: ferme.tables }).fichiers;
  const contenu = (chemin: string): string => fichiers.find((f) => f.chemin === chemin)?.contenu ?? '';
  const taches: number[] = [];
  const series = await repeterMesures(REPETITIONS_MESURE, async () => {
    const contexte = await browser.newContext({ ...devices['Pixel 7'], ...(baseURL === undefined ? {} : { baseURL }) });
    contexte.setDefaultTimeout(30_000);
    try {
      const r = await importerFermeComplete(await contexte.newPage(), contenu);
      taches.push(r.taches);
      return { duree: r.duree, pire: r.pire };
    } finally {
      await contexte.close();
    }
  });
  console.log(`ferme complète, CPU ×4, hors ligne, ${String(REPETITIONS_MESURE)} essais (tâches longues par essai : ${taches.join(', ')})`);
  console.log(decrireSerie('durée du dépôt au second import', series.duree, DUREE_MAX_FERME_COMPLETE_MS));
  console.log(decrireSerie('plus longue tâche du fil principal', series.pire, TACHE_MAX_MS));
  const duree = jugerSerie(series.duree, DUREE_MAX_FERME_COMPLETE_MS);
  expect(duree.raisons, 'dépôt du premier fichier → second import terminé').toEqual([]);
  const pire = jugerSerie(series.pire, TACHE_MAX_MS);
  expect(pire.raisons, 'tâche longue sur le fil principal pendant l’import').toEqual([]);
});

/**
 * T139 — la tâche la plus longue de l'import était celle du remplissage automatique de Chrome
 * (`FormControlDidChange`), pas du code de l'appli : à chaque champ ajouté, Chrome vérifie qu'il
 * est visible ; sous `content-visibility: auto`, chaque ligne hors de l'écran est alors mise en
 * page une à une (6 à 7 mises en page de tout le document par tâche, 35 à 90 ms à CPU ×4).
 * Règle vérifiée ici, sans mesure de temps : aucun champ de formulaire de l'import n'est placé
 * sous `content-visibility`.
 */
async function champsSousContentVisibility(page: Page): Promise<{ champs: number; fautifs: string[] }> {
  return ecran(page).evaluate((racine) => {
    const champs = [...racine.querySelectorAll('select, input, textarea')];
    const fautifs = new Set<string>();
    for (const champ of champs) {
      for (let e: Element | null = champ; e !== null; e = e.parentElement) {
        const v = getComputedStyle(e).getPropertyValue('content-visibility');
        if (v !== '' && v !== 'visible') fautifs.add(`${e.tagName.toLowerCase()}.${e.className} (${v})`);
      }
    }
    return { champs: champs.length, fautifs: [...fautifs] };
  });
}

test('T139 : aux étapes Colonnes et Valeurs, aucun champ sous content-visibility (Chrome mettrait la page en page champ par champ)', async ({ page }) => {
  test.setTimeout(DELAI_AMORCAGE_MS + 120_000);
  await amorcerEtConnecter(page);
  await ouvrirImport(page);
  await deposer(page, 'modele-a.csv', fixture('modele-a.csv'));
  await ecran(page).getByRole('radio', { name: 'Séries', exact: true }).check();
  await continuer(page);
  await expect(ecran(page)).toHaveAttribute('data-etape', 'colonnes', { timeout: 30_000 });
  await ecran(page).getByLabel('Champ pour « Semaine de plantation »').selectOption('date_plantation');
  await ecran(page).getByLabel('Champ pour « Mètres »').selectOption('longueur_m');
  const colonnes = await champsSousContentVisibility(page);
  expect(colonnes.champs, 'des champs à l’étape Colonnes').toBeGreaterThan(0);
  expect(colonnes.fautifs, 'étape Colonnes').toEqual([]);
  await continuer(page);
  await expect(ecran(page)).toHaveAttribute('data-etape', 'valeurs', { timeout: 60_000 });
  const valeurs = await champsSousContentVisibility(page);
  expect(valeurs.champs, 'des champs à l’étape Valeurs').toBeGreaterThan(0);
  expect(valeurs.fautifs, 'étape Valeurs').toEqual([]);
});

/**
 * T139 — étape Valeurs : chaque ligne porte toutes les cultures en options ; dessinées d'un coup,
 * 100 valeurs inconnues figent l'écran (150 à 200 ms à CPU ×4). La liste se dessine par tranches,
 * comme les colonnes. Règle vérifiée sans mesure de temps : jamais plus de 10 lignes ajoutées à
 * la fois, et toutes finissent par être là.
 */
test('T139 : étape Valeurs, 100 valeurs inconnues affichées par tranches, toutes présentes à la fin', async ({ page }) => {
  test.setTimeout(DELAI_AMORCAGE_MS + 120_000);
  const VALEURS = 100;
  await amorcerEtConnecter(page);
  await ouvrirImport(page);
  const csv = `Planche;Culture;Longueur;Semaine de plantation\n${Array.from({ length: VALEURS }, (_, i) => `P${String(i)};Légume inconnu ${String(i)};10;S14`).join('\n')}`;
  await deposer(page, 'inconnues.csv', csv);
  await ecran(page).getByRole('radio', { name: 'Séries', exact: true }).check();
  await continuer(page);
  await expect(ecran(page)).toHaveAttribute('data-etape', 'colonnes', { timeout: 30_000 });
  await ecran(page).getByLabel('Champ pour « Semaine de plantation »').selectOption('date_plantation');
  await ecran(page).evaluate((racine) => {
    const paliers: number[] = [];
    (window as unknown as { __paliers: number[] }).__paliers = paliers;
    new MutationObserver(() => {
      const n = racine.querySelectorAll('[data-testid="decision-valeur"]').length;
      if (n !== (paliers.at(-1) ?? 0)) paliers.push(n);
    }).observe(racine, { subtree: true, childList: true });
  });
  await continuer(page);
  await expect(ecran(page).getByTestId('decision-valeur')).toHaveCount(VALEURS, { timeout: 60_000 });
  const paliers = await page.evaluate(() => (window as unknown as { __paliers: number[] }).__paliers);
  const ajouts = paliers.map((n, i) => n - (paliers[i - 1] ?? 0));
  expect(Math.max(...ajouts), `lignes ajoutées d’un coup (paliers : ${paliers.join(', ')})`).toBeLessThanOrEqual(10);
});

/** T159 — critère 1 : la liste complète des valeurs à rapprocher, CPU ×4. */
const LISTE_COMPLETE_MAX_MS = 1_000;
const VALEURS_INCONNUES = 100;
/** Chaque liste : « À choisir », toutes les cultures de la ferme, « Créer « … » ». */
const OPTIONS_PAR_LISTE = (fermeImport().lignes.espece?.length ?? 0) + 2;

/** Dépose 100 cultures inconnues et s'arrête à l'étape Colonnes, prête à continuer. */
async function jusquAuxColonnesAvecInconnues(page: Page): Promise<void> {
  await amorcerEtConnecter(page);
  await ouvrirImport(page);
  const csv = `Planche;Culture;Longueur;Semaine de plantation\n${Array.from({ length: VALEURS_INCONNUES }, (_, i) => `P${String(i)};Légume inconnu ${String(i)};10;S14`).join('\n')}`;
  await deposer(page, 'inconnues.csv', csv);
  await ecran(page).getByRole('radio', { name: 'Séries', exact: true }).check();
  await continuer(page);
  await expect(ecran(page)).toHaveAttribute('data-etape', 'colonnes', { timeout: 30_000 });
  await ecran(page).getByLabel('Champ pour « Semaine de plantation »').selectOption('date_plantation');
}

interface ReleveListe {
  /** Du tap sur « Continuer » à la liste complète, mise en page comprise (ms). */
  duree: number | null;
  /** Lignes à l'écran, et plus petit nombre d'options parmi leurs listes, à la dernière observation. */
  lignes: number;
  options: number;
  /** Listes déroulantes vues incomplètes à un moment où leur ligne était à l'écran. */
  incompletes: number;
}

/** Posé avant le tap sur « Continuer » : chronomètre, et surveille chaque liste dès son apparition. */
async function surveillerListe(page: Page): Promise<void> {
  await ecran(page).evaluate(
    (racine, [lignes, options]) => {
      const releve: { duree: number | null; lignes: number; options: number; incompletes: number } = { duree: null, lignes: 0, options: 0, incompletes: 0 };
      (window as unknown as { __liste: typeof releve }).__liste = releve;
      let debut = 0;
      let complete = false;
      racine.addEventListener(
        'click',
        () => {
          debut = performance.now();
        },
        { capture: true, once: true },
      );
      const obs = new MutationObserver(() => {
        const listes = [...racine.querySelectorAll<HTMLSelectElement>('[data-testid="decision-valeur"] > select')];
        releve.lignes = listes.length;
        releve.options = listes.length === 0 ? 0 : Math.min(...listes.map((s) => s.options.length));
        releve.incompletes += listes.filter((s) => s.options.length !== options).length;
        if (complete || listes.length !== lignes) return;
        complete = true;
        requestAnimationFrame(() => {
          setTimeout(() => {
            releve.duree = performance.now() - debut;
            obs.disconnect();
          }, 0);
        });
      });
      obs.observe(racine, { subtree: true, childList: true });
    },
    [VALEURS_INCONNUES, OPTIONS_PAR_LISTE] as const,
  );
}

async function lireListe(page: Page): Promise<ReleveListe> {
  try {
    await page.waitForFunction(() => (window as unknown as { __liste: { duree: number | null } }).__liste.duree !== null, undefined, { timeout: 60_000 });
  } catch (cause) {
    const vu = await page.evaluate(() => (window as unknown as { __liste: ReleveListe }).__liste);
    throw new Error(
      `liste jamais complète : ${String(vu.lignes)} lignes vues sur ${String(VALEURS_INCONNUES)}, au moins ${String(vu.options)} options par liste sur ${String(OPTIONS_PAR_LISTE)} attendues`,
      { cause },
    );
  }
  return page.evaluate(() => (window as unknown as { __liste: ReleveListe }).__liste);
}

test('T159 : 100 cultures inconnues, liste complète en moins de 1 s à CPU ×4, sans tâche longue (médiane de plusieurs essais)', async ({ page }) => {
  test.setTimeout(DELAI_AMORCAGE_MS + 240_000);
  await jusquAuxColonnesAvecInconnues(page);
  await verifierSondes(page);
  const series = await repeterMesures(REPETITIONS_MESURE, async (i) => {
    if (i > 0) {
      await ecran(page).getByRole('button', { name: 'Retour' }).click();
      await expect(ecran(page)).toHaveAttribute('data-etape', 'colonnes');
    }
    await expect(ecran(page).getByRole('button', { name: 'Continuer', exact: true })).toBeEnabled();
    await page.waitForTimeout(500);
    await surveillerListe(page);
    await poserSondes(page);
    await ecran(page).getByRole('button', { name: 'Continuer', exact: true }).click();
    const releve = await lireListe(page);
    // Les « longtask » sont livrées après coup.
    await page.waitForTimeout(500);
    return { duree: releve.duree ?? Number.NaN, pire: Math.max(0, ...(await lireSondes(page))) };
  });
  console.log(decrireSerie('100 valeurs inconnues, liste complète', series.duree, LISTE_COMPLETE_MAX_MS));
  console.log(decrireSerie('100 valeurs inconnues, plus longue tâche', series.pire, TACHE_MAX_MS));
  expect(jugerSerie(series.duree, LISTE_COMPLETE_MAX_MS).raisons, 'du tap sur « Continuer » à la liste complète').toEqual([]);
  expect(jugerSerie(series.pire, TACHE_MAX_MS).raisons, 'tâche longue pendant que la liste se dessine').toEqual([]);
});

/**
 * T159 — critère 2 : aucune liste n'est montrée incomplète, même un instant. Elle ne se remplit
 * donc pas à l'ouverture (un <select> natif ouvert ne se met pas à jour de façon sûre sur iPhone) :
 * le premier tap, le clavier et le lecteur d'écran trouvent toutes les cultures.
 */
test('T159 : chaque liste de cultures est complète dès son apparition, avant tout focus ou tap', async ({ page }) => {
  test.setTimeout(DELAI_AMORCAGE_MS + 120_000);
  await jusquAuxColonnesAvecInconnues(page);
  await surveillerListe(page);
  await continuer(page);
  const releve = await lireListe(page);
  expect(releve.incompletes, `listes sans leurs ${String(OPTIONS_PAR_LISTE)} options`).toBe(0);

  // Au clavier, sans avoir rien touché : la dernière liste se choisit à la frappe.
  const derniere = ecran(page).getByRole('combobox', { name: `Culture pour « Légume inconnu ${String(VALEURS_INCONNUES - 1)} »` });
  await derniere.focus();
  await derniere.press('t');
  await expect(derniere).toHaveValue(espece('Tomate'));
  // Lecteur d'écran : toutes les cultures sont dans l'arbre d'accessibilité.
  await expect(derniere.getByRole('option')).toHaveCount(OPTIONS_PAR_LISTE);
});
