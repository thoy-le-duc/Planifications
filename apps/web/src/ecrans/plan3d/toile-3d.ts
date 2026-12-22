/**
 * T122b — la toile de la vue 3D et son contexte WebGL : création, qualité, définition, ombres, perte et retour.
 *
 * Changer de qualité ne refait la toile que si elle n'a pas l'antialiasing que « Belle » demande (il se choisit à la création du
 * contexte) ; tout le reste (ombres, définition) change sur place. Quand il faut la refaire, la dernière image reste dessous jusqu'à la
 * première de la nouvelle.
 *
 * Contexte perdu (Safari le reprend à une page en arrière-plan ou trop gourmande) : on attend que le navigateur le rende, three remet
 * alors tout en place ; sinon une toile neuve le remplace. À la deuxième perte rapprochée, « Champ » (moins de mémoire) ; à la troisième,
 * retour au plan avec un message.
 */
import { createRoot, useFrame, type ReconcilerRoot, type RootState } from '@react-three/fiber';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { NeutralToneMapping, type InstancedMesh, type Mesh } from 'three';
import { parametresDe, ratioToile, type Qualite } from './qualite-3d.ts';
import type { Qualite3d } from './qualite-hook.ts';

/** Temps (ms) laissé au navigateur pour rendre le contexte avant de refaire la toile. */
const ATTENTE_CONTEXTE_MS = 1200;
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
  /** À appeler avant de passer à cette qualité. */
  readonly preparer: (q: Qualite) => void;
}

/** L'état commun à la toile et au rendu : ce que l'image suivante doit refaire. */
const ombresARefaire = new WeakMap<object, number>();

export function useToile3d(toileRef: RefObject<HTMLCanvasElement | null>, champ: number, qualite: Qualite3d, surEchec: () => void): Toile3d {
  const parametres = qualite.parametres;
  const [antialias, setAntialias] = useState(parametres.antialias);
  if (parametres.antialias && !antialias) setAntialias(true);
  const [generation, setGeneration] = useState(0);
  const racine = useRef<ReconcilerRoot<HTMLCanvasElement> | null>(null);
  const [configuree, setConfiguree] = useState(false);
  const dernier = useRef<RootState | null>(null);
  const figee = useRef<HTMLCanvasElement | null>(null);
  const pertes = useRef<number[]>([]);
  const configurerRef = useRef<(() => void) | null>(null);
  const courant = useRef({ qualite, surEchec });
  useLayoutEffect(() => {
    courant.current = { qualite, surEchec };
  }, [qualite, surEchec]);

  useLayoutEffect(() => {
    const toile = toileRef.current;
    const cadre = toile?.parentElement;
    if (toile === null || cadre === null || cadre === undefined) return undefined;
    const r = createRoot(toile);
    racine.current = r;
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
    const perdu = (): void => {
      const t = performance.now();
      pertes.current = [...pertes.current.filter((x) => t - x < FENETRE_PERTES_MS), t];
      if (pertes.current.length > 2) {
        courant.current.surEchec();
        return;
      }
      if (pertes.current.length === 2) courant.current.qualite.replier();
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
        },
        gl: { antialias, alpha: true, powerPreference: 'high-performance' },
        camera: { fov: champ },
        size: { width: largeur, height: hauteur, top: 0, left: 0 },
      }).then(
        () => {
          if (actif) setConfiguree(true);
        },
        (erreur: unknown) => {
          console.error('Vue 3D : WebGL indisponible', erreur);
          if (actif) courant.current.surEchec();
        },
      );
    };
    configurerRef.current = configurer;
    const observateur = new ResizeObserver(configurer);
    observateur.observe(cadre);
    return () => {
      actif = false;
      configurerRef.current = null;
      observateur.disconnect();
      if (attente !== null) window.clearTimeout(attente);
      document.removeEventListener('visibilitychange', attendre);
      // Le démontage libère le contexte WebGL : ce n'est pas une perte à signaler.
      toile.removeEventListener('webglcontextlost', perdu);
      toile.removeEventListener('webglcontextrestored', rendu);
      r.unmount();
      racine.current = null;
      dernier.current = null;
      setConfiguree(false);
    };
  }, [toileRef, champ, antialias, generation]);

  // Même toile, autre qualité : ombres et définition changent sur place.
  const premiere = useRef(true);
  useLayoutEffect(() => {
    if (premiere.current) premiere.current = false;
    else configurerRef.current?.();
  }, [parametres]);

  const oterFigee = useCallback(() => {
    figee.current?.remove();
    figee.current = null;
  }, []);
  useEffect(() => oterFigee, [oterFigee]);

  const imageDessinee = useCallback(
    (etat: RootState) => {
      dernier.current = etat;
      if (figee.current !== null) oterFigee();
    },
    [oterFigee],
  );
  const preparer = useCallback(
    (q: Qualite) => {
      const d = dernier.current;
      if (antialias || !parametresDe(q).antialias || d === null) return;
      // Le contenu d'une toile WebGL ne se copie que juste après son dessin.
      const source = d.gl.domElement;
      const copie = document.createElement('canvas');
      copie.width = source.width;
      copie.height = source.height;
      copie.className = 'plan3d-toile';
      copie.dataset.testid = 'image-figee-3d';
      copie.setAttribute('aria-hidden', 'true');
      copie.style.pointerEvents = 'none';
      d.gl.render(d.scene, d.camera);
      copie.getContext('2d')?.drawImage(source, 0, 0);
      oterFigee();
      source.before(copie);
      figee.current = copie;
    },
    [antialias, oterFigee],
  );

  return { racine, configuree, cle: `${antialias ? 'lisse' : 'brute'}${String(generation)}`, imageDessinee, preparer };
}

/** Un nombre qui change dès qu'un objet qui porte ombre bouge, change de forme ou de nombre, ou que la lumière tourne. */
function signatureOmbres(etat: RootState): number {
  let s = 1;
  etat.scene.traverse((o) => {
    if (!o.castShadow) return;
    const m = o as Partial<InstancedMesh> & Partial<Mesh>;
    s = (s * 31 + o.id + (m.geometry?.id ?? 0) * 7 + (m.instanceMatrix?.version ?? 0) * 13 + (m.count ?? 0) * 17 + o.position.x * 0.7 + o.position.y * 0.3 + o.position.z) % 1e9;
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
