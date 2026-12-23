/**
 * T122b — le juge de la fluidité : quand mesurer, sur quelles images, et quoi en conclure. Chargé après la première image (il ne sert
 * qu'une fois la scène prête). Les calculs sont dans ./mesure-3d.ts, l'état React dans ./qualite-hook.ts.
 *
 *   - Au repos, une sonde lit la cadence de l'écran sur quelques images sans aucun dessin (véhicules et plants se taisent).
 *   - La mesure demande ensuite ses images, environ une seconde, et rend son verdict.
 *   - Pendant un geste, un battement suit l'écran image par image : le temps d'une image dessinée est l'écart jusqu'à l'image suivante de
 *     l'écran, quelle que soit celle qui l'a demandée (doigt, véhicules, plants). Un doigt lent ou immobile n'est donc jamais de la
 *     lenteur. Le geste fini, la cadence est relue avant tout repli.
 *   - Page cachée (écran verrouillé, autre onglet) : tout ce qui était en cours est jeté, et repart au retour.
 */
import type { RefObject } from 'react';
import { sonde } from './balancement.ts';
import { cadenceEcran, creerMesure, gesteTropLent, repliNecessaire, type MesureQualite } from './mesure-3d.ts';
import type { Qualite } from './qualite-3d.ts';

export { MESSAGE_REPLI, noterReussite, noterVerdict } from './essais-qualite.ts';

const IMAGES_GARDEES = 400;
/** Images sans dessin que la sonde regarde passer pour lire la cadence de l'écran. */
const TICS_SONDE = 16;
/** Sans image voulue depuis ce temps (ms), la vue est au repos : la pleine définition revient et la sonde peut lire l'écran. */
const REPOS_MS = 250;
/** Une image de l'écran plus longue que cela (ms) est une interruption du système, pas un dessin. */
const INTERRUPTION_MS = 1000;
/** Une mesure interrompue recommence, tant de fois au plus : un appareil à moins d'une image par seconde finit par être jugé. */
const REPRISES_MAX = 2;

export interface OptionsJuge {
  /** Définition allégée, lue avant chaque image. */
  readonly allege: RefObject<boolean>;
  /** Demande une image à la vue. */
  readonly demander: () => void;
  /** Une mesure est attendue (l'appareil n'est pas jugé, ou une mesure discrète en « Champ »). */
  readonly aMesurer: () => boolean;
  /** « Belle » en « Auto » : un manque de fluidité replie sur « Champ ». */
  readonly peutReplier: () => boolean;
  readonly verdict: (q: Qualite) => void;
  readonly replier: () => void;
}

export interface Juge {
  /** À chaque image dessinée ; `voulue` : demandée par un geste ou un changement, pas par une animation seule. */
  readonly noterImage: (voulue: boolean) => void;
  /** La vue est peut-être au repos : à vérifier bientôt. */
  readonly veiller: () => void;
  readonly arreter: () => void;
}

export function creerJuge(o: OptionsJuge): Juge {
  let mesure: MesureQualite | null = null;
  let derniereMesuree = 0;
  let reprises = 0;
  /** Le temps des images dessinées pendant les gestes, mis bout à bout (ms). */
  let images: number[] = [];
  let cadence: number | null = null;
  /** L'appareil a ramé pendant un geste : les suivants commencent en définition basse. */
  let gesteLourd = false;
  let aVerifier = false;
  let minuterie: number | null = null;
  let tic: number | null = null;
  let battement: number | null = null;
  let dernierBattement: number | null = null;
  /** Images de l'écran à compter après un dessin : la sienne et la suivante (l'ordre des rappels dans une image n'est pas garanti). */
  let aCompter = 0;
  let voulues = 0;

  const arreterSonde = (): void => {
    if (tic !== null) cancelAnimationFrame(tic);
    tic = null;
    sonde.enCours = false;
  };
  const arreterBattement = (): void => {
    if (battement !== null) cancelAnimationFrame(battement);
    battement = null;
    dernierBattement = null;
    aCompter = 0;
    voulues = 0;
  };
  /** Regarde passer quelques images de l'écran sans rien dessiner, puis donne leur cadence. */
  const sonder = (suite: () => void): void => {
    const tics: number[] = [];
    const suivant = (t: number): void => {
      tics.push(t);
      if (tics.length < TICS_SONDE) {
        tic = requestAnimationFrame(suivant);
        return;
      }
      arreterSonde();
      cadence = cadenceEcran(tics);
      suite();
    };
    sonde.enCours = true;
    tic = requestAnimationFrame(suivant);
  };
  const battre = (t: number): void => {
    battement = requestAnimationFrame(battre);
    const duree = dernierBattement === null ? 0 : t - dernierBattement;
    dernierBattement = t;
    if (aCompter === 0 || duree <= 0) return;
    aCompter -= 1;
    if (duree < INTERRUPTION_MS) {
      images.push((images[images.length - 1] ?? 0) + duree);
      if (images.length > IMAGES_GARDEES) images.shift();
    }
    if (!gesteLourd && gesteTropLent(images, cadence)) {
      gesteLourd = true;
      aVerifier = true;
    }
    // Une seule image (semaine changée) n'est pas un geste : elle se dessine en pleine définition.
    if (gesteLourd && voulues > 1) o.allege.current = true;
  };

  const auRepos = (): void => {
    minuterie = null;
    arreterBattement();
    if (document.hidden) return;
    if (o.allege.current) {
      o.allege.current = false;
      o.demander();
      return;
    }
    const jouees = images;
    images = [];
    if (o.aMesurer()) {
      sonder(() => {
        mesure = creerMesure();
        derniereMesuree = performance.now();
        o.demander();
      });
    } else if (cadence === null || aVerifier || (o.peutReplier() && repliNecessaire(jouees, cadence))) {
      sonder(() => {
        // Écran bridé entre-temps : ce qui semblait lent tenait la cadence.
        if (aVerifier && cadence !== null) gesteLourd = gesteTropLent(jouees, cadence);
        aVerifier = false;
        if (o.peutReplier() && repliNecessaire(jouees, cadence)) o.replier();
      });
    }
  };
  const veiller = (): void => {
    if (minuterie !== null) window.clearTimeout(minuterie);
    minuterie = window.setTimeout(auRepos, REPOS_MS);
  };
  const jeter = (): void => {
    arreterSonde();
    arreterBattement();
    if (minuterie !== null) window.clearTimeout(minuterie);
    minuterie = null;
    mesure = null;
    images = [];
  };
  const visibilite = (): void => {
    jeter();
    if (!document.hidden) veiller();
  };
  document.addEventListener('visibilitychange', visibilite);

  return {
    veiller,
    arreter: () => {
      document.removeEventListener('visibilitychange', visibilite);
      jeter();
    },
    noterImage: (voulue) => {
      if (mesure !== null) {
        // Pendant la mesure, toutes les images comptent, quelle que soit celle qui les demande.
        const maintenant = performance.now();
        if (maintenant - derniereMesuree > INTERRUPTION_MS && reprises < REPRISES_MAX) {
          reprises += 1;
          mesure = creerMesure();
        }
        derniereMesuree = maintenant;
        const q = mesure.noter(maintenant, true, cadence);
        if (q === null) o.demander();
        else {
          mesure = null;
          o.verdict(q);
        }
        return;
      }
      // Une image pendant la sonde fausserait la cadence : elle recommencera au prochain repos.
      if (tic !== null) {
        arreterSonde();
        veiller();
      }
      if (battement !== null) aCompter = 2;
      if (!voulue) return;
      voulues += 1;
      battement ??= requestAnimationFrame(battre);
      aCompter = 2;
      veiller();
    },
  };
}
