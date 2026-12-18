/**
 * T101 — la qualité de la vue 3D côté React : le réglage mémorisé sur l'appareil, la mesure des 60 premières images au premier
 * lancement et le repli sous 30 images par seconde. La décision est pure (./qualite-3d.ts) ; ici, seulement l'horloge, le
 * stockage et l'état.
 *
 * La mesure force des images (une demande de dessin par image) tant qu'elle dure, environ une seconde, et ignore les premières
 * images (compilation des programmes de la carte graphique, sans rapport avec la vitesse de l'appareil). Un navigateur piloté
 * ne mesure pas, pour ne pas ajouter d'images aux mesures des essais, sauf demande (CLE_MESURE_FORCEE) : il reste en « Champ ».
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  CLE_MESURE_FORCEE,
  ecrireQualiteAuto,
  ecrireReglage,
  lireQualiteAuto,
  lireReglage,
  parametresDe,
  qualiteEffective,
  qualiteMesuree,
  repliNecessaire,
  type Memoire,
  type ParametresQualite,
  type Qualite,
  type ReglageQualite,
} from './qualite-3d.ts';

/** Images écartées au départ de la mesure : la première image compile les programmes de la carte graphique. */
const IMAGES_DE_CHAUFFE = 5;
/** Le repli se juge toutes les tant d'images : assez souvent pour réagir en une demi-seconde, assez peu pour ne rien coûter. */
const PAS_JUGEMENT = 30;
const IMAGES_GARDEES = 400;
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
  /** À appeler à chaque image dessinée ; `demander` redemande une image (la mesure en veut une de plus). */
  readonly noterImage: (demander: () => void) => void;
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

export function useQualite3d(): Qualite3d {
  const [memoire] = useState<Memoire | null>(memoireAppareil);
  const [reglage, setReglage] = useState<ReglageQualite>(() => lireReglage(memoire));
  const [auto, setAuto] = useState<Qualite | null>(() => lireQualiteAuto(memoire));
  const [message, setMessage] = useState<string | null>(null);
  const [pilote] = useState(() => typeof navigator !== 'undefined' && navigator.webdriver && lire(memoire, CLE_MESURE_FORCEE) !== '1');
  const aMesurer = reglage === 'auto' && auto === null && !pilote;
  const qualite = qualiteEffective(reglage, auto);

  const images = useRef<number[]>([]);
  const vues = useRef(0);
  const etat = useRef({ aMesurer, qualite, reglage });
  useLayoutEffect(() => {
    etat.current = { aMesurer, qualite, reglage };
  }, [aMesurer, qualite, reglage]);

  const choisir = useCallback((r: ReglageQualite) => {
    ecrireReglage(memoire, r);
    images.current = [];
    vues.current = 0;
    setMessage(null);
    setReglage(r);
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

  const noterImage = useCallback((demander: () => void) => {
    const e = etat.current;
    const maintenant = performance.now();
    vues.current += 1;
    if (e.aMesurer) {
      if (vues.current <= IMAGES_DE_CHAUFFE) {
        demander();
        return;
      }
      images.current.push(maintenant);
      const verdict = qualiteMesuree(images.current);
      if (verdict === null) {
        demander();
        return;
      }
      images.current = [];
      ecrireQualiteAuto(memoire, verdict);
      etat.current = { ...e, aMesurer: false };
      setAuto(verdict);
      return;
    }
    if (e.qualite === 'belle' && e.reglage === 'auto') {
      const h = images.current;
      h.push(maintenant);
      if (h.length > IMAGES_GARDEES) h.splice(0, h.length - IMAGES_GARDEES);
      if (vues.current % PAS_JUGEMENT === 0 && repliNecessaire(h)) {
        images.current = [];
        ecrireQualiteAuto(memoire, 'champ');
        etat.current = { ...e, qualite: 'champ' };
        setAuto('champ');
        setMessage(MESSAGE_REPLI);
      }
    }
  }, [memoire]);

  const mesure: EtatMesure = reglage !== 'auto' ? 'sans' : auto !== null ? 'faite' : 'attente';
  return { reglage, qualite, parametres: parametresDe(qualite), mesure, message, choisir, noterImage };
}

