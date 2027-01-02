/**
 * Double appui (T195, gants) : après un geste, l'écran change sous le doigt, et le second appui tomberait sur le bouton
 * qui a pris la place. Un appui au même endroit, juste après, est donc ignoré ; ailleurs, c'est un geste voulu : il compte.
 * Le clavier et les lecteurs d'écran (`detail` à 0) ne sont pas concernés.
 */
import type { MouseEvent as AppuiReact } from 'react';

/** Plus long qu'un double appui, assez court pour enchaîner (même durée que T148). */
const DELAI_MS = 700;
/** Le doigt ne retombe pas au pixel près ; en dessous de l'écart entre deux lignes de l'historique. */
const RAYON_PX = 40;

interface Appui {
  readonly x: number;
  readonly y: number;
  readonly jusqua: number;
}

let dernier: Appui | null = null;
let gardes: readonly Appui[] = [];

function filtrer(e: MouseEvent): void {
  gardes = gardes.filter((g) => e.timeStamp <= g.jusqua);
  if (gardes.length === 0) {
    window.removeEventListener('mousedown', filtrer, true);
    window.removeEventListener('click', filtrer, true);
    return;
  }
  if (e.type === 'click' && e.detail === 0) return;
  if (!gardes.some((g) => Math.hypot(e.clientX - g.x, e.clientY - g.y) <= RAYON_PX)) {
    // Le doigt est allé ailleurs : ce n'est plus un double appui, même s'il revient aussitôt.
    if (e.type === 'click') {
      gardes = [];
      dernier = null;
    }
    return;
  }
  // `mousedown` aussi : sans lui, un champ venu sous le doigt prendrait le focus et ouvrirait le clavier.
  e.preventDefault();
  e.stopImmediatePropagation();
}

/** À poser sur le conteneur de l'écran : chaque bouton touché protège sa place. */
export function noterAppui(e: AppuiReact): void {
  if (!(e.target instanceof Element) || e.target.closest('button') === null) return;
  dernier = e.detail === 0 ? null : { x: e.clientX, y: e.clientY, jusqua: 0 };
  garderLaPlace();
}

/** Repart pour `DELAI_MS` : à appeler quand l'écran change après coup (écriture finie). */
export function garderLaPlace(): void {
  if (dernier === null) return;
  gardes = [...gardes, { ...dernier, jusqua: performance.now() + DELAI_MS }];
  window.addEventListener('mousedown', filtrer, true);
  window.addEventListener('click', filtrer, true);
}
