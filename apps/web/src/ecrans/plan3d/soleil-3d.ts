/**
 * T100 — ce que la vue 3D demande au soleil : l'instant montré (« Maintenant » ou curseur d'heure), le lieu de la ferme et la
 * lumière qui en découle. Pur : aucune Date, aucun fuseau du système (l'heure de Paris vient de la table du cœur).
 */
import { heureParis, instantUtcDepuisParis, positionSoleil, type LieuSoleil, type PositionSoleil } from '@planif/core/soleil';
import type { DateCalendaire } from '@planif/core';

/**
 * T122b (règle 1) — le soleil de la « lumière du jour », celle de l'ouverture : on planifie de jour, quelle que soit l'heure. Une fin de
 * matinée d'été, la même toute l'année : assez haut pour tout éclairer, assez bas pour des ombres qui donnent du volume.
 */
export const SOLEIL_DU_JOUR: PositionSoleil = { hauteurDeg: 42, azimutDeg: 236 };
/** Où se pose le curseur d'heure dans cette lumière, qui n'est celle d'aucune heure précise. */
export const QUARTS_DU_JOUR = 56;

/**
 * T122b (règle 4) — où tombe l'horizon sur l'écran, en part de sa hauteur depuis le haut (négatif : au-dessus de l'écran). `distance` :
 * l'écart horizontal entre la caméra et ce qu'elle regarde ; `champDeg` : son champ vertical.
 */
export function horizonEcran(camera: { readonly y: number }, cible: { readonly y: number }, distance: number, champDeg: number): number {
  return 0.5 - (camera.y - cible.y) / Math.max(1e-6, distance) / Math.tan((champDeg * Math.PI) / 360) / 2;
}

/** Le curseur d'heure va de 0 h à 24 h par pas de 15 minutes. */
export const QUARTS_PAR_JOUR = 96;
const MINUTES_PAR_QUART = 15;

/** « 6 h 00 », « 12 h 15 », « 24 h 00 ». */
export function libelleHeure(quarts: number): string {
  const minutes = quarts * MINUTES_PAR_QUART;
  return `${String(Math.floor(minutes / 60))} h ${String(minutes % 60).padStart(2, '0')}`;
}

export type ReglageSoleil =
  | { readonly mode: 'maintenant'; readonly maintenantMs: number }
  | { readonly mode: 'curseur'; /** Lundi de la semaine montrée : l'heure choisie est la même d'un jour à l'autre. */ readonly lundi: string; readonly quarts: number };

/** L'instant UTC dont on montre la lumière. */
export function instantAffiche(r: ReglageSoleil): number {
  return r.mode === 'maintenant' ? r.maintenantMs : instantUtcDepuisParis(r.lundi as DateCalendaire, r.quarts * MINUTES_PAR_QUART);
}

/** Jour et heure de Paris d'un instant, pour l'affichage de « Maintenant ». */
export const quartsDe = (instantUtc: number): number => Math.round(heureParis(instantUtc).minutes / MINUTES_PAR_QUART);

/** Lieu par défaut d'une ferme sans position : le centre de la France. */
const LIEU_PAR_DEFAUT: LieuSoleil = { latitude: 46.6, longitude: 2.5 };

/** Le lieu du soleil : l'origine du plan, sinon la position de la ferme, sinon le centre de la France. */
export function lieuDeLaFerme(ferme: { readonly origine: LieuSoleil | null; readonly position: LieuSoleil | null } | null): LieuSoleil {
  const l = ferme?.origine ?? ferme?.position ?? LIEU_PAR_DEFAUT;
  return { latitude: l.latitude, longitude: l.longitude };
}

/** Le soleil à un instant, au lieu donné. */
export function soleilA(lieu: LieuSoleil, instantUtc: number): PositionSoleil {
  return positionSoleil({ ...lieu, instantUtc });
}

/**
 * Position du soleil au quart de degré, et unique sous −18° (nuit astronomique : la lumière ne dépend plus de la position).
 * Deux instants de même position quantifiée donnent la même lumière à l'œil : la lumière n'est pas recalculée ni la scène
 * redessinée (la nuit, rien ne bouge ; le jour elle suit le soleil). L'heure affichée, elle, avance chaque minute.
 */
export function positionQuantifiee(p: PositionSoleil): PositionSoleil {
  if (p.hauteurDeg < -18) return { hauteurDeg: -90, azimutDeg: 0 };
  const q = (x: number): number => Math.round(x * 4) / 4;
  return { hauteurDeg: q(p.hauteurDeg), azimutDeg: q(p.azimutDeg) };
}

/** Clé de la lumière : la position quantifiée, en texte. */
export function cleLumiere(lieu: LieuSoleil, instantUtc: number): string {
  const { hauteurDeg, azimutDeg } = positionQuantifiee(soleilA(lieu, instantUtc));
  return `${String(hauteurDeg)}/${String(azimutDeg)}`;
}
