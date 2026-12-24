/**
 * T130 (suite) — les formes de l'animation : fabriquées une par temps libre avant que la pièce s'ouvre (./FermeAnimee.tsx), puis gardées.
 * Toutes d'un bloc au montage, elles faisaient passer la tâche qui pose la pièce au-dessus de 50 ms sur un téléphone. Une géométrie ou une
 * texture libérée de la carte graphique y est renvoyée à sa prochaine image : la même sert d'une ouverture à l'autre.
 */
import { BoxGeometry, CanvasTexture, type BufferGeometry } from 'three';
import { geometrieHalo, geometrieTracteur, geometrieVoiture } from './formes-vehicules.ts';
import type { AuRepos } from './preparation-ferme.ts';

/** Texture du halo : un dégradé radial blanc → transparent, calculé pixel par pixel une fois (aucun fichier). */
function textureHalo(): CanvasTexture {
  const taille = 64;
  const c = document.createElement('canvas');
  c.width = taille;
  c.height = taille;
  const g = c.getContext('2d');
  if (g !== null) {
    const image = g.createImageData(taille, taille);
    for (let j = 0; j < taille; j += 1) {
      for (let i = 0; i < taille; i += 1) {
        const d = Math.min(1, Math.hypot(i + 0.5 - taille / 2, j + 0.5 - taille / 2) / (taille / 2));
        const alpha = (1 - d) ** 2.2;
        const k = (j * taille + i) * 4;
        image.data[k] = 255;
        image.data[k + 1] = 255;
        image.data[k + 2] = 255;
        image.data[k + 3] = Math.round(255 * alpha);
      }
    }
    g.putImageData(image, 0, 0);
  }
  return new CanvasTexture(c);
}

interface Formes {
  tracteur: BufferGeometry;
  voiture: BufferGeometry;
  cube: BufferGeometry;
  halo: BufferGeometry;
  /** Nulle sans document (essais sous Node). */
  texture: CanvasTexture | null;
}

const gardees: Partial<Formes> = {};
const tracteur = (): BufferGeometry => (gardees.tracteur ??= geometrieTracteur());
const voiture = (): BufferGeometry => (gardees.voiture ??= geometrieVoiture());
const cube = (): BufferGeometry => (gardees.cube ??= new BoxGeometry(1, 1, 1));
const halo = (): BufferGeometry => (gardees.halo ??= geometrieHalo());
const texture = (): CanvasTexture | null => (gardees.texture !== undefined ? gardees.texture : (gardees.texture = typeof document === 'undefined' ? null : textureHalo()));
const ETAPES: readonly (() => unknown)[] = [tracteur, voiture, cube, halo, texture];

export const formesPretes = (): boolean => Object.keys(gardees).length === ETAPES.length;

/** Ce que dessine l'animation ; fabrique sur-le-champ ce qui ne l'a pas été. */
export function formesAnimation() {
  return { formes: { tracteur: tracteur(), voiture: voiture(), cube: cube(), halo: halo() }, texture: texture() };
}

/** Une forme par temps libre, puis `suite` ; rend de quoi arrêter. */
export function preparerFormes(auRepos: AuRepos, suite: () => void): () => void {
  let actif = true;
  let rang = 0;
  const etape = (): void => {
    if (!actif) return;
    ETAPES[rang]?.();
    rang += 1;
    if (rang < ETAPES.length) renoncer = auRepos(etape);
    else suite();
  };
  let renoncer = auRepos(etape);
  return () => {
    actif = false;
    renoncer();
  };
}
