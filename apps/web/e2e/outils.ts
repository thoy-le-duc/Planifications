import { expect, type Page } from '@playwright/test';
import { MARQUE_APP_PRETE } from '../src/perf.ts';

/** CPU ralenti ×4 : le profil « mobile milieu de gamme » de Lighthouse. */
export const RALENTISSEMENT_CPU = 4;

export async function ralentirCpu(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: RALENTISSEMENT_CPU });
}

/** Temps (ms) entre le début de la navigation et le premier affichage de l'appli. */
export async function tempsAppPrete(page: Page): Promise<number> {
  await expect(page.getByTestId('app')).toBeVisible();
  await page.waitForFunction((nom) => performance.getEntriesByName(nom, 'mark').length > 0, MARQUE_APP_PRETE);
  return page.evaluate((nom) => performance.getEntriesByName(nom, 'mark')[0]?.startTime ?? Number.NaN, MARQUE_APP_PRETE);
}

/**
 * T09b — violations de la CSP vues par la page : événements `securitypolicyviolation` (script
 * d'initialisation de Playwright, que la CSP ne bloque pas) et messages de la console qui
 * mentionnent la Content Security Policy. À appeler avant `page.goto`.
 */
export async function surveillerCsp(page: Page): Promise<() => Promise<string[]>> {
  const console_: string[] = [];
  page.on('console', (message) => {
    if (/content security policy/i.test(message.text())) console_.push(`console : ${message.text()}`);
  });
  await page.addInitScript(() => {
    const violations: string[] = [];
    (window as unknown as { __violationsCsp: string[] }).__violationsCsp = violations;
    document.addEventListener('securitypolicyviolation', (e) => {
      violations.push(`${e.effectiveDirective} ${e.blockedURI} (${e.sourceFile}:${String(e.lineNumber)})`);
    });
  });
  return async () => {
    const dansLaPage = await page.evaluate(() => (window as unknown as { __violationsCsp?: string[] }).__violationsCsp ?? []);
    return [...dansLaPage, ...console_];
  };
}

/** Injecte un script en ligne ; vrai s'il s'est exécuté (la CSP ne l'a pas bloqué). */
export async function scriptEnLigneExecute(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const fenetre = window as unknown as { __scriptEnLigne?: boolean };
    delete fenetre.__scriptEnLigne;
    const script = document.createElement('script');
    script.textContent = 'window.__scriptEnLigne = true;';
    document.head.append(script);
    // Relu par une fonction : TypeScript croit la propriété encore absente après le delete.
    const lire = (): unknown => fenetre.__scriptEnLigne;
    return lire() === true;
  });
}

/**
 * T20 — nombre de répétitions d'une mesure de temps d'écran. Une mesure isolée sur une machine
 * partagée (CI) ne distingue pas la charge de la machine d'une vraie régression : on compare la
 * MÉDIANE de ces répétitions au budget, jamais le minimum (budgets inchangés).
 */
export const REPETITIONS_MESURE = 5;

/** Les valeurs d'une mesure répétée, dans l'ordre des répétitions, et leur médiane. */
export interface SerieMesures {
  readonly valeurs: readonly number[];
  readonly mediane: number;
}

/** Médiane (moyenne des deux valeurs centrales pour un nombre pair) ; NaN pour une liste vide. */
export function mediane(valeurs: readonly number[]): number {
  if (valeurs.length === 0) return Number.NaN;
  const triees = [...valeurs].sort((a, b) => a - b);
  const milieu = Math.floor(triees.length / 2);
  const haut = triees[milieu] ?? Number.NaN;
  return triees.length % 2 === 1 ? haut : ((triees[milieu - 1] ?? Number.NaN) + haut) / 2;
}

/**
 * Répète `fois` fois une mesure qui relève plusieurs temps nommés (ms) à chaque répétition, et
 * renvoie, pour chaque nom, les valeurs et leur médiane. C'est à `mesure` de repartir du même
 * point à chaque répétition (rechargement, page servie par le service worker, base rouverte).
 * La 1re répétition suit l'installation (caches du navigateur et de V8 encore froids) et est
 * presque toujours la plus lente ; les suivantes sont à chaud. Elle est comptée exprès, sans
 * chauffe cachée : la médiane reflète l'usage quotidien, premier lancement compris (décision
 * du chef, T20).
 */
export async function repeterMesures<K extends string>(
  fois: number,
  mesure: (repetition: number) => Promise<Readonly<Record<K, number>>>,
): Promise<Record<K, SerieMesures>> {
  const releves: Readonly<Record<K, number>>[] = [];
  for (let i = 0; i < fois; i += 1) releves.push(await mesure(i));
  const premier = releves[0];
  if (premier === undefined) throw new Error('repeterMesures : aucune répétition');
  const noms = Object.keys(premier) as K[];
  const series = {} as Record<K, SerieMesures>;
  for (const nom of noms) {
    const valeurs = releves.map((r) => r[nom]);
    series[nom] = { valeurs, mediane: mediane(valeurs) };
  }
  return series;
}

/** Répète `fois` fois une seule mesure de temps (ms). */
export async function repeterMesure(fois: number, mesure: (repetition: number) => Promise<number>): Promise<SerieMesures> {
  const { temps } = await repeterMesures(fois, async (i) => ({ temps: await mesure(i) }));
  return temps;
}

/**
 * T11b — garde-fou en plus de la médiane (relecture de T20) : une répétition qui explose fait aussi
 * échouer la mesure, si elle dépasse FACTEUR_MAX_BUDGET fois le budget.
 */
export const FACTEUR_MAX_BUDGET = 1.5;

export interface VerdictSerie {
  /** medianeOk && maximumOk. */
  readonly ok: boolean;
  /** Médiane de la série strictement sous le budget. */
  readonly medianeOk: boolean;
  /** Plus haute valeur au plus FACTEUR_MAX_BUDGET × budget. */
  readonly maximumOk: boolean;
  readonly maximum: number;
  /** Une phrase par critère manqué ; vide si la mesure passe. */
  readonly raisons: readonly string[];
}

/** Juge une série : médiane (celle de la série, non recalculée) sous le budget, et maximum sous 1,5 × budget. */
export function jugerSerie(serie: SerieMesures, budgetMs: number): VerdictSerie {
  const maximum = Math.max(...serie.valeurs);
  const limite = FACTEUR_MAX_BUDGET * budgetMs;
  const medianeOk = serie.mediane < budgetMs;
  const maximumOk = maximum <= limite;
  const raisons: string[] = [];
  if (!medianeOk) raisons.push(`médiane ${serie.mediane.toFixed(1)} ms, pas sous le budget de ${String(budgetMs)} ms`);
  if (!maximumOk) raisons.push(`plus haute valeur ${String(maximum)} ms, au-delà de ${String(limite)} ms (${String(FACTEUR_MAX_BUDGET)} × ${String(budgetMs)} ms)`);
  return { ok: medianeOk && maximumOk, medianeOk, maximumOk, maximum, raisons };
}

/** Ligne de journal : « libellé : 212, 230, 198, 250, 221 ms → médiane 221 ms (budget 300 ms) ». */
export function decrireSerie(libelle: string, serie: SerieMesures, budgetMs: number): string {
  const valeurs = serie.valeurs.map((v) => v.toFixed(0)).join(', ');
  return `${libelle} : ${valeurs} ms → médiane ${serie.mediane.toFixed(0)} ms (budget ${String(budgetMs)} ms)`;
}

/**
 * T11d — fluidité d'un défilement, comptée en images à 60 Hz plutôt qu'en millisecondes pile sur
 * une frontière d'image. Voir l'en-tête de plan.e2e.ts pour la justification de la statistique.
 */
export const IMAGE_60HZ_MS = 1000 / 60;

/**
 * Images perdues entre deux images affichées : un intervalle de requestAnimationFrame vaut un
 * nombre entier d'images à 60 Hz (aligné sur la synchro verticale), au bruit d'horloge près ;
 * on l'arrondit à l'image la plus proche. 16,7 ms → 0 ; 33,4 → 1 ; 50,0 ou 50,1 → 2 ; 66,7 → 3.
 */
export function imagesPerdues(intervalleMs: number): number {
  return Math.max(0, Math.round(intervalleMs / IMAGE_60HZ_MS) - 1);
}

/** Un passage de défilement : intervalles entre images (ms), démarrage de la mesure exclu. */
export interface PassageDefilement {
  readonly intervalles: readonly number[];
  /** T115 : instant (ms) où finit chaque intervalle, quand le test le relève (imputation aux tâches longues, fluidite-3d.ts). */
  readonly fins?: readonly number[];
}

/** Verdict sur plusieurs passages de défilement. */
export interface VerdictDefilement {
  /** Pour chaque passage, le plus grand nombre d'images perdues d'affilée (un seul intervalle). */
  readonly pirePerduesParPassage: readonly number[];
  /** Pour chaque passage, le pire intervalle (ms), pour le journal. */
  readonly pireMsParPassage: readonly number[];
  /** Pour chaque passage, le nombre d'intervalles au-delà de la limite, pour le journal. */
  readonly rafalesParPassage: readonly number[];
  /** Pour chaque passage, le nombre d'intervalles mesurés. */
  readonly intervallesParPassage: readonly number[];
  /** Nombre de passages qui ont perdu plus de `limiteImagesPerdues` images d'affilée au moins une fois. */
  readonly passagesSaccades: number;
  readonly limiteImagesPerdues: number;
  readonly passagesPourEchec: number;
  /** Total, sur tous les passages, des intervalles au-delà de la limite (somme de rafalesParPassage). */
  readonly rafalesTotal: number;
  readonly rafalesTotalMax: number;
  /** Faux dès que `passagesPourEchec` passages au moins sont saccadés, OU que `rafalesTotal` dépasse `rafalesTotalMax`. */
  readonly fluide: boolean;
}

/**
 * Juge un défilement mesuré en plusieurs passages. Un passage est « saccadé » s'il a perdu, au
 * moins une fois, plus de `limiteImagesPerdues` images d'affilée. Le défilement échoue si au
 * moins `passagesPourEchec` passages sont saccadés (un saccadement de l'appli se reproduit d'un
 * passage à l'autre, une rafale due à la machine non), OU si le total des intervalles au-delà de
 * la limite, sur tous les passages, dépasse `rafalesTotalMax` (un gel répété dans moins de
 * passages, mais plusieurs fois par passage). Justification chiffrée : plan.e2e.ts, T11d.
 */
export function jugerDefilement(
  passages: readonly PassageDefilement[],
  limiteImagesPerdues: number,
  passagesPourEchec: number,
  rafalesTotalMax: number,
): VerdictDefilement {
  if (passages.length === 0) throw new Error('jugerDefilement : aucun passage');
  if (passagesPourEchec < 1 || passagesPourEchec > passages.length) throw new Error('jugerDefilement : seuil de passages hors bornes');
  const pireMsParPassage = passages.map((p) => Math.max(0, ...p.intervalles));
  const pirePerduesParPassage = pireMsParPassage.map(imagesPerdues);
  const rafalesParPassage = passages.map((p) => p.intervalles.filter((i) => imagesPerdues(i) > limiteImagesPerdues).length);
  const intervallesParPassage = passages.map((p) => p.intervalles.length);
  const passagesSaccades = pirePerduesParPassage.filter((n) => n > limiteImagesPerdues).length;
  const rafalesTotal = rafalesParPassage.reduce((total, n) => total + n, 0);
  return {
    pirePerduesParPassage,
    pireMsParPassage,
    rafalesParPassage,
    intervallesParPassage,
    passagesSaccades,
    limiteImagesPerdues,
    passagesPourEchec,
    rafalesTotal,
    rafalesTotalMax,
    fluide: passagesSaccades < passagesPourEchec && rafalesTotal <= rafalesTotalMax,
  };
}

/**
 * Ligne de journal : « libellé : pire rafale 1, 2, 1, 3, 1 images perdues (33.4, 50.0, …) ;
 * au-delà de 2 : 0, 0, 0, 1, 0 intervalles sur 500 → 1 passage saccadé sur 5 (échec à 4),
 * 1 intervalle fautif au total (échec au-delà de 6) ».
 */
export function decrireDefilement(libelle: string, v: VerdictDefilement): string {
  const perdues = v.pirePerduesParPassage.join(', ');
  const ms = v.pireMsParPassage.map((x) => x.toFixed(1)).join(', ');
  const rafales = v.rafalesParPassage.join(', ');
  const total = v.intervallesParPassage[0] ?? 0;
  const n = v.pirePerduesParPassage.length;
  return (
    `${libelle} : pire rafale ${perdues} images perdues (${ms} ms) ; au-delà de ${String(v.limiteImagesPerdues)} : ${rafales} intervalles sur ${String(total)}` +
    ` → ${String(v.passagesSaccades)} passage(s) saccadé(s) sur ${String(n)} (échec à ${String(v.passagesPourEchec)}),` +
    ` ${String(v.rafalesTotal)} intervalle(s) fautif(s) au total (échec au-delà de ${String(v.rafalesTotalMax)})`
  );
}

/**
 * T62 — nombre de manches au plus d'une mesure de défilement. Une rafale de la machine (fil
 * principal privé de CPU, compositeur ou processus GPU en attente : docs/mesures/T62.md) ne se
 * reproduit pas d'une manche à l'autre. Mêmes seuils à chaque manche : aucun n'est relâché.
 */
export const MANCHES_DEFILEMENT_MAX = 3;

/** Le verdict le moins mauvais : fluide d'abord, puis le moins de passages saccadés, puis d'intervalles fautifs. */
function moinsMauvais(a: VerdictDefilement, b: VerdictDefilement): VerdictDefilement {
  if (a.fluide !== b.fluide) return a.fluide ? a : b;
  if (a.passagesSaccades !== b.passagesSaccades) return a.passagesSaccades < b.passagesSaccades ? a : b;
  return a.rafalesTotal <= b.rafalesTotal ? a : b;
}

/** Résultat d'une mesure en manches. */
export interface ResultatManches {
  /** Vrai si la première manche est fluide, ou si UNE seule manche est fautive et que TOUTES les manches rejouées sont fluides. */
  readonly fluide: boolean;
  /** Nombre de manches fautives (non fluides) parmi celles mesurées. */
  readonly manchesFautives: number;
  /**
   * Le verdict à vérifier : la dernière manche (fluide) si le défilement passe ; sinon la moins
   * mauvaise des manches FAUTIVES, qui échoue donc aux seuils du test.
   */
  readonly retenu: VerdictDefilement;
  /** Toutes les manches mesurées, dans l'ordre, pour le journal. */
  readonly manches: readonly VerdictDefilement[];
}

/**
 * Mesure un défilement en manches : `manche(n)` mesure ses passages et rend leur verdict
 * (jugerDefilement, seuils du test). Première manche fluide : le défilement passe. Sinon, les
 * manches suivantes sont mesurées (jusqu'à `mancheMax` en tout) et doivent TOUTES être fluides :
 * une seule manche fautive est tolérée, et seulement si toutes celles qui la suivent sont
 * fluides. Une deuxième manche fautive fait échouer aussitôt (relecture T62 : « la première
 * fluide sur trois » laissait passer un à-coup de l'appli qui touche une manche sur trois
 * 26 fois sur 27 ; ici, il échoue dès qu'il touche deux manches).
 */
export async function mesurerEnManches(manche: (n: number) => Promise<VerdictDefilement>, mancheMax: number = MANCHES_DEFILEMENT_MAX): Promise<ResultatManches> {
  if (!Number.isInteger(mancheMax) || mancheMax < 1) throw new Error('mesurerEnManches : au moins une manche');
  const manches: VerdictDefilement[] = [];
  let pireFautive: VerdictDefilement | null = null;
  let manchesFautives = 0;
  for (let n = 0; n < mancheMax; n += 1) {
    const v = await manche(n);
    manches.push(v);
    if (v.fluide) {
      // Première manche fluide : rien à rejouer. Après une manche fautive : on va jusqu'au bout.
      if (manchesFautives === 0) return { fluide: true, manchesFautives, retenu: v, manches };
      continue;
    }
    manchesFautives += 1;
    pireFautive = pireFautive === null ? v : moinsMauvais(pireFautive, v);
    if (manchesFautives >= 2) break;
  }
  const derniere = manches[manches.length - 1];
  if (derniere === undefined) throw new Error('mesurerEnManches : aucune manche');
  // Une seule manche fautive, suivie d'au moins une manche rejouée, toutes fluides.
  if (manchesFautives === 1 && manches.length > 1 && derniere.fluide) return { fluide: true, manchesFautives, retenu: derniere, manches };
  if (pireFautive === null) throw new Error('mesurerEnManches : aucune manche fautive');
  return { fluide: false, manchesFautives, retenu: pireFautive, manches };
}

/** État lu dans la page par `attendreAvecProgres`. */
export interface EtatAttente {
  readonly fini: boolean;
  /** Tout ce qui change quand la page avance (semaine affichée, nombre de lignes…). */
  readonly progres: string | number;
}

export interface OptionsAttenteProgres {
  readonly lire: () => Promise<EtatAttente>;
  /** Échec si `progres` ne change pas pendant ce temps (ms). */
  readonly stagnationMs: number;
  /** Échec si l'attente totale dépasse ce temps (ms), même en avançant. */
  readonly plafondMs: number;
  readonly intervalleMs: number;
  readonly maintenant?: () => number;
  readonly pause?: (ms: number) => Promise<void>;
}

/**
 * T98 — attend un état stable plutôt qu'un délai fixe. Sous CPU ×4 et WebGL logiciel, une même
 * opération prend le double ou le triple quand la machine est chargée : un délai fixe confond
 * « lent » et « bloqué ». Ici l'attente n’échoue que si la page cesse d'avancer (`stagnationMs`),
 * ou dépasse un plafond large (`plafondMs`). Un gel de la page (lecture elle-même très lente) ne
 * compte pas comme une stagnation. Les mesures de fluidité, elles, restent jugées à part.
 */
export async function attendreAvecProgres(o: OptionsAttenteProgres): Promise<void> {
  const maintenant = o.maintenant ?? Date.now;
  const pause = o.pause ?? ((ms: number) => new Promise<void>((fini) => setTimeout(fini, ms)));
  const debut = maintenant();
  let dernier: string | number | undefined;
  let dernierChangement = debut;
  for (;;) {
    const avantLecture = maintenant();
    const etat = await o.lire();
    if (etat.fini) return;
    const t = maintenant();
    // Une lecture qui a elle-même attendu longtemps : la page était figée (fil principal pris, WebGL
    // logiciel), elle n'a pas pu avancer. Ce temps-là n'est pas une stagnation : le délai repart.
    if (t - avantLecture > o.stagnationMs / 2) dernierChangement = t;
    if (etat.progres !== dernier) {
      dernier = etat.progres;
      dernierChangement = t;
    }
    if (t - dernierChangement >= o.stagnationMs) throw new Error(`attente : la page stagne depuis ${String(t - dernierChangement)} ms (progrès « ${String(dernier)} »)`);
    if (t - debut >= o.plafondMs) throw new Error(`attente : plafond de ${String(o.plafondMs)} ms dépassé (progrès « ${String(dernier)} »)`);
    await pause(o.intervalleMs);
  }
}
