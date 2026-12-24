/**
 * T135 — la ferme animée se pose pièce par pièce (toits en verre, routes, décor, état des serres, puis véhicules et éclairages) : un seul nouveau
 * maillage par image, et seulement quand la carte graphique a fini d'en compiler les programmes. Posées ensemble, leur première image retenait
 * l'écran un quart de seconde sur un téléphone, plus que le calcul des trajets.
 */
import { extend, useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Group, Mesh, type Object3D } from 'three';
import { Animation3d, type ProprietesAnimation3d } from './Animation3d.tsx';
import { auCalme } from './calme.ts';
import { Decor3d } from './Decor3d.tsx';
import { formesPretes, preparerFormes } from './formes-animation.ts';
import type { AuRepos } from './preparation-ferme.ts';
import type { Scene } from './scene.ts';
import { aUneToiture } from './toiture.ts';
import { Toiture3d } from './Toiture3d.tsx';
import { Vivante } from './Vivante.tsx';
import { Voirie3d } from './Voirie3d.tsx';

extend({ Group });

/** Les fermes déjà entièrement posées : une toile refaite (qualité, contexte perdu) les rend d'un coup, sans que les routes clignotent. */
const posees = new WeakSet<Scene>();

/**
 * Une pièce : montée cachée, ses programmes préparés, puis montrée maillage par maillage, un par image et un temps libre entre deux.
 * `directe` : montrée tout de suite.
 */
function Piece({ directe, auRepos, surPosee, children }: { readonly directe: boolean; readonly auRepos: AuRepos; /** Vrai : montrée ; faux : retirée. */ readonly surPosee: (montree: boolean) => void; readonly children: ReactNode }): ReactElement {
  const lire = useThree((s) => s.get);
  const groupe = useRef<Group>(null);
  /** Un maillage vient d'être montré : la suite attend son image. */
  const suite = useRef<(() => void) | null>(null);
  useEffect(() => {
    const g = groupe.current;
    if (directe || g === null) return undefined;
    let actif = true;
    let renoncer = (): void => undefined;
    const caches: Object3D[] = [];
    g.traverse((o) => {
      if (o instanceof Mesh) caches.push(o);
    });
    const montrer = (): void => {
      if (!actif) return;
      const m = caches.shift();
      if (m === undefined) {
        surPosee(true);
        return;
      }
      m.visible = true;
      // Lu par ./toile-3d.ts : les ombres sont à refaire.
      m.userData.versionOmbre = 1;
      suite.current = () => {
        renoncer = auRepos(montrer);
      };
      lire().invalidate();
    };
    const preparer = (): void => {
      const { gl, scene, camera } = lire();
      const montrerTout = (): void => {
        if (!actif) return;
        for (const m of caches) m.visible = false;
        g.visible = true;
        renoncer = auRepos(montrer);
      };
      // Sans préparation (erreur, même immédiate), la pièce se montre quand même : ses programmes se feront à son image.
      Promise.resolve()
        .then(() => gl.compileAsync(g, camera, scene))
        .catch((erreur: unknown) => {
          console.error('Ferme animée : programmes non préparés', erreur);
        })
        .then(montrerTout, montrerTout);
    };
    renoncer = auRepos(preparer);
    return () => {
      actif = false;
      renoncer();
      // Retirée en cours de pose (un calque décoché) : la suivante n'attend pas.
      surPosee(false);
    };
    // Au montage seulement : `surPosee` et `auRepos` ne changent pas de sens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Après le dessin (./toile-3d.ts, priorité 1).
  useFrame(() => {
    const apres = suite.current;
    suite.current = null;
    apres?.();
  }, 2);
  return (
    <group ref={groupe} visible={directe}>
      {children}
    </group>
  );
}

/**
 * Les temps libres où une pièce peut avancer : la vue tranquille (ni doigt, ni vol, ni caméra qui bouge, ./calme.ts) ; pendant la lecture
 * de la saison, une étape par semaine, juste après son image : la suivante a le temps de se dessiner.
 */
function useTempsCalmes(auRepos: AuRepos, semaine: number, lecture: boolean): { readonly pose: AuRepos; readonly calcul: AuRepos } {
  const toile = useThree((s) => s.gl.domElement);
  const vue = useRef({ derniere: -Infinity, pose: '', semaine, montree: semaine, lecture, creneau: false });
  const doigts = useRef<ReadonlySet<number>>(new Set());
  useLayoutEffect(() => {
    vue.current.semaine = semaine;
    vue.current.lecture = lecture;
  }, [semaine, lecture]);
  useEffect(() => {
    const poses = new Set<number>();
    doigts.current = poses;
    const poser = (e: PointerEvent): void => {
      poses.add(e.pointerId);
    };
    const lever = (e: PointerEvent): void => {
      if (poses.delete(e.pointerId)) vue.current.derniere = performance.now();
    };
    document.addEventListener('pointerdown', poser, true);
    document.addEventListener('pointerup', lever, true);
    document.addEventListener('pointercancel', lever, true);
    return () => {
      document.removeEventListener('pointerdown', poser, true);
      document.removeEventListener('pointerup', lever, true);
      document.removeEventListener('pointercancel', lever, true);
    };
  }, []);
  useFrame(({ camera }) => {
    const v = vue.current;
    const pose = [...camera.position.toArray(), ...camera.quaternion.toArray()].join();
    if (v.pose !== '' && v.pose !== pose) v.derniere = performance.now();
    v.pose = pose;
    if (v.montree !== v.semaine) v.creneau = true;
    v.montree = v.semaine;
  }, 2);
  // `data-geste` : un glissé commencé avant l'arrivée de ce morceau.
  const touchee = useCallback(() => doigts.current.size > 0 || toile.parentElement?.dataset.geste === 'oui' || toile.dataset.vol === 'oui', [toile]);
  const pose = useCallback<AuRepos>(
    (travail) =>
      auCalme(
        () => ({ agitee: touchee() || (vue.current.lecture && !vue.current.creneau), derniere: vue.current.derniere }),
        auRepos,
      )(() => {
        vue.current.creneau = false;
        travail();
      }),
    [touchee, auRepos],
  );
  // Un calcul sans rien à l'écran ne prend pas le tour d'une pièce pendant la lecture.
  const calcul = useCallback<AuRepos>((travail) => auCalme(() => ({ agitee: touchee(), derniere: vue.current.derniere }), auRepos)(travail), [touchee, auRepos]);
  return { pose, calcul };
}

export interface ProprietesFermeAnimee extends ProprietesAnimation3d {
  readonly scene: Scene;
  /** La semaine montrée : pendant la lecture, une étape par semaine. */
  readonly semaine?: number;
  /** Les bâtiments tels que dessinés (états saisis des serres). */
  readonly abris: Pick<Scene, 'batiments'>;
  /** Calque « Arrosage et chauffage ». */
  readonly etats: boolean;
  readonly belle: boolean;
  /** Les trajets et les éclairages sont prêts. */
  readonly prete: boolean;
  readonly auRepos: AuRepos;
  /** T128 : filtre « Serres » et planche choisie, pour les toits en verre. */
  readonly couleurs?: ReadonlyMap<string, string> | null;
  readonly plancheChoisie?: boolean;
  /** T128 : les toits en verre sont à l'écran, ou n'y sont plus : la vue retire ou remet la bâche. */
  readonly surToiture?: (montree: boolean) => void;
  /** Les véhicules et les éclairages sont à l'écran, ou n'y sont plus : la vue ne les annonce qu'alors. */
  readonly surAnimation?: (montree: boolean) => void;
}

export function FermeAnimee({ scene, semaine = 0, abris, etats, belle, prete, auRepos: auxTempsLibres, couleurs = null, plancheChoisie = false, surToiture, surAnimation, ...animation }: ProprietesFermeAnimee): ReactElement {
  const { pose: auRepos, calcul } = useTempsCalmes(auxTempsLibres, semaine, animation.suspendu);
  const [directe] = useState(() => posees.has(scene));
  const [toiturePosee, setToiturePosee] = useState(directe);
  const [animationPosee, setAnimationPosee] = useState(directe);
  const [formees, setFormees] = useState(formesPretes);
  useEffect(() => (formees || !prete ? undefined : preparerFormes(calcul, () => {
    setFormees(true);
  })), [formees, prete, calcul]);
  const pieces: readonly (ReactElement | null)[] = [
    aUneToiture(abris.batiments) ? <Toiture3d key="toiture" batiments={abris.batiments} couleurs={couleurs} plancheChoisie={plancheChoisie} belle={belle} /> : null,
    (scene.chemins ?? []).length > 0 ? <Voirie3d key="voirie" scene={scene} belle={belle} /> : null,
    <Decor3d key="decor" scene={scene} belle={belle} />,
    etats ? <Vivante key="vivante" serres={abris.batiments} nuit={animation.nuit} /> : null,
    prete && formees ? <Animation3d key="animation" {...animation} montree={animationPosee} /> : null,
  ];
  /** Combien de places sont ouvertes, et si la dernière pièce montée est posée. */
  const [{ ouvertes, posee }, setAvancee] = useState({ ouvertes: directe ? pieces.length : 0, posee: true });
  const suivante = pieces.findIndex((p, i) => i >= ouvertes && p !== null);
  useEffect(() => {
    if (posee && ouvertes === pieces.length) posees.add(scene);
    if (!posee || suivante < 0) return undefined;
    return auRepos(() => {
      setAvancee({ ouvertes: suivante + 1, posee: false });
    });
  }, [posee, ouvertes, suivante, pieces.length, scene, auRepos]);
  const surPosee = useCallback(() => {
    setAvancee((a) => ({ ...a, posee: true }));
  }, []);
  const surToiturePosee = useCallback((montree: boolean) => {
    setToiturePosee(montree);
    surPosee();
  }, [surPosee]);
  useLayoutEffect(() => {
    surToiture?.(toiturePosee);
    return () => surToiture?.(false);
  }, [toiturePosee, surToiture]);
  const surAnimationPosee = useCallback((montree: boolean) => {
    setAnimationPosee(montree);
    surPosee();
  }, [surPosee]);
  const animationMontree = prete && animationPosee;
  useLayoutEffect(() => {
    surAnimation?.(animationMontree);
    return () => surAnimation?.(false);
  }, [animationMontree, surAnimation]);
  return (
    <>
      {pieces.slice(0, ouvertes).map((p) => p !== null && (
        <Piece key={p.key} directe={directe} auRepos={auRepos} surPosee={p.key === 'toiture' ? surToiturePosee : p.key === 'animation' ? surAnimationPosee : surPosee}>
          {p}
        </Piece>
      ))}
    </>
  );
}
