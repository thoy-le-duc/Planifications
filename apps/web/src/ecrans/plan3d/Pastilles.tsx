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
  /** T113 : dernier masquage des étiquettes (ids à cacher) et son heure ; au plus un recalcul toutes les `PAS_MASQUAGE_MS`. */
  masquage: { t: number; cachees: ReadonlySet<string> };
  minuterie: ReturnType<typeof setTimeout> | null;
}
/** Taille mesurée de chaque étiquette, une fois (clé : texte et largeur de la couche) : aucune lecture de mise en page dans la boucle d'images. */
const tailles = new WeakMap<HTMLElement, { readonly cle: string; readonly l: number; readonly h: number }>();
const PAS_MASQUAGE_MS = 150;

function tailleDe(el: HTMLElement, largeurCouche: number): { readonly l: number; readonly h: number } {
  const cle = `${String(largeurCouche)}|${el.textContent}`;
  const connue = tailles.get(el);
  if (connue?.cle === cle) return connue;
  const mesuree = { cle, l: el.offsetWidth, h: el.offsetHeight };
  tailles.set(el, mesuree);
  return mesuree;
}
const poses = new WeakMap<HTMLElement, Pose>();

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
    pose = { vue: new Float64Array(32).fill(Number.NaN), largeur, hauteur, pastilles, masquage: { t: -Infinity, cachees: new Set() }, minuterie: null };
    poses.set(couche, pose);
  } else if (!cameraChangee(pose.vue, camera) && pose.largeur === largeur && pose.hauteur === hauteur && pose.pastilles === pastilles) return;
  cameraChangee(pose.vue, camera);
  if (pose.pastilles !== pastilles || pose.largeur !== largeur || pose.hauteur !== hauteur) pose.masquage = { t: -Infinity, cachees: new Set() };
  pose.largeur = largeur;
  pose.hauteur = hauteur;
  pose.pastilles = pastilles;
  // T113 : une couche `data-sans-chevauchement="oui"` cache, parmi deux éléments qui se recouvrent, le plus lointain.
  const sansChevauchement = couche.dataset.sansChevauchement === 'oui';
  const candidates: (EtiquetteEcran & { readonly el: HTMLElement })[] = [];
  // Le masquage n'est recalculé (tailles, rectangles, tri) qu'au plus toutes les 150 ms ; entre-temps, seule une lecture d'ensemble sert.
  const maintenant = performance.now();
  const recalcul = sansChevauchement && maintenant - pose.masquage.t >= PAS_MASQUAGE_MS;
  pastilles.forEach(({ pastille }, i) => {
    const el = couche.children[i];
    if (!(el instanceof HTMLElement)) return;
    point.set(pastille.x, pastille.hauteur ?? HAUTEUR_PASTILLE_M, pastille.z).project(camera);
    const visible = point.z > -1 && point.z < 1 && Math.abs(point.x) <= 1.05 && Math.abs(point.y) <= 1.05;
    el.style.visibility = visible ? 'visible' : 'hidden';
    if (!visible) return;
    const px = ((point.x + 1) / 2) * largeur;
    const py = ((1 - point.y) / 2) * hauteur;
    const dessus = pastille.hauteur !== undefined;
    el.style.transform = `translate(${String(px)}px, ${String(py)}px) translate(-50%, ${dessus ? '-100%' : '-50%'})`;
    if (recalcul) {
      const { l, h } = tailleDe(el, largeur);
      candidates.push({ id: String(i), el, x: px, y: dessus ? py - h / 2 : py, largeur: l, hauteur: h, profondeur: point.z });
    }
  });
  if (!sansChevauchement) return;
  // Entre deux recalculs on rejoue le dernier masquage ; un dernier calcul a lieu à l'arrêt de la caméra.
  if (recalcul) pose.masquage = { t: maintenant, cachees: etiquettesACacher(candidates) };
  else if (pose.minuterie === null) {
    const enCours = pose;
    enCours.minuterie = setTimeout(() => {
      enCours.minuterie = null;
      enCours.vue.fill(Number.NaN);
      placerPastilles(couche, camera, enCours.largeur, enCours.hauteur, enCours.pastilles);
    }, PAS_MASQUAGE_MS);
  }
  const { cachees } = pose.masquage;
  if (cachees.size === 0) return;
  pastilles.forEach((_, i) => {
    const el = couche.children[i];
    if (el instanceof HTMLElement && el.style.visibility === 'visible' && cachees.has(String(i))) el.style.visibility = 'hidden';
  });
}
