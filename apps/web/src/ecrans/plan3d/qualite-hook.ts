/**
 * T101 — la qualité de la vue 3D côté React : le réglage mémorisé sur l'appareil, la mesure au premier lancement et le repli sous 30
 * images par seconde. La décision est pure (./qualite-3d.ts) ; ici, seulement l'horloge, le stockage et l'état.
 *
 * T122b : rien n'est jugé avant que la scène soit prête (`prete`), ni pendant un geste. Au repos, une sonde lit d'abord la cadence de
 * l'écran sur quelques images sans dessin ; puis la mesure demande ses images, environ une seconde. Un repli attend lui aussi la fin du
 * geste, relit la cadence (le mode économie d'énergie a pu s'allumer entre-temps) et juge le geste avec elle. Pendant un geste qui rame,
 * `allege` demande une définition plus basse ; l'arrêt la rend.
 *
 * Un navigateur piloté ne mesure ni n'allège, pour ne pas ajouter d'images aux mesures des essais, sauf demande (CLE_MESURE_FORCEE) :
 * il reste en « Champ ».
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  CLE_MESURE_FORCEE,
  PAUSE_GESTE_MS,
  cadenceEcran,
  creerMesure,
  ecrireQualiteAuto,
  ecrireReglage,
  gesteTropLent,
  lireQualiteAuto,
  lireReglage,
  parametresDe,
  qualiteDepart,
  repliNecessaire,
  type Memoire,
  type MesureQualite,
  type ParametresQualite,
  type Qualite,
  type ReglageQualite,
} from './qualite-3d.ts';

const IMAGES_GARDEES = 400;
const MESSAGE_REPLI_MS = 8000;
/** Images sans dessin que la sonde regarde passer pour lire la cadence de l'écran. */
const TICS_SONDE = 16;
/** Sans image notée depuis ce temps (ms), la vue est au repos : la pleine définition revient et la sonde peut lire l'écran. */
const REPOS_MS = 250;

export const MESSAGE_REPLI = 'Affichage allégé (« Champ ») pour rester fluide. Réglable dans « Qualité ».';

export type EtatMesure = 'attente' | 'faite' | 'sans';

export interface Qualite3d {
  readonly reglage: ReglageQualite;
  readonly qualite: Qualite;
  readonly parametres: ParametresQualite;
  readonly mesure: EtatMesure;
  /** Message discret après un repli automatique, sinon nul. */
  readonly message: string | null;
  readonly choisir: (r: ReglageQualite) => void;
  /**
   * À appeler à chaque image dessinée ; `demander` redemande une image (la mesure en veut une de plus). `compte` : faux pour une image
   * d'animation (balancement, véhicules), qui ne dit rien de la fluidité ; pendant la mesure, toutes comptent, sinon elle s'arrêterait là.
   */
  readonly noterImage: (demander: () => void, compte?: boolean) => void;
  /** T122b : vrai pendant un geste que l'appareil ne tient pas en pleine définition ; lu avant chaque image. */
  readonly allege: RefObject<boolean>;
  /** T122b : passe en « Champ » pour cet appareil, avec le message (mémoire de la carte graphique épuisée) ; rien si le choix est manuel. */
  readonly replier: () => void;
}

function memoireAppareil(): Memoire | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function lire(m: Memoire | null, cle: string): string | null {
  try {
    return m?.getItem(cle) ?? null;
  } catch {
    return null;
  }
}

/** Ce que la mesure retient d'une image à l'autre, hors de React. */
interface Suivi {
  mesure: MesureQualite | null;
  images: number[];
  /** Cadence de l'écran (ms), nulle tant qu'elle n'est pas lue. */
  cadence: number | null;
  /** L'appareil a déjà ramé pendant un geste : les suivants commencent en définition basse. */
  gesteLourd: boolean;
  minuterie: number | null;
  tic: number | null;
  demander: (() => void) | null;
}

export function useQualite3d(prete: boolean): Qualite3d {
  const [memoire] = useState<Memoire | null>(memoireAppareil);
  const [reglage, setReglage] = useState<ReglageQualite>(() => lireReglage(memoire));
  const [auto, setAuto] = useState<Qualite | null>(() => lireQualiteAuto(memoire));
  const [message, setMessage] = useState<string | null>(null);
  const [pilote] = useState(() => typeof navigator !== 'undefined' && navigator.webdriver && lire(memoire, CLE_MESURE_FORCEE) !== '1');
  const aMesurer = reglage === 'auto' && auto === null && !pilote;
  const qualite = qualiteDepart(reglage, auto, aMesurer);

  const allege = useRef(false);
  const suivi = useRef<Suivi>({ mesure: null, images: [], cadence: null, gesteLourd: false, minuterie: null, tic: null, demander: null });
  const etat = useRef({ aMesurer, qualite, reglage, prete });
  useLayoutEffect(() => {
    etat.current = { aMesurer, qualite, reglage, prete };
  }, [aMesurer, qualite, reglage, prete]);

  const { noterImage, veiller, arreter } = useMemo(() => {
    const juger = (q: Qualite, repli: boolean): void => {
      const s = suivi.current;
      s.images = [];
      s.mesure = null;
      ecrireQualiteAuto(memoire, q);
      etat.current = { ...etat.current, aMesurer: false, qualite: q };
      setAuto(q);
      if (repli) setMessage(MESSAGE_REPLI);
    };
    /** Regarde passer quelques images de l'écran sans rien dessiner, puis donne leur cadence. */
    const sonder = (suite: () => void): void => {
      const s = suivi.current;
      const tics: number[] = [];
      const tic = (t: number): void => {
        tics.push(t);
        if (tics.length < TICS_SONDE) {
          s.tic = requestAnimationFrame(tic);
          return;
        }
        s.tic = null;
        s.cadence = cadenceEcran(tics);
        suite();
      };
      s.tic = requestAnimationFrame(tic);
    };
    const auRepos = (): void => {
      const s = suivi.current;
      const e = etat.current;
      s.minuterie = null;
      if (allege.current) {
        allege.current = false;
        s.demander?.();
        return;
      }
      if (!e.prete) return;
      if (e.aMesurer) {
        sonder(() => {
          s.mesure = creerMesure();
          s.demander?.();
        });
      } else if (e.qualite === 'belle' && e.reglage === 'auto' && repliNecessaire(s.images)) {
        const images = s.images;
        s.images = [];
        sonder(() => {
          if (repliNecessaire(images, s.cadence)) juger('champ', true);
        });
      }
    };
    const arreterSonde = (): void => {
      const s = suivi.current;
      if (s.tic !== null) cancelAnimationFrame(s.tic);
      s.tic = null;
    };
    const veillerAuRepos = (): void => {
      const s = suivi.current;
      if (s.minuterie !== null) window.clearTimeout(s.minuterie);
      s.minuterie = window.setTimeout(auRepos, REPOS_MS);
    };
    return {
      veiller: veillerAuRepos,
      arreter: () => {
        arreterSonde();
        const s = suivi.current;
        if (s.minuterie !== null) window.clearTimeout(s.minuterie);
        s.minuterie = null;
        s.mesure = null;
      },
      noterImage: (demander: () => void, compte = true): void => {
        const s = suivi.current;
        if (!compte && s.mesure === null) return;
        const e = etat.current;
        const maintenant = performance.now();
        s.demander = demander;
        if (e.aMesurer && s.mesure !== null) {
          const verdict = s.mesure.noter(maintenant, e.prete, s.cadence);
          if (verdict === null) demander();
          else juger(verdict, false);
          return;
        }
        // Une image pendant la sonde fausserait la cadence : elle recommencera au prochain repos.
        arreterSonde();
        if (pilote) return;
        const h = s.images;
        const precedente = h[h.length - 1];
        h.push(maintenant);
        if (h.length > IMAGES_GARDEES) h.splice(0, h.length - IMAGES_GARDEES);
        if (e.prete && precedente !== undefined && maintenant - precedente < PAUSE_GESTE_MS) {
          s.gesteLourd ||= gesteTropLent(h, s.cadence);
          if (s.gesteLourd) allege.current = true;
        }
        veillerAuRepos();
      },
    };
  }, [memoire, pilote]);

  // Scène prête (ou « Auto » choisi de nouveau) : la mesure part au prochain repos.
  useEffect(() => {
    if (prete && aMesurer) veiller();
  }, [prete, aMesurer, veiller]);
  useEffect(() => arreter, [arreter]);

  const choisir = useCallback(
    (r: ReglageQualite) => {
      ecrireReglage(memoire, r);
      const s = suivi.current;
      s.images = [];
      s.gesteLourd = false;
      arreter();
      setMessage(null);
      setReglage(r);
    },
    [memoire, arreter],
  );
  const replier = useCallback(() => {
    if (etat.current.reglage !== 'auto') return;
    ecrireQualiteAuto(memoire, 'champ');
    setAuto('champ');
    setMessage(MESSAGE_REPLI);
  }, [memoire]);

  useEffect(() => {
    if (message === null) return undefined;
    const id = window.setTimeout(() => {
      setMessage(null);
    }, MESSAGE_REPLI_MS);
    return () => {
      window.clearTimeout(id);
    };
  }, [message]);

  const mesure: EtatMesure = reglage !== 'auto' ? 'sans' : auto !== null ? 'faite' : 'attente';
  return { reglage, qualite, parametres: parametresDe(qualite), mesure, message, choisir, noterImage, allege, replier };
}
