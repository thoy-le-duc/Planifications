/**
 * Le soleil de la ferme (T100) : position, lever et coucher, heure de Paris. Pur, déterministe, sans `Date` locale
 * ni fuseau du système : un instant est un nombre de millisecondes depuis 1970-01-01T00:00:00Z (UTC).
 *
 * Algorithme : NOAA Global Monitoring Laboratory, « Solar Calculation Details » (Jean Meeus, Astronomical Algorithms,
 * chap. 25 et 28) : longitude moyenne, anomalie, équation du centre, obliquité corrigée, équation du temps. Précision
 * de l'ordre de 0,01° sur la hauteur et d'une minute sur le lever et le coucher aux latitudes tempérées. La hauteur est
 * géométrique (sans réfraction) ; le lever et le coucher prennent l'angle conventionnel de 90,833° (disque solaire et
 * réfraction moyenne).
 */
import type { DateCalendaire } from '../dates/index.ts';

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const MS_PAR_JOUR = 86_400_000;
const MS_PAR_MINUTE = 60_000;
const ANGLE_LEVER_DEG = 90.833;

export interface LieuSoleil {
  /** Degrés, positive au nord. */
  readonly latitude: number;
  /** Degrés, positive à l'est. */
  readonly longitude: number;
}

export interface PositionSoleil {
  /** Hauteur au-dessus de l'horizon, degrés (négative la nuit). */
  readonly hauteurDeg: number;
  /** Azimut, degrés de 0 (nord) à 360 exclu, sens horaire : 90 = est, 180 = sud, 270 = ouest. */
  readonly azimutDeg: number;
}

export type LeverCoucher =
  | { readonly sorte: 'normal'; readonly leverUtc: number; readonly midiSolaireUtc: number; readonly coucherUtc: number }
  | { readonly sorte: 'jour_polaire' }
  | { readonly sorte: 'nuit_polaire' };

interface Astre {
  /** Déclinaison, degrés. */
  readonly declinaisonDeg: number;
  /** Équation du temps, minutes. */
  readonly equationTempsMin: number;
}

const modulo = (a: number, n: number): number => ((a % n) + n) % n;

/*
 * Calendrier grégorien <-> jours depuis 1970-01-01 (Howard Hinnant, « days_from_civil »). Recopié ici plutôt qu'importé de
 * `dates/` : le morceau 3D de l'appli n'a pas à tirer le module des dates (budget du morceau, vite.config.ts).
 */
function jourAbsolu(d: DateCalendaire): number {
  const annee = Number(d.slice(0, 4));
  const mois = Number(d.slice(5, 7));
  const jour = Number(d.slice(8, 10));
  const a = mois <= 2 ? annee - 1 : annee;
  const ere = Math.floor(a / 400);
  const anneeDeLEre = a - ere * 400;
  const jourDeLAnnee = Math.floor((153 * (mois + (mois > 2 ? -3 : 9)) + 2) / 5) + jour - 1;
  const jourDeLEre = anneeDeLEre * 365 + Math.floor(anneeDeLEre / 4) - Math.floor(anneeDeLEre / 100) + jourDeLAnnee;
  return ere * 146_097 + jourDeLEre - 719_468;
}

function dateDepuisJourAbsolu(n: number): DateCalendaire {
  const z = n + 719_468;
  const ere = Math.floor(z / 146_097);
  const jourDeLEre = z - ere * 146_097;
  const anneeDeLEre = Math.floor((jourDeLEre - Math.floor(jourDeLEre / 1460) + Math.floor(jourDeLEre / 36_524) - Math.floor(jourDeLEre / 146_096)) / 365);
  const jourDeLAnnee = jourDeLEre - (365 * anneeDeLEre + Math.floor(anneeDeLEre / 4) - Math.floor(anneeDeLEre / 100));
  const mp = Math.floor((5 * jourDeLAnnee + 2) / 153);
  const jour = jourDeLAnnee - Math.floor((153 * mp + 2) / 5) + 1;
  const mois = mp < 10 ? mp + 3 : mp - 9;
  const annee = anneeDeLEre + ere * 400 + (mois <= 2 ? 1 : 0);
  return `${String(annee).padStart(4, '0')}-${String(mois).padStart(2, '0')}-${String(jour).padStart(2, '0')}` as DateCalendaire;
}

/** Déclinaison et équation du temps à un instant UTC (NOAA). */
function astreA(instantUtc: number): Astre {
  const jd = instantUtc / MS_PAR_JOUR + 2_440_587.5;
  const t = (jd - 2_451_545) / 36_525;
  const l0 = modulo(280.46646 + t * (36_000.76983 + t * 0.0003032), 360);
  const m = 357.52911 + t * (35_999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const mr = m * RAD;
  const centre = Math.sin(mr) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * mr) * (0.019993 - 0.000101 * t) + Math.sin(3 * mr) * 0.000289;
  const vraie = l0 + centre;
  const omega = 125.04 - 1934.136 * t;
  const apparente = vraie - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const obliquiteMoyenne = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const obliquite = obliquiteMoyenne + 0.00256 * Math.cos(omega * RAD);
  const declinaisonDeg = Math.asin(Math.sin(obliquite * RAD) * Math.sin(apparente * RAD)) * DEG;
  const y = Math.tan((obliquite * RAD) / 2) ** 2;
  const l0r = l0 * RAD;
  const equationTempsMin =
    4 * DEG * (y * Math.sin(2 * l0r) - 2 * e * Math.sin(mr) + 4 * e * y * Math.sin(mr) * Math.cos(2 * l0r) - 0.5 * y * y * Math.sin(4 * l0r) - 1.25 * e * e * Math.sin(2 * mr));
  return { declinaisonDeg, equationTempsMin };
}

/** Hauteur et azimut du soleil, à l'instant UTC donné, au lieu donné. */
export function positionSoleil({ latitude, longitude, instantUtc }: LieuSoleil & { readonly instantUtc: number }): PositionSoleil {
  const { declinaisonDeg, equationTempsMin } = astreA(instantUtc);
  const minutesUtc = modulo(instantUtc, MS_PAR_JOUR) / MS_PAR_MINUTE;
  const tempsSolaire = modulo(minutesUtc + equationTempsMin + 4 * longitude, 1440);
  const angleHoraire = tempsSolaire / 4 - 180;
  const phi = latitude * RAD;
  const delta = declinaisonDeg * RAD;
  const ha = angleHoraire * RAD;
  const cosZenith = Math.min(1, Math.max(-1, Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.cos(ha)));
  const zenith = Math.acos(cosZenith);
  const hauteurDeg = 90 - zenith * DEG;
  const denominateur = Math.cos(phi) * Math.sin(zenith);
  let azimutDeg: number;
  if (Math.abs(denominateur) < 1e-9) {
    azimutDeg = latitude >= 0 ? 180 : 0;
  } else {
    const a = Math.acos(Math.min(1, Math.max(-1, (Math.sin(phi) * cosZenith - Math.sin(delta)) / denominateur))) * DEG;
    azimutDeg = angleHoraire > 0 ? modulo(a + 180, 360) : modulo(540 - a, 360);
  }
  return { hauteurDeg, azimutDeg: azimutDeg >= 360 ? 0 : azimutDeg };
}

/**
 * Lever, midi solaire et coucher d'un jour (UTC), ou « jour polaire » / « nuit polaire » quand le soleil ne se couche
 * ou ne se lève pas. `jour` est le jour calendaire UTC autour duquel on cherche (le midi solaire en est proche).
 */
export function leverCoucher({ latitude, longitude, jour }: LieuSoleil & { readonly jour: DateCalendaire }): LeverCoucher {
  const debut = jourAbsolu(jour) * MS_PAR_JOUR;
  const phi = latitude * RAD;
  /** Demi-arc du jour (degrés) et équation du temps à un instant ; null : le soleil ne se couche pas (`jour`) ou ne se lève pas (`nuit`). */
  const demiArc = (instantUtc: number): { readonly angle: number; readonly equationTempsMin: number } | 'jour' | 'nuit' => {
    const { declinaisonDeg, equationTempsMin } = astreA(instantUtc);
    const delta = declinaisonDeg * RAD;
    const c = Math.cos(ANGLE_LEVER_DEG * RAD) / (Math.cos(phi) * Math.cos(delta)) - Math.tan(phi) * Math.tan(delta);
    if (c > 1) return 'nuit';
    if (c < -1) return 'jour';
    return { angle: Math.acos(c) * DEG, equationTempsMin };
  };
  // Midi solaire, puis lever et coucher : la déclinaison et l'équation du temps sont reprises à l'instant trouvé (3 passes suffisent).
  let midi = debut + 720 * MS_PAR_MINUTE;
  for (let passe = 0; passe < 3; passe += 1) midi = debut + (720 - 4 * longitude - astreA(midi).equationTempsMin) * MS_PAR_MINUTE;
  let lever = midi;
  let coucher = midi;
  for (let passe = 0; passe < 3; passe += 1) {
    const l = demiArc(lever);
    const c = demiArc(coucher);
    if (l === 'nuit' || c === 'nuit') return { sorte: 'nuit_polaire' };
    if (l === 'jour' || c === 'jour') return { sorte: 'jour_polaire' };
    lever = debut + (720 - 4 * (longitude + l.angle) - l.equationTempsMin) * MS_PAR_MINUTE;
    coucher = debut + (720 - 4 * (longitude - c.angle) - c.equationTempsMin) * MS_PAR_MINUTE;
  }
  return { sorte: 'normal', leverUtc: lever, midiSolaireUtc: midi, coucherUtc: coucher };
}

/** Dimanche (jour absolu) le plus récent, au plus tard au jour absolu `n`. 1970-01-01 (jour 0) est un jeudi. */
const dernierDimanche = (n: number): number => n - modulo(n + 4, 7);

/** Instant UTC du changement d'heure : dernier dimanche du mois à 01:00 UTC (règle européenne). */
function changementUtc(annee: number, mois: 3 | 10): number {
  const trenteEtUn = jourAbsolu(`${String(annee)}-${String(mois).padStart(2, '0')}-31` as DateCalendaire);
  return dernierDimanche(trenteEtUn) * MS_PAR_JOUR + 60 * MS_PAR_MINUTE;
}

/**
 * Décalage de l'heure de Paris sur UTC, en minutes : 120 (heure d'été) du dernier dimanche de mars à 01:00 UTC au dernier
 * dimanche d'octobre à 01:00 UTC, 60 sinon. Table de la règle européenne, sans fuseau du système.
 */
export function decalageParisMinutes(instantUtc: number): 60 | 120 {
  const annee = Number(dateDepuisJourAbsolu(Math.floor(instantUtc / MS_PAR_JOUR)).slice(0, 4));
  return instantUtc >= changementUtc(annee, 3) && instantUtc < changementUtc(annee, 10) ? 120 : 60;
}

/** Jour et minutes écoulées depuis minuit, à Paris, d'un instant UTC. */
export function heureParis(instantUtc: number): { readonly jour: DateCalendaire; readonly minutes: number } {
  const local = instantUtc + decalageParisMinutes(instantUtc) * MS_PAR_MINUTE;
  const jours = Math.floor(local / MS_PAR_JOUR);
  return { jour: dateDepuisJourAbsolu(jours), minutes: Math.round((local - jours * MS_PAR_JOUR) / MS_PAR_MINUTE) };
}

/** Instant UTC d'une heure de Paris (`minutes` depuis minuit du `jour`, 1440 = minuit du lendemain). */
export function instantUtcDepuisParis(jour: DateCalendaire, minutes: number): number {
  const local = jourAbsolu(jour) * MS_PAR_JOUR + minutes * MS_PAR_MINUTE;
  const ete = local - 120 * MS_PAR_MINUTE;
  return decalageParisMinutes(ete) === 120 ? ete : local - 60 * MS_PAR_MINUTE;
}
