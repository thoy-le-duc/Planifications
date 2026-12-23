/**
 * T118 — la ferme s'anime : les véhicules décoratifs (tracteurs, voitures), et les éclairages de nuit (lampadaires, fenêtres, phares et
 * feux), dessinés dans la scène fiber avec très peu d'appels de dessin (règles 3 et 4) :
 *   - un InstancedMesh par modèle de véhicule (tracteur, voiture) : au plus 2 appels ;
 *   - un InstancedMesh de cubes émissifs (mâts et feux des lampadaires, vitres, phares et feux arrière : matériau sans lumière, la
 *     couleur de chaque instance dit « éteint » le jour et « allumé » la nuit) et un InstancedMesh de halos (carrés qui regardent la
 *     caméra, dégradé doux, en une seule passe), la nuit seulement : au plus 2 appels. Aucune vraie source de lumière.
 * L'animation suit le temps écoulé (pas les images) et se fige 10 s après le dernier geste : ensuite, aucune image n'est plus demandée
 * (rendu à la demande). Contrats : ./circulation.ts, ./eclairages.ts, ./animation.ts.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactElement } from 'react';
import { BoxGeometry, CanvasTexture, Color, type InstancedMesh, Object3D, type WebGLProgramParametersWithUniforms } from 'three';
import { animationEncore, PAS_ANIMATION_MS, tempsEcoule } from './animation.ts';
import { imageDeBalancement, sonde } from './balancement.ts';
import { etatVehiculeDans, type Circulation, type EtatVehicule, type SorteVehicule, type Vehicule } from './circulation.ts';
import { HAUTEUR_LAMPADAIRE_M, feuxDuVehicule, type Eclairages } from './eclairages.ts';
import { ASPHALTE, MARQUAGE_ROUTE } from './palette-3d.ts';
import type { PointScene } from './scene.ts';
import { geometrieHalo, geometrieTracteur, geometrieVoiture } from './formes-vehicules.ts';

const PALETTES: Readonly<Record<SorteVehicule, readonly number[]>> = {
  tracteur: [0x5cc46f, 0xf25c54, 0xffbe3d, 0x4da3f0, 0xf58549, 0xb197fc],
  voiture: [0xf25c54, 0x4da3f0, 0xf6f7f8, 0xffd04a, 0x4fdcb1, 0xa9b8c6],
};

/** Couleurs des cubes émissifs : éteints le jour (gris, vitres sombres), allumés la nuit (au-dessus de 1 : le ton filmique les fait brûler). */
const MAT: readonly [number, number, number] = [0.22, 0.24, 0.27];
const TETE_JOUR: readonly [number, number, number] = [0.55, 0.57, 0.6];
const TETE_NUIT: readonly [number, number, number] = [2.0, 1.55, 0.8];
const VITRE_JOUR: readonly [number, number, number] = [0.2, 0.3, 0.4];
const VITRE_NUIT: readonly [number, number, number] = [1.6, 1.15, 0.55];
const PHARE: readonly [number, number, number] = [2.0, 1.9, 1.6];
const FEU: readonly [number, number, number] = [1.8, 0.1, 0.06];

/** Halos en mélange normal (pas additif : l'herbe ne les fait pas virer au vert) : jaune chaud franc, rouge pour les feux. */
const HALO_LAMPE: readonly [number, number, number] = [1, 0.74, 0.22];
const HALO_FENETRE: readonly [number, number, number] = [1, 0.7, 0.2];
const HALO_PHARE: readonly [number, number, number] = [1, 0.9, 0.55];
const HALO_FEU: readonly [number, number, number] = [1, 0.08, 0.04];
/** Les halos des fenêtres restent petits et collés à la façade : ils ne débordent pas autour des toits. */
const TAILLE_HALO = { lampe: 11, fenetre: 2.2, phare: 6, feu: 2.6 } as const;
const DECOLLE_FENETRE_M = 0.3;

const temp = new Object3D();
const couleur = new Color();

interface Cube {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly angle: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly jour: readonly [number, number, number];
  readonly nuit: readonly [number, number, number];
}

const rvb = (hex: number, facteur = 1): readonly [number, number, number] => {
  const c = new Color(hex);
  return [c.r * facteur, c.g * facteur, c.b * facteur];
};
const ASPHALTE_JOUR = rvb(ASPHALTE);
const ASPHALTE_NUIT = rvb(ASPHALTE, 0.55);
const TIRET_JOUR = rvb(MARQUAGE_ROUTE);
const TIRET_NUIT = rvb(MARQUAGE_ROUTE, 0.3);
/** Largeur (m) de la route droite : deux voies de voitures et deux de tracteurs, plus un bord. */
const LARGEUR_ROUTE_M = 11.6;

/** La route droite : asphalte et une ligne centrale, en cubes plats du maillage des éclairages (aucun appel de dessin de plus). */
function cubesRoute(route: readonly PointScene[]): Cube[] {
  const cubes: Cube[] = [];
  route.slice(1).forEach((b, i) => {
    const a = route[i] ?? b;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz);
    if (l < 0.05) return;
    const angle = Math.atan2(dx, dz);
    const milieu = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    cubes.push({ x: milieu.x, y: 0.02, z: milieu.z, angle, sx: LARGEUR_ROUTE_M, sy: 0.04, sz: l, jour: ASPHALTE_JOUR, nuit: ASPHALTE_NUIT });
    cubes.push({ x: milieu.x, y: 0.045, z: milieu.z, angle, sx: 0.25, sy: 0.03, sz: l, jour: TIRET_JOUR, nuit: TIRET_NUIT });
  });
  return cubes;
}

function cubesFixes(e: Eclairages, route: readonly PointScene[] | null): Cube[] {
  const h = HAUTEUR_LAMPADAIRE_M;
  const cubes: Cube[] = route === null ? [] : cubesRoute(route);
  for (const l of e.lampadaires) cubes.push({ x: l.x, y: h / 2, z: l.z, angle: 0, sx: 0.16, sy: h, sz: 0.16, jour: MAT, nuit: MAT });
  for (const l of e.lampadaires) cubes.push({ x: l.x, y: h + 0.06, z: l.z, angle: 0, sx: 0.7, sy: 0.18, sz: 0.7, jour: TETE_JOUR, nuit: TETE_NUIT });
  for (const f of e.fenetres) cubes.push({ x: f.x, y: f.y, z: f.z, angle: f.angle, sx: f.largeur, sy: f.hauteur, sz: 0.08, jour: VITRE_JOUR, nuit: VITRE_NUIT });
  return cubes;
}

/** Texture du halo : un dégradé radial blanc → transparent, calculé pixel par pixel une fois (aucun fichier). */
function textureHalo(): CanvasTexture {
  const taille = 64;
  const c = document.createElement('canvas');
  c.width = taille;
  c.height = taille;
  const g = c.getContext('2d');
  if (g !== null) {
    const image = g.createImageData(taille, taille);
    for (let j = 0; j < taille; j += 1) {
      for (let i = 0; i < taille; i += 1) {
        const d = Math.min(1, Math.hypot(i + 0.5 - taille / 2, j + 0.5 - taille / 2) / (taille / 2));
        const alpha = (1 - d) ** 2.2;
        const k = (j * taille + i) * 4;
        image.data[k] = 255;
        image.data[k + 1] = 255;
        image.data[k + 2] = 255;
        image.data[k + 3] = Math.round(255 * alpha);
      }
    }
    g.putImageData(image, 0, 0);
  }
  return new CanvasTexture(c);
}

/** Le halo regarde toujours la caméra : le carré se pose en espace vue, à l'échelle de l'instance (aucun calcul par image côté processeur). */
function billboard(shader: WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader.replace(
    '#include <project_vertex>',
    `vec4 mvPosition = vec4( 0.0, 0.0, 0.0, 1.0 );
float echelleHalo = 1.0;
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  echelleHalo = length( instanceMatrix[ 0 ].xyz );
#endif
mvPosition = modelViewMatrix * mvPosition;
mvPosition.xy += transformed.xy * echelleHalo;
gl_Position = projectionMatrix * mvPosition;`,
  );
}

/** Écrit un attribut `data-*` de la toile, lu par les tests (réécrit seulement s'il change). */
function ecrireDonnee(el: HTMLElement, cle: string, valeur: string): void {
  if (el.dataset[cle] !== valeur) el.dataset[cle] = valeur;
}

export interface ProprietesAnimation3d {
  readonly circulation: Circulation;
  /** Le calque « Circulation » : décoché, aucun véhicule ni animation (les éclairages fixes restent). */
  readonly circulationAffichee: boolean;
  readonly eclairages: Eclairages;
  readonly nuit: boolean;
  /** La lecture de la saison tourne : les véhicules sont suspendus (aucune image d'animation en plus de celles du déroulé). */
  readonly suspendu: boolean;
}

/** Positions locales (latéral, longitudinal, hauteur) des quatre feux d'un modèle : phares puis feux arrière, calculées une fois. */
const FEUX_LOCAUX: Partial<Record<SorteVehicule, Float64Array>> = {};
function feuxLocaux(sorte: SorteVehicule): Float64Array {
  let f = FEUX_LOCAUX[sorte];
  if (f === undefined) {
    const { phares, feux } = feuxDuVehicule(sorte, { x: 0, z: 0, cap: 0 });
    f = new Float64Array([...phares, ...feux].flatMap((p) => [p.x, p.z, p.y]));
    FEUX_LOCAUX[sorte] = f;
  }
  return f;
}

/** Ne renvoie à la carte graphique que `n` instances à partir de `debut` (les matrices des autres n'ont pas changé). */
function envoyerPlage(m: InstancedMesh | null, debut: number, n: number): void {
  if (m === null) return;
  m.instanceMatrix.clearUpdateRanges();
  m.instanceMatrix.addUpdateRange(debut * 16, n * 16);
  m.instanceMatrix.needsUpdate = true;
}

/** Échelle (m) des cubes des phares puis des feux. */
const CUBE_PHARE: readonly [number, number, number] = [0.4, 0.24, 0.12];
const CUBE_FEU: readonly [number, number, number] = [0.36, 0.2, 0.1];
/** Écart minimal (ms) entre deux écritures de la position témoin sur la toile (lue par les tests). */
const ECART_TEMOIN_MS = 250;

export function Animation3d({ circulation, circulationAffichee, eclairages, nuit, suspendu }: ProprietesAnimation3d): ReactElement | null {
  const invalider = useThree((s) => s.invalidate);
  const toile = useThree((s) => s.gl.domElement);
  const vehicules = useMemo<readonly Vehicule[]>(() => (circulationAffichee ? circulation.vehicules : []), [circulation, circulationAffichee]);
  const tracteurs = useMemo(() => vehicules.filter((v) => v.sorte === 'tracteur'), [vehicules]);
  const voitures = useMemo(() => vehicules.filter((v) => v.sorte === 'voiture'), [vehicules]);
  const fixes = useMemo(() => cubesFixes(eclairages, circulation.route?.points ?? null), [eclairages, circulation]);
  const formes = useMemo(() => ({ tracteur: geometrieTracteur(), voiture: geometrieVoiture(), cube: new BoxGeometry(1, 1, 1), halo: geometrieHalo() }), []);
  const texture = useMemo(() => (typeof document === 'undefined' ? null : textureHalo()), []);
  useEffect(
    () => () => {
      for (const g of Object.values(formes)) g.dispose();
      texture?.dispose();
    },
    [formes, texture],
  );

  const mTracteurs = useRef<InstancedMesh>(null);
  const mVoitures = useRef<InstancedMesh>(null);
  const mCubes = useRef<InstancedMesh>(null);
  const mHalos = useRef<InstancedMesh>(null);
  const feuxVehicules = nuit && vehicules.length > 0;
  const nFixesHalos = eclairages.lampadaires.length + eclairages.fenetres.length;
  const nCubes = fixes.length + (feuxVehicules ? 4 * vehicules.length : 0);
  // Le maillage des halos reste monté le jour (aucune instance dessinée) : son programme et sa texture sont prêts à la tombée de la nuit, sans tâche longue au passage de l'heure.
  const nHalos = nuit ? nFixesHalos + (feuxVehicules ? 4 * vehicules.length : 0) : 0;
  const capCubes = fixes.length + 4 * vehicules.length;
  const capHalos = nFixesHalos + 4 * vehicules.length;

  // L'horloge de l'animation : avance au temps écoulé, jamais pendant la pause.
  const horloge = useRef(0);
  const horlogePosee = useRef(-1);
  const dernierImage = useRef<number | null>(null);
  const dernierGeste = useRef(0);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  const figee = useRef(true);
  const dernierTemoin = useRef(-Infinity);
  const etat = useRef<EtatVehicule>({ x: 0, z: 0, cap: 0 });
  const temoin = useRef<EtatVehicule>({ x: 0, z: 0, cap: 0 });
  const actif = vehicules.length > 0;

  /** Pose tout ce qui dépend de l'horloge : les véhicules, leurs feux et leurs halos. Aucune allocation, et seules les instances qui bougent sont renvoyées à la carte. */
  const poser = (t: number): void => {
    const e = etat.current;
    let iT = 0;
    let iV = 0;
    const baseCube = fixes.length;
    for (let k = 0; k < vehicules.length; k += 1) {
      const v = vehicules[k];
      if (v === undefined) continue;
      etatVehiculeDans(circulation, v, t, e);
      const m = v.sorte === 'tracteur' ? mTracteurs.current : mVoitures.current;
      const i = v.sorte === 'tracteur' ? iT++ : iV++;
      if (m !== null) {
        temp.position.set(e.x, 0, e.z);
        temp.rotation.set(0, e.cap, 0);
        temp.scale.set(1, 1, 1);
        temp.updateMatrix();
        m.setMatrixAt(i, temp.matrix);
      }
      if (!feuxVehicules) continue;
      const f = feuxLocaux(v.sorte);
      const cos = Math.cos(e.cap);
      const sin = Math.sin(e.cap);
      for (let j = 0; j < 4; j += 1) {
        const lat = f[3 * j] ?? 0;
        const lon = f[3 * j + 1] ?? 0;
        const y = f[3 * j + 2] ?? 0;
        const x = e.x + sin * lon + cos * lat;
        const z = e.z + cos * lon - sin * lat;
        const echelle = j < 2 ? CUBE_PHARE : CUBE_FEU;
        if (mCubes.current !== null) {
          temp.position.set(x, y, z);
          temp.rotation.set(0, e.cap, 0);
          temp.scale.set(echelle[0], echelle[1], echelle[2]);
          temp.updateMatrix();
          mCubes.current.setMatrixAt(baseCube + 4 * k + j, temp.matrix);
        }
        if (mHalos.current !== null) {
          const taille = j < 2 ? TAILLE_HALO.phare : TAILLE_HALO.feu;
          temp.position.set(x, y, z);
          temp.rotation.set(0, 0, 0);
          temp.scale.set(taille, taille, taille);
          temp.updateMatrix();
          mHalos.current.setMatrixAt(nFixesHalos + 4 * k + j, temp.matrix);
        }
      }
    }
    if (vehicules.length > 0) {
      temoin.current.x = e.x;
      temoin.current.z = e.z;
    }
    for (const m of [mTracteurs.current, mVoitures.current]) if (m !== null) m.instanceMatrix.needsUpdate = true;
    // Les cubes et les halos fixes ne bougent pas : seule la part des feux de véhicules repart à la carte graphique.
    if (feuxVehicules) {
      envoyerPlage(mCubes.current, baseCube, 4 * vehicules.length);
      envoyerPlage(mHalos.current, nFixesHalos, 4 * vehicules.length);
    }
    horlogePosee.current = t;
  };

  // Les instances fixes et les couleurs : à chaque changement du plan, de l'heure (jour ou nuit) ou des calques.
  useLayoutEffect(() => {
    const cubes = mCubes.current;
    if (cubes !== null) {
      fixes.forEach((c, i) => {
        temp.position.set(c.x, c.y, c.z);
        temp.rotation.set(0, c.angle, 0);
        temp.scale.set(c.sx, c.sy, c.sz);
        temp.updateMatrix();
        cubes.setMatrixAt(i, temp.matrix);
        const rvb = nuit ? c.nuit : c.jour;
        cubes.setColorAt(i, couleur.setRGB(rvb[0], rvb[1], rvb[2]));
      });
      // Les couleurs des feux de véhicules ne changent jamais : posées ici, une fois.
      vehicules.forEach((_, k) => {
        for (let j = 0; j < 4; j += 1) {
          const rvb = j < 2 ? PHARE : FEU;
          cubes.setColorAt(fixes.length + 4 * k + j, couleur.setRGB(rvb[0], rvb[1], rvb[2]));
        }
      });
      cubes.count = nCubes;
      cubes.instanceMatrix.clearUpdateRanges();
      cubes.instanceMatrix.needsUpdate = true;
      if (cubes.instanceColor !== null) cubes.instanceColor.needsUpdate = true;
      cubes.computeBoundingSphere();
    }
    const halos = mHalos.current;
    if (halos !== null) {
      let i = 0;
      for (const l of eclairages.lampadaires) {
        temp.position.set(l.x, HAUTEUR_LAMPADAIRE_M + 0.06, l.z);
        temp.rotation.set(0, 0, 0);
        temp.scale.set(TAILLE_HALO.lampe, TAILLE_HALO.lampe, TAILLE_HALO.lampe);
        temp.updateMatrix();
        halos.setMatrixAt(i, temp.matrix);
        halos.setColorAt(i, couleur.setRGB(HALO_LAMPE[0], HALO_LAMPE[1], HALO_LAMPE[2]));
        i += 1;
      }
      for (const f of eclairages.fenetres) {
        temp.position.set(f.x + f.nx * DECOLLE_FENETRE_M, f.y, f.z + f.nz * DECOLLE_FENETRE_M);
        temp.rotation.set(0, 0, 0);
        temp.scale.set(TAILLE_HALO.fenetre, TAILLE_HALO.fenetre, TAILLE_HALO.fenetre);
        temp.updateMatrix();
        halos.setMatrixAt(i, temp.matrix);
        halos.setColorAt(i, couleur.setRGB(HALO_FENETRE[0], HALO_FENETRE[1], HALO_FENETRE[2]));
        i += 1;
      }
      vehicules.forEach((_, k) => {
        for (let j = 0; j < 4; j += 1) {
          const rvb = j < 2 ? HALO_PHARE : HALO_FEU;
          halos.setColorAt(nFixesHalos + 4 * k + j, couleur.setRGB(rvb[0], rvb[1], rvb[2]));
        }
      });
      halos.count = nHalos;
      halos.instanceMatrix.clearUpdateRanges();
      halos.instanceMatrix.needsUpdate = true;
      if (halos.instanceColor !== null) halos.instanceColor.needsUpdate = true;
      halos.computeBoundingSphere();
    }
    const palette = (m: InstancedMesh | null, liste: readonly Vehicule[]): void => {
      if (m === null) return;
      liste.forEach((v, i) => {
        const p = PALETTES[v.sorte];
        m.setColorAt(i, couleur.set(p[v.teinte % p.length] ?? 0xffffff));
      });
      if (m.instanceColor !== null) m.instanceColor.needsUpdate = true;
    };
    palette(mTracteurs.current, tracteurs);
    palette(mVoitures.current, voitures);
    poser(horloge.current);
    for (const m of [mTracteurs.current, mVoitures.current]) m?.computeBoundingSphere();
    invalider();
    // `poser` lit les mêmes valeurs que les dépendances ci-dessous.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixes, eclairages, nuit, nCubes, nHalos, vehicules, tracteurs, voitures, circulation, invalider]);

  // Les gestes : tout geste (toucher, molette, clavier) relance l'animation ; l'onglet caché l'arrête (voir `useFrame`).
  useEffect(() => {
    const geste = (): void => {
      dernierGeste.current = performance.now();
      if (actif && figee.current) invalider();
    };
    const mouvement = (e: PointerEvent): void => {
      if (e.buttons > 0 || e.pointerType === 'touch') geste();
    };
    const visibilite = (): void => {
      if (!document.hidden) geste();
    };
    geste();
    document.addEventListener('pointerdown', geste, true);
    document.addEventListener('pointermove', mouvement, true);
    document.addEventListener('wheel', geste, { capture: true, passive: true });
    document.addEventListener('keydown', geste, true);
    document.addEventListener('touchstart', geste, { capture: true, passive: true });
    document.addEventListener('visibilitychange', visibilite);
    return () => {
      document.removeEventListener('pointerdown', geste, true);
      document.removeEventListener('pointermove', mouvement, true);
      document.removeEventListener('wheel', geste, true);
      document.removeEventListener('keydown', geste, true);
      document.removeEventListener('touchstart', geste, true);
      document.removeEventListener('visibilitychange', visibilite);
      if (minuteur.current !== null) clearTimeout(minuteur.current);
      minuteur.current = null;
    };
  }, [actif, invalider]);

  // La lecture de la saison s'arrête : les véhicules repartent si le dernier geste est récent (une image les relance).
  useEffect(() => {
    if (!suspendu) invalider();
  }, [suspendu, invalider]);

  useFrame(() => {
    if (minuteur.current !== null) {
      clearTimeout(minuteur.current);
      minuteur.current = null;
    }
    const maintenant = performance.now();
    const encore = actif && animationEncore(dernierGeste.current, maintenant, document.hidden, suspendu);
    if (actif) {
      if (encore) {
        horloge.current += tempsEcoule(dernierImage.current, maintenant);
        poser(horloge.current);
      } else if (horlogePosee.current !== horloge.current) {
        poser(horloge.current);
      }
      dernierImage.current = encore ? maintenant : null;
      // La position témoin (lue par les tests) n'est réécrite qu'à quelques images d'écart, et à l'arrêt.
      if (!encore || maintenant - dernierTemoin.current >= ECART_TEMOIN_MS) {
        ecrireDonnee(toile, 'vehicule', `${temoin.current.x.toFixed(2)},${temoin.current.z.toFixed(2)}`);
        dernierTemoin.current = maintenant;
      }
    }
    figee.current = !encore;
    ecrireDonnee(toile, 'animation', encore ? 'active' : 'figee');
    if (!encore) return;
    // Prochaine image : environ 30 par seconde, jamais comptée pour la qualité (comme le balancement des plants).
    const suivante = (): void => {
      if (sonde.enCours) {
        // T122b : les véhicules s'arrêtent le temps de lire la cadence de l'écran, et repartent d'où ils sont.
        dernierImage.current = null;
        minuteur.current = setTimeout(suivante, PAS_ANIMATION_MS);
        return;
      }
      minuteur.current = null;
      imageDeBalancement.attendue = true;
      invalider();
    };
    minuteur.current = setTimeout(suivante, PAS_ANIMATION_MS);
  }, 0.4);

  return (
    <>
      {tracteurs.length > 0 && (
        <instancedMesh key={`tr${String(tracteurs.length)}`} ref={mTracteurs} args={[formes.tracteur, undefined, tracteurs.length]} frustumCulled={false}>
          <meshLambertMaterial vertexColors />
        </instancedMesh>
      )}
      {voitures.length > 0 && (
        <instancedMesh key={`vo${String(voitures.length)}`} ref={mVoitures} args={[formes.voiture, undefined, voitures.length]} frustumCulled={false}>
          <meshLambertMaterial vertexColors />
        </instancedMesh>
      )}
      {capCubes > 0 && (
        <instancedMesh key={`cu${String(capCubes)}`} ref={mCubes} args={[formes.cube, undefined, capCubes]} frustumCulled={false}>
          <meshBasicMaterial />
        </instancedMesh>
      )}
      {capHalos > 0 && texture !== null && (
        <instancedMesh key={`ha${String(capHalos)}`} ref={mHalos} args={[formes.halo, undefined, capHalos]} frustumCulled={false} renderOrder={3}>
          <meshBasicMaterial map={texture} transparent depthWrite={false} fog={false} onBeforeCompile={billboard} customProgramCacheKey={() => 'halo-t118'} />
        </instancedMesh>
      )}
    </>
  );
}
