/**
 * T101 — les deux qualités de la vue 3D, « Champ » (téléphone moyen) et « Belle » (ordinateur, bon téléphone) : même palette,
 * mais « Belle » ajoute les ombres portées du soleil, l'occlusion douce au pied des bâtiments et l'antialiasing. Pur : ni React,
 * ni three, ni horloge (les horodatages viennent de l'appelant).
 *
 * Choix automatique au premier lancement : « Belle » si l'appareil tient au moins 50 images par seconde sur les 60 premières,
 * sinon « Champ » ; repli sur « Champ » sous 30 images par seconde pendant 3 s. Le choix manuel prime et reste mémorisé sur
 * l'appareil ; une valeur illisible (mode privé, stockage plein) est ignorée.
 *
 * T122b : ces 60 images se comptent une fois la scène prête, jamais pendant le chargement, et par rapport à la cadence de l'écran
 * (./mesure-3d.ts, ./juge-qualite.ts). « Champ » n'est jamais définitif sur une seule mesure (`departAuto`). La définition de la toile
 * (`ratioToile`) suit l'écran, sous un plafond de pixels.
 */
export type Qualite = 'belle' | 'champ';
export type ReglageQualite = 'auto' | Qualite;

export const CLE_REGLAGE_QUALITE = 'planif.vue3d.qualite';
/** T122b : clé neuve ; les verdicts d'avant, faussés par le chargement, sont oubliés et la qualité remesurée. */
export const CLE_QUALITE_AUTO = 'planif.vue3d.qualite-auto-2';
/** Un navigateur piloté ne mesure pas, sauf si l'essai le demande (voir test/contrat-qualite.ts). */
export const CLE_MESURE_FORCEE = 'planif.vue3d.mesure-forcee';

/** Les calculs de la mesure sont à part (./mesure-3d.ts), chargés après la première image. */
export { IMAGES_DE_CHAUFFE, IMAGES_MESURE, cadenceEcran, creerMesure, gesteTropLent, qualiteMesuree, repliNecessaire } from './mesure-3d.ts';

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

/** T122b : « échecs/réussites » : essais manqués en « Belle », et mesures réussies en « Champ » depuis le dernier. */
const CLE_ESSAIS = 'planif.vue3d.qualite-essais';
const ECHECS_MAX = 5;

/**
 * Ce que « Auto » fait à l'ouverture. Un appareil déclassé reste en « Champ » mais y est mesuré sans rien montrer (`discrete`) ; après
 * autant de bonnes mesures que d'essais manqués, l'ouverture suivante retente « Belle » (`essai`).
 */
export interface DepartAuto {
  readonly verdict: Qualite | null;
  readonly essai: boolean;
  readonly discrete: boolean;
}
export function departAuto(m: Memoire | null): DepartAuto {
  const verdict = lireQualiteAuto(m);
  if (verdict !== 'champ') return { verdict, essai: false, discrete: false };
  const [echecs, reussites] = lireEssais(m);
  const essai = reussites >= echecs;
  return { verdict: essai ? null : 'champ', essai, discrete: !essai };
}
function lireEssais(m: Memoire | null): readonly [number, number] {
  const t = /^(\d)\/(\d+)$/.exec(lire(m, CLE_ESSAIS) ?? '');
  return t === null ? [1, 0] : [Math.max(1, Number(t[1])), Number(t[2])];
}
/** Une mesure de plus : « Belle » efface tout ; un « Champ » compte un essai manqué. */
export function noterVerdict(m: Memoire | null, q: Qualite): void {
  const echecs = lireQualiteAuto(m) === 'champ' ? lireEssais(m)[0] + 1 : 1;
  ecrire(m, CLE_ESSAIS, q === 'belle' ? '' : `${String(Math.min(ECHECS_MAX, echecs))}/0`);
  ecrireQualiteAuto(m, q);
}
/** Une bonne mesure discrète en « Champ » rapproche du prochain essai. */
export function noterReussite(m: Memoire | null): void {
  const [e, r] = lireEssais(m);
  ecrire(m, CLE_ESSAIS, `${String(e)}/${String(r + 1)}`);
}
/** « Auto » rechoisi : l'appareil repart de zéro. */
export function oublierVerdict(m: Memoire | null): void {
  ecrire(m, CLE_ESSAIS, '');
  ecrire(m, CLE_QUALITE_AUTO, '');
}
