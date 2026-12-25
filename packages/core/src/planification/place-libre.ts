/**
 * T143 — la place libre d'un emplacement, tous les jours d'une période. UNE règle : la fiche 3D (« Planter
 * ici »), la dictée et MCP passent par `placeLibreEntiere`. En entiers (centimètres ou pains), arrondis
 * contre celui qui demande : jamais plus de place qu'il n'y en a. Pur.
 */
import { estDateValide, jourAbsolu, type DateCalendaire } from '../dates/index.ts';
import type { Emplacement, Occupation } from '../domaine/index.ts';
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

export type PlaceLibre =
  | { readonly unite: 'cm'; readonly libreCm: number; readonly plusGrandTrouCm: number | null; readonly inconnue?: PlaceInconnue; readonly superposees?: true }
  | { readonly unite: 'places'; readonly libre: number; readonly inconnue?: PlaceInconnue; readonly superposees?: true };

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

/** La place libre d'un emplacement tous les jours de la période (bornes comprises). Une quantité illisible : rien n'est dit libre. */
export function placeLibre(emplacement: Emplacement, occupations: readonly Occupation[], periode: { readonly du: string; readonly au: string }): PlaceLibre {
  const gouttiere = emplacement.sorte === 'gouttiere';
  const rendre = (r: LibreEntier, inconnue?: PlaceInconnue): PlaceLibre => ({
    ...(gouttiere ? { unite: 'places' as const, libre: r.libre } : { unite: 'cm' as const, libreCm: r.libre, plusGrandTrouCm: r.plusGrandTrou }),
    ...(inconnue === undefined ? {} : { inconnue }),
    ...(r.superposees ? { superposees: true as const } : {}),
  });
  const rien: LibreEntier = { libre: 0, plusGrandTrou: 0, superposees: false };
  if (!enService(emplacement, periode)) return rendre(rien);
  const siennes = occupations.filter((o) => o.emplacementId === emplacement.id && o.supprimeLe === null && presente(o, periode));
  const capacite = gouttiere ? Math.floor(emplacement.nombrePains) : centimetresOfferts(emplacement.longueurM);
  const troncons: Troncon[] = [];
  for (const o of siennes) {
    const t = tronconDe(o, gouttiere);
    if (t === null) return rendre(rien, gouttiere && o.place.unite === 'longueur' ? 'en_metres' : 'illisible');
    troncons.push(t);
  }
  if (!Number.isFinite(capacite) || capacite < 0) return rendre(rien, 'illisible');
  return rendre(placeLibreEntiere(troncons, capacite, jourAbsolu(periode.du as DateCalendaire), jourAbsolu(periode.au as DateCalendaire)));
}
