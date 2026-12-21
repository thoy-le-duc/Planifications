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
import { LARGEUR_GROUPE_PX, libelleGroupe, regrouper, type ElementPastille } from './pastilles-groupes.ts';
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
    <div ref={couche} data-testid="pastilles-3d" data-groupes="oui" className="plan3d-pastilles" aria-hidden="true">
      {pastilles.map(({ pastille, retard }) => (
        <span
          key={pastille.planche}
          data-planche={pastille.planche}
          data-actif={pastille.planche === actif ? 'oui' : 'non'}
          data-autre={pastille.autre === true ? 'oui' : 'non'}
          data-nombre={pastille.numeros.length}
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

/** T114 : change quand les polices sont chargées (les tailles mesurées avant ne valent plus). */
let epoquePolices = 0;
if (typeof document !== 'undefined' && 'fonts' in document) {
  void document.fonts.ready.then(() => {
    epoquePolices += 1;
  });
}

function tailleDe(el: HTMLElement, largeurCouche: number): { readonly l: number; readonly h: number } {
  const cle = `${String(epoquePolices)}|${String(largeurCouche)}|${el.textContent}|${el.dataset.actif ?? ''}`;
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
  // T114 (téléphone seulement) : regroupement des pastilles, noms de serres au-dessus d'elles, masquage : tout à l'arrêt.
  // T117 : le masquage des noms qui se chevauchent vaut aussi au bureau ; le regroupement des pastilles reste au téléphone.
  if ((couche.dataset.sansChevauchement === 'oui' || (pose.telephone && couche.dataset.groupes === 'oui')) && pose.minuterie === null) armerMasquage(couche, camera, pose);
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
    if (couche.dataset.groupes === 'oui' && pose.telephone) grouper(couche, camera, pose);
    else if (couche.dataset.groupes === 'oui') return;
    else masquer(couche, camera, pose);
  };
  pose.minuterie = setTimeout(verifier, ARRET_MASQUAGE_MS);
}

/** À l'arrêt : mesure les étiquettes visibles (une fois chacune) et cache la plus lointaine de chaque paire qui se chevauche. */
function masquer(couche: HTMLElement, camera: Camera, pose: Pose): void {
  const hote = couche.parentElement;
  const candidates: EtiquetteEcran[] = [];
  const elements = new Map<string, HTMLElement>();
  pose.pastilles.forEach(({ pastille }, i) => {
    const el = couche.children[i];
    if (!(el instanceof HTMLElement) || el.style.visibility !== 'visible') return;
    // Posé au-dessus du toit au téléphone seulement : au bureau, centré à la hauteur des pastilles.
    const dessus = pose.telephone && pastille.hauteur !== undefined;
    point.set(pastille.x, dessus ? (pastille.hauteur ?? HAUTEUR_PASTILLE_M) : HAUTEUR_PASTILLE_M, pastille.z).project(camera);
    const px = ((point.x + 1) / 2) * pose.largeur;
    const py = ((1 - point.y) / 2) * pose.hauteur;
    const { l, h } = tailleDe(el, pose.largeur);
    const id = String(i);
    elements.set(id, el);
    let bas = py;
    if (dessus && couche.dataset.evitePastilles === 'oui' && hote !== null) {
      // T114 : le nom monte au-dessus de toute pastille qu'il recouvrirait.
      for (let passe = 0; passe < 4; passe += 1) {
        const nom: Rect = { x: px - l / 2, y: bas - h, largeur: l, hauteur: h };
        const gene = (rectsPastilles.get(hote) ?? []).find((r) => recouvre(nom, r));
        if (gene === undefined) break;
        bas = gene.y - MARGE_NOM_PX;
      }
      if (bas !== py) el.style.transform = `translate(${String(px)}px, ${String(bas)}px) translate(-50%, -100%)`;
    }
    candidates.push({ id, x: px, y: dessus ? bas - h / 2 : bas, largeur: l, hauteur: h, profondeur: point.z });
  });
  for (const id of etiquettesACacher(candidates)) {
    const el = elements.get(id);
    if (el !== undefined) el.style.visibility = 'hidden';
  }
}

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly largeur: number;
  readonly hauteur: number;
}
const MARGE_NOM_PX = 3;
const recouvre = (a: Rect, b: Rect): boolean => a.x < b.x + b.largeur && b.x < a.x + a.largeur && a.y < b.y + b.hauteur && b.y < a.y + a.hauteur;

/** Ce que les pastilles occupent après leur regroupement, par parent de couche : les noms de bâtiments les évitent. */
const rectsPastilles = new WeakMap<HTMLElement, readonly Rect[]>();

/** À l'arrêt, au téléphone : les pastilles qui se touchent deviennent une seule « N travaux » ; puis les noms de bâtiments sont replacés au-dessus. */
function grouper(couche: HTMLElement, camera: Camera, pose: Pose): void {
  const visibles: { readonly el: HTMLElement; px: number; py: number }[] = [];
  pose.pastilles.forEach(({ pastille }, i) => {
    const el = couche.children[i];
    if (!(el instanceof HTMLElement) || el.style.visibility !== 'visible') return;
    delete el.dataset.groupe;
    point.set(pastille.x, HAUTEUR_PASTILLE_M, pastille.z).project(camera);
    visibles.push({ el, px: ((point.x + 1) / 2) * pose.largeur, py: ((1 - point.y) / 2) * pose.hauteur });
  });
  const elements: ElementPastille[] = visibles.map((v, i) => {
    const { l, h } = tailleDe(v.el, pose.largeur);
    return { id: String(i), x: v.px, y: v.py, largeur: l, hauteur: h, nombre: Number(v.el.dataset.nombre ?? '1'), fixe: v.el.dataset.actif === 'oui' || v.el.dataset.autre === 'oui' };
  });
  for (const g of regrouper(elements)) {
    for (const m of g.membres) {
      const v = visibles[Number(m)];
      if (v === undefined) continue;
      if (m !== g.chef) v.el.style.visibility = 'hidden';
      else {
        v.el.dataset.groupe = libelleGroupe(g.nombre);
        v.el.style.transform = `translate(${String(g.x)}px, ${String(g.y)}px) translate(-50%, -50%)`;
      }
    }
  }
  const occupes: Rect[] = [];
  for (const [i, v] of visibles.entries()) {
    if (v.el.style.visibility === 'hidden') continue;
    const { h } = tailleDe(v.el, pose.largeur);
    const e = elements[i];
    const groupe = v.el.dataset.groupe !== undefined;
    const largeur = groupe ? LARGEUR_GROUPE_PX : (e?.largeur ?? 0);
    const cx = groupe ? Number(/translate\(([-\d.e]+)px/.exec(v.el.style.transform)?.[1] ?? v.px) : v.px;
    const cy = groupe ? Number(/translate\([-\d.e]+px, ([-\d.e]+)px/.exec(v.el.style.transform)?.[1] ?? v.py) : v.py;
    occupes.push({ x: cx - largeur / 2, y: cy - h / 2, largeur, hauteur: h });
  }
  const hote = couche.parentElement;
  if (hote === null) return;
  rectsPastilles.set(hote, occupes);
  // Les noms de bâtiments sont replacés maintenant que l'on sait où sont les pastilles.
  const noms = hote.querySelector<HTMLElement>(':scope > [data-evite-pastilles="oui"]');
  const poseNoms = noms === null ? undefined : poses.get(noms);
  if (noms !== null && poseNoms !== undefined) {
    poseNoms.vue.fill(Number.NaN);
    placerPastilles(noms, camera, poseNoms.largeur, poseNoms.hauteur, poseNoms.pastilles);
  }
}
