/**
 * T127 : les règles d'une grille détaillée, rejouées par le téléphone et par le serveur (./ligne.ts), et par le regroupement (./module.ts).
 * Pures, sans exception ; à part de ./grille-detail.ts, que les écrans chargent sans ces règles ni leurs phrases.
 */
import { GRILLE_SERRE, enMm, formeDetaillee, type GrilleSerre } from './cases.ts';
import type { ExceptionDeCase, GrilleDetail } from './grille-detail.ts';
import { bandesDeForme, tourDesBandes } from './grille-emprise.ts';

export type ResultatGrilleDetail = { readonly ok: true; readonly valeur: GrilleDetail | null } | { readonly ok: false; readonly message: string };

const refuser = (message: string): ResultatGrilleDetail => ({ ok: false, message });
const auMillimetre = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6;
const somme = (l: readonly number[]): number => l.reduce((t, v) => t + v, 0);
/** Largeur moyenne des allées (en millimètres) : ce que lit un téléphone d'avant T127. */
export const alleeMoyenne = (allees: readonly number[]): number => (allees.length === 0 ? 0 : Math.round(somme(allees) / allees.length));

/**
 * Le détail d'une serre dont les trois nombres (`serre`) sont déjà valides : normalisé, nul si la grille est simple (tronçons égaux au
 * millimètre près, allées égales, aucune exception), ou refusé en une phrase.
 */
export function validerGrilleDetail(detail: unknown, serre: GrilleSerre): ResultatGrilleDetail {
  const chapelles = serre.nbChapelles ?? null;
  if (chapelles === null) return refuser('Donnez le nombre de chapelles de la serre avant le détail de ses tronçons.');
  const nbTroncons = serre.nbTroncons ?? 1;
  const illisible = 'Le détail de la grille de la serre est illisible.';
  if (typeof detail !== 'object' || detail === null) return refuser(illisible);
  const { troncons_m, allees_m, exceptions } = detail as { troncons_m?: unknown; allees_m?: unknown; exceptions?: unknown };
  if (!Array.isArray(troncons_m) || !Array.isArray(allees_m) || !Array.isArray(exceptions)) return refuser(illisible);
  if (troncons_m.length !== nbTroncons || allees_m.length !== nbTroncons - 1) return refuser('Le détail de la serre n’a pas une longueur par tronçon et une largeur par allée.');
  if (!troncons_m.every(auMillimetre) || !allees_m.every(auMillimetre)) return refuser('Les tronçons et les allées de la serre se donnent en mètres, au millimètre près.');
  const troncons = troncons_m.map(enMm);
  const allees = allees_m.map(enMm);
  if (troncons.some((t) => t <= 0) || allees.some((a) => a < 0 || a > GRILLE_SERRE.alleeMaxM * 1000)) {
    return refuser(`Un tronçon de la serre est plus long que 0, et une allée fait de 0 à ${String(GRILLE_SERRE.alleeMaxM)} m.`);
  }
  if (!auMillimetre(serre.longueurM) || somme(troncons) + somme(allees) !== enMm(serre.longueurM)) {
    return refuser('Les tronçons et les allées de la serre ne font pas sa longueur : elle ne se change pas sans eux.');
  }
  if (nbTroncons > 1 && enMm(serre.largeurAlleeM ?? 0) !== alleeMoyenne(allees)) return refuser('La largeur des allées de la serre n’est pas la moyenne de ses allées détaillées.');

  // Une exception au plus par case (chapelles comptées de 1).
  const parCase: (ExceptionDeCase | undefined)[][] = troncons.map(() => []);
  for (const x of exceptions as unknown[]) {
    if (typeof x !== 'object' || x === null) return refuser(illisible);
    const { troncon, chapelle_debut: de, chapelle_fin: a, debut_m, longueur_m } = x as Partial<Record<keyof ExceptionDeCase, unknown>>;
    const entier = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max;
    if (!entier(troncon, nbTroncons) || !entier(de, chapelles) || !entier(a, chapelles) || a < de) return refuser('Une chapelle absente ou raccourcie est hors de la grille de la serre.');
    if (!auMillimetre(debut_m) || !auMillimetre(longueur_m)) return refuser('Une chapelle raccourcie se donne en mètres, au millimètre près.');
    const [debut, longueur] = [enMm(debut_m), enMm(longueur_m)];
    if (debut < 0 || longueur < 0 || debut + longueur > (troncons[troncon - 1] ?? 0) || (longueur === 0 && debut !== 0)) return refuser('Une chapelle raccourcie sort de son tronçon.');
    const cases = parCase[troncon - 1] ?? [];
    for (let c = de; c <= a; c++) {
      if (cases[c] !== undefined) return refuser('Deux chapelles absentes ou raccourcies de la serre se chevauchent.');
      cases[c] = { troncon, chapelle_debut: c, chapelle_fin: c, debut_m: debut / 1000, longueur_m: longueur / 1000 };
    }
  }
  const triees: ExceptionDeCase[] = [];
  parCase.forEach((cases, t) => {
    for (const e of cases) {
      // « Raccourcie » à toute la longueur du tronçon : une case entière.
      if (e === undefined || enMm(e.longueur_m) === troncons[t]) continue;
      const d = triees.at(-1);
      if (d?.troncon === e.troncon && d.chapelle_fin === e.chapelle_debut - 1 && d.debut_m === e.debut_m && d.longueur_m === e.longueur_m) triees[triees.length - 1] = { ...d, chapelle_fin: e.chapelle_fin };
      else triees.push(e);
    }
  });
  if (triees.length === 0 && Math.max(...troncons) - Math.min(...troncons) <= 1 && new Set(allees).size <= 1) return { ok: true, valeur: null };
  const valeur: GrilleDetail = { troncons_m: troncons.map((v) => v / 1000), allees_m: allees.map((v) => v / 1000), exceptions: triees };
  const forme = formeDetaillee({ ...serre, grilleDetail: valeur });
  const bandes = forme === null ? [] : bandesDeForme(forme);
  if (bandes.length === 0) return refuser('Toutes les chapelles de la serre sont absentes.');
  if (tourDesBandes(bandes).isolees.length > 0) return refuser('La serre serait en plusieurs morceaux : ses chapelles se touchent par un côté, pas par un coin.');
  return { ok: true, valeur };
}

/**
 * Une zone qui occupe ces chapelles (comptées de 1) perd-elle une part de sa place quand la serre passe d'`avant` à `apres` ? Seules
 * comptent les cases absentes ou raccourcies d'`apres`, comparées depuis le début de leur tronçon.
 */
export function placeReduite(avant: GrilleSerre, apres: GrilleSerre, debut: number, fin: number, troncon: number): boolean {
  const f = formeDetaillee(apres);
  const t = f?.troncons[troncon - 1];
  if (f == null || t === undefined) return false;
  const g = formeDetaillee(avant);
  const ancien = g?.troncons[troncon - 1];
  const longueur = t.fin - t.debut;
  for (let c = debut - 1; c < fin; c++) {
    const n = f.cases[troncon - 1]?.[c];
    if (n === undefined) continue;
    if (n === null) return true;
    // Sans détail avant : la case tenait tout son tronçon.
    const a = g?.cases[troncon - 1]?.[c];
    const [de, jusqua] = a != null && ancien !== undefined ? [a.debut - ancien.debut, a.fin - ancien.debut] : [0, longueur];
    if (n.debut - t.debut > de || n.fin - t.debut < Math.min(jusqua, longueur)) return true;
  }
  return false;
}
