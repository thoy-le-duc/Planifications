/**
 * Une serre découpée en cases (T88) : une grille de chapelles (dans la largeur) × tronçons (dans la longueur), avec des allées
 * entre les tronçons. Les sous-zones qui portent leurs chapelles et leur tronçon (T112b) y sont posées ; les autres remplissent les
 * cases libres dans l'ordre naturel de leurs noms, tronçon par tronçon (tronçon 1 chapelles 1 à C, puis tronçon 2…). Grille nulle (nb_chapelles et nb_troncons nuls) : une chapelle par sous-zone, un seul
 * tronçon, soit les bandes de T86. Calcul pur, au millimètre ; rien n'est stocké que les colonnes de la grille du bâtiment
 * (trois nombres, et depuis T127 le détail d'une grille aux tronçons inégaux ou aux cases absentes, ./grille-detail.ts).
 *
 * Repère du bâtiment (celui des bandes) : origine au centre, x dans la largeur, y dans la longueur ; chapelle 1 côté x négatif,
 * tronçon 1 côté y négatif.
 */
import type { SousZoneDeSerre } from './bandes.ts';
import type { GrilleDetail } from './grille-detail.ts';

/** Bornes de la grille, comprises (mêmes que la base). */
export const GRILLE_SERRE = { chapellesMax: 100, tronconsMax: 50, alleeMaxM: 500 } as const;

export interface GrilleSerre {
  readonly longueurM: number;
  readonly largeurM: number;
  readonly nbChapelles?: number | null;
  readonly nbTroncons?: number | null;
  readonly largeurAlleeM?: number | null;
  /** T127 : tronçons ou allées inégaux, cases absentes ou raccourcies ; nulle ou absente : la grille simple des trois nombres. */
  readonly grilleDetail?: GrilleDetail | null;
}

/** Largeur d'une chapelle, longueur d'un tronçon (T127 : la longueur moyenne quand ils sont inégaux). */
export interface DimensionsGrille {
  readonly largeurChapelleM: number;
  readonly longueurTronconM: number;
}

export interface CaseSerre {
  /** De 1 à C, côté x négatif d'abord. */
  readonly chapelle: number;
  /** De 1 à T, côté y négatif d'abord. */
  readonly troncon: number;
  /** La sous-zone de la case, ou null pour une case vide. */
  readonly id: string | null;
  readonly nom: string | null;
  /** Centre de la case, dans le repère du bâtiment (mètres). */
  readonly centre: { readonly x: number; readonly y: number };
  readonly longueurM: number;
  readonly largeurM: number;
}

export interface ResultatCases {
  /** Toutes les cases présentes (vides comprises), tronçon par tronçon. */
  readonly cases: readonly CaseSerre[];
  /** Sous-zones sans case (surnuméraires, place prise, hors de la grille ou illisible), dans l'ordre naturel des noms. */
  readonly sansCase: readonly SousZoneDeSerre[];
  /** « 2 zones n’ont pas de place dans la serre », ou null. */
  readonly avertissement: string | null;
}

/** Au millimètre ; `+ 0` efface le zéro négatif. */
const mm = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const positif = (v: number): boolean => Number.isFinite(v) && v > 0;
const entierDans = (v: number, max: number): boolean => Number.isInteger(v) && v >= 1 && v <= max;

// ── T127 : la forme d'une grille détaillée ──

/** Une étendue sur la longueur de la serre : du début à la fin. */
export interface Etendue {
  readonly debut: number;
  readonly fin: number;
}

export const enMm = (v: number): number => Math.round(v * 1000);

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

interface Grille {
  readonly chapelles: number;
  readonly troncons: number;
  readonly largeurChapelle: number;
  readonly longueurTroncon: number;
  /** T127 : centre et longueur (m) d'une case, tronçon et chapelle comptés de 0 ; null : case absente. */
  readonly caseEn: (t: number, c: number) => { readonly y: number; readonly longueur: number } | null;
}

/** Plus courte longueur d'un tronçon, et plus petite largeur d'une chapelle (m) : un millimètre, une fois arrondi. */
export const TRONCON_MIN_M = 0.001;

/**
 * La grille effective, sans arrondi. Grille nulle (les trois colonnes nulles) : une chapelle par sous-zone (au moins une), un
 * seul tronçon (T86). nb_chapelles seul : un tronçon, allée de 0. Tronçons ou allée sans nb_chapelles : pas de grille (la base
 * et le serveur le refusent). null aussi : dimensions non positives, valeurs hors bornes, ou tronçon de moins d'un millimètre.
 */
function grille(serre: GrilleSerre, nbSousZones: number): Grille | null {
  if (!positif(serre.longueurM) || !positif(serre.largeurM)) return null;
  const nbChapelles = serre.nbChapelles ?? null;
  if (nbChapelles === null && ((serre.nbTroncons ?? null) !== null || (serre.largeurAlleeM ?? null) !== null)) return null;
  const troncons = serre.nbTroncons ?? 1;
  const allee = serre.largeurAlleeM ?? 0;
  const chapelles = nbChapelles ?? Math.max(1, nbSousZones);
  if (!entierDans(troncons, GRILLE_SERRE.tronconsMax) || !entierDans(chapelles, GRILLE_SERRE.chapellesMax)) return null;
  if (!Number.isFinite(allee) || allee < 0) return null;
  const reste = troncons === 1 ? serre.longueurM : serre.longueurM - (troncons - 1) * allee;
  const longueurTroncon = reste / troncons;
  const largeurChapelle = serre.largeurM / chapelles;
  if (!(mm(longueurTroncon) >= TRONCON_MIN_M) || !(mm(largeurChapelle) >= TRONCON_MIN_M)) return null;
  const pas = longueurTroncon + (troncons === 1 ? 0 : allee);
  const forme = formeDetaillee(serre);
  const caseEn = (t: number, c: number): { y: number; longueur: number } | null => {
    if (forme === null) return { y: -serre.longueurM / 2 + t * pas + longueurTroncon / 2, longueur: longueurTroncon };
    const k = forme.cases[t]?.[c];
    return k == null ? null : { y: (k.debut + k.fin) / 2000 - serre.longueurM / 2, longueur: (k.fin - k.debut) / 1000 };
  };
  return { chapelles, troncons, largeurChapelle, longueurTroncon, caseEn };
}

/** Largeur d'une chapelle et longueur d'un tronçon, au millimètre ; null si la grille ne tient pas. */
export function dimensionsGrille(serre: GrilleSerre, nbSousZones = 0): DimensionsGrille | null {
  const g = grille(serre, nbSousZones);
  return g === null ? null : { largeurChapelleM: mm(g.largeurChapelle), longueurTronconM: mm(g.longueurTroncon) };
}

/** Le rectangle d'une zone dans la serre (mètres, repère du bâtiment). */
export interface PlaceDeZone {
  readonly centre: { readonly x: number; readonly y: number };
  readonly longueurM: number;
  readonly largeurM: number;
}

function placeEn(serre: GrilleSerre, g: Grille, debut: number, fin: number, troncon: number): PlaceDeZone | null {
  if (!(debut >= 1 && debut <= fin && fin <= g.chapelles && troncon >= 1 && troncon <= g.troncons)) return null;
  let bas = -Infinity;
  let haut = Infinity;
  for (let c = debut - 1; c < fin; c++) {
    const k = g.caseEn(troncon - 1, c);
    if (k === null) return null;
    bas = Math.max(bas, k.y - k.longueur / 2);
    haut = Math.min(haut, k.y + k.longueur / 2);
  }
  if (!(mm(haut - bas) >= TRONCON_MIN_M)) return null;
  const largeur = (fin - debut + 1) * g.largeurChapelle;
  return { centre: { x: mm(-serre.largeurM / 2 + (debut - 1) * g.largeurChapelle + largeur / 2), y: mm((bas + haut) / 2) }, longueurM: mm(haut - bas), largeurM: mm(largeur) };
}

/**
 * T127 : la place d'une zone posée sur ces chapelles d'un tronçon (comptées de 1) : la longueur que toutes ses cases ont en commun, si
 * bien qu'elle ne sort jamais de la serre. null : une case manque, ou les cases ne se font pas face.
 */
export function placeDansLaGrille(serre: GrilleSerre, debut: number, fin: number, troncon: number): PlaceDeZone | null {
  const g = grille(serre, 0);
  return g === null ? null : placeEn(serre, g, debut, fin, troncon);
}

/** La serre a une grille renseignée (au moins une des trois colonnes ; sans nb_chapelles, elle est refusée et n'a pas de case). */
export const aUneGrille = (serre: GrilleSerre): boolean =>
  (serre.nbChapelles ?? null) !== null || (serre.nbTroncons ?? null) !== null || (serre.largeurAlleeM ?? null) !== null;

/** Ordre naturel des noms (« A2 » avant « A10 »). */
export const comparerNoms = (a: SousZoneDeSerre, b: SousZoneDeSerre): number =>
  a.nom.localeCompare(b.nom, 'fr', { numeric: true, sensitivity: 'base' }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const avertir = (n: number): string | null =>
  n === 0 ? null : n === 1 ? '1 zone n’a pas de place dans la serre.' : `${String(n)} zones n’ont pas de place dans la serre.`;

/** Place demandée par les colonnes d'une sous-zone (T112b) : null si elle n'en a aucune (rangement de T88). */
type Place =
  | { readonly sorte: 'chapelles'; readonly debut: number; readonly fin: number; readonly troncon: number }
  | { readonly sorte: 'troncon'; readonly troncon: number }
  | { readonly sorte: 'illisible' };

const renseigne = (v: number | null | undefined): v is number => v !== null && v !== undefined;

function placeDe(z: SousZoneDeSerre, g: Grille): Place | null {
  const debut = z.chapelleDebut;
  const fin = z.chapelleFin;
  const troncon = z.troncon;
  if (!renseigne(debut) && !renseigne(fin)) {
    if (!renseigne(troncon)) return null;
    return entierDans(troncon, g.troncons) ? { sorte: 'troncon', troncon } : { sorte: 'illisible' };
  }
  const t = troncon ?? 1;
  if (!renseigne(debut) || !renseigne(fin) || !entierDans(debut, g.chapelles) || !entierDans(fin, g.chapelles) || fin < debut || !entierDans(t, g.troncons)) {
    return { sorte: 'illisible' };
  }
  return { sorte: 'chapelles', debut, fin, troncon: t };
}

/**
 * Les cases de la serre et la sous-zone de chacune. T112b : une sous-zone qui porte ses chapelles (et son tronçon) occupe chacune de
 * ces cases, quel que soit son nom ; les autres prennent les cases restées libres, dans l'ordre naturel des noms, tronçon par
 * tronçon (T88), ou la première case libre de leur tronçon si elles ne donnent que lui. Une place déjà prise, hors de la grille ou
 * illisible : sans case. Grille nulle : les colonnes des sous-zones sont ignorées (T86).
 */
export function casesDeSerre(serre: GrilleSerre, sousZones: readonly SousZoneDeSerre[]): ResultatCases {
  const triees = [...sousZones].sort(comparerNoms);
  // Grille nulle sans sous-zone : rien à dessiner (comme T86).
  const avecGrille = aUneGrille(serre);
  const g = triees.length === 0 && !avecGrille ? null : grille(serre, triees.length);
  if (g === null) return { cases: [], sansCase: triees, avertissement: avertir(triees.length) };
  // Occupant de chaque case, indice t * chapelles + c (0 compris).
  const occupants: (SousZoneDeSerre | undefined)[] = new Array<SousZoneDeSerre | undefined>(g.chapelles * g.troncons).fill(undefined);
  const sansPlace = new Set<SousZoneDeSerre>();
  // T127 : les cases présentes ; une case absente n'accueille personne.
  const places = occupants.map((_, i) => g.caseEn(Math.floor(i / g.chapelles), i % g.chapelles));
  const libre = (i: number): boolean => occupants[i] === undefined && places[i] !== null;
  const libres: SousZoneDeSerre[] = [];
  const parTroncon: { readonly z: SousZoneDeSerre; readonly troncon: number }[] = [];
  for (const z of triees) {
    const place = avecGrille ? placeDe(z, g) : null;
    if (place === null) libres.push(z);
    else if (place.sorte === 'illisible') sansPlace.add(z);
    else if (place.sorte === 'troncon') parTroncon.push({ z, troncon: place.troncon });
    else {
      const debut = (place.troncon - 1) * g.chapelles;
      const indices = Array.from({ length: place.fin - place.debut + 1 }, (_, k) => debut + place.debut - 1 + k);
      if (!indices.every(libre) || placeEn(serre, g, place.debut, place.fin, place.troncon) === null) sansPlace.add(z);
      else for (const i of indices) occupants[i] = z;
    }
  }
  for (const { z, troncon } of parTroncon) {
    const debut = (troncon - 1) * g.chapelles;
    const i = places.findIndex((_, k) => libre(k) && k >= debut && k < debut + g.chapelles);
    if (i < 0) sansPlace.add(z);
    else occupants[i] = z;
  }
  for (const z of libres) {
    const i = places.findIndex((_, k) => libre(k));
    if (i < 0) sansPlace.add(z);
    else occupants[i] = z;
  }
  const cases: CaseSerre[] = [];
  places.forEach((k, i) => {
    if (k === null) return;
    const c = i % g.chapelles;
    const z = occupants[i];
    cases.push({
      chapelle: c + 1,
      troncon: Math.floor(i / g.chapelles) + 1,
      id: z?.id ?? null,
      nom: z?.nom ?? null,
      centre: { x: mm(-serre.largeurM / 2 + g.largeurChapelle * (c + 0.5)), y: mm(k.y) },
      longueurM: mm(k.longueur),
      largeurM: mm(g.largeurChapelle),
    });
  });
  const sansCase = triees.filter((z) => sansPlace.has(z));
  return { cases, sansCase, avertissement: avertir(sansCase.length) };
}

/**
 * T112b : les cases d'une même sous-zone (chapelles qui se suivent, même tronçon) en une seule, de la première à la dernière ; T127 : sur
 * la longueur qu'elles ont en commun, si bien qu'elle ne sort pas de la serre. null : aucune case.
 */
export function reunirCases(cases: readonly CaseSerre[]): CaseSerre | null {
  const [premiere] = cases;
  const derniere = cases[cases.length - 1];
  if (premiere === undefined || derniere === undefined || cases.length === 1) return premiere ?? null;
  const gauche = premiere.centre.x - premiere.largeurM / 2;
  const droite = derniere.centre.x + derniere.largeurM / 2;
  const largeurM = mm(droite - gauche);
  const x = mm((gauche + droite) / 2);
  // Cases de même longueur (toutes, dans une grille simple) : celle de la première, sans arrondi de plus.
  if (cases.every((c) => c.longueurM === premiere.longueurM && c.centre.y === premiere.centre.y)) return { ...premiere, centre: { x, y: premiere.centre.y }, largeurM };
  const bas = Math.max(...cases.map((c) => c.centre.y - c.longueurM / 2));
  const haut = Math.min(...cases.map((c) => c.centre.y + c.longueurM / 2));
  return { ...premiere, centre: { x, y: mm((bas + haut) / 2) }, longueurM: mm(haut - bas), largeurM };
}
