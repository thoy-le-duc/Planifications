/**
 * T101, T122b — les calculs de la mesure de fluidité : la cadence de l'écran, le verdict des 60 images, le repli, le geste qui rame.
 * Tout se juge par rapport à la cadence de l'écran, lue sur des images sans dessin : un iPhone en mode économie d'énergie plafonne à 30
 * images par seconde, il n'est pas lent pour autant. Pur (les horodatages viennent de ./juge-qualite.ts).
 */
import type { Qualite } from './qualite-3d.ts';

export const IMAGES_MESURE = 60;
export const IPS_BELLE_MIN = 50;
export const IPS_REPLI = 30;
export const DUREE_REPLI_MS = 3000;
/** Au-delà de cet écart entre deux images, la vue était immobile : ce n'est pas de la lenteur. */
const PAUSE_MS = 500;

/** T122b : images écartées avant la mesure : les premières mettent en route les programmes de la carte graphique. */
export const IMAGES_DE_CHAUFFE = 5;
/** Marge sur la cadence de l'écran sous laquelle la vue « tient » cette cadence. */
const MARGE_CADENCE = 1.2;
/** Part des intervalles (les plus longs) laissée de côté : un accroc isolé (ramasse-miettes, notification) ne juge pas l'appareil. */
const PART_ACCROCS = 0.1;
/** Les cadences d'écran vraisemblables (ms) : 50 images par seconde et plus, ou bridé à 30. Le reste est un appareil occupé, pas un écran. */
const CADENCE_ORDINAIRE_MAX_MS = 20.5;
const CADENCE_BRIDEE_MS: readonly [number, number] = [31, 36];
const TICS_MIN = 9;

/** T122b : l'intervalle (ms) entre deux images de l'écran, lu sur des images où la vue ne dessine rien ; nul si on ne peut pas le dire. */
export function cadenceEcran(tics: readonly number[]): number | null {
  if (tics.length < TICS_MIN) return null;
  const intervalles = tics.slice(1).map((t, i) => t - (tics[i] ?? t)).sort((a, b) => a - b);
  const mediane = intervalles[Math.floor(intervalles.length / 2)] ?? 0;
  return (mediane > 0 && mediane <= CADENCE_ORDINAIRE_MAX_MS) || (mediane >= CADENCE_BRIDEE_MS[0] && mediane <= CADENCE_BRIDEE_MS[1]) ? mediane : null;
}

/**
 * Le verdict des 60 premières images (horodatages en ms), nul tant qu'elles ne sont pas toutes dessinées. `cadenceMs` : la cadence de
 * l'écran si elle est connue ; un écran bridé à 30 images par seconde et tenu vaut un écran à 60 tenu.
 */
export function qualiteMesuree(horodatages: readonly number[], cadenceMs: number | null = null): Qualite | null {
  if (horodatages.length < IMAGES_MESURE) return null;
  const intervalles = Array.from({ length: IMAGES_MESURE - 1 }, (_, i) => (horodatages[i + 1] ?? 0) - (horodatages[i] ?? 0)).sort((a, b) => a - b);
  const gardes = intervalles.slice(0, Math.ceil(intervalles.length * (1 - PART_ACCROCS)));
  const moyen = gardes.reduce((s, x) => s + x, 0) / gardes.length;
  return moyen <= Math.max(1000 / IPS_BELLE_MIN, (cadenceMs ?? 0) * MARGE_CADENCE) + 1e-6 ? 'belle' : 'champ';
}

/** Une mesure qui a déjà pris tant de fois le temps permis est perdue : inutile d'imposer soixante images à un appareil qui peine. */
const DEPASSEMENT = 3;

/** T122b : une mesure en cours ; elle ignore les images d'avant « prête » et celles de la mise en route. */
export interface MesureQualite {
  readonly noter: (horodatageMs: number, prete: boolean, cadenceMs: number | null) => Qualite | null;
}
export function creerMesure(): MesureQualite {
  let vues = 0;
  const horodatages: number[] = [];
  return {
    noter: (t, prete, cadenceMs) => {
      if (!prete) return null;
      vues += 1;
      if (vues <= IMAGES_DE_CHAUFFE) return null;
      horodatages.push(t);
      const permis = IMAGES_MESURE * Math.max(1000 / IPS_BELLE_MIN, (cadenceMs ?? 0) * MARGE_CADENCE);
      if (t - (horodatages[0] ?? t) > permis * DEPASSEMENT) return 'champ';
      return qualiteMesuree(horodatages, cadenceMs);
    },
  };
}

/** Un geste rame quand dix intervalles de suite, en moyenne, dépassent nettement la cadence de l'écran. */
const INTERVALLES_GESTE = 10;
const MARGE_GESTE = 1.35;
const CADENCE_ORDINAIRE_MS = 1000 / 60;
/** Au-delà de cet écart (ms), deux images ne font pas partie du même geste. */
export const PAUSE_GESTE_MS = 150;

/** T122b (règle 3) : les dernières images d'un geste continu ne tiennent pas la cadence : la définition doit baisser. */
export function gesteTropLent(horodatages: readonly number[], cadenceMs: number | null): boolean {
  const n = horodatages.length;
  if (n <= INTERVALLES_GESTE) return false;
  let somme = 0;
  let pire = 0;
  for (let i = n - INTERVALLES_GESTE; i < n; i += 1) {
    const d = (horodatages[i] ?? 0) - (horodatages[i - 1] ?? 0);
    if (d > PAUSE_GESTE_MS) return false;
    somme += d;
    pire = Math.max(pire, d);
  }
  // Le pire intervalle est laissé de côté : un accroc isolé n'est pas un geste qui rame.
  return (somme - pire) / (INTERVALLES_GESTE - 1) > Math.max(cadenceMs ?? 0, CADENCE_ORDINAIRE_MS) * MARGE_GESTE;
}

/**
 * Vrai si, sur les 3 dernières secondes de mouvement continu (aucune pause de plus de 0,5 s), la vue est dessinée à moins de
 * 30 images par seconde. Les images sont les horodatages (ms) des images dessinées, les plus récentes en dernier. T122b : sur un écran
 * bridé (`cadenceMs`), le seuil descend aux trois quarts de ce que l'écran peut montrer.
 */
export function repliNecessaire(horodatages: readonly number[], cadenceMs: number | null = null): boolean {
  const seuil = cadenceMs === null ? IPS_REPLI : Math.min(IPS_REPLI, (0.75 * 1000) / cadenceMs);
  const n = horodatages.length;
  const dernier = horodatages[n - 1];
  if (dernier === undefined) return false;
  let debutSuite = n - 1;
  while (debutSuite > 0 && (horodatages[debutSuite] ?? 0) - (horodatages[debutSuite - 1] ?? 0) <= PAUSE_MS) debutSuite -= 1;
  if (dernier - (horodatages[debutSuite] ?? dernier) < DUREE_REPLI_MS) return false;
  let debut = n - 1;
  while (debut > debutSuite && dernier - (horodatages[debut - 1] ?? 0) <= DUREE_REPLI_MS) debut -= 1;
  const images = n - debut;
  const duree = dernier - (horodatages[debut] ?? dernier);
  return images < 2 || duree <= 0 ? false : ((images - 1) * 1000) / duree < seuil;
}
