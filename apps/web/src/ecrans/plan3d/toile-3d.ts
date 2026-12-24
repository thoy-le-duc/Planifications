/**
 * T122b — la toile de la vue 3D et son contexte WebGL : création, qualité, définition, ombres, perte et retour.
 *
 * L'antialiasing se choisit à la création du contexte : « Belle » l'a, « Champ » non (un appareil déclassé n'a pas à payer quatre
 * échantillons par pixel). Changer de qualité refait donc la toile ; la dernière image reste dessous jusqu'à la première de la nouvelle,
 * et la caméra ne bouge pas (la vue garde son orbite).
 *
 * Contexte perdu (Safari le reprend à une page en arrière-plan ou trop gourmande) : on attend que le navigateur le rende, three remet
 * alors tout en place ; sinon une toile neuve le remplace. À la deuxième perte rapprochée, « Champ » (moins de mémoire) ; à la troisième,
 * retour au plan avec un message.
 */
import { createRoot, useFrame, type ReconcilerRoot, type RootState } from '@react-three/fiber';
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { NeutralToneMapping, type InstancedMesh, type Mesh } from 'three';
import { ratioToile, type Qualite } from './qualite-3d.ts';
import type { Qualite3d } from './qualite-hook.ts';

/** Temps (ms) laissé au navigateur pour rendre le contexte avant de refaire la toile. */
const ATTENTE_CONTEXTE_MS = 1200;
/** Une perte signalée juste après le retour sur la page a eu lieu pendant qu'elle était cachée. */
const RETOUR_MS = 2000;
/** Des pertes plus rapprochées que cela (ms) disent que l'appareil n'y arrive pas. */
const FENETRE_PERTES_MS = 60_000;
/** Exposition, réglée à l'œil sur la démo et sur la ferme de Théophane. */
const EXPOSITION = 1.12;

export interface Toile3d {
  readonly racine: RefObject<ReconcilerRoot<HTMLCanvasElement> | null>;
  readonly configuree: boolean;
  /** Clé de l'élément `<canvas>` : en changer refait la toile. */
  readonly cle: string;
  /** À appeler après chaque image : l'image figée d'avant la nouvelle toile s'en va. */
  readonly imageDessinee: (etat: RootState) => void;
  /** Un doigt se pose sur la toile, ou s'en va. */
  readonly noterDoigt: (pose: boolean) => void;
}

/** L'état commun à la toile et au rendu : ce que l'image suivante doit refaire. */
const ombresARefaire = new WeakMap<object, number>();

export function useToile3d(toileRef: RefObject<HTMLCanvasElement | null>, champ: number, qualite: Qualite3d, surEchec: () => void): Toile3d {
  const voulu = qualite.parametres.antialias;
  const [antialias, setAntialias] = useState(voulu);
  /** Un doigt touche la scène ; ce qui doit attendre qu'il se lève. */
  const doigt = useRef<{ pose: boolean; suite: (() => void) | null }>({ pose: false, suite: null });
  // Jamais de toile refaite sous un doigt : son tap serait perdu, ou viserait autre chose que ce qu'il montre.
  useLayoutEffect(() => {
    const refaire = (): void => {
      setAntialias(voulu);
    };
    if (doigt.current.pose) doigt.current.suite = refaire;
    else refaire();
  }, [voulu]);
  const [generation, setGeneration] = useState(0);
  const racine = useRef<ReconcilerRoot<HTMLCanvasElement> | null>(null);
  const [configuree, setConfiguree] = useState(false);
  const dernier = useRef<RootState | null>(null);
  const figee = useRef<HTMLCanvasElement | null>(null);
  const pertes = useRef<number[]>([]);
  const courant = useRef({ qualite, surEchec });
  useLayoutEffect(() => {
    courant.current = { qualite, surEchec };
  }, [qualite, surEchec]);

  useLayoutEffect(() => {
    const toile = toileRef.current;
    const cadre = toile?.parentElement;
    if (toile === null || cadre === null || cadre === undefined) return undefined;
    const r = createRoot(toile);
    let actif = true;
    let attente: number | null = null;
    const refaire = (): void => {
      attente = null;
      // Page cachée : le navigateur rend souvent le contexte au retour ; on lui laisse sa chance à ce moment-là.
      if (document.hidden) document.addEventListener('visibilitychange', attendre, { once: true });
      else setGeneration((g) => g + 1);
    };
    const attendre = (): void => {
      attente = window.setTimeout(refaire, ATTENTE_CONTEXTE_MS);
    };
    // three demande déjà au navigateur de rendre le contexte (`preventDefault`).
    let retour = -Infinity;
    const visibilite = (): void => {
      if (!document.hidden) retour = performance.now();
    };
    document.addEventListener('visibilitychange', visibilite);
    const perdu = (): void => {
      const t = performance.now();
      // Page cachée, le navigateur reprend le contexte à tout le monde : cela ne dit rien de l'appareil.
      const cachee = document.hidden || t - retour < RETOUR_MS;
      pertes.current = [...pertes.current.filter((x) => t - x < FENETRE_PERTES_MS), ...(cachee ? [] : [t])];
      if (pertes.current.length > 2) {
        courant.current.surEchec();
        return;
      }
      if (!cachee && pertes.current.length === 2) courant.current.qualite.replier();
      attendre();
    };
    const rendu = (): void => {
      if (attente !== null) window.clearTimeout(attente);
      attente = null;
      document.removeEventListener('visibilitychange', attendre);
      const d = dernier.current;
      if (d === null) return;
      ombresARefaire.delete(d.gl);
      d.invalidate();
    };
    toile.addEventListener('webglcontextlost', perdu);
    toile.addEventListener('webglcontextrestored', rendu);
    const configurer = (): void => {
      const { qualite: q } = courant.current;
      const largeur = Math.max(1, cadre.clientWidth);
      const hauteur = Math.max(1, cadre.clientHeight);
      r.configure({
        frameloop: 'demand',
        dpr: ratioToile(q.qualite, { largeur, hauteur, ratioEcran: window.devicePixelRatio }, false),
        shadows: q.parametres.ombres ? 'percentage' : false,
        // Un ton neutre : il ne brûle pas les blancs et garde aux couleurs leur franchise (le ton filmique d'avant les assombrissait).
        onCreated: ({ gl }) => {
          gl.toneMapping = NeutralToneMapping;
          gl.toneMappingExposure = EXPOSITION;
          // Les ombres ne se recalculent que si quelque chose qui en porte a changé (./RenduToile) : elles ne tremblent pas, et ne coûtent rien.
          gl.shadowMap.autoUpdate = false;
          // T137 : three relit sinon les journaux de compilation à la première image de chaque programme, et cette image attend la carte
          // graphique (10 à 75 ms), malgré la préparation de T135. En développement seulement, où quelqu'un les lit.
          gl.debug = { ...gl.debug, checkShaderErrors: import.meta.env.DEV };
        },
        gl: { antialias, alpha: true, powerPreference: 'high-performance' },
        camera: { fov: champ },
        size: { width: largeur, height: hauteur, top: 0, left: 0 },
      }).then(
        () => {
          if (!actif) return;
          // T136 : la vue ne voit la racine qu'une fois réglée. Une scène rendue avant (toile refaite) laisserait fiber la configurer avec
          // ses réglages à lui : sans `onCreated`, l'image est délavée et les ombres refaites à chaque image.
          racine.current = r;
          setConfiguree(true);
        },
        (erreur: unknown) => {
          console.error('Vue 3D : WebGL indisponible', erreur);
          if (actif) courant.current.surEchec();
        },
      );
    };
    const observateur = new ResizeObserver(configurer);
    observateur.observe(cadre);
    return () => {
      actif = false;
      observateur.disconnect();
      if (attente !== null) window.clearTimeout(attente);
      document.removeEventListener('visibilitychange', attendre);
      document.removeEventListener('visibilitychange', visibilite);
      // Toile refaite (l'ancienne vient d'être retirée du cadre, toujours là) : sa dernière image reste à sa place. Le contenu d'une
      // toile WebGL ne se copie que juste après son dessin.
      const d = dernier.current;
      if (d !== null && !toile.isConnected && cadre.isConnected) {
        const copie = document.createElement('canvas');
        copie.width = toile.width;
        copie.height = toile.height;
        copie.className = 'plan3d-toile';
        copie.dataset.testid = 'image-figee-3d';
        d.gl.render(d.scene, d.camera);
        copie.getContext('2d')?.drawImage(toile, 0, 0);
        figee.current?.remove();
        // Juste au-dessus du ciel, sous tout le reste.
        cadre.firstElementChild?.after(copie);
        figee.current = copie;
      }
      // Le démontage libère le contexte WebGL : ce n'est pas une perte à signaler.
      toile.removeEventListener('webglcontextlost', perdu);
      toile.removeEventListener('webglcontextrestored', rendu);
      r.unmount();
      racine.current = null;
      dernier.current = null;
      setConfiguree(false);
    };
  }, [toileRef, champ, antialias, generation]);

  const noterDoigt = useCallback((pose: boolean) => {
    const { suite } = doigt.current;
    // Après le tap lui-même, que la vue traite au même événement.
    if (!pose && suite !== null) window.setTimeout(suite);
    doigt.current = { pose, suite: null };
  }, []);

  const imageDessinee = useCallback((etat: RootState) => {
    dernier.current = etat;
    figee.current?.remove();
    figee.current = null;
  }, []);

  return { racine, configuree, cle: `${antialias ? 'lisse' : 'brute'}${String(generation)}`, imageDessinee, noterDoigt };
}

/** Un nombre qui change dès qu'un objet qui porte ombre bouge, change de forme ou de nombre, ou que la lumière tourne. */
function signatureOmbres(etat: RootState): number {
  let s = 1;
  etat.scene.traverse((o) => {
    if (!o.castShadow) return;
    const m = o as Partial<InstancedMesh> & Partial<Mesh>;
    s = (s * 31 + o.id + (m.geometry?.id ?? 0) * 7 + (m.instanceMatrix?.version ?? 0) * 13 + (m.count ?? 0) * 17 + Number(o.userData.versionOmbre ?? 0) * 19 + o.position.x * 0.7 + o.position.y * 0.3 + o.position.z) % 1e9;
  });
  return s;
}

/** Dessine l'image (priorité 1 : fiber nous laisse le rendu) à la bonne définition, refait les ombres s'il le faut, puis prévient. */
export function RenduToile({ surImage, qualite, allege }: { readonly surImage: (etat: RootState) => void; readonly qualite: Qualite; readonly allege: RefObject<boolean> }) {
  useFrame((etat) => {
    const { gl, size } = etat;
    const ratio = ratioToile(qualite, { largeur: size.width, hauteur: size.height, ratioEcran: window.devicePixelRatio }, allege.current);
    if (Math.abs(gl.getPixelRatio() - ratio) > 0.01) gl.setPixelRatio(ratio);
    if (gl.shadowMap.enabled) {
      const s = signatureOmbres(etat);
      if (ombresARefaire.get(gl) !== s) {
        ombresARefaire.set(gl, s);
        gl.shadowMap.needsUpdate = true;
      }
    }
    gl.render(etat.scene, etat.camera);
    surImage(etat);
  }, 1);
  return null;
}
