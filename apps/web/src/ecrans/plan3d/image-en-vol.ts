/**
 * T180 — une seule image d'animation en vol. Les véhicules et le balancement demandaient leur image suivante sans regarder si la carte
 * graphique avait dessiné la précédente : sur un appareil lent, les images s'empilaient, et le geste du maraîcher attendait son tour
 * derrière elles. Une animation pose une barrière juste après son image et attend qu'elle tombe. Un geste, un filtre ou une semaine
 * n'attendent rien : ils demandent leur image sans passer par ici. Hors du morceau de la vue (chargé avec les animations et les plants).
 * Ni React ni three.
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
  /** Rend la barrière en cours, sans plus l'attendre (démontage). */
  readonly oublier: () => void;
}

export function creerImageEnVol(): ImageEnVol {
  let attente: { readonly gl: CarteGraphique; readonly barriere: object; readonly depuis: number } | null = null;
  const oublier = (): void => {
    attente?.gl.deleteSync(attente.barriere);
    attente = null;
  };
  return {
    poser: (gl, maintenantMs) => {
      oublier();
      // Contexte perdu : `null`.
      const barriere = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (barriere === null) return;
      attente = { gl, barriere, depuis: maintenantMs };
      // Envoyée tout de suite : sinon sa chute se voit plus tard, et les images s'espacent pour rien.
      gl.flush?.();
    },
    enVol: (maintenantMs) => {
      if (attente === null) return false;
      const { gl, barriere, depuis } = attente;
      // Seul « pas encore » retient : un contexte perdu répond `null`.
      if (maintenantMs - depuis < ATTENTE_MAX_MS && gl.getSyncParameter(barriere, gl.SYNC_STATUS) === gl.UNSIGNALED) return true;
      oublier();
      return false;
    },
    oublier,
  };
}

/** La retenue d'une toile, partagée par ses animations. */
export interface SuiviImage {
  /** À appeler pendant une image d'animation : la barrière se pose juste après son dessin. */
  readonly suivre: () => void;
  readonly retenue: () => boolean;
  /** Démontage : ni barrière gardée, ni pose encore prévue. */
  readonly oublier: () => void;
}

const suivis = new WeakMap<object, SuiviImage>();

/** Celle du moteur de rendu donné (une toile refaite a le sien). Sans barrière possible (WebGL 1, essais sans WebGL), rien n'est retenu. */
export function suiviImage(rendu: { readonly getContext?: () => unknown }): SuiviImage {
  let suivi = suivis.get(rendu);
  if (suivi === undefined) {
    const image = creerImageEnVol();
    let pose: ReturnType<typeof setTimeout> | null = null;
    suivi = {
      suivre: () => {
        pose ??= setTimeout(() => {
          pose = null;
          const gl = rendu.getContext?.() as Partial<CarteGraphique> | undefined;
          if (typeof gl?.fenceSync === 'function') image.poser(gl as CarteGraphique, performance.now());
        });
      },
      retenue: () => image.enVol(performance.now()),
      oublier: () => {
        if (pose !== null) clearTimeout(pose);
        pose = null;
        image.oublier();
      },
    };
    suivis.set(rendu, suivi);
  }
  return suivi;
}
