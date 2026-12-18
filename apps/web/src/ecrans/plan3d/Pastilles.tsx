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
  version: number;
  /** T113 : dernier masquage des étiquettes (ids à cacher) et son heure ; au plus un recalcul toutes les `PAS_MASQUAGE_MS`. */
  masquage: { t: number; cachees: ReadonlySet<string> };
  minuterie: ReturnType<typeof setTimeout> | null;
}
const PAS_MASQUAGE_MS = 150;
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
    pose = { vue: new Float64Array(32).fill(Number.NaN), largeur, hauteur, pastilles, version: versionPastilles, masquage: { t: -Infinity, cachees: new Set() }, minuterie: null };
    poses.set(couche, pose);
  } else if (!cameraChangee(pose.vue, camera) && pose.largeur === largeur && pose.hauteur === hauteur && pose.pastilles === pastilles && (couche.dataset.evitePastilles !== 'oui' || pose.version === versionPastilles)) return;
  cameraChangee(pose.vue, camera);
  if (pose.pastilles !== pastilles || pose.largeur !== largeur || pose.hauteur !== hauteur) pose.masquage = { t: -Infinity, cachees: new Set() };
  pose.largeur = largeur;
  pose.hauteur = hauteur;
  pose.pastilles = pastilles;
  pose.version = versionPastilles;
  // T113 : une couche `data-sans-chevauchement="oui"` cache, parmi deux éléments qui se recouvrent, le plus lointain.
  const sansChevauchement = couche.dataset.sansChevauchement === 'oui';
  // T114 : une couche `data-groupes="oui"` regroupe les pastilles qui se toucheraient ; une couche `data-evite-pastilles="oui"` monte ses noms au-dessus des pastilles.
  const groupes = couche.dataset.groupes === 'oui';
  const evite = couche.dataset.evitePastilles === 'oui';
  const hote = couche.parentElement;
  const posees: Posee[] = [];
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
    posees.push({ id: String(i), el, px, py, dessus, profondeur: point.z });
  });
  if (groupes) regrouperPosees(posees);
  if (evite && hote !== null) eviterPastilles(posees, rectsPastilles.get(hote) ?? []);
  for (const p of posees) {
    p.el.style.transform = `translate(${String(p.px)}px, ${String(p.py)}px) translate(-50%, ${p.dessus ? '-100%' : '-50%'})`;
  }
  if (groupes && hote !== null) {
    rectsPastilles.set(
      hote,
      posees.filter((p) => p.el.style.visibility !== 'hidden').map((p) => rectDe(p)),
    );
    versionPastilles += 1;
  }
  if (!sansChevauchement) return;
  const candidates: (EtiquetteEcran & { readonly el: HTMLElement })[] = posees.map((p) => {
    const { l, h } = taille(p.el);
    return { id: p.id, el: p.el, x: p.px, y: p.dessus ? p.py - h / 2 : p.py, largeur: l, hauteur: h, profondeur: p.profondeur };
  });
  // Le masquage n'est recalculé qu'au plus toutes les 150 ms ; entre-temps on rejoue le dernier, et un dernier calcul a lieu à l'arrêt.
  const maintenant = performance.now();
  if (maintenant - pose.masquage.t >= PAS_MASQUAGE_MS) pose.masquage = { t: maintenant, cachees: etiquettesACacher(candidates) };
  else if (pose.minuterie === null) {
    const enCours = pose;
    enCours.minuterie = setTimeout(() => {
      enCours.minuterie = null;
      enCours.vue.fill(Number.NaN);
      placerPastilles(couche, camera, enCours.largeur, enCours.hauteur, enCours.pastilles);
    }, PAS_MASQUAGE_MS);
  }
  for (const c of candidates) if (pose.masquage.cachees.has(c.id)) c.el.style.visibility = 'hidden';
}

interface Posee {
  readonly id: string;
  readonly el: HTMLElement;
  px: number;
  py: number;
  readonly dessus: boolean;
  readonly profondeur: number;
}

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly largeur: number;
  readonly hauteur: number;
}

const MARGE_NOM_PX = 3;

/** Ce que les pastilles ont occupé à la dernière pose, par parent de couche (les noms de bâtiments les évitent), et sa version. */
const rectsPastilles = new WeakMap<HTMLElement, readonly Rect[]>();
let versionPastilles = 0;

/** Largeur et hauteur d'un élément, mesurées UNE fois par texte et par état (cache) : aucune lecture de la page à chaque image. */
const tailles = new WeakMap<HTMLElement, { readonly cle: string; readonly l: number; readonly h: number }>();
function taille(el: HTMLElement): { readonly l: number; readonly h: number } {
  const cle = `${el.textContent}|${el.dataset.actif ?? ''}`;
  const connue = tailles.get(el);
  if (connue?.cle === cle) return connue;
  const groupe = el.dataset.groupe;
  if (groupe !== undefined) delete el.dataset.groupe; // mesure du disque seul, pas du groupe
  const mesure = { cle, l: el.offsetWidth, h: el.offsetHeight };
  if (groupe !== undefined) el.dataset.groupe = groupe;
  tailles.set(el, mesure);
  return mesure;
}

function rectDe(p: Posee): Rect {
  const groupe = p.el.dataset.groupe !== undefined;
  const { l, h } = taille(p.el);
  const largeur = groupe ? LARGEUR_GROUPE_PX : l;
  return { x: p.px - largeur / 2, y: p.dessus ? p.py - h : p.py - h / 2, largeur, hauteur: h };
}

/** Les pastilles qui se toucheraient : une seule, « N travaux », au milieu ; les autres sont cachées. */
function regrouperPosees(posees: Posee[]): void {
  const elements: ElementPastille[] = posees.map((p) => {
    const { l, h } = taille(p.el);
    return { id: p.id, x: p.px, y: p.py, largeur: l, hauteur: h, nombre: Number(p.el.dataset.nombre ?? '1'), fixe: p.el.dataset.actif === 'oui' || p.el.dataset.autre === 'oui' };
  });
  const groupes = regrouper(elements);
  const parId = new Map(posees.map((p) => [p.id, p]));
  for (const p of posees) if (p.el.dataset.groupe !== undefined) delete p.el.dataset.groupe;
  for (const g of groupes) {
    for (const m of g.membres) {
      const p = parId.get(m);
      if (p !== undefined && m !== g.chef) p.el.style.visibility = 'hidden';
    }
    const chef = parId.get(g.chef);
    if (chef === undefined) continue;
    chef.el.dataset.groupe = libelleGroupe(g.nombre);
    chef.px = g.x;
    chef.py = g.y;
  }
}

const recouvre = (a: Rect, b: Rect): boolean => a.x < b.x + b.largeur && b.x < a.x + a.largeur && a.y < b.y + b.hauteur && b.y < a.y + a.hauteur;

/** Un nom posé au-dessus de son toit monte au-dessus de toute pastille qu'il recouvrirait (le nom passe au-dessus, jamais dessous). */
function eviterPastilles(posees: Posee[], pastilles: readonly Rect[]): void {
  for (const p of posees) {
    if (!p.dessus) continue;
    const { l, h } = taille(p.el);
    for (let passe = 0; passe < 4; passe += 1) {
      const nom: Rect = { x: p.px - l / 2, y: p.py - h, largeur: l, hauteur: h };
      const gene = pastilles.find((r) => recouvre(nom, r));
      if (gene === undefined) break;
      p.py = gene.y - MARGE_NOM_PX;
    }
  }
}
