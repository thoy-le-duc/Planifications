/**
 * Vue 3D (T37) — les pastilles numérotées des travaux du jour, au-dessus des planches. Elles ne
 * coûtent AUCUN appel de dessin à la scène (les garde-fous de fluidité de T29b sont tenus à l'appel
 * près) : ce sont de petits disques HTML posés sur la toile, replacés à chaque image dessinée par la
 * projection du point de la planche sur l'écran. Taille fixe à l'écran, donc lisibles de loin ; leur
 * chiffre est du vrai texte, net à toute distance. La pastille du travail choisi est plus grande.
 * T60 : la planche qui ne porte que des travaux des autres a une pastille grisée, sans numéro.
 */
import type { RefObject } from 'react';
import { Vector3, type Camera } from 'three';
import { etiquettesACacher, type EtiquetteEcran } from './etiquettes-visibles.ts';
import type { Pastille3d } from './travaux.ts';

/** Hauteur (m) des pastilles au-dessus du sol : au-dessus des plants et de leurs tuteurs. */
export const HAUTEUR_PASTILLE_M = 2.4;

export interface PastilleDessinee {
  readonly pastille: Pastille3d;
  /** Un des travaux de la planche est en retard : pastille orange. */
  readonly retard: boolean;
}

/** Les disques, dans l'ordre de `pastilles` (placerPastilles les retrouve par leur rang). */
export function CouchePastilles({ pastilles, actif, couche }: { readonly pastilles: readonly PastilleDessinee[]; readonly actif: string | null; readonly couche: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={couche} data-testid="pastilles-3d" className="plan3d-pastilles" aria-hidden="true">
      {pastilles.map(({ pastille, retard }) => (
        <span
          key={pastille.planche}
          data-planche={pastille.planche}
          data-actif={pastille.planche === actif ? 'oui' : 'non'}
          data-autre={pastille.autre === true ? 'oui' : 'non'}
          className={pastille.autre === true ? 'plan3d-pastille plan3d-pastille-autre' : retard ? 'plan3d-pastille plan3d-pastille-retard' : 'plan3d-pastille'}
        >
          {pastille.libelle}
        </span>
      ))}
    </div>
  );
}

const point = new Vector3();

/** Un point posé sur la toile (T57 : aussi les repères des vannes). */
export interface PointPose {
  /** `hauteur` (T113) : le point est posé à cette hauteur et l'élément AU-DESSUS (au-dessus du toit qu'il nomme), sinon centré à `HAUTEUR_PASTILLE_M`. */
  readonly pastille: { readonly x: number; readonly z: number; readonly hauteur?: number };
}

/** Ce que la couche a posé la dernière fois : caméra (matrices), taille de la toile, pastilles. */
interface Pose {
  readonly vue: Float64Array;
  largeur: number;
  hauteur: number;
  pastilles: readonly PointPose[];
  /** T113 : nombre de poses faites (une simple incrémentation par pose) et minuterie du masquage, armée une fois, jamais à chaque image. */
  poses: number;
  /** Écran de téléphone (≤ 1023 px) : étiquettes au-dessus des toits et masquage ; au bureau, strictement ce qu'était la pose avant T113. */
  telephone: boolean;
  minuterie: ReturnType<typeof setTimeout> | null;
}
/** Taille mesurée de chaque étiquette, une fois (clé : texte et largeur de la couche) : aucune lecture de mise en page dans la boucle d'images. */
const tailles = new WeakMap<HTMLElement, { readonly cle: string; readonly l: number; readonly h: number }>();
/** Le masquage ne se calcule qu'à l'arrêt : après ce délai sans nouvelle pose. */
const ARRET_MASQUAGE_MS = 150;

function tailleDe(el: HTMLElement, largeurCouche: number): { readonly l: number; readonly h: number } {
  const cle = `${String(largeurCouche)}|${el.textContent}`;
  const connue = tailles.get(el);
  if (connue?.cle === cle) return connue;
  const mesuree = { cle, l: el.offsetWidth, h: el.offsetHeight };
  tailles.set(el, mesuree);
  return mesuree;
}
const poses = new WeakMap<HTMLElement, Pose>();

function estTelephone(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1023px)').matches;
}

/** Recopie les matrices de la caméra dans `vue` ; rend vrai si l'une a changé. */
function cameraChangee(vue: Float64Array, camera: Camera): boolean {
  const monde = camera.matrixWorld.elements;
  const projection = camera.projectionMatrix.elements;
  let change = false;
  for (let i = 0; i < 16; i += 1) {
    const a = monde[i] ?? 0;
    const b = projection[i] ?? 0;
    if (vue[i] !== a || vue[16 + i] !== b) {
      vue[i] = a;
      vue[16 + i] = b;
      change = true;
    }
  }
  return change;
}

/**
 * Replace chaque disque sur l'écran d'après la caméra ; caché derrière la caméra ou hors du cadre.
 * Rien n'est écrit quand ni la caméra, ni la taille de la toile, ni les pastilles n'ont changé depuis
 * le dernier appel (T37b) : la mise en page n'est pas relancée à chaque image.
 */
export function placerPastilles(couche: HTMLElement, camera: Camera, largeur: number, hauteur: number, pastilles: readonly PointPose[]): void {
  camera.updateMatrixWorld();
  let pose = poses.get(couche);
  if (pose === undefined) {
    pose = { vue: new Float64Array(32).fill(Number.NaN), largeur, hauteur, pastilles, poses: 0, telephone: estTelephone(), minuterie: null };
    poses.set(couche, pose);
  } else if (!cameraChangee(pose.vue, camera) && pose.largeur === largeur && pose.hauteur === hauteur && pose.pastilles === pastilles) return;
  cameraChangee(pose.vue, camera);
  if (pose.largeur !== largeur || pose.hauteur !== hauteur) pose.telephone = estTelephone();
  pose.largeur = largeur;
  pose.hauteur = hauteur;
  pose.pastilles = pastilles;
  pose.poses += 1;
  pastilles.forEach(({ pastille }, i) => {
    const el = couche.children[i];
    if (!(el instanceof HTMLElement)) return;
    const dessus = pose.telephone && pastille.hauteur !== undefined;
    point.set(pastille.x, dessus ? (pastille.hauteur ?? HAUTEUR_PASTILLE_M) : HAUTEUR_PASTILLE_M, pastille.z).project(camera);
    const visible = point.z > -1 && point.z < 1 && Math.abs(point.x) <= 1.05 && Math.abs(point.y) <= 1.05;
    el.style.visibility = visible ? 'visible' : 'hidden';
    if (visible) el.style.transform = `translate(${String(((point.x + 1) / 2) * largeur)}px, ${String(((1 - point.y) / 2) * hauteur)}px) translate(-50%, ${dessus ? '-100%' : '-50%'})`;
  });
  // T113 : une couche `data-sans-chevauchement="oui"` cache, parmi deux éléments qui se recouvrent, le plus lointain, mais seulement à l'arrêt : aucun travail de plus pendant que la caméra bouge.
  if (pose.telephone && couche.dataset.sansChevauchement === 'oui' && pose.minuterie === null) armerMasquage(couche, camera, pose);
}

function armerMasquage(couche: HTMLElement, camera: Camera, pose: Pose): void {
  let vues = pose.poses;
  const verifier = (): void => {
    if (pose.poses !== vues) {
      vues = pose.poses;
      pose.minuterie = setTimeout(verifier, ARRET_MASQUAGE_MS);
      return;
    }
    pose.minuterie = null;
    masquer(couche, camera, pose);
  };
  pose.minuterie = setTimeout(verifier, ARRET_MASQUAGE_MS);
}

/** À l'arrêt : mesure les étiquettes visibles (une fois chacune) et cache la plus lointaine de chaque paire qui se chevauche. */
function masquer(couche: HTMLElement, camera: Camera, pose: Pose): void {
  const candidates: EtiquetteEcran[] = [];
  const elements = new Map<string, HTMLElement>();
  pose.pastilles.forEach(({ pastille }, i) => {
    const el = couche.children[i];
    if (!(el instanceof HTMLElement) || el.style.visibility !== 'visible') return;
    point.set(pastille.x, pastille.hauteur ?? HAUTEUR_PASTILLE_M, pastille.z).project(camera);
    const px = ((point.x + 1) / 2) * pose.largeur;
    const py = ((1 - point.y) / 2) * pose.hauteur;
    const { l, h } = tailleDe(el, pose.largeur);
    const id = String(i);
    elements.set(id, el);
    candidates.push({ id, x: px, y: pastille.hauteur === undefined ? py : py - h / 2, largeur: l, hauteur: h, profondeur: point.z });
  });
  for (const id of etiquettesACacher(candidates)) {
    const el = elements.get(id);
    if (el !== undefined) el.style.visibility = 'hidden';
  }
}
