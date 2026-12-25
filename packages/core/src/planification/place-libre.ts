/**
 * T143 — la place libre d'un emplacement, tous les jours d'une période. UNE règle : la fiche 3D (« Planter
 * ici »), la dictée et MCP passent par `placeLibreEntiere`. En entiers (centimètres ou pains), arrondis
 * contre celui qui demande : jamais plus de place qu'il n'y en a. Pur.
 */
import { estDateValide, jourAbsolu, type DateCalendaire } from '../dates/index.ts';
import type { Emplacement, Id, Occupation } from '../domaine/index.ts';
import { peutEtreEncoreLa } from './occupations-reelles.ts';
import { periodeOccupation } from './occupations.ts';

/** Ce qui occupe l'emplacement, du jour `debut` au jour `fin` non compris. */
export interface Troncon {
  readonly debut: number;
  readonly fin: number;
  readonly quantite: number;
  /** Null : on ne sait pas où, sur l'emplacement. */
  readonly position: number | null;
}

export interface LibreEntier {
  readonly libre: number;
  /** Le plus grand morceau d'un seul tenant ; null si une culture présente n'a pas de position. */
  readonly plusGrandTrou: number | null;
  /** Deux cultures se recouvrent un même jour, ou dépassent ensemble l'emplacement. */
  readonly superposees: boolean;
}

/** Longueur couverte par des tronçons placés (les recouvrements une seule fois), et le plus grand trou entre eux. */
function couverture(places: readonly Troncon[], capacite: number): { readonly prise: number; readonly trou: number } {
  let prise = 0;
  let trou = 0;
  let bord = 0;
  for (const t of [...places].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))) {
    const debut = t.position ?? 0;
    trou = Math.max(trou, debut - bord);
    prise += Math.max(0, debut + t.quantite - Math.max(bord, debut));
    bord = Math.max(bord, debut + t.quantite);
  }
  return { prise, trou: Math.max(trou, capacite - bord) };
}

/**
 * Libre TOUS les jours de `du` à `au` compris. Des cultures présentes le même jour comptent chacune en
 * entier, même superposées. Deux cultures sans position qui se suivent partagent leur place (comme la
 * surcharge de T03) ; placées, elles prennent chacune la leur.
 */
export function placeLibreEntiere(troncons: readonly Troncon[], capacite: number, du: number, au: number): LibreEntier {
  // Un tronçon qui sort de l'emplacement a une position fausse : sa quantité compte, pas sa place.
  const presents = troncons.filter((t) => t.debut <= au && t.fin > du).map((t) => (t.position !== null && !(t.position >= 0 && t.position + t.quantite <= capacite) ? { ...t, position: null } : t));
  const places = presents.filter((t) => t.position !== null);
  const enTout = couverture(places, capacite);
  let pris = enTout.prise;
  let superposees = false;
  // L'ensemble des présents ne change qu'au début d'une culture : ces jours-là suffisent.
  for (const jour of new Set([du, ...presents.map((t) => t.debut).filter((d) => d > du)])) {
    const ceJour = presents.filter((t) => t.debut <= jour && t.fin > jour);
    const somme = (l: readonly Troncon[]) => l.reduce((s, t) => s + t.quantite, 0);
    const placesCeJour = ceJour.filter((t) => t.position !== null);
    superposees ||= somme(placesCeJour) > couverture(placesCeJour, capacite).prise || (ceJour.length > 1 && somme(ceJour) > capacite);
    pris = Math.max(pris, somme(ceJour));
  }
  const libre = Math.max(0, capacite - pris);
  return { libre, plusGrandTrou: places.length === presents.length ? Math.min(enTout.trou, libre) : null, superposees };
}

/** Un nombre décimal qui tombe juste au centimètre, aux erreurs de calcul près (0,29 × 100 = 28,999…). */
const auCentimetre = (metres: number, arrondi: (n: number) => number): number => {
  const cm = metres * 100;
  const proche = Math.round(cm);
  return Math.abs(cm - proche) < 1e-6 ? proche : arrondi(cm);
};
/** Ce qu'une culture prend, en centimètres : arrondi vers le haut. */
export const centimetresPris = (metres: number): number => auCentimetre(metres, Math.ceil);
/** Ce qu'une planche offre, en centimètres : arrondi vers le bas. */
export const centimetresOfferts = (metres: number): number => auCentimetre(metres, Math.floor);

/** Pourquoi rien n'est dit libre alors que ce n'est pas sûr. */
export type PlaceInconnue = 'en_metres' | 'illisible';

/** `aVerifier` (T157) : libre d'après le plan, mais une culture y est peut-être encore. */
export type PlaceLibre =
  | { readonly unite: 'cm'; readonly libreCm: number; readonly plusGrandTrouCm: number | null; readonly inconnue?: PlaceInconnue; readonly superposees?: true; readonly aVerifier?: true }
  | { readonly unite: 'places'; readonly libre: number; readonly inconnue?: PlaceInconnue; readonly superposees?: true; readonly aVerifier?: true };

/** Null : la quantité ou les dates ne se lisent pas dans l'unité de l'emplacement. */
function tronconDe(o: Occupation, gouttiere: boolean): Troncon | null {
  const p = periodeOccupation(o);
  if (!estDateValide(p.du) || (p.au !== null && !estDateValide(p.au))) return null;
  const position = gouttiere || o.positionM === null || !Number.isFinite(o.positionM) ? null : auCentimetre(o.positionM, Math.floor);
  const quantite = gouttiere ? (o.place.unite === 'places' ? Math.ceil(o.place.nombrePlaces) : Number.NaN) : o.place.unite === 'longueur' ? centimetresPris(o.place.longueurM + (position === null ? 0 : (o.positionM ?? 0))) - (position ?? 0) : Number.NaN;
  if (!Number.isFinite(quantite) || quantite <= 0 || (o.place.unite === 'longueur' && o.place.longueurM <= 0)) return null;
  // Une année seule est occupée dès le 1er janvier : son début le plus tôt, pas `debutCertain` (fait pour les conflits).
  return { debut: jourAbsolu(p.du), fin: p.au === null ? Number.POSITIVE_INFINITY : jourAbsolu(p.au), quantite, position };
}

/** Une occupation est-elle là un des jours de la période ? Des dates illisibles : oui, par prudence. */
export function presente(o: Occupation, periode: { readonly du: string; readonly au: string }): boolean {
  const p = periodeOccupation(o);
  return !(estDateValide(p.du) && p.du > periode.au) && !(p.au !== null && estDateValide(p.au) && p.au <= periode.du);
}

/** L'emplacement est-il en service tous les jours de la période ? */
export const enService = (e: Pick<Emplacement, 'supprimeLe' | 'actifDu' | 'actifAu'>, periode: { readonly du: string; readonly au: string }): boolean =>
  e.supprimeLe === null && e.actifDu <= periode.du && (e.actifAu === null || e.actifAu > periode.au);

/** Ce qu'on lit d'un emplacement pour une période : sa capacité et les tronçons présents, ou pourquoi rien n'est sûr. */
type PlaceLue = { readonly capacite: number; readonly troncons: readonly { readonly id: Id<'Occupation'>; readonly troncon: Troncon }[] } | { readonly inconnue: PlaceInconnue };

const deLaPlanche = (emplacement: Emplacement, o: Occupation): boolean => o.emplacementId === emplacement.id && o.supprimeLe === null;

function lirePlace(emplacement: Emplacement, occupations: readonly Occupation[], periode: { readonly du: string; readonly au: string }): PlaceLue {
  const gouttiere = emplacement.sorte === 'gouttiere';
  const capacite = gouttiere ? Math.floor(emplacement.nombrePains) : centimetresOfferts(emplacement.longueurM);
  const troncons: { id: Id<'Occupation'>; troncon: Troncon }[] = [];
  for (const o of occupations) {
    if (!deLaPlanche(emplacement, o) || !presente(o, periode)) continue;
    const troncon = tronconDe(o, gouttiere);
    if (troncon === null) return { inconnue: gouttiere && o.place.unite === 'longueur' ? 'en_metres' : 'illisible' };
    troncons.push({ id: o.id, troncon });
  }
  return !Number.isFinite(capacite) || capacite < 0 ? { inconnue: 'illisible' } : { capacite, troncons };
}

const libreDe = ({ capacite, troncons }: Exclude<PlaceLue, { readonly inconnue: unknown }>, periode: { readonly du: string; readonly au: string }): LibreEntier =>
  placeLibreEntiere(troncons.map((t) => t.troncon), capacite, jourAbsolu(periode.du as DateCalendaire), jourAbsolu(periode.au as DateCalendaire));

/** La place libre d'un emplacement tous les jours de la période (bornes comprises). Une quantité illisible : rien n'est dit libre. */
export function placeLibre(emplacement: Emplacement, occupations: readonly Occupation[], periode: { readonly du: string; readonly au: string }): PlaceLibre {
  const rendre = (r: LibreEntier, inconnue?: PlaceInconnue): PlaceLibre => ({
    ...(emplacement.sorte === 'gouttiere' ? { unite: 'places' as const, libre: r.libre } : { unite: 'cm' as const, libreCm: r.libre, plusGrandTrouCm: r.plusGrandTrou }),
    ...(inconnue === undefined ? {} : { inconnue }),
    ...(r.superposees ? { superposees: true as const } : {}),
    ...(r.libre > 0 && occupations.some((o) => deLaPlanche(emplacement, o) && peutEtreEncoreLa(o, periode)) ? { aVerifier: true as const } : {}),
  });
  const rien: LibreEntier = { libre: 0, plusGrandTrou: 0, superposees: false };
  if (!enService(emplacement, periode)) return rendre(rien);
  const lue = lirePlace(emplacement, occupations, periode);
  return 'inconnue' in lue ? rendre(rien, lue.inconnue) : rendre(libreDe(lue, periode));
}

// ── Où, sur la planche (T144) ────────────────────────────────────────────────────────────────

/** Un morceau de planche, en centimètres depuis son début ; de pains sur une gouttière. */
export interface Morceau {
  readonly de: number;
  readonly a: number;
}

/** Une culture et les morceaux qu'elle prend : un seul, sauf sans position quand aucun trou ne la contient. */
export interface Rangee {
  readonly id: Id<'Occupation'>;
  readonly debut: number;
  readonly fin: number;
  /** Position notée ; sinon elle est supposée. */
  readonly notee: boolean;
  readonly morceaux: readonly Morceau[];
}

/** Ce qui reste entre des morceaux pris, dans l'ordre. */
function entre(pris: readonly Morceau[], capacite: number): Morceau[] {
  const libres: Morceau[] = [];
  let bord = 0;
  for (const m of [...pris].sort((x, y) => x.de - y.de)) {
    if (m.de > bord) libres.push({ de: bord, a: m.de });
    bord = Math.max(bord, m.a);
  }
  if (bord < capacite) libres.push({ de: bord, a: capacite });
  return libres;
}

/** Les `n` premières unités de ces morceaux. */
function premiers(libres: readonly Morceau[], n: number): Morceau[] {
  let reste = n;
  return libres.flatMap(({ de, a }) => {
    const pris = Math.min(a - de, reste);
    reste -= pris;
    return pris > 0 ? [{ de, a: de + pris }] : [];
  });
}

/**
 * Où est chaque culture, comme la 3D les range : les places notées d'abord ; les autres de la plus ancienne à
 * la plus récente, chacune dans le premier trou libre pendant tout son séjour (faute de trou, dans les restes).
 */
function ranger(troncons: readonly { readonly id: Id<'Occupation'>; readonly troncon: Troncon }[], capacite: number): readonly Rangee[] {
  const notees: Rangee[] = [];
  const autres: { readonly id: Id<'Occupation'>; readonly troncon: Troncon }[] = [];
  for (const { id, troncon: t } of troncons) {
    if (t.position !== null && t.position >= 0 && t.position + t.quantite <= capacite) notees.push({ id, debut: t.debut, fin: t.fin, notee: true, morceaux: [{ de: t.position, a: t.position + t.quantite }] });
    else autres.push({ id, troncon: t });
  }
  const rangees = notees;
  for (const { id, troncon: t } of autres.sort((x, y) => x.troncon.debut - y.troncon.debut || (x.id < y.id ? -1 : 1))) {
    const libres = entre(rangees.filter((r) => r.debut < t.fin && t.debut < r.fin).flatMap((r) => r.morceaux), capacite);
    const trou = libres.find((m) => m.a - m.de >= t.quantite);
    rangees.push({ id, debut: t.debut, fin: t.fin, notee: false, morceaux: trou === undefined ? premiers(libres, t.quantite) : [{ de: trou.de, a: trou.de + t.quantite }] });
  }
  return rangees;
}

/** Toutes les cultures de l'emplacement, rangées ; celles qui ne se lisent pas n'y sont pas (`placeLibre` dit alors « rien »). */
export function rangement(emplacement: Emplacement, occupations: readonly Occupation[]): readonly Rangee[] {
  const gouttiere = emplacement.sorte === 'gouttiere';
  const lus = occupations.flatMap((o) => {
    const troncon = deLaPlanche(emplacement, o) ? tronconDe(o, gouttiere) : null;
    return troncon === null ? [] : [{ id: o.id, troncon }];
  });
  return ranger(lus, gouttiere ? Math.floor(emplacement.nombrePains) : centimetresOfferts(emplacement.longueurM));
}

export interface MorceauxLibres {
  readonly capacite: number;
  readonly libres: readonly Morceau[];
  /** Une culture présente n'a pas sa place notée : elle est supposée rangée depuis le début. */
  readonly supposee: boolean;
}

/**
 * Où est la place libre, tous les jours de la période (bornes comprises). Jamais plus que `placeLibre` : des
 * cultures superposées comptent chacune en entier, les derniers morceaux ne sont alors pas offerts.
 */
export function morceauxLibres(emplacement: Emplacement, occupations: readonly Occupation[], periode: { readonly du: string; readonly au: string }): MorceauxLibres {
  const lue = enService(emplacement, periode) ? lirePlace(emplacement, occupations, periode) : { inconnue: 'illisible' as const };
  if ('inconnue' in lue) return { capacite: 0, libres: [], supposee: false };
  const presentes = new Set(lue.troncons.map((t) => t.id));
  const rangees = rangement(emplacement, occupations).filter((r) => presentes.has(r.id));
  const libres = entre(rangees.flatMap((r) => r.morceaux), lue.capacite);
  return { capacite: lue.capacite, libres: premiers(libres, libreDe(lue, periode).libre), supposee: rangees.some((r) => !r.notee) };
}
