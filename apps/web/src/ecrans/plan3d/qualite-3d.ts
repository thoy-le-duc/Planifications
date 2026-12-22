/**
 * T101 — les deux qualités de la vue 3D, « Champ » (téléphone moyen) et « Belle » (ordinateur, bon téléphone) : même palette,
 * mais « Belle » ajoute les ombres portées du soleil, l'occlusion douce au pied des bâtiments et l'antialiasing. Pur : ni React,
 * ni three, ni horloge (les horodatages viennent de l'appelant).
 *
 * Choix automatique au premier lancement : « Belle » si l'appareil tient au moins 50 images par seconde sur les 60 premières,
 * sinon « Champ » ; repli sur « Champ » sous 30 images par seconde pendant 3 s. Le choix manuel prime et reste mémorisé sur
 * l'appareil ; une valeur illisible (mode privé, stockage plein) est ignorée.
 *
 * T122b : ces 60 images se comptent une fois la scène prête (`creerMesure`), jamais pendant le chargement ; et tout se juge par rapport
 * à la cadence de l'écran, lue sur des images sans dessin (`cadenceEcran`) : un iPhone en mode économie d'énergie plafonne à 30 images
 * par seconde, il n'est pas lent pour autant. La définition de la toile (`ratioToile`) suit l'écran, sous un plafond de pixels.
 */
export type Qualite = 'belle' | 'champ';
export type ReglageQualite = 'auto' | Qualite;

export const CLE_REGLAGE_QUALITE = 'planif.vue3d.qualite';
/** T122b : clé neuve ; les verdicts d'avant, faussés par le chargement, sont oubliés et la qualité remesurée. */
export const CLE_QUALITE_AUTO = 'planif.vue3d.qualite-auto-2';
/** Un navigateur piloté ne mesure pas, sauf si l'essai le demande (voir test/contrat-qualite.ts). */
export const CLE_MESURE_FORCEE = 'planif.vue3d.mesure-forcee';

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
/** Au-delà, ce n'est plus un écran bridé à 30 images par seconde : la page est occupée ou cachée. */
const CADENCE_MAX_MS = 40;
const TICS_MIN = 9;

/** T122b : l'intervalle (ms) entre deux images de l'écran, lu sur des images où la vue ne dessine rien ; nul si on ne peut pas le dire. */
export function cadenceEcran(tics: readonly number[]): number | null {
  if (tics.length < TICS_MIN) return null;
  const intervalles = tics.slice(1).map((t, i) => t - (tics[i] ?? t)).sort((a, b) => a - b);
  const mediane = intervalles[Math.floor(intervalles.length / 2)] ?? 0;
  return mediane > 0 && mediane <= CADENCE_MAX_MS ? mediane : null;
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

/** Le choix manuel prime ; en « auto », la qualité mesurée, et « Champ » (le plus sûr) tant qu'il n'y a pas de mesure. */
export function qualiteEffective(reglage: ReglageQualite, mesuree: Qualite | null): Qualite {
  return reglage === 'auto' ? (mesuree ?? 'champ') : reglage;
}

/**
 * T122b : la qualité dessinée. Tant qu'un appareil n'est pas jugé (`aMesurer`), il est mesuré en « Belle » : un bon téléphone la voit dès
 * l'ouverture et n'en change jamais sous les yeux ; un appareil trop lent passe en « Champ » au bout de la mesure.
 */
export function qualiteDepart(reglage: ReglageQualite, mesuree: Qualite | null, aMesurer: boolean): Qualite {
  return reglage === 'auto' && mesuree === null && aMesurer ? 'belle' : qualiteEffective(reglage, mesuree);
}

export interface ParametresQualite {
  readonly ombres: boolean;
  /** Côté (pixels) de la carte d'ombres ; 0 sans ombre. */
  readonly definitionOmbres: number;
  readonly occlusion: boolean;
  readonly antialias: boolean;
  /** Rapport de pixels maximal de la toile. */
  readonly ratioMax: number;
  /** T122b : le même, pendant un geste que l'appareil ne tient pas en pleine définition. */
  readonly ratioGeste: number;
  /** T122b : pixels de la toile au plus. */
  readonly pixelsMax: number;
}

/**
 * T122b : « Belle » plafonne à 2,5 pixels par point et à 4,5 millions de pixels. Avec quatre échantillons par pixel, la toile de l'iPhone 15
 * (393 × 731 points) prend environ 80 Mo à 2,5 contre 115 Mo à 3, pour une différence qu'on ne voit pas une fois les bords lissés ; Safari
 * ferme les pages trop gourmandes. Le plafond de pixels protège les grands écrans.
 */
const PARAMETRES: Readonly<Record<Qualite, ParametresQualite>> = {
  belle: { ombres: true, definitionOmbres: 2048, occlusion: true, antialias: true, ratioMax: 2.5, ratioGeste: 1.5, pixelsMax: 4_500_000 },
  champ: { ombres: false, definitionOmbres: 0, occlusion: false, antialias: false, ratioMax: 1.5, ratioGeste: 1.2, pixelsMax: 2_500_000 },
};

export const parametresDe = (q: Qualite): ParametresQualite => PARAMETRES[q];

/** La toile (points) et la densité de l'écran. */
export interface TailleToile {
  readonly largeur: number;
  readonly hauteur: number;
  readonly ratioEcran: number;
}

/** T122b : pixels par point de la toile : ceux de l'écran, sous les plafonds de la qualité ; jamais moins d'un. */
export function ratioToile(q: Qualite, t: TailleToile, allege: boolean): number {
  const p = PARAMETRES[q];
  return Math.max(1, Math.min(t.ratioEcran, allege ? p.ratioGeste : p.ratioMax, Math.sqrt(p.pixelsMax / Math.max(1, t.largeur * t.hauteur))));
}

/** Ce qu'on demande au stockage de l'appareil (`localStorage` y répond). */
export interface Memoire {
  getItem(cle: string): string | null;
  setItem(cle: string, valeur: string): void;
}

function lire(m: Memoire | null, cle: string): string | null {
  try {
    return m?.getItem(cle) ?? null;
  } catch {
    return null;
  }
}
function ecrire(m: Memoire | null, cle: string, valeur: string): void {
  try {
    m?.setItem(cle, valeur);
  } catch {
    // Stockage indisponible : le choix vaut pour cette ouverture seulement.
  }
}

export function lireReglage(m: Memoire | null): ReglageQualite {
  const v = lire(m, CLE_REGLAGE_QUALITE);
  return v === 'belle' || v === 'champ' ? v : 'auto';
}
export function ecrireReglage(m: Memoire | null, r: ReglageQualite): void {
  ecrire(m, CLE_REGLAGE_QUALITE, r);
}
export function lireQualiteAuto(m: Memoire | null): Qualite | null {
  const v = lire(m, CLE_QUALITE_AUTO);
  return v === 'belle' || v === 'champ' ? v : null;
}
export function ecrireQualiteAuto(m: Memoire | null, q: Qualite): void {
  ecrire(m, CLE_QUALITE_AUTO, q);
}
