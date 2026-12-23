/**
 * T122c — se promener dans la ferme : le branchement de ./allee.ts et ./gestes-a-pied.ts sur la
 * caméra de la vue. « Voir de près » pose dans l'allée ; « Remonter », toujours visible, le bouton
 * retour du navigateur et Échap ramènent à la vue d'ensemble, comme tout vol demandé ailleurs.
 * Rien ne bouge sans geste. Chargé avec le choix d'une planche, hors du morceau 3D.
 * Contrat : ./test/contrat-allee.ts.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type RefObject } from 'react';
import { avancer, poseDe, regardPlanche, regardZone, trajet, viseeDe, type Monde, type PoseVue, type Regard, type Trajet } from './allee.ts';
import type { CibleVol } from './cadrage.ts';
import { creerGeste, type Mouvement } from './gestes-a-pied.ts';
import './a-pied.css';

/** Ce que la caméra de la vue demande au marcheur, tant qu'il est au sol. */
export interface Marcheur {
  readonly pose: () => PoseVue;
  readonly trajet: (depart: PoseVue, arrivee: PoseVue, dureeMs: number) => Trajet;
  /** Un vol vers une cible a été demandé : on n'est plus au sol. */
  readonly fin: () => void;
}

/** La caméra de la vue : voler vers une cible, vers une pose ; `null` : redessiner la pose du moment. */
export type PiloteVue = (cible: CibleVol | ((depart: PoseVue) => PoseVue) | null) => void;

export interface ProprietesAPied {
  /** Lu seulement au sol : la vue peut le calculer à la demande (accesseur). */
  readonly monde: Monde;
  readonly toileRef: RefObject<HTMLCanvasElement | null>;
  readonly piloteRef: RefObject<PiloteVue | null>;
  readonly marcheRef: RefObject<Marcheur | null>;
  readonly surTap: (e: { readonly clientX: number; readonly clientY: number }) => void;
}

export interface APied {
  readonly actif: boolean;
  /** Descend devant une planche ou dans une zone ; faux : aucun endroit où se poser. */
  readonly entrer: (cible: { readonly sorte: 'planche' | 'zone'; readonly id: string }) => boolean;
  readonly commandes: ReactElement | null;
}

const PENCHE_MIN = -1.2;
const PENCHE_MAX = 0.9;
/** Clavier et molette, pour l'ordinateur. */
const PAS_CLAVIER_M = 0.5;
const PAS_CLAVIER_RAD = 0.12;
const METRES_PAR_CRAN = 0.005;
/** Touche tenue : elle se répète, le pas raccourcit. */
const PAS_REPETE_M = 0.15;
/** Un cran de molette, au plus. */
const CRAN_MAX_M = 0.35;
/** Le fondu, comme dans ./a-pied.css, et le message, à l'écran (ms). */
const FONDU_MS = 300;
const MESSAGE_MS = 5000;

const estNotre = (etat: unknown): boolean => typeof etat === 'object' && etat !== null && 'planifAPied' in etat;

export function useAPied(proprietes: ProprietesAPied): APied {
  const { toileRef, piloteRef, marcheRef } = proprietes;
  const [actif, setActif] = useState(false);
  const [aide, setAide] = useState(false);
  /** Numéro du fondu en cours (0 : aucun). */
  const [fondu, setFondu] = useState(0);
  const [message, setMessage] = useState(false);
  const regard = useRef<Regard>({ x: 0, z: 0, cap: 0, inclinaison: 0 });
  const recents = useRef(proprietes);
  useLayoutEffect(() => {
    recents.current = proprietes;
  });

  const entrer = useCallback<APied['entrer']>(
    ({ sorte, id }) => {
      let pose = false as boolean;
      piloteRef.current?.((depart) => {
        const { monde: m } = recents.current;
        const { cap } = viseeDe(depart);
        const r = sorte === 'planche' ? regardPlanche(m, id, cap) : regardZone(m, id, cap);
        if (r === null) {
          // Déjà au sol, on y reste : le même marcheur, sous un nouvel objet, dit à la vue que c'est bien nous qui la guidons.
          if (marcheRef.current !== null) marcheRef.current = { ...marcheRef.current };
          return depart;
        }
        pose = true;
        regard.current = r;
        if (marcheRef.current === null) window.history.pushState({ planifAPied: true }, '');
        marcheRef.current = {
          pose: () => poseDe(recents.current.monde, regard.current),
          trajet: (a, b, ms) => {
            const t = trajet(recents.current.monde, a, b, ms);
            if (t.fondu === true) setFondu((n) => n + 1);
            return t;
          },
          fin: () => {
            setActif(false);
            if (estNotre(window.history.state)) window.history.back();
          },
        };
        return poseDe(m, r);
      });
      setMessage(!pose);
      if (!pose) return false;
      setActif(true);
      setAide(true);
      // Le clavier marche tout de suite ; la fiche qui a mené ici se ferme.
      toileRef.current?.focus({ preventScroll: true });
      return true;
    },
    [marcheRef, piloteRef, toileRef],
  );
  const remonter = useCallback(() => {
    if (marcheRef.current !== null) piloteRef.current?.({ sorte: 'ferme' });
  }, [marcheRef, piloteRef]);

  useEffect(() => {
    const hote = toileRef.current?.parentElement;
    if (!actif || hote === null || hote === undefined) return undefined;
    const geste = creerGeste();
    let image = 0;
    let avant = 0;
    const enVol = (): boolean => toileRef.current?.dataset.vol === 'oui';
    const bouger = ({ avance, tourne, penche }: Mouvement): void => {
      if (marcheRef.current === null || enVol() || (avance === 0 && tourne === 0 && penche === 0)) return;
      const r = regard.current;
      const cap = r.cap + tourne;
      regard.current = { ...avancer(recents.current.monde, r, Math.sin(cap) * avance, Math.cos(cap) * avance), cap, inclinaison: Math.min(PENCHE_MAX, Math.max(PENCHE_MIN, r.inclinaison + penche)) };
      setAide(false);
      piloteRef.current?.(null);
    };
    // On avance à chaque image, tant que le doigt en demande, et seulement alors.
    const marcher = (t: number): void => {
      image = 0;
      const avance = geste.image(Math.max(1, t - avant) / 1000);
      if (avance === 0) return;
      bouger({ avance, tourne: 0, penche: 0 });
      avant = t;
      image = requestAnimationFrame(marcher);
    };
    const bas = (e: PointerEvent): void => {
      const surToile = e.target === toileRef.current;
      // Un second doigt compte où qu'il se pose sur la scène ; le premier, sur la ferme seulement.
      if (enVol() || e.button !== 0 || (e.isPrimary && !surToile)) return;
      // Un nouveau premier doigt : le précédent s'est levé sans que le téléphone le dise.
      if (e.isPrimary) geste.annule();
      // T119 : au doigt, 10 px ; à la souris, ou relayé depuis un nom (déjà un glissé), 4.
      geste.pose(e.pointerId, e.clientX, e.clientY, e.pointerType === 'touch' && e.isTrusted ? 10 : 4);
      if (surToile) toileRef.current?.setPointerCapture(e.pointerId);
    };
    const bouge = (e: PointerEvent): void => {
      const m = geste.bouge(e.pointerId, e.clientX, e.clientY);
      if (m === null) return;
      bouger({ ...m, avance: 0 });
      if (m.avance !== 0 && image === 0) {
        avant = performance.now() - 16;
        image = requestAnimationFrame(marcher);
      }
    };
    const haut = (e: PointerEvent): void => {
      if (geste.leve(e.pointerId)) recents.current.surTap(e);
    };
    const annule = (): void => {
      geste.annule();
    };
    const molette = (e: WheelEvent): void => {
      e.preventDefault();
      bouger({ avance: Math.min(CRAN_MAX_M, Math.max(-CRAN_MAX_M, -e.deltaY * METRES_PAR_CRAN)), tourne: 0, penche: 0 });
    };
    const touches: Readonly<Record<string, Mouvement>> = {
      ArrowUp: { avance: PAS_CLAVIER_M, tourne: 0, penche: 0 },
      ArrowDown: { avance: -PAS_CLAVIER_M, tourne: 0, penche: 0 },
      ArrowLeft: { avance: 0, tourne: PAS_CLAVIER_RAD, penche: 0 },
      ArrowRight: { avance: 0, tourne: -PAS_CLAVIER_RAD, penche: 0 },
    };
    const touche = (e: KeyboardEvent): void => {
      if (e.target !== toileRef.current) return;
      const m = Object.hasOwn(touches, e.key) ? touches[e.key] : undefined;
      if (e.key === 'Escape') remonter();
      else if (m === undefined) return;
      else bouger(e.repeat ? { ...m, avance: Math.sign(m.avance) * PAS_REPETE_M } : m);
      e.preventDefault();
    };
    const retour = (e: PopStateEvent): void => {
      if (!estNotre(e.state)) remonter();
    };
    hote.addEventListener('pointerdown', bas);
    hote.addEventListener('pointermove', bouge);
    hote.addEventListener('pointerup', haut);
    hote.addEventListener('pointercancel', annule);
    hote.addEventListener('wheel', molette, { passive: false });
    hote.addEventListener('keydown', touche);
    window.addEventListener('popstate', retour);
    // Appli mise de côté doigt posé : on ne marche plus.
    window.addEventListener('blur', annule);
    document.addEventListener('visibilitychange', annule);
    return () => {
      cancelAnimationFrame(image);
      hote.removeEventListener('pointerdown', bas);
      hote.removeEventListener('pointermove', bouge);
      hote.removeEventListener('pointerup', haut);
      hote.removeEventListener('pointercancel', annule);
      hote.removeEventListener('wheel', molette);
      hote.removeEventListener('keydown', touche);
      window.removeEventListener('popstate', retour);
      window.removeEventListener('blur', annule);
      document.removeEventListener('visibilitychange', annule);
    };
  }, [actif, marcheRef, piloteRef, toileRef, remonter]);

  useEffect(() => {
    if (fondu === 0) return undefined;
    const id = window.setTimeout(() => {
      setFondu(0);
    }, FONDU_MS);
    return () => {
      window.clearTimeout(id);
    };
  }, [fondu]);
  useEffect(() => {
    if (!message) return undefined;
    const id = window.setTimeout(() => {
      setMessage(false);
    }, MESSAGE_MS);
    return () => {
      window.clearTimeout(id);
    };
  }, [message]);

  // La toile est refaite quand la qualité change : l'état y est réécrit à chaque rendu.
  useEffect(() => {
    const toile = toileRef.current;
    if (toile === null) return;
    if (actif) toile.dataset.aPied = 'oui';
    else delete toile.dataset.aPied;
  });
  // La vue se ferme pendant la promenade (« Plan ») : l'entrée d'historique s'en va avec elle.
  useEffect(
    () => () => {
      if (marcheRef.current === null) return;
      marcheRef.current = null;
      if (estNotre(window.history.state)) window.history.back();
    },
    [marcheRef],
  );

  const auSol = actif ? (
    <div className="plan3d-a-pied">
      <button type="button" data-testid="remonter-3d" onClick={remonter}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20V5M5 12l7-7 7 7" />
        </svg>
        Remonter
      </button>
      {aide && (
        <p role="status" data-testid="aide-a-pied-3d">
          Glissez de côté pour regarder, vers le haut pour avancer
        </p>
      )}
    </div>
  ) : null;
  const commandes = (
    <>
      {fondu !== 0 && <div key={fondu} data-testid="fondu-3d" aria-hidden="true" className="plan3d-fondu" />}
      {auSol}
      {message && (
        <p role="status" data-testid="message-a-pied-3d" className="plan3d-message-a-pied">
          Pas de place où se poser ici
        </p>
      )}
    </>
  );
  return { actif, entrer, commandes };
}
