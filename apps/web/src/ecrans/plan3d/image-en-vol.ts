/**
 * T180 — une seule image d'animation en vol. Les véhicules et le balancement demandaient leur image suivante sans regarder si la carte
 * graphique avait dessiné la précédente : sur un appareil lent, les images s'empilaient, et le geste du maraîcher attendait son tour
 * derrière elles. Une animation pose une barrière juste après son image et attend qu'elle tombe. Un geste, lui, n'attend rien. Hors du
 * morceau de la vue (chargé avec les animations). Ni React ni three.
 */

/** Au-delà (ms), on n'attend plus : une barrière muette (contexte perdu) ne fige pas l'animation. */
export const ATTENTE_MAX_MS = 1000;
/** Une animation retenue repasse voir après ce temps (ms). */
export const REPRISE_MS = 8;

/** Ce qu'on demande au contexte WebGL2 (des méthodes, pour qu'il convienne tel quel). */
export interface CarteGraphique {
  readonly SYNC_GPU_COMMANDS_COMPLETE: number;
  readonly SYNC_STATUS: number;
  readonly UNSIGNALED: number;
  fenceSync(condition: number, drapeaux: number): object | null;
  getSyncParameter(barriere: object, nom: number): unknown;
  deleteSync(barriere: object): void;
  flush?(): void;
}

export interface ImageEnVol {
  /** Une image vient d'être envoyée à la carte. */
  readonly poser: (gl: CarteGraphique, maintenantMs: number) => void;
  /** La dernière image envoyée n'est pas encore dessinée. */
  readonly enVol: (maintenantMs: number) => boolean;
}

export function creerImageEnVol(): ImageEnVol {
  let attente: { readonly gl: CarteGraphique; readonly barriere: object; readonly depuis: number } | null = null;
  const rendre = (): void => {
    attente?.gl.deleteSync(attente.barriere);
    attente = null;
  };
  return {
    poser: (gl, maintenantMs) => {
      rendre();
      const barriere = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (barriere === null) return;
      attente = { gl, barriere, depuis: maintenantMs };
      // Envoyée tout de suite : sinon sa chute se voit plus tard, et les images s'espacent pour rien.
      gl.flush?.();
    },
    enVol: (maintenantMs) => {
      if (attente === null) return false;
      const { gl, barriere, depuis } = attente;
      if (maintenantMs - depuis < ATTENTE_MAX_MS && gl.getSyncParameter(barriere, gl.SYNC_STATUS) === gl.UNSIGNALED) return true;
      rendre();
      return false;
    },
  };
}

/** Celle de la vue (il n'y en a qu'une à l'écran). */
export const imageEnVol = creerImageEnVol();

/** À appeler pendant une image : la barrière se pose juste après son dessin. Sans contexte (essais sans WebGL), rien n'est retenu. */
export function suivreImage(rendu: { readonly getContext?: () => unknown }): void {
  setTimeout(() => {
    const gl = rendu.getContext?.() as CarteGraphique | undefined;
    if (gl !== undefined) imageEnVol.poser(gl, performance.now());
  });
}
