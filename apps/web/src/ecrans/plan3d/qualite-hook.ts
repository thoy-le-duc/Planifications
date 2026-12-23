/**
 * T101 — la qualité de la vue 3D côté React : le réglage et le verdict mémorisés sur l'appareil, et l'état. T122b : le juge
 * (./juge-qualite.ts : mesure, sonde, repli, définition pendant un geste) se charge une fois la scène prête.
 *
 * Un navigateur piloté n'a pas de juge, pour ne pas ajouter d'images aux mesures des essais, sauf demande (CLE_MESURE_FORCEE) : il reste
 * en « Champ ».
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { Juge } from './juge-qualite.ts';
import {
  CLE_MESURE_FORCEE,
  departAuto,
  ecrireReglage,
  lireReglage,
  oublierVerdict,
  parametresDe,
  qualiteDepart,
  type DepartAuto,
  type Memoire,
  type ParametresQualite,
  type Qualite,
  type ReglageQualite,
} from './qualite-3d.ts';

const MESSAGE_REPLI_MS = 8000;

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
   * À appeler à chaque image dessinée ; `demander` redemande une image (la mesure en veut une de plus). `voulue` : faux pour une image
   * que seule une animation (balancement, véhicules) a demandée.
   */
  readonly noterImage: (demander: () => void, voulue?: boolean) => void;
  /** T122b : vrai pendant un geste que l'appareil ne tient pas en pleine définition ; lu avant chaque image. */
  readonly allege: RefObject<boolean>;
  /** T122b : passe en « Champ », avec le message (fluidité perdue, mémoire de la carte graphique épuisée) ; rien si le choix est manuel. */
  readonly replier: () => void;
}

function memoireAppareil(): Memoire | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Le module du juge, gardé d'une ouverture à l'autre. */
let module: typeof import('./juge-qualite.ts') | null = null;
export async function chargerJuge(): Promise<typeof import('./juge-qualite.ts')> {
  module ??= await import('./juge-qualite.ts');
  return module;
}

const NEUF: DepartAuto = { verdict: null, essai: false, discrete: false };

export function useQualite3d(prete: boolean): Qualite3d {
  const [memoire] = useState<Memoire | null>(memoireAppareil);
  const [reglage, setReglage] = useState<ReglageQualite>(() => lireReglage(memoire));
  const [auto, setAuto] = useState<DepartAuto>(() => departAuto(memoire));
  const [message, setMessage] = useState<string | null>(null);
  const [pilote] = useState(() => {
    try {
      return navigator.webdriver && memoire?.getItem(CLE_MESURE_FORCEE) !== '1';
    } catch {
      return true;
    }
  });
  const aMesurer = reglage === 'auto' && auto.verdict === null && !pilote;
  // Piloté, un appareil déclassé reste en « Champ » : personne ne le rejuge.
  const qualite = qualiteDepart(reglage, auto.verdict, aMesurer);

  const allege = useRef(false);
  const juge = useRef<Juge | null>(null);
  const demanderRef = useRef<(() => void) | null>(null);
  const etat = useRef({ aMesurer, qualite, reglage, auto });
  useLayoutEffect(() => {
    etat.current = { aMesurer, qualite, reglage, auto };
  }, [aMesurer, qualite, reglage, auto]);

  const replier = useCallback(() => {
    if (etat.current.reglage !== 'auto') return;
    // Le juge n'est là qu'une fois la scène prête : avant, le repli ne vaut que pour cette ouverture.
    module?.noterVerdict(memoire, 'champ');
    setAuto({ ...NEUF, verdict: 'champ' });
    setMessage(MESSAGE_REPLI);
  }, [memoire]);

  useEffect(() => {
    if (!prete || pilote) return undefined;
    let actif = true;
    const commencer = (m: typeof import('./juge-qualite.ts')): void => {
      if (!actif) return;
      juge.current = m.creerJuge({
        allege,
        demander: () => {
          demanderRef.current?.();
        },
        aMesurer: () => etat.current.aMesurer || (etat.current.reglage === 'auto' && etat.current.auto.discrete),
        peutReplier: () => etat.current.qualite === 'belle' && etat.current.reglage === 'auto',
        replier,
        verdict: (q) => {
          const { essai, discrete } = etat.current.auto;
          // En « Champ », sans rien montrer : seule une bonne mesure compte, elle rapproche du prochain essai de « Belle ».
          if (discrete) {
            if (q === 'belle') m.noterReussite(memoire);
          } else m.noterVerdict(memoire, q);
          // Un essai manqué se retient pour l'ouverture suivante : la vue ne change pas pendant qu'on travaille.
          const suite: DepartAuto = { ...NEUF, verdict: discrete ? 'champ' : essai ? 'belle' : q };
          etat.current = { ...etat.current, auto: suite, aMesurer: false };
          setAuto(suite);
        },
      });
      juge.current.veiller();
    };
    if (module !== null) commencer(module);
    else {
      chargerJuge()
        .then(commencer)
        .catch(() => {
          // Morceau introuvable (hors ligne avant tout précache) : la qualité reste celle de l'ouverture.
        });
    }
    return () => {
      actif = false;
      juge.current?.arreter();
      juge.current = null;
    };
  }, [prete, pilote, reglage, replier, memoire]);

  const choisir = useCallback(
    (r: ReglageQualite) => {
      ecrireReglage(memoire, r);
      if (r === 'auto') {
        oublierVerdict(memoire);
        setAuto(NEUF);
      }
      allege.current = false;
      setMessage(null);
      setReglage(r);
    },
    [memoire],
  );
  const noterImage = useCallback((demander: () => void, voulue = true) => {
    demanderRef.current = demander;
    juge.current?.noterImage(voulue);
  }, []);

  useEffect(() => {
    if (message === null) return undefined;
    const id = window.setTimeout(() => {
      setMessage(null);
    }, MESSAGE_REPLI_MS);
    return () => {
      window.clearTimeout(id);
    };
  }, [message]);

  const mesure: EtatMesure = reglage !== 'auto' ? 'sans' : auto.verdict !== null ? 'faite' : 'attente';
  return { reglage, qualite, parametres: parametresDe(qualite), mesure, message, choisir, noterImage, allege, replier };
}
