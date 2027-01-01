import { expect, type Page } from '@playwright/test';
import { IMAGE_60HZ_MS } from './outils.ts';
import { attendreFigee } from './animation-3d.ts';

/**
 * T29b — mesures de fluidité de la vue 3D qui ne dépendent pas de la charge de la machine.
 *
 * Constat mesuré (T29b) : sous SwiftShader (WebGL logiciel), une toile 1280 × 800 qui ne fait
 * que « clear » coûte déjà 18 à 24 ms de swap par image (intervalle médian 33 ms) ; la scène de
 * la ferme T07 y ajoute 9 à 10 ms, et le JavaScript de la vue pèse moins de 1 ms par image. Les
 * intervalles entre images mesurent donc surtout le rendu logiciel et la charge de la machine :
 * un même code passe ou échoue selon l'heure. Deux garde-fous remplacent la confiance dans ce
 * seul chiffre.
 *
 * 1. Garde-fous stables (indépendants de la charge), qui protègent contre une régression du code :
 * temps JavaScript des callbacks `requestAnimationFrame` par image dessinée (médiane et 95e
 * centile), appels de dessin (draw calls) et triangles par image. Bornes mesurées, avec marge :
 * ferme T07 2 appels et ~4 300 triangles ; jumeau T07 placé 7 appels et 29 506 triangles ; démo
 * 7 appels et ~5 774 triangles (après T29b ; avant : 5 100, 77 634 et 16 084) ; JavaScript 0,2 à 0,6 ms par image en médiane.
 *
 * 2. Critère d'images perdues RELATIF au plancher mesuré dans le même lancement : un intervalle
 * est « fautif » s'il dépasse max(seuil de 60 Hz de T27 : plus de 2 images perdues, soit 58,3 ms ;
 * 2 × l'intervalle médian d'une toile de même taille qui ne fait que « clear », même navigateur). Les seuils de nombre (passages saccadés,
 * intervalles fautifs au total) restent ceux de T27 et T29.
 *
 * Mesure : un script injecté avant tout code de la page enveloppe `requestAnimationFrame` (temps
 * passé dans chaque callback, par image) et les fonctions de dessin WebGL (appels et triangles
 * rattachés à l'image en cours). Seules comptent les images où l'appli a dessiné (au moins un
 * appel de dessin) : les callbacks de mesure du test, seuls, ne diluent pas la médiane.
 */

/** Une image où l'appli a dessiné : temps JavaScript des callbacks rAF, appels de dessin, triangles. */
export interface ImageMesuree {
  readonly js: number;
  readonly appels: number;
  readonly triangles: number;
}

/** T137 : un rappel rAF qui a dessiné, pour le seul message d'échec. */
export interface RappelDessin {
  readonly appels: number;
  readonly triangles: number;
  /** Début et fin du rappel (`performance.now`, ms). */
  readonly debut: number;
  readonly fin: number;
  /** Tâches passées depuis le début du relevé : deux rappels d'une même image de l'écran portent le même nombre. */
  readonly tache: number;
  /** La toile du dernier dessin du rappel. */
  readonly toile: string;
  /** Éléments `<canvas>` dans la page. */
  readonly toiles: number;
}

/** Une image relevée : les totaux, et le détail de ce qui les compose. */
export interface ImageDetaillee {
  readonly appels: number;
  readonly triangles: number;
  readonly rappels: readonly RappelDessin[];
}

/**
 * T137 — de quoi est faite l'image la plus chargée (en appels, puis en triangles si c'est une autre) : un ou plusieurs rappels, leur
 * écart, une tâche passée ou non entre eux, leurs toiles. Une tâche passée prouve deux images de l'écran sous le même horodatage ;
 * « non » ne prouve pas le contraire (le navigateur peut servir l'image suivante avant la tâche témoin).
 */
export function decrireChargees(images: readonly ImageDetaillee[]): string {
  const plus = (cle: 'appels' | 'triangles'): ImageDetaillee | undefined => images.reduce<ImageDetaillee | undefined>((m, i) => (m === undefined || i[cle] > m[cle] ? i : m), undefined);
  const decrire = (titre: string, i: ImageDetaillee): string =>
    `${titre} : ${String(i.appels)} appels, ${String(i.triangles)} triangles, ${String(i.rappels.length)} rappel(s) ayant dessiné` +
    i.rappels
      .map((a, n) => {
        const avant = i.rappels[n - 1];
        const ecart = avant === undefined ? '' : `, ${(a.debut - avant.fin).toFixed(2)} ms après le précédent, tâche passée entre les deux : ${a.tache === avant.tache ? 'non' : 'oui'}`;
        return `\n  ${String(n + 1)}. ${String(a.appels)} appels, ${String(a.triangles)} triangles, ${(a.fin - a.debut).toFixed(2)} ms, ${a.toile} (${String(a.toiles)} dans la page)${ecart}`;
      })
      .join('');
  const a = plus('appels');
  const t = plus('triangles');
  if (a === undefined || t === undefined) return '';
  return decrire('image la plus chargée en appels', a) + (t === a ? '' : `\n${decrire('image la plus chargée en triangles', t)}`);
}

/** Garde-fous communs à toutes les scènes : la même régression de code ne doit passer nulle part. */
export const JS_MEDIANE_MAX_MS = 4;
export const JS_P95_MAX_MS = 8;

/** Bornes de dessin par image selon la scène (ferme T07 : 2 appels et ~4 300 triangles mesurés). */
export interface BornesDessin {
  readonly appelsMax: number;
  readonly trianglesMax: number;
}
/**
 * T32b : 3 appels (2 + un par forme ; la ferme T07 n'a que le profil générique, une seule forme) et au
 * plus 14 000 triangles : ~4 300 de la ferme, plus au pire PLANTS_MAX_TOTAL (180) plants de 48 triangles
 * = 9 600. Mesuré : 4 300 en navigation et en vol (plants fondus en masse de loin), 9 100 en fin de vol
 * près d'une zone, 11 020 en zoom serré (100 plants). Avant T32b : 5 500.
 * T32e : 4 appels : le maillage partagé des balises « à récolter » (et des tuteurs et fruits, 8
 * triangles par instance) s'ajoute dès qu'une forme de plant est en détail. Un appel instancié de plus,
 * sans changer les bornes de temps (JS_MEDIANE_MAX_MS, JS_P95_MAX_MS), justifié dans la PR.
 */
export const BORNES_FERME_T07: BornesDessin = { appelsMax: 4, trianglesMax: 14_000 };
/** Jumeau de la ferme T07 placée (bâtiments, arceaux, bâches) : plus de géométrie que la ferme seule. */
/**
 * T118 : 12 appels (8 + 4) : la ferme animée ajoute au plus 2 appels de véhicules (tracteur, voiture, un InstancedMesh par modèle) et 2
 * d'éclairages (cubes émissifs et route, halos, la nuit seulement) : budget du ticket, sans ombres portées des véhicules (pas d'appel de plus).
 */
// T122a : de vrais plants à leur écartement autour de la caméra (un appel par silhouette visible, enveloppe ENVELOPPE_PLANTS de rendu-cultures.ts),
// le couvert de toute la ferme (un appel), le palissage (un appel), à la place des barres de couleur. Mesuré en CI : 12 appels et 39 494 triangles
// (jumeau), 13 appels et 42 620 triangles (zoom serré en pleine récolte).
export const BORNES_JUMEAU_T07: BornesDessin = { appelsMax: 16, trianglesMax: 55_000 };
/**
 * T91 : jumeau de la ferme T07 placée, en détail serré en pleine récolte (plants, fruits et balises de T32e en plus des
 * serres) : mesuré 9 appels et de 35 258 à 36 218 triangles selon l'exécution (glissé de 60 images, e2e/vue-3d-recolte-ferme-t07.e2e.ts), contre 8 et 35 000
 * pour le jumeau seul. Avant T91 ce test mesurait la ferme non placée (BORNES_FERME_T07) : la même scène placée porte
 * les serres, d'où un appel de plus et 258 triangles de plus ; bornes de temps (JavaScript par image) inchangées.
 */
/** T118 : 13 appels (9 + 4 de la ferme animée, voir BORNES_JUMEAU_T07) ; mesuré 13, de nuit (heure fixée par instrumenter3d). */
export const BORNES_JUMEAU_RECOLTE_T07: BornesDessin = { appelsMax: 17, trianglesMax: 60_000 };
/**
 * Démo : 8 appels avant T32d ; 9 depuis (mesuré : 9 au plus en glissé, 6 974 triangles sur 8 000) : l'InstancedMesh des tuteurs de la tomate ajoute un appel.
 * T103 : 10 : la démo montre un chauffage en marche et un voile tiré, qui se dessinent ensemble en UN InstancedMesh (lueur et voile, 24 triangles) ; mesuré 11 avec deux appels séparés.
 */
/**
 * T118 : 14 appels, de nuit (heure fixée par instrumenter3d) : la démo a désormais ses chemins (un maillage) et la ferme animée ajoute
 * 4 appels au plus (2 de véhicules, 2 d'éclairages) ; mesuré 14. Triangles : 9 300 pour 9 098 mesurés (7 970 avant : chemins, une dizaine
 * de véhicules de moins de 200 triangles, mâts, têtes de lampadaires et fenêtres en cubes ; plus de route ni de tirets).
 */
// T111 : + 2 appels au plus pour les arbres et les surfaces (16) ; 10 000 triangles pour 9 807 mesurés (38 arbres en silhouette légère, 2 surfaces).
// T122a : cultures naturelles (voir BORNES_JUMEAU_T07) : sept silhouettes au plus dans la démo, enveloppe de 20 000 triangles au téléphone, 22 000 sur ordinateur, en « Champ » ; mesuré, après réunion avec T122b, 22 appels et 33 081 triangles.
export const BORNES_DEMO: BornesDessin = { appelsMax: 24, trianglesMax: 36_000 };

/** Script injecté dans chaque document, avant son code (page.addInitScript). Sans dépendance (exporté pour son test unitaire). */
export function scriptMesure(): void {
  interface Courante {
    t: number;
    js: number;
    appels: number;
    triangles: number;
    rappels: { appels: number; triangles: number; debut: number; fin: number; tache: number; toile: string; toiles: number }[];
  }
  interface Etat {
    actif: boolean;
    images: Courante[];
    courante: Courante | null;
    appels: number;
    triangles: number;
    /** T115 : tâches longues (> 50 ms) du fil principal : début et durée, dans l'origine des temps des images. */
    longues: { debut: number; duree: number }[];
    /** T115 : images longues (LoAF) : début, durée et temps de script. */
    frames: { debut: number; duree: number; script: number }[];
    /** Les deux observateurs sont actifs : sans eux, le relevé est « non mesuré » (null), jamais « zéro tâche ». */
    supportLongtask: boolean;
    supportLoaf: boolean;
    /** T137 : tâches passées, et le contexte du dernier dessin. */
    tache: number;
    contexte: { canvas?: unknown } | null;
  }
  const w = window as unknown as { __fluidite?: Etat; __fluiditeDemarrer?: () => void; __fluiditeArreter?: () => Courante[] };
  if (w.__fluidite !== undefined) return;
  const etat: Etat = { actif: false, images: [], courante: null, appels: 0, triangles: 0, longues: [], frames: [], supportLongtask: false, supportLoaf: false, tache: 0, contexte: null };
  // T115 : un intervalle fautif n'est imputé au code de la page que si une tâche longue (> 50 ms) ou une image longue chargée en script
  // (LoAF, scriptDuration) le recouvre ; sinon il vient du rendu logiciel ou de la machine.
  let observateurLongtask: PerformanceObserver | null = null;
  let observateurLoaf: PerformanceObserver | null = null;
  const enregistrer = (entrees: PerformanceEntryList): void => {
    for (const e of entrees) {
      if (e.entryType === 'longtask') etat.longues.push({ debut: e.startTime, duree: e.duration });
      else if (e.entryType === 'long-animation-frame') etat.frames.push({ debut: e.startTime, duree: e.duration, script: (e as unknown as { scriptDuration?: number }).scriptDuration ?? 0 });
    }
  };
  try {
    observateurLongtask = new PerformanceObserver((liste) => {
      enregistrer(liste.getEntries());
    });
    observateurLongtask.observe({ type: 'longtask', buffered: false });
    etat.supportLongtask = true;
  } catch {
    // navigateur sans tâches longues : le relevé sera « non mesuré »
  }
  try {
    observateurLoaf = new PerformanceObserver((liste) => {
      enregistrer(liste.getEntries());
    });
    observateurLoaf.observe({ type: 'long-animation-frame', buffered: false });
    etat.supportLoaf = true;
  } catch {
    // pas d'images longues : seules les tâches longues imputent (limite notée dans le journal)
  }
  w.__fluidite = etat;

  const trianglesDe = (mode: number, n: number): number => (mode === 4 ? Math.floor(n / 3) : mode === 5 || mode === 6 ? Math.max(0, n - 2) : 0);
  const envelopper = (proto: object, nom: string, instances: boolean): void => {
    const original = (proto as Record<string, unknown>)[nom];
    if (typeof original !== 'function') return;
    (proto as Record<string, unknown>)[nom] = function (this: unknown, ...args: unknown[]): unknown {
      // drawArrays(mode, first, count[, instances]) ; drawElements(mode, count, type, offset[, instances]) ;
      // drawRangeElements(mode, start, end, count, type, offset).
      const mode = Number(args[0]);
      const count = nom === 'drawArrays' || nom === 'drawArraysInstanced' ? Number(args[2]) : nom === 'drawRangeElements' ? Number(args[3]) : Number(args[1]);
      const nb = instances ? Number(args[nom === 'drawArraysInstanced' ? 3 : 4]) : 1;
      etat.appels += 1;
      etat.contexte = this as { canvas?: unknown };
      etat.triangles += trianglesDe(mode, count) * (Number.isFinite(nb) ? nb : 1);
      return (original as (...a: unknown[]) => unknown).apply(this, args);
    };
  };
  for (const ctor of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
    const proto = (window as unknown as Record<string, { prototype?: object } | undefined>)[ctor]?.prototype;
    if (proto === undefined) continue;
    for (const nom of ['drawArrays', 'drawElements', 'drawRangeElements']) envelopper(proto, nom, false);
    for (const nom of ['drawArraysInstanced', 'drawElementsInstanced']) envelopper(proto, nom, true);
  }

  // T137 : une tâche témoin après chaque rappel qui a dessiné. Elle ne peut pas passer entre deux rappels d'une même image de l'écran.
  const temoin = new MessageChannel();
  temoin.port1.onmessage = () => {
    etat.tache += 1;
  };
  const numeros = new WeakMap<object, number>();
  let dernierNumero = 0;
  const nommerToile = (toile: unknown): string => {
    if (typeof toile !== 'object' || toile === null) return 'toile inconnue';
    let n = numeros.get(toile);
    if (n === undefined) {
      dernierNumero += 1;
      n = dernierNumero;
      numeros.set(toile, n);
    }
    const t = toile as { isConnected?: boolean; dataset?: { testid?: string } };
    return `toile ${String(n)} ${t.dataset?.testid ?? 'sans nom'}${t.isConnected === false ? ' (hors de la page)' : ''}`;
  };

  const natif = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (rappel: FrameRequestCallback): number =>
    natif((t: number) => {
      const appels0 = etat.appels;
      const triangles0 = etat.triangles;
      const debut = performance.now();
      etat.contexte = null;
      try {
        rappel(t);
      } finally {
        if (etat.actif) {
          const fin = performance.now();
          const c = etat.courante !== null && etat.courante.t === t ? etat.courante : { t, js: 0, appels: 0, triangles: 0, rappels: [] };
          if (c !== etat.courante) {
            etat.courante = c;
            etat.images.push(c);
          }
          c.js += fin - debut;
          c.appels += etat.appels - appels0;
          c.triangles += etat.triangles - triangles0;
          if (etat.appels > appels0) {
            const toiles = typeof document === 'undefined' ? 0 : document.querySelectorAll('canvas').length;
            c.rappels.push({ appels: etat.appels - appels0, triangles: etat.triangles - triangles0, debut, fin, tache: etat.tache, toile: nommerToile((etat.contexte as { canvas?: unknown } | null)?.canvas), toiles });
            temoin.port2.postMessage(0);
          }
        }
      }
    });
  w.__fluiditeDemarrer = () => {
    etat.images = [];
    etat.longues = [];
    etat.frames = [];
    etat.courante = null;
    etat.actif = true;
  };
  w.__fluiditeArreter = () => {
    // Les entrées arrivent en différé : on vide la file avant d'arrêter.
    if (observateurLongtask !== null) enregistrer(observateurLongtask.takeRecords());
    if (observateurLoaf !== null) enregistrer(observateurLoaf.takeRecords());
    etat.actif = false;
    return etat.images;
  };
}

/** À appeler au début du test, avant le premier `goto` : la page est instrumentée à chaque chargement. */
export async function instrumenter3d(page: Page, jour?: string): Promise<void> {
  await page.addInitScript(scriptMesure);
  // T118 : l'heure de la machine ne doit pas changer la mesure. Les éclairages de nuit (halos, feux) ajoutent des appels de dessin : on mesure
  // toujours le pire cas, à 22 h (heure de Paris, 21 h UTC : de nuit en hiver comme en été), le même jour que la machine.
  // L'horloge de Playwright est évitée (elle remplace aussi requestAnimationFrame) : seule `Date` est décalée, le temps continue de couler.
  // T190 : `jour` (essais sur des jeux datés) remplace celui de la machine ; `figerJour` ne le décale alors plus.
  const nuit = jour === undefined ? new Date() : new Date(`${jour}T12:00:00Z`);
  nuit.setUTCHours(21, 0, 0, 0);
  await page.addInitScript(([cible, fige]) => {
    if (fige) (globalThis as { __jourFige?: true }).__jourFige = true;
    const Reelle = Date;
    const decalage = cible - Reelle.now();
    class Decalee extends Reelle {
      constructor(...a: unknown[]) {
        if (a.length === 0) super(Reelle.now() + decalage);
        else super(...(a as [number]));
      }
      static override now(): number {
        return Reelle.now() + decalage;
      }
    }
    window.Date = Decalee as unknown as DateConstructor;
  }, [nuit.getTime(), jour !== undefined] as const);
}

/** Commence à relever les images (efface le relevé précédent). */
export async function demarrerImages(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as { __fluiditeDemarrer?: () => void }).__fluiditeDemarrer?.();
  });
}

/** T180 : la qualité de la vue à la fin de chaque relevé, pour le seul message d'échec (les annotations de la CI ne reprennent que lui). */
const qualites = new WeakMap<readonly ImageMesuree[], string>();
/** T137 : le détail de l'image la plus chargée de chaque relevé, pour le seul message d'échec. */
const chargees = new WeakMap<readonly ImageMesuree[], string>();

/** Arrête le relevé et rend les images où l'appli a dessiné (au moins un appel de dessin). */
export async function arreterImages(page: Page): Promise<ImageMesuree[]> {
  const toutes = await page.evaluate(() => (window as unknown as { __fluiditeArreter?: () => (ImageMesuree & ImageDetaillee)[] }).__fluiditeArreter?.() ?? null);
  if (toutes === null) throw new Error('page non instrumentée : instrumenter3d(page) avant le premier goto');
  const images = toutes.filter((i) => i.appels > 0).map((i) => ({ js: i.js, appels: i.appels, triangles: i.triangles }));
  chargees.set(images, decrireChargees(toutes.filter((i) => i.appels > 0)));
  qualites.set(images, await page.evaluate(() => document.querySelector<HTMLElement>('[data-testid="vue-3d"]')?.dataset.qualite ?? 'inconnue'));
  return images;
}

/** Ce que le fil principal a subi pendant le relevé (depuis `demarrerImages`), dans l'origine des temps des images. */
export interface ReleveCharge {
  readonly taches: readonly { readonly debut: number; readonly duree: number }[];
  readonly frames: readonly { readonly debut: number; readonly duree: number; readonly script: number }[];
  /** Les images longues (LoAF) sont-elles relevées ? Sinon, une régression de 42 à 50 ms de script (sous le seuil des tâches longues) n'est pas vue. */
  readonly loaf: boolean;
}

/** Le relevé, ou `null` s'il n'a pas pu être fait (page non instrumentée, tâches longues non prises en charge) : le jugement est alors strict. */
export async function lireReleveCharge(page: Page): Promise<ReleveCharge | null> {
  return page.evaluate(() => {
    const e = (window as unknown as { __fluidite?: { longues: { debut: number; duree: number }[]; frames: { debut: number; duree: number; script: number }[]; supportLongtask: boolean; supportLoaf: boolean } }).__fluidite;
    if (!e?.supportLongtask) return null;
    return { taches: e.longues, frames: e.frames, loaf: e.supportLoaf };
  });
}

/** Ligne de journal : tâches longues et images longues pendant la mesure, ou « non mesurées ». */
export async function journaliserTachesLongues(libelle: string, page: Page): Promise<void> {
  const r = await lireReleveCharge(page);
  if (r === null) {
    console.log(`${libelle} : tâches longues non mesurées : aucun intervalle fautif n'est excusé`);
    return;
  }
  const lourdes = r.frames.filter((f) => f.script >= SCRIPT_LOAF_MIN_MS);
  console.log(
    `${libelle} : ${String(r.taches.length)} tâche(s) longue(s) du fil principal (> 50 ms) : ${r.taches.slice(0, 30).map((t) => Math.round(t.duree)).join(', ')} ms ; ` +
      (r.loaf ? `${String(lourdes.length)} image(s) longue(s) avec au moins ${String(SCRIPT_LOAF_MIN_MS)} ms de script` : 'images longues (LoAF) non prises en charge : une régression de script sous 50 ms n\u2019est pas vue'),
  );
}

function centile(valeurs: readonly number[], p: number): number {
  if (valeurs.length === 0) return Number.NaN;
  const t = [...valeurs].sort((a, b) => a - b);
  return t[Math.min(t.length - 1, Math.ceil(p * t.length) - 1)] ?? Number.NaN;
}

export interface ResumeImages {
  readonly images: number;
  readonly jsMedianeMs: number;
  readonly jsP95Ms: number;
  readonly appelsMax: number;
  readonly trianglesMax: number;
}

export function resumerImages(images: readonly ImageMesuree[]): ResumeImages {
  const js = images.map((i) => i.js);
  return {
    images: images.length,
    jsMedianeMs: centile(js, 0.5),
    jsP95Ms: centile(js, 0.95),
    appelsMax: Math.max(0, ...images.map((i) => i.appels)),
    trianglesMax: Math.max(0, ...images.map((i) => i.triangles)),
  };
}

/** Ligne de journal des garde-fous. */
export function decrireImages(libelle: string, r: ResumeImages, bornes: BornesDessin): string {
  return (
    `${libelle} : ${String(r.images)} images dessinées, JavaScript par image médiane ${r.jsMedianeMs.toFixed(2)} ms (max ${String(JS_MEDIANE_MAX_MS)}),` +
    ` 95e centile ${r.jsP95Ms.toFixed(2)} ms (max ${String(JS_P95_MAX_MS)}), appels de dessin au plus ${String(r.appelsMax)} (max ${String(bornes.appelsMax)}),` +
    ` triangles au plus ${String(r.trianglesMax)} (max ${String(bornes.trianglesMax)})`
  );
}

/** Garde-fous stables : JavaScript par image, appels de dessin et triangles. Indépendants de la charge. */
export function verifierGardeFous(libelle: string, images: readonly ImageMesuree[], bornes: BornesDessin, imagesMin: number): ResumeImages {
  const r = resumerImages(images);
  console.log(decrireImages(libelle, r, bornes));
  // T180 : tout le relevé dans chaque échec : appels, triangles, images et qualité, quelle que soit la borne franchie la première.
  const releve = `\n${decrireImages(libelle, r, bornes)}, qualité ${qualites.get(images) ?? 'inconnue'}\n${chargees.get(images) ?? ''}`;
  expect(r.images, `${libelle} : images dessinées relevées${releve}`).toBeGreaterThanOrEqual(imagesMin);
  expect(r.jsMedianeMs, `${libelle} : JavaScript par image, médiane (ms)${releve}`).toBeLessThanOrEqual(JS_MEDIANE_MAX_MS);
  expect(r.jsP95Ms, `${libelle} : JavaScript par image, 95e centile (ms)${releve}`).toBeLessThanOrEqual(JS_P95_MAX_MS);
  expect(r.appelsMax, `${libelle} : appels de dessin par image${releve}`).toBeLessThanOrEqual(bornes.appelsMax);
  expect(r.trianglesMax, `${libelle} : triangles par image${releve}`).toBeLessThanOrEqual(bornes.trianglesMax);
  return r;
}

// ── Plancher : le coût du rendu logiciel seul ────────────────────────────────────────────────

export interface Plancher {
  /** Intervalle médian (ms) entre deux images d'une toile WebGL de même taille qui ne fait que « clear ». */
  readonly medianeMs: number;
  /** Au-delà de cet intervalle (ms), une image est « fautive » : max(plancher de 60 Hz de T27, 2 × plancher mesuré). */
  readonly seuilFautifMs: number;
  /** T115 : intervalles de la toile « clear » au-delà de 58,3 ms, sur `imagesMesurees` : le bruit de la machine, sans la scène. */
  readonly bruitFautifs: number;
  readonly imagesMesurees: number;
}

/** Plafond du seuil d'un intervalle fautif (ms). */
export const SEUIL_FAUTIF_PLAFOND_MS = 100;
/** Au-delà de ce plancher médian (ms), la machine est trop chargée pour juger la fluidité : le test échoue. */
export const PLANCHER_MAX_MS = 40;
/** T34 : marge minimale (ms) d'un vol de caméra au-delà de sa durée contractuelle : la marge historique. */
export const MARGE_VOL_MIN_MS = 100;
/** T34 : plafond (ms) de cette marge, pour qu'un vrai ralentissement du vol échoue toujours. */
export const MARGE_VOL_MAX_MS = 200;

/**
 * T34 : marge (ms) accordée à la durée d'un vol de caméra, déduite du plancher mesuré dans le même
 * lancement : min(MARGE_VOL_MAX_MS, MARGE_VOL_MIN_MS + 3 × plancher). Erreur explicite si le plancher
 * est absent ou non fini, ou s'il dépasse PLANCHER_MAX_MS (machine trop lente : pas de tolérance cachée).
 */
export function margeVolMs(plancherMs: number): number {
  if (typeof plancherMs !== 'number' || !Number.isFinite(plancherMs) || plancherMs <= 0) {
    throw new Error(`plancher mesuré absent ou invalide (${String(plancherMs)}) : marge de vol incalculable`);
  }
  if (plancherMs > PLANCHER_MAX_MS) {
    throw new Error(`machine trop lente pour juger la durée des vols (plancher ${plancherMs.toFixed(1)} ms > ${String(PLANCHER_MAX_MS)} ms), relancer`);
  }
  return Math.min(MARGE_VOL_MAX_MS, MARGE_VOL_MIN_MS + 3 * plancherMs);
}

/** T34 : message d'échec d'une durée de vol : durée, plancher mesuré, marge appliquée, borne. */
export function messageDureeVol(dureeMs: number, plancherMs: number, margeMs: number, dureeVolMaxMs: number): string {
  return `durée du vol ${String(Math.round(dureeMs))} ms (plancher mesuré ${plancherMs.toFixed(1)} ms, marge ${String(Math.round(margeMs))} ms, borne ${String(Math.round(dureeVolMaxMs + margeMs))} ms = ${String(dureeVolMaxMs)} ms de vol + marge)`;
}

const IMAGES_PLANCHER = 90;
const IMAGES_PLANCHER_IGNOREES = 5;

/**
 * Seuil d'un intervalle fautif : max(plancher de 60 Hz, 2 × plancher mesuré). Le plancher de 60 Hz
 * est celui de T27 et T29 : plus de `imagesPerduesMax` images perdues d'affilée, soit un
 * intervalle qui s'arrondit à plus de `imagesPerduesMax + 1` images (2 → 58,3 ms et au-delà). Il
 * garde le critère historique sur une machine rapide ; le plancher mesuré le relève quand le
 * rendu logiciel est lent, sans dépasser `SEUIL_FAUTIF_PLAFOND_MS` : sur une machine saturée, le
 * seuil ne grimpe pas jusqu'à ne plus rien voir (le test échoue plutôt, voir PLANCHER_MAX_MS).
 */
export function seuilFautif(medianePlancherMs: number, imagesPerduesMax: number): number {
  return Math.min(Math.max((imagesPerduesMax + 1.5) * IMAGE_60HZ_MS, 2 * medianePlancherMs), SEUIL_FAUTIF_PLAFOND_MS);
}

/**
 * Mesure le plancher dans un nouvel onglet du même navigateur : une toile WebGL de la taille de la
 * toile 3D, qui ne fait que « clear » à chaque image. À appeler la vue 3D affichée et au repos,
 * avant les mesures de fluidité ; l'onglet est fermé avant de rendre la main.
 *
 * T118 : « au repos » veut dire animation figée. Dans les dix secondes qui suivent un geste ou l'ouverture, les véhicules redessinent la
 * scène (5 à 7 images pendant la mesure, onglet 3D toujours « visible » en Chromium sans tête) et chargent le rendu logiciel que l'on mesure :
 * le plancher monte et la mesure échoue sur une machine chargée. On attend donc la pause. Les mesures de vol, de navigation et de
 * défilement, elles, se font animation active (rien ne les fige : leurs gestes la relancent), comme dans l'usage réel.
 */
export async function mesurerPlancher(page: Page, largeur: number, hauteur: number, imagesPerduesMax: number): Promise<Plancher> {
  await attendreFigee(page);
  const onglet = await page.context().newPage();
  try {
    await onglet.setViewportSize(page.viewportSize() ?? { width: Math.ceil(largeur), height: Math.ceil(hauteur) });
    await onglet.setContent('<!doctype html><meta charset="utf-8"><body style="margin:0"><canvas id="c"></canvas></body>');
    const intervalles = await onglet.evaluate(
      ([w, h, n]) =>
        new Promise<number[]>((fini, echec) => {
          const toile = document.getElementById('c') as HTMLCanvasElement;
          toile.width = Math.round(w);
          toile.height = Math.round(h);
          toile.style.cssText = `width:${String(w)}px;height:${String(h)}px;display:block`;
          const gl = toile.getContext('webgl2', { antialias: true }) ?? toile.getContext('webgl', { antialias: true });
          if (gl === null) {
            echec(new Error('plancher : pas de WebGL'));
            return;
          }
          const mesures: number[] = [];
          let precedent = -1;
          let i = 0;
          const image = (t: number) => {
            if (precedent >= 0) mesures.push(t - precedent);
            precedent = t;
            i += 1;
            gl.clearColor((i % 10) / 10, 0.5, 0.3, 1);
            gl.clear(gl.COLOR_BUFFER_BIT);
            if (mesures.length < n) requestAnimationFrame(image);
            else fini(mesures);
          };
          requestAnimationFrame(image);
        }),
      [largeur, hauteur, IMAGES_PLANCHER] as const,
    );
    const utiles = intervalles.slice(IMAGES_PLANCHER_IGNOREES);
    const medianeMs = centile(utiles, 0.5);
    if (!(medianeMs <= PLANCHER_MAX_MS)) throw new Error(`machine trop chargée pour mesurer la fluidité (plancher ${medianeMs.toFixed(1)} ms), relancer`);
    const seuil = seuilFautif(medianeMs, imagesPerduesMax);
    return { medianeMs, seuilFautifMs: seuil, bruitFautifs: utiles.filter((i) => i > seuil).length, imagesMesurees: utiles.length };
  } finally {
    await onglet.close();
    await page.bringToFront();
  }
}

// ── Images perdues relatives au plancher ─────────────────────────────────────────────────────

/** Un passage : intervalles entre images (ms), démarrage de la mesure exclu. */
export interface PassageRelatif {
  readonly intervalles: readonly number[];
  /** T115 : instant (ms, origine des temps des images) où finit chaque intervalle, même longueur que `intervalles`. Sans lui, aucun intervalle n'est excusé. */
  readonly fins?: readonly number[];
}

export interface VerdictRelatif {
  readonly seuilFautifMs: number;
  readonly pireMsParPassage: readonly number[];
  readonly fautifsParPassage: readonly number[];
  readonly intervallesParPassage: readonly number[];
  readonly passagesSaccades: number;
  readonly passagesPourEchec: number;
  readonly fautifsTotal: number;
  readonly fautifsTotalMax: number;
  /** Intervalles fautifs avant imputation aux tâches longues. */
  readonly fautifsBruts: number;
  /** Le relevé de charge a-t-il pu se faire ? Sinon règle stricte. */
  readonly chargeMesuree: boolean;
  readonly medianeMs: number;
  readonly fluide: boolean;
}

/** T115 : au-delà de cet intervalle médian (ms), la navigation est lente en continu (plus de 2 images perdues en médiane), même sans à-coup. */
export const MEDIANE_NAVIGATION_MAX_MS = 50;
/** T115 : marge (ms) autour d'un intervalle fautif pour y rattacher une tâche longue ou une image longue (une demi-image). */
export const MARGE_RECOUVREMENT_MS = 8;
/** T115 : une image longue (LoAF) dont le script dure au moins autant (ms) compte contre le code, même sous les 50 ms d'une tâche longue. */
export const SCRIPT_LOAF_MIN_MS = 25;

export interface OptionsJugement {
  /**
   * T115 : ce que le fil principal a subi pendant les passages (`lireReleveCharge`). Un intervalle fautif n'est excusé que si
   * AUCUNE tâche longue (> 50 ms) ni image longue chargée en script (LoAF, `SCRIPT_LOAF_MIN_MS`) ne le recouvre, à `MARGE_RECOUVREMENT_MS`
   * près : il vient alors du rendu logiciel ou de la machine, pas du code de la page (mesuré sur les CI rouges de T114 : 29 à 78 intervalles
   * fautifs, aucune tâche longue, toile « clear » seule sans fautif). `null` ou absent (relevé impossible), ou passage sans `fins` :
   * tous les intervalles fautifs comptent (règle stricte de T27 et T29).
   */
  readonly charge?: ReleveCharge | null | undefined;
  /** T115 : si donné, l'intervalle médian de l'ensemble des passages ne doit pas dépasser cette valeur (lenteur continue : un rendu qui s'alourdit). */
  readonly medianeMaxMs?: number;
}

function recouvre(debut: number, fin: number, d: number, f: number): boolean {
  return d < fin + MARGE_RECOUVREMENT_MS && f > debut - MARGE_RECOUVREMENT_MS;
}

/** Vrai si une tâche longue ou une image longue lourde en script recouvre l'intervalle [debut, fin]. */
function expliqueParLeCode(charge: ReleveCharge, debut: number, fin: number): boolean {
  return charge.taches.some((t) => recouvre(debut, fin, t.debut, t.debut + t.duree)) || charge.frames.some((f) => f.script >= SCRIPT_LOAF_MIN_MS && recouvre(debut, fin, f.debut, f.debut + f.duree));
}

/**
 * Même logique que `jugerDefilement` (outils.ts), mais « fautif » = intervalle au-delà de `seuilMs`
 * (relatif au plancher mesuré) au lieu d'un nombre d'images perdues à 60 Hz. Un passage est saccadé
 * s'il a au moins un intervalle fautif imputé au code ; échec à `passagesPourEchec` passages saccadés, ou au-delà de
 * `fautifsTotalMax` intervalles fautifs au total. Voir `OptionsJugement` pour l'imputation.
 */
export function jugerDefilementRelatif(passages: readonly PassageRelatif[], seuilMs: number, passagesPourEchec: number, fautifsTotalMax: number, options: OptionsJugement = {}): VerdictRelatif {
  if (passages.length === 0) throw new Error('jugerDefilementRelatif : aucun passage');
  if (passagesPourEchec < 1 || passagesPourEchec > passages.length) throw new Error('jugerDefilementRelatif : seuil de passages hors bornes');
  const charge = options.charge ?? null;
  const pireMsParPassage = passages.map((p) => Math.max(0, ...p.intervalles));
  const fautifsParPassage = passages.map((p) => p.intervalles.filter((i) => i > seuilMs).length);
  const imputesParPassage = passages.map((p) =>
    p.intervalles.filter((duree, k) => {
      if (duree <= seuilMs) return false;
      const fin = p.fins?.[k];
      if (charge === null || fin === undefined) return true;
      return expliqueParLeCode(charge, fin - duree, fin);
    }).length,
  );
  const passagesSaccades = imputesParPassage.filter((n) => n > 0).length;
  const fautifsBruts = fautifsParPassage.reduce((t, n) => t + n, 0);
  const fautifsTotal = imputesParPassage.reduce((t, n) => t + n, 0);
  const medianeMs = centile(
    passages.flatMap((p) => [...p.intervalles]),
    0.5,
  );
  const lente = options.medianeMaxMs !== undefined && !(medianeMs <= options.medianeMaxMs);
  return {
    seuilFautifMs: seuilMs,
    pireMsParPassage,
    fautifsParPassage,
    intervallesParPassage: passages.map((p) => p.intervalles.length),
    passagesSaccades,
    passagesPourEchec,
    fautifsTotal,
    fautifsTotalMax,
    fautifsBruts,
    chargeMesuree: charge !== null,
    medianeMs,
    fluide: passagesSaccades < passagesPourEchec && fautifsTotal <= fautifsTotalMax && !lente,
  };
}

export function decrireRelatif(libelle: string, plancher: Plancher, v: VerdictRelatif, passages: readonly PassageRelatif[] = []): string {
  const tous = passages.flatMap((p) => [...p.intervalles]);
  const scene = tous.length === 0 ? '' : ` ; scène : médiane ${centile(tous, 0.5).toFixed(1)} ms, 90e centile ${centile(tous, 0.9).toFixed(1)} ms ; bruit de la toile seule : ${String(plancher.bruitFautifs)} fautif(s) sur ${String(plancher.imagesMesurees)}`;
  return (
    `${libelle} : plancher ${plancher.medianeMs.toFixed(1)} ms → intervalle fautif au-delà de ${v.seuilFautifMs.toFixed(1)} ms ; pire intervalle ${v.pireMsParPassage.map((x) => x.toFixed(1)).join(', ')} ms ;` +
    ` fautifs ${v.fautifsParPassage.join(', ')} sur ${String(v.intervallesParPassage[0] ?? 0)} → ${String(v.passagesSaccades)} passage(s) saccadé(s) (échec à ${String(v.passagesPourEchec)}),` +
    ` ${String(v.fautifsTotal)} intervalle(s) fautif(s) au total (échec au-delà de ${String(v.fautifsTotalMax)}) ; ${String(v.fautifsBruts)} intervalle(s) au-delà du seuil avant imputation, ${v.chargeMesuree ? 'charge du fil principal relevée' : 'tâches longues non mesurées : aucun intervalle excusé'}${scene}`
  );
}
