/**
 * T135 — ce qui s'ajoute à la scène attend que la vue soit tranquille : une pièce qui arrive pendant un geste ou un vol en retarde les
 * images. Pur : ni React ni three. Contrat : ./calme.test.ts.
 */
import type { AuRepos } from './preparation-ferme.ts';

/** Temps (ms) sans mouvement avant d'ajouter quelque chose, et attente (ms) au-delà de laquelle on l'ajoute quand même. */
export const CALME_MS = 150;
export const PLAFOND_MS = 3000;
const VEILLE_MS = 20;

export interface Agitation {
  /** La vue est occupée en ce moment (doigt posé, vol). */
  readonly agitee: boolean;
  /** Heure (performance.now) du dernier mouvement. */
  readonly derniere: number;
}

/** Comme `auRepos`, mais seulement une fois la vue tranquille. */
export const auCalme =
  (lire: () => Agitation, auRepos: AuRepos): AuRepos =>
  (travail) => {
    const debut = performance.now();
    const pret = (): boolean => {
      const maintenant = performance.now();
      const { agitee, derniere } = lire();
      return (!agitee && maintenant - derniere >= CALME_MS) || maintenant - debut >= PLAFOND_MS;
    };
    let renoncer = (): void => undefined;
    const veiller = (): void => {
      if (pret()) {
        // Relu au temps libre : un doigt a pu se poser entre-temps.
        renoncer = auRepos(() => {
          if (pret()) travail();
          else veiller();
        });
        return;
      }
      const id = setTimeout(veiller, VEILLE_MS);
      renoncer = () => {
        clearTimeout(id);
      };
    };
    veiller();
    return () => {
      renoncer();
    };
  };
