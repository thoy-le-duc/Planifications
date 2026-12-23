/**
 * T127 : la forme réelle d'une grande serre. Une grille détaillée (`batiment.grille_detail`) dit la longueur de chaque tronçon, la
 * largeur de chaque allée, et les cases absentes ou raccourcies. Contrat : ./test/contrat-serre-un-batiment.ts. Tout se calcule en
 * millimètres entiers. Une grille simple n'a pas de détail : sa forme est le rectangle du bâtiment.
 *
 * La seule règle « dans la serre » (`dansLaSerre`) est ici : les bandes continues (`bandesContinues`), une chapelle d'un bout à l'autre
 * de ce qu'elle couvre d'un tenant. Une allée est dedans, chapelle par chapelle, si les deux cases qui la bordent la touchent.
 * Repère du bâtiment (celui des cases, ./cases.ts) : origine au centre, chapelle 1 côté x négatif, tronçon 1 côté y négatif.
 */
import type { GrilleSerre } from './cases.ts';

/** Des chapelles d'un tronçon absentes (longueur et début nuls) ou raccourcies ; comptées de 1, bornes comprises. */
export interface ExceptionDeCase {
  readonly troncon: number;
  readonly chapelle_debut: number;
  readonly chapelle_fin: number;
  /** Depuis le début (côté y négatif) du tronçon, en mètres. */
  readonly debut_m: number;
  readonly longueur_m: number;
}

/** La forme rangée en base (mètres, au millimètre) : une longueur par tronçon, une largeur par allée, les exceptions. */
export interface GrilleDetail {
  readonly troncons_m: readonly number[];
  readonly allees_m: readonly number[];
  readonly exceptions: readonly ExceptionDeCase[];
}

/** Une étendue sur la longueur de la serre : du début à la fin. */
export interface Etendue {
  readonly debut: number;
  readonly fin: number;
}

/** Une chapelle couverte d'un tenant, allées comprises : `debut` et `fin` en mètres dans le repère du bâtiment. */
export interface BandeContinue extends Etendue {
  readonly chapelle: number;
}

export const enMm = (v: number): number => Math.round(v * 1000);
/** Tolérance des bords (m) : l'imprécision des flottants. */
const EPSILON_M = 1e-6;

/** Le détail lu d'une colonne (texte JSON du téléphone, ou objet) ; null s'il est absent ou n'en a pas la forme. */
export function lireGrilleDetail(v: unknown): GrilleDetail | null {
  try {
    const d = (typeof v === 'string' ? JSON.parse(v) : v) as GrilleDetail | null | undefined;
    return d != null && [d.troncons_m, d.allees_m, d.exceptions].every(Array.isArray) && d.exceptions.every(Boolean) ? d : null;
  } catch {
    return null;
  }
}

/** Les tronçons et les cases d'une grille détaillée, en millimètres depuis le bout sud (y négatif). */
export interface FormeDetaillee {
  readonly troncons: readonly Etendue[];
  /** [tronçon][chapelle], comptés de 0 ; null : case absente. */
  readonly cases: readonly (readonly (Etendue | null)[])[];
}

/** La forme d'une serre en grille détaillée ; null sans détail, ou si le détail ne va pas avec le bâtiment (la serre est alors son rectangle). */
export function formeDetaillee(serre: GrilleSerre): FormeDetaillee | null {
  const d = serre.grilleDetail;
  const chapelles = serre.nbChapelles;
  if (d == null || chapelles == null || d.troncons_m.length !== (serre.nbTroncons ?? 1)) return null;
  let y = 0;
  const troncons = d.troncons_m.map((t, i): Etendue => {
    const debut = y;
    const fin = debut + enMm(t);
    y = fin + enMm(d.allees_m[i] ?? 0);
    return { debut, fin };
  });
  if (y !== enMm(serre.longueurM)) return null;
  const cases = troncons.map((t, i) =>
    Array.from({ length: chapelles }, (_, c) => {
      const e = d.exceptions.find((x) => x.troncon === i + 1 && x.chapelle_debut <= c + 1 && x.chapelle_fin > c);
      if (e === undefined) return t;
      const debut = t.debut + enMm(e.debut_m);
      return e.longueur_m > 0 ? { debut, fin: debut + enMm(e.longueur_m) } : null;
    }),
  );
  return { troncons, cases };
}

/** Les bandes d'une forme, en millimètres : deux cases qui bordent toutes deux une allée ne font qu'une bande, allée comprise. */
export function bandesDeForme({ troncons, cases }: FormeDetaillee): BandeContinue[] {
  const bandes: BandeContinue[] = [];
  (cases[0] ?? []).forEach((_, c) => {
    troncons.forEach((t, i) => {
      const k = cases[i]?.[c];
      if (k == null) return;
      const derniere = bandes.at(-1);
      const suit = derniere?.chapelle === c + 1 && k.debut === t.debut && derniere.fin === troncons[i - 1]?.fin;
      if (suit) bandes.pop();
      bandes.push({ chapelle: c + 1, debut: suit ? derniere.debut : k.debut, fin: k.fin });
    });
  });
  return bandes;
}

/** Les bandes de la serre, chapelle par chapelle (mètres, repère du bâtiment). Sans détail : toute la longueur. */
export function bandesContinues(serre: GrilleSerre): BandeContinue[] {
  const f = formeDetaillee(serre);
  const demi = serre.longueurM / 2;
  if (f === null) return Array.from({ length: serre.nbChapelles ?? 1 }, (_, c) => ({ chapelle: c + 1, debut: -demi, fin: demi }));
  return bandesDeForme(f).map((b) => ({ chapelle: b.chapelle, debut: b.debut / 1000 - demi, fin: b.fin / 1000 - demi }));
}

/** Ce point (repère du bâtiment) est-il dans la serre ? Bords compris ; la découpe et une allée bordée d'un seul côté sont dehors. */
export function dansLaSerre(serre: GrilleSerre, point: { readonly x: number; readonly y: number }): boolean {
  const largeur = serre.largeurM / (serre.nbChapelles ?? 1);
  return bandesContinues(serre).some(
    (b) => Math.abs(point.x + serre.largeurM / 2 - (b.chapelle - 0.5) * largeur) <= largeur / 2 + EPSILON_M && point.y >= b.debut - EPSILON_M && point.y <= b.fin + EPSILON_M,
  );
}

/**
 * Le tour de l'emprise, en sens antihoraire, et les bandes qu'il n'atteint pas (la serre est alors en morceaux : un coin ne fait pas un
 * contact). x compte des chapelles depuis l'ouest, y est dans l'unité des bandes. Le tour part de la bande la plus à l'ouest et entre
 * dans chaque voisine par le bord commun ; une cour intérieure est rejointe par une fente d'épaisseur nulle.
 */
export function tourDesBandes(bandes: readonly BandeContinue[]): { readonly points: readonly (readonly [number, number])[]; readonly isolees: readonly BandeContinue[] } {
  const [premiere] = bandes;
  if (premiere === undefined) return { points: [], isolees: [] };
  const vues = new Set([premiere]);
  const points: (readonly [number, number])[] = [];
  const ajouter = (x: number, y: number): void => {
    const [a, b] = [points.at(-2), points.at(-1)];
    if (b?.[0] === x && b[1] === y) return;
    // Un point au milieu d'un côté ne sert à rien.
    if (a !== undefined && b !== undefined && ((a[0] === x && b[0] === x) || (a[1] === y && b[1] === y))) points.pop();
    points.push([x, y]);
  };
  /** Un bord de la bande, de `de` à `a` : l'est (sens 1, vers le nord) ou l'ouest (sens −1, vers le sud). */
  const longer = (b: BandeContinue, sens: 1 | -1, de: number, a: number): void => {
    const x = sens > 0 ? b.chapelle : b.chapelle - 1;
    ajouter(x, de);
    const voisines = bandes.filter((n) => n.chapelle === b.chapelle + sens).sort((n, m) => sens * (n.debut - m.debut));
    for (const n of voisines) {
      const bas = Math.max(n.debut, b.debut);
      const haut = Math.min(n.fin, b.fin);
      const [entree, sortie, loin, bout] = sens > 0 ? [bas, haut, n.debut, n.fin] : [haut, bas, n.fin, n.debut];
      if (haut <= bas || vues.has(n) || sens * (entree - de) < 0 || sens * (a - sortie) < 0) continue;
      vues.add(n);
      ajouter(x, entree);
      const retour = sens > 0 ? -1 : 1;
      longer(n, retour, entree, loin);
      longer(n, sens, loin, bout);
      longer(n, retour, bout, sortie);
    }
    ajouter(x, a);
  };
  ajouter(premiere.chapelle - 1, premiere.debut);
  longer(premiere, 1, premiere.debut, premiere.fin);
  longer(premiere, -1, premiere.fin, premiere.debut);
  points.pop();
  return { points, isolees: bandes.filter((b) => !vues.has(b)) };
}

/** L'emprise réelle d'une serre en grille détaillée (mètres, repère du bâtiment, sens antihoraire) ; null : c'est son rectangle. */
export function contourDeSerre(serre: GrilleSerre): { x: number; y: number }[] | null {
  if (formeDetaillee(serre) === null) return null;
  const largeur = serre.largeurM / (serre.nbChapelles ?? 1);
  return tourDesBandes(bandesContinues(serre)).points.map(([x, y]) => ({ x: x * largeur - serre.largeurM / 2, y }));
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
