/**
 * T101 — les deux qualités de la vue 3D, « Champ » (téléphone moyen) et « Belle » (ordinateur, bon téléphone) : même palette,
 * mais « Belle » ajoute les ombres portées du soleil, l'occlusion douce au pied des bâtiments et l'antialiasing. Pur : ni React,
 * ni three, ni horloge (les horodatages viennent de l'appelant).
 *
 * Choix automatique au premier lancement : « Belle » si l'appareil tient au moins 50 images par seconde sur les 60 premières,
 * sinon « Champ » ; repli sur « Champ » sous 30 images par seconde pendant 3 s. Le choix manuel prime et reste mémorisé sur
 * l'appareil ; une valeur illisible (mode privé, stockage plein) est ignorée.
 */
export type Qualite = 'belle' | 'champ';
export type ReglageQualite = 'auto' | Qualite;

export const CLE_REGLAGE_QUALITE = 'planif.vue3d.qualite';
export const CLE_QUALITE_AUTO = 'planif.vue3d.qualite-auto';
/** Un navigateur piloté ne mesure pas, sauf si l'essai le demande (voir test/contrat-qualite.ts). */
export const CLE_MESURE_FORCEE = 'planif.vue3d.mesure-forcee';

export const IMAGES_MESURE = 60;
export const IPS_BELLE_MIN = 50;
export const IPS_REPLI = 30;
export const DUREE_REPLI_MS = 3000;
/** Au-delà de cet écart entre deux images, la vue était immobile : ce n'est pas de la lenteur. */
const PAUSE_MS = 500;

/** Le verdict des 60 premières images (horodatages en ms), nul tant qu'elles ne sont pas toutes dessinées. */
export function qualiteMesuree(horodatages: readonly number[]): Qualite | null {
  if (horodatages.length < IMAGES_MESURE) return null;
  const premier = horodatages[0] ?? 0;
  const dernier = horodatages[IMAGES_MESURE - 1] ?? premier;
  const intervalleMoyen = (dernier - premier) / (IMAGES_MESURE - 1);
  return intervalleMoyen <= 1000 / IPS_BELLE_MIN + 1e-6 ? 'belle' : 'champ';
}

/**
 * Vrai si, sur les 3 dernières secondes de mouvement continu (aucune pause de plus de 0,5 s), la vue est dessinée à moins de
 * 30 images par seconde. Les images sont les horodatages (ms) des images dessinées, les plus récentes en dernier.
 */
export function repliNecessaire(horodatages: readonly number[]): boolean {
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
  return images < 2 || duree <= 0 ? false : ((images - 1) * 1000) / duree < IPS_REPLI;
}

/** Le choix manuel prime ; en « auto », la qualité mesurée, et « Champ » (le plus sûr) tant qu'il n'y a pas de mesure. */
export function qualiteEffective(reglage: ReglageQualite, mesuree: Qualite | null): Qualite {
  return reglage === 'auto' ? (mesuree ?? 'champ') : reglage;
}

export interface ParametresQualite {
  readonly ombres: boolean;
  /** Côté (pixels) de la carte d'ombres ; 0 sans ombre. */
  readonly definitionOmbres: number;
  readonly occlusion: boolean;
  readonly antialias: boolean;
  /** Rapport de pixels maximal de la toile. */
  readonly ratioMax: number;
}

const PARAMETRES: Readonly<Record<Qualite, ParametresQualite>> = {
  belle: { ombres: true, definitionOmbres: 2048, occlusion: true, antialias: true, ratioMax: 2 },
  champ: { ombres: false, definitionOmbres: 0, occlusion: false, antialias: false, ratioMax: 1.5 },
};

export const parametresDe = (q: Qualite): ParametresQualite => PARAMETRES[q];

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
