/**
 * Vue 3D (T27, Q29) : les zones en socles, les planches en volumes colorés par la culture de la
 * semaine, un curseur pour faire défiler la saison. T28c : le jumeau de la ferme, avec ses serres
 * en tunnels translucides, ses bâtiments et ses zones à leur place et à leur orientation réelles. Pour l'ordinateur (préparer la saison) ; au
 * téléphone, l'écran reste en 2D. Contrat : ./test/contrat.ts (section « Vue 3D (DOM) »).
 *
 * Seul morceau qui importe three et @react-three/fiber, chargé par import dynamique depuis
 * l'écran Planches. Robuste avant spectaculaire :
 *   - le sol de toutes les zones en UNE géométrie (polygones triangulés, ./formes.ts), les planches
 *     en un InstancedMesh, et les serres instanciées (arceaux, bâches, bouts) avec des géométries
 *     partagées : une dizaine d'appels de dessin, quelle que soit la ferme ;
 *   - la bâche est peu opaque, sans écriture de profondeur, sur un seul objet par forme : aucun tri
 *     coûteux, et la couleur d'une planche (filtrée ou non) se voit à travers ;
 *   - rendu à la demande (frameloop « demand ») : aucune image quand rien ne bouge ;
 *   - changer de semaine ne recolore que les instances, la géométrie ne bouge pas ;
 *   - les filtres (T27b : famille, culture, zone) estompent des planches sans les retirer : seules
 *     les couleurs des instances changent, l'état est local à la vue et n'est jamais stocké ;
 *   - WebGL perdu, erreur, ou images trop lentes : retour à la 2D avec un message ;
 *   - une liste texte des planches et cultures de la semaine, toujours présente (accessibilité).
 *
 * Aucun calcul agronomique : tout vient de `versScene`, qui ne fait que placer le plan de la 2D.
 */
import { extend, flushSync, useFrame, useThree, type RootState } from '@react-three/fiber';
import { Component, lazy, memo, Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ErrorInfo, type RefObject, type ReactNode } from 'react';
import { Color, DirectionalLight, DoubleSide, Fog, FrontSide, HemisphereLight, InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, Object3D, Vector2 } from 'three';
import type { DateCalendaire } from '@planif/core';
import type { Plan } from '../plan/calculs.ts';
import { COULEURS_SERRES_3D, FAMILLES, type CleFamille } from '../../ui/jetons.ts';
import { lueursChauffage, voilesTires } from './vivante.ts';
import { useFermeVivante } from './ferme-vivante-hook.ts';
import { avanceAuDepart, boiteDe, cadrage, demarrerVol, empriseDe, poseAu, pointsDeFerme, porteeDe, volArrive, type CibleVol, type Point3, type Pose, type Reserve, type Vol } from './cadrage.ts';
import { vueOuverture } from './vue-ouverture.ts';
import { imageANoter } from './balancement.ts';
import { opaciteBache, piecesDetail, serreAutour } from './detail-abris.ts';
import { empreinteDe, geometrieArceau, geometrieBacheFermee, geometrieMurs, limitesDeBandes, rayonArceau } from './formes.ts';
import { geometrieButte, geometrieMursBatis, geometrieToitJeu } from './formes-jeu.ts';
import type { Lumiere } from './lumiere.ts';
import { ASPHALTE, BACHE, GRAVIER, METAL_CLAIR, OPACITE_BACHE_RENDUE, REFLET_SOL, SOLEIL_DORE, cielDe, teinteMurs, teinteToit } from './palette-3d.ts';
import { geometrieTerrain, repeindreHerbe, repeindrePlanches, saisonDe } from './terrain-3d.ts';
import { useQualite3d } from './qualite-hook.ts';
import { cleMatiereBache, fixerCielReflete, matiereBache, matiereSol } from './matieres-3d.ts';
import { RenduToile, useToile3d } from './toile-3d.ts';
import type { ReglageQualite } from './qualite-3d.ts';
import { estEnVerre, pansDe, piecesDeStructure, type PanDeSerre, type PieceStructure } from './structure-serre.ts';
import { boite, boitesDeScene, boiteSousRayon, type BoiteZone } from './pointage.ts';
import {
  appliquerFiltres,
  basculerFiltre,
  cocherRien,
  cocherTout,
  etiquettesScene,
  COULEUR_ESTOMPEE,
  COULEUR_NEUTRE,
  coinsRectScene,
  FILTRES_TOUT,
  hauteurRendue,
  optionsFiltres,
  sceneDeLaSemaine,
  sousBache,
  versScene,
  type BatimentScene,
  type DimensionFiltre,
  type FiltresScene,
  type Scene,
  type SceneFiltree,

} from './scene.ts';
import { fermeSansPlacement } from './invitation.ts';
// T71 : la couche des plants (lecture, calcul, rendu) se charge à la demande (./couche-plants.ts) ; ici, ses types seulement.
import type { CulturesLues } from './donnees-plants.ts';
import type { AvancePlants, ModeDates, occupationsParPlanche, sceneSelonMode, supportsDe } from './deroule-plants.ts';
import { QUARTS_PAR_JOUR, horizonEcran, libelleHeure } from './soleil-3d.ts';
import { useSoleil } from './soleil-hook.ts';
import { MARQUE_LECTURE, piloterLecture, VITESSE_DEROULE_PAR_DEFAUT, VITESSES_DEROULE, type HorlogeDeroule, type PiloteDeroule, type VitesseDeroule } from './deroule.ts';
import type { Plants } from './Plants.tsx';
import type { Cultures } from './Cultures.tsx';
import type { partagesDeLaSemaine } from './partages.ts';
import type { RenduCultures } from './rendu-cultures.ts';
import type { ProprietesPanneauTravaux3d } from './PanneauTravaux.tsx';
import type { ProprietesAPlacer } from './APlacer.tsx';
import { CouchePastilles, placerPastilles, type PastilleDessinee, type PointPose } from './Pastilles.tsx';
import type { EtatVannes3d, ProprietesVannes3d } from './Vannes3d.tsx';
// T58 : les serres (repères, fiche, filtre « Serres »), chargées à part par ./abris-differees.ts ; ici, leurs types seulement.
import type { EtatAbris3d, ProprietesAbris3d } from './Abris3d.tsx';
import type { EtatRangement3d, ProprietesRangement3d } from './Rangement3d.tsx';
import { Commandes3d } from './Commandes3d.tsx';
import { Etiquettes3d } from './Etiquettes3d.tsx';
import type { EmplacementsCalques, ProprietesCalques3d } from './Calques3d.tsx';
import { ecrireCalques, lireCalques, type Calques } from './calques.ts';
import { distanceApresPincement, nomsLisibles, seuilDeGlisse } from './gestes-3d.ts';
import type { ProprietesChoixPlanche, Toucher } from './ChoixPlanche.tsx';
import type { ProprietesTemps3d } from './Temps3d.tsx';
import type { Camera as CameraThree } from 'three';
import type { Marcheur, PiloteVue as Pilote } from './APied.tsx';
import type { PoseVue, Trajet } from './allee.ts';
import type { Masques } from '../aujourdhui/cache.ts';
import type { LectureTravaux, pourDe, tachesVisibles, travauxDuJour3d, TravauxDuJour3d } from './travaux.ts';
import type { ModeEquipe } from '../aujourdhui/cache.ts';
import { etatDeLaCouche, vueEstPrete } from './pret-3d.ts';
import { butteNaturelle, hauteurDalle, hauteurDeMasse } from './hauteurs-plants.ts';
import { couleurDePlanche } from './couleurs-planches.ts';
import type { BilanPlants, RenduPlants } from './plants-rendu.ts';
import type { PlantsPlanche } from './plants.ts';
import { mentionRecolte, phrasePlanchesARecolter, planchesARecolter } from './recolte.ts';
import type { PorteDonnees } from '@planif/sync';
import './vue3d.css';

export interface ProprietesVue3d {
  readonly plan: Plan;
  /** « Retour au plan » : l'écran revient à la 2D. */
  readonly surRetour: () => void;
  /** La 3D ne peut pas tourner ici (erreur, contexte perdu, trop lente) : message pour la 2D. */
  readonly surEchec: (message: string) => void;
  /**
   * T28f : ouvre l'éditeur de placement (« Modifier le plan »). Absent ou `gerant` faux : pas de
   * bouton. L'écran Planches le charge ; la vue n'importe pas l'éditeur.
   */
  /** T91 : `zoneId` quand le tap vient de « À placer » (l'éditeur s'ouvre sur cette zone, en modification) ; sans argument : « Modifier le plan ». */
  readonly surModifierPlan?: (zoneId?: string) => void;
  /** T28f : l'utilisateur est gérant de la ferme (seul à pouvoir placer). */
  readonly gerant?: boolean;
  /**
   * T32b : la base locale et la ferme, pour lire (en lecture seule) ce que les plants demandent en plus du plan.
   * Absents : la vue s'affiche sans plants.
   */
  readonly porte?: PorteDonnees;
  readonly fermeId?: string;
  /** T60 : l'utilisateur, pour numéroter ses travaux (« Mes travaux »). Absent : tous les travaux. */
  readonly utilisateurId?: string | undefined;
  /**
   * T61 : « Grelinette — hangar, mur nord » touché dans la fiche du jour : le lieu de rangement de
   * l'outil et la planche de la tâche sont surlignés (./Rangement3d.tsx, chargé à part). Absent ou
   * nul : rien. « Fermer » appelle `surFermerRangement`, qui retire la cible.
   */
  readonly rangement?: { readonly outilId: string; readonly plancheId: string | null } | null;
  readonly surFermerRangement?: () => void;
  /** T119 : « Planter ici » depuis la fiche d'une planche. Absent (ouvrier, lecture seule) : pas de bouton. */
  readonly surPlanter?: ProprietesChoixPlanche['surPlanter'];
  /** T120 : les saisons, pour passer de l'une à l'autre sans quitter la vue. Absent : pas de temps en mois. */
  readonly temps?: Pick<ProprietesTemps3d, 'saisons' | 'surVoirSaison' | 'surCreerSaison' | 'avis'> | undefined;
  /** T105 : « Dicter ici » depuis la fiche. */
  readonly surDicter?: ProprietesChoixPlanche['surDicter'];
  /** T157 : « Arraché ? » depuis la fiche. */
  readonly surArracher?: ProprietesChoixPlanche['surArracher'];
  /** T105 : planche à montrer dès l'ouverture, à la semaine de `date`. */
  readonly aMontrer?: { readonly emplacementId: string; readonly date: string } | null;
}

/** Marques de performance (e2e/vue-3d.e2e.ts) ; celle du module est posée par l'écran Planches (./entree.ts). */
const MARQUE_AFFICHEE = 'planif:vue-3d-affichee';
const MARQUE_SEMAINE = 'planif:vue-3d-semaine';
const MARQUE_FILTRE = 'planif:vue-3d-filtre';
const MARQUE_VOL_FIN = 'planif:vue-3d-vol-fin';

/** T59 : horloge de la lecture de la saison, monotone (aucune Date, aucun fuseau) ; un rappel par semaine. */
const HORLOGE_LECTURE: HorlogeDeroule = {
  maintenant: () => performance.now(),
  programmer: (rappel, delaiMs) => {
    const id = window.setTimeout(rappel, delaiMs);
    return () => {
      window.clearTimeout(id);
    };
  },
};

/** T59 : `travail` quand le navigateur est au repos (au plus tard 200 ms après) ; rend de quoi l'annuler. */
function auRepos(travail: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(travail, { timeout: 200 });
    return () => {
      window.cancelIdleCallback(id);
    };
  }
  const id = window.setTimeout(travail, 0);
  return () => {
    window.clearTimeout(id);
  };
}

/** Épaisseur des socles (m de scène), posés sous le sol. */
const EPAISSEUR_SOCLE = 0.2;
/** Au-delà, la première image est jugée trop lente : retour à la 2D. */
const DELAI_PREMIERE_IMAGE_MS = 5_000;
/** Navigation : au moins tant d'images mesurées, et un intervalle médian au-delà duquel on renonce. */
const IMAGES_JUGEES = 20;
const INTERVALLE_TROP_LENT_MS = 100;
/** Caméra : angles de départ et bornes (radians), sensibilité du glissé (radians par pixel). */
const AZIMUT_DEPART = Math.PI / 4;
const ELEVATION_DEPART = 0.85;
const ELEVATION_MIN = 0.15;
const ELEVATION_MAX = 1.5;
const RADIANS_PAR_PX = 0.008;
const PAS_CLAVIER = 0.12;
const CHAMP_DEGRES = 40;

/**
 * T113 : au téléphone, le bouton « ‹ Plan » (en haut) et la barre de commandes (en bas) flottent sur la toile : la vue
 * d'ensemble cadre la ferme dans ce qui reste. Hauteurs en px (bouton 48 + marge ; barre 64 + commandes flottantes).
 */
const HAUT_RESERVE_PX = 60;
const BAS_RESERVE_PX = 84;
/** T117 : repliées (ouverture), les commandes ne sont qu'une ligne de 40 px. */
const BAS_RESERVE_REPLIE_PX = 52;
function reserveEcran(hauteurToile: number, replie: boolean): Reserve | undefined {
  if (!(hauteurToile > 0) || typeof window.matchMedia !== 'function' || !window.matchMedia('(max-width: 1023px)').matches) return undefined;
  return { haut: HAUT_RESERVE_PX / hauteurToile, bas: (replie ? BAS_RESERVE_REPLIE_PX : BAS_RESERVE_PX) / hauteurToile };
}

const MESSAGE_TROP_LENTE = 'La vue 3D est trop lente sur cet appareil : retour au plan en 2D.';
const MESSAGE_ERREUR = 'La vue 3D s’est arrêtée (carte graphique indisponible) : retour au plan en 2D.';

/**
 * Seuls objets three déclarés à fiber : pas de `<Canvas>`, qui déclare tout l'espace de noms
 * THREE (morceau plus lourd). La toile est la nôtre, fiber y monte sa racine (`createRoot`).
 */
extend({ DirectionalLight, Fog, HemisphereLight, InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial });

/** Nom affiché de chaque famille (légende et cases), dans l'ordre des clés. */
const NOMS_FAMILLES: Readonly<Record<CleFamille, string>> = {
  salades: 'Astéracées (salades)',
  solanacees: 'Solanacées',
  cruciferes: 'Brassicacées (crucifères)',
  racines: 'Apiacées (racines)',
  alliacees: 'Alliacées',
  amaranthacees: 'Amaranthacées',
  asparagacees: 'Asparagacées',
  convolvulacees: 'Convolvulacées',
  cucurbitacees: 'Cucurbitacées',
  fabacees: 'Fabacées',
  lamiacees: 'Lamiacées',
  paeoniacees: 'Paeoniacées',
  poacees: 'Poacées',
  polygonacees: 'Polygonacées',
  rosacees: 'Rosacées',
  valerianacees: 'Valérianacées',
  autre: 'Autre famille',
};

function nomFamille(cle: string): string {
  return cle in NOMS_FAMILLES ? NOMS_FAMILLES[cle as CleFamille] : cle;
}

/** Suivi des images dessinées, hors de React (rien ne se redessine pour un compteur). */
interface Suivi {
  rendus: number;
  premiere: boolean;
  /** Semaine dont les couleurs viennent d'être posées : marquée à l'image suivante. */
  semaineEnAttente: number | null;
  /** Filtres dont les couleurs viennent d'être posées (nombre de planches estompées) : marqués à l'image suivante. */
  filtreEnAttente: number | null;
  /** Fois que les matrices des planches ont été posées depuis l'ouverture (jamais pour un filtre). */
  geometries: number;
  glisse: boolean;
  dernier: number;
  intervalles: number[];
  /** Caméra (T29) : ce que regarde la caméra, un vol est en cours, vols lancés depuis l'ouverture, cible du vol arrivé (marque à l'image suivante). */
  cible: Point3;
  /** T122b : la caméra et sa cible telles que la dernière image les a montrées : c'est elle que vise un tap, pas la suivante, pas encore dessinée. */
  affichee: { readonly camera: CameraThree; cible: Point3 } | null;
  vol: boolean;
  /** Valeur de `data-vol` déjà écrite. */
  volEcrit: boolean;
  /** La caméra a bougé depuis la dernière écriture de `data-camera`. */
  cameraAEcrire: boolean;
  vols: number;
  volFinEnAttente: string | null;
  /** Plants (T32b) : ce qui vient d'être posé, écrit sur la toile à l'image suivante. */
  plantsEnAttente: BilanPlants | null;
}

// ── Scène three (fiber) ──────────────────────────────────────────────────────────────────────

/** T122b : la lune, haute et de côté ; un bleu clair. */
const DIRECTION_LUNE = [-0.45, 0.75, 0.48] as const;
const COULEUR_LUNE = 0xa9c1ff;
/** T122b : un soleil rasant n'éclaire presque plus le sol : pour le dessin, il ne descend pas sous cette hauteur (sinus) ; sa teinte reste celle du matin. */
const SOLEIL_MIN = 0.3;

/**
 * La lumière de la scène (T100, T101) : le ciel et le sol d'un côté (hémisphère : les faces vers le haut prennent la teinte du
 * ciel, celles vers le bas le reflet chaud du sol, d'où du volume sans ombre), le soleil de l'autre, et en « Belle » ses ombres
 * portées sur toute la ferme (une carte d'ombres de `definition` pixels, cadrée sur la ferme). La brume prend la couleur de
 * l'horizon : la prairie s'y fond.
 */
function Lumieres({ lumiere, rayon, centre, ombres, definition }: { readonly lumiere: Lumiere; readonly rayon: number; readonly centre: Point3; readonly ombres: boolean; readonly definition: number }) {
  const cible = useMemo(() => new Object3D(), []);
  const soleil = useRef<DirectionalLight>(null);
  const sol = useMemo(() => new Color(lumiere.ambiante.couleur).lerp(new Color(REFLET_SOL), lumiere.nuit ? 0.15 : 0.3), [lumiere.ambiante.couleur, lumiere.nuit]);
  useLayoutEffect(() => {
    cible.position.set(centre.x, 0, centre.z);
    cible.updateMatrixWorld();
    const l = soleil.current;
    if (l === null || !ombres) return;
    const e = rayon * 1.15;
    const c = l.shadow.camera;
    c.left = -e;
    c.right = e;
    c.top = e;
    c.bottom = -e;
    c.near = 0.1;
    c.far = rayon * 4;
    c.updateProjectionMatrix();
    l.shadow.mapSize.set(definition, definition);
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = (2 * e * 1.2) / Math.max(1, definition);
    l.shadow.radius = 2.4;
  }, [cible, centre, rayon, ombres, definition]);
  // T122b : la nuit, une lune bleutée à la place du soleil couché : les volumes et les ombres restent, sans fausse clarté.
  const lune = Math.min(1, Math.max(0, (-lumiere.directionnelle.position[1] - 0.03) / 0.15));
  const [dx, dy, dz] = lune > 0 ? DIRECTION_LUNE : lumiere.directionnelle.position;
  const d = rayon * 1.2;
  // T122b : le matin et le soir, le soleil bas compte double : l'heure se lit à la couleur et aux ombres longues, pas à la pénombre.
  const rasant = Math.min(1, Math.max(0, (0.6 - dy) / 0.4));
  // Soleil franc et légèrement doré ; en « Belle », l'ombre pèse : moins d'ambiance, plus de soleil.
  const dore = useMemo(() => (lune > 0 ? new Color(COULEUR_LUNE) : new Color(lumiere.directionnelle.couleur).lerp(new Color(SOLEIL_DORE), 0.35)), [lumiere.directionnelle.couleur, lune]);
  // L'ombre prend un peu du bleu du ciel.
  const ambiance = useMemo(() => new Color(lumiere.ambiante.couleur).lerp(new Color(lumiere.ciel.haut), lumiere.nuit ? 0 : 0.1), [lumiere]);
  const brume = useMemo(() => cielDe(lumiere).brume, [lumiere]);
  useLayoutEffect(() => {
    fixerCielReflete(new Color(brume), lumiere.nuit ? 1.6 : 1);
  }, [brume, lumiere.nuit]);
  return (
    <>
      <fog attach="fog" args={[brume, rayon * 4, rayon * 6]} />
      <hemisphereLight color={ambiance} groundColor={sol} intensity={lumiere.ambiante.intensite * (lumiere.nuit ? 1.05 : ombres ? 0.72 : 0.85)} />
      <primitive object={cible} />
      <directionalLight ref={soleil} target={cible} color={dore} position={[centre.x + dx * d, Math.max(dy, SOLEIL_MIN) * d, centre.z + dz * d]} intensity={lune > 0 ? 1.15 * lune : lumiere.directionnelle.intensite * (ombres ? 1.6 : 1.35) * (1 + rasant)} castShadow={ombres} />
    </>
  );
}

const temporaire = new Object3D();

/**
 * Le terrain (T101) : une seule géométrie, posée une fois (un contour reste un contour, une serre son rectangle tourné) : la
 * prairie autour des zones, le sol de sable des zones, la terre sous chaque planche (sombre si elle est occupée cette semaine),
 * les limites entre les bandes d'une serre (T86), et en « Belle » l'occlusion douce au pied des bâtiments. Un seul appel de dessin.
 * La terre d'une planche qui change d'état est repeinte seule : le terrain n'est pas recalculé pendant le déroulé.
 */
function Sol({ scene, semaine, lundi, rayon, centre, occlusion, ombres, familles }: { readonly familles: boolean; readonly scene: Scene; readonly semaine: Scene; readonly lundi: string | undefined; readonly rayon: number; readonly centre: Point3; readonly occlusion: boolean; readonly ombres: boolean }) {
  const invalider = useThree((s) => s.invalidate);
  const occupees = new Set<string>();
  // T122a : au naturel, pas de liseré sombre autour d'une planche cultivée : le vert suffit à la dire occupée.
  if (familles) for (const v of semaine.volumes) if (v.occupationId !== null) occupees.add(v.id);
  const cle = scene.volumes.map((v) => (occupees.has(v.id) ? '1' : '0')).join('');
  // T126b : le terrain ne dépend pas de la semaine (la terre est repeinte ci-dessous) : un seul calcul par plan.
  const geometrie = useMemo(
    () =>
      geometrieTerrain({
        empreintes: scene.socles.map(empreinteDe),
        epaisseur: EPAISSEUR_SOCLE,
        limites: limitesDeBandes(scene.bandes ?? []),
        planches: scene.volumes.flatMap((v) => (v.placee ? [{ coins: coinsRectScene(v.x, v.z, v.longueur, v.largeur, v.angle), occupee: false }] : [])),
        batiments: scene.batiments.map((b) => ({ coins: b.contour ?? coinsRectScene(b.x, b.z, b.largeur, b.profondeur, b.angle) })),
        occlusion,
        rayon,
        centre,
      }),
    [scene.socles, scene.bandes, scene.volumes, scene.batiments, occlusion, rayon, centre],
  );
  // `cle` porte l'occupation des planches : la terre de celles qui changent d'état est repeinte, avant l'image.
  useLayoutEffect(() => {
    repeindrePlanches(geometrie, scene.volumes.flatMap((v, i) => (v.placee ? [cle[i] === '1'] : [])));
    invalider();
  }, [geometrie, scene.volumes, cle, invalider]);
  // T130 : l'herbe suit la saison ; rien n'est repeint tant qu'elle ne change pas.
  const saison = saisonDe(lundi);
  useLayoutEffect(() => {
    repeindreHerbe(geometrie, saison);
    invalider();
  }, [geometrie, saison, invalider]);
  useLayoutEffect(() => {
    invalider();
    return () => {
      geometrie.dispose();
    };
  }, [geometrie, invalider]);
  return (
    <mesh geometry={geometrie} frustumCulled={false} receiveShadow={ombres}>
      <meshLambertMaterial key={String(ombres)} vertexColors side={DoubleSide} {...matiereSol(ombres)} />
    </mesh>
  );
}

/**
 * Appels de dessin de la ferme sans ses plants (T37b) : le sol, les planches, et pour les bâtiments les
 * maillages que dessine <Batiments> (arceaux, bâches et bouts des serres ; murs et toits des volumes).
 */
export function appelsHorsPlants(scene: Scene, avecEtats = true, supplement = 0): number {
  const serres = scene.batiments.filter((b) => b.forme !== 'volume');
  const volumes = scene.batiments.length - serres.length;
  // T133 : toute la voirie, un maillage (./Voirie3d.tsx).
  const chemins = scene.chemins?.some((c) => c.segments.length > 0) ? 1 : 0;
  // T58 : ouvrants relevés et portes ouvertes des serres, un InstancedMesh.
  const ouvrants = panneauxOuverts(serres).length > 0 ? 1 : 0;
  // T103 : lueur du chauffage et voile tiré, un seul InstancedMesh, seulement s'il y en a.
  const vivante = avecEtats && lueursChauffage(serres).length + voilesTires(serres).length > 0 ? 1 : 0;
  // Les arceaux, les bâches, et (T108, T102) les poteaux, gouttières, faîtières, lisses et portes des serres : trois InstancedMesh.
  // T128 : une serre en verre n'a ni arceaux ni bâche ; panneaux et soubassements d'une part, verre de l'autre : deux maillages de plus au plus.
  const verres = serres.filter(estEnVerre).length;
  const structure = (serres.length > 0 ? 1 : 0) + (serres.length > verres ? 2 : 0) + (verres > 0 ? 2 : scene.batiments.some((b) => b.couverture === 'solaire') ? 1 : 0);
  return structure + (scene.socles.length > 0 ? 1 : 0) + (scene.volumes.length > 0 ? 1 : 0) + (volumes > 0 ? 2 : 0) + chemins + ouvrants + vivante + supplement;
}

/** Une boîte posée dans le repère de la scène : panneau d'abri ouvert (T58 : ouvrant relevé, porte ouverte). */
interface PanneauOuvert {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly angle: number;
  readonly ex: number;
  readonly ey: number;
  readonly ez: number;
}

/**
 * T58 (règle 3) : ce qui se dessine des abris ouverts — ouvrants latéraux relevés (un auvent de
 * chaque côté), ouvrants de faîtage relevés (une lame au-dessus de chaque chapelle), porte ouverte
 * (un battant ouvert à angle droit au bout de la serre). Le chauffage et le voile sont des
 * pastilles sur le repère (./Abris3d.tsx). Repère de la serre : x = largeur, z = longueur.
 */
function panneauxOuverts(serres: readonly BatimentScene[]): PanneauOuvert[] {
  const panneaux: PanneauOuvert[] = [];
  for (const b of serres) {
    const o = b.ouvertures;
    if (o === undefined || !(o.lateraux || o.faitage || o.portes)) continue;
    const cos = Math.cos(b.angle);
    const sin = Math.sin(b.angle);
    const versScene = (lx: number, lz: number): { readonly x: number; readonly z: number } => ({ x: b.x + lx * cos + lz * sin, z: b.z - lx * sin + lz * cos });
    const ajouter = (lx: number, y: number, lz: number, ex: number, ey: number, ez: number): void => {
      const p = versScene(lx, lz);
      panneaux.push({ x: p.x, y, z: p.z, angle: b.angle, ex, ey, ez });
    };
    const pans = pansDe(b);
    if (o.lateraux) {
      const y = Math.min(1.4, b.hauteur * 0.45);
      for (const sens of [1, -1]) {
        for (const p of pans) if (!pans.some((q) => q.nef === p.nef + sens)) ajouter(p.x + sens * (p.largeur / 2 + 0.35), y, p.z, 0.7, 0.06, p.profondeur * 0.85);
      }
    }
    if (o.faitage) {
      for (const p of pans) ajouter(p.x, b.hauteur + 0.35, p.z, Math.min(1.2, p.largeur * 0.3), 0.06, p.profondeur * 0.85);
    }
    if (o.portes) {
      const haut = Math.min(2.2, b.hauteur * 0.8);
      const p = b.pans?.[0] ?? { x: 0, z: 0, profondeur: b.profondeur };
      ajouter(p.x - 0.6, haut / 2, p.z + p.profondeur / 2 + 0.6, 0.08, haut, 1.2);
    }
  }
  return panneaux;
}

/** T133 : sans le morceau de la ferme animée, les routes (gris) ou les chemins (gravier) en bandes simples ; un passage ne se dessine pas. */
const bandesSimples = (scene: Scene, route: boolean): PanneauOuvert[] =>
  (scene.chemins ?? []).flatMap((c) => (c.nature === 'piste' || (c.nature === 'route') !== route ? [] : c.segments.map((g) => ({ x: g.cx, y: route ? 0.04 : 0.02, z: g.cz, angle: g.angle, ex: c.largeur, ey: 0.05, ez: g.longueur + c.largeur }))));

/** T58 : les ouvrants et les portes ouverts des abris (T133 : ou des bandes de chemin), en UN InstancedMesh (géométrie de la boîte unité des murs). */
function Panneaux({ panneaux, couleur = COULEURS_SERRES_3D.ouverte }: { readonly panneaux: readonly PanneauOuvert[]; readonly couleur?: string | number }) {
  const invalider = useThree((s) => s.invalidate);
  const forme = useMemo(() => geometrieMurs(), []);
  useEffect(() => () => {
    forme.dispose();
  }, [forme]);
  const m = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = m.current;
    if (mesh === null) return;
    panneaux.forEach((p, i) => {
      temporaire.position.set(p.x, p.y, p.z);
      temporaire.rotation.set(0, p.angle, 0);
      temporaire.scale.set(p.ex, p.ey, p.ez);
      temporaire.updateMatrix();
      mesh.setMatrixAt(i, temporaire.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    invalider();
  }, [panneaux, invalider]);
  if (panneaux.length === 0) return null;
  return (
    <instancedMesh key={panneaux.length} ref={m} args={[forme, undefined, panneaux.length]} frustumCulled={false}>
      <meshLambertMaterial color={couleur} />
    </instancedMesh>
  );
}

/** T118 : la ferme animée (véhicules, éclairages de nuit), demandée après la première image, une seule fois. */
type FermeAnimee = typeof import('./ferme-animee.ts');
let fermeAnimee: Promise<FermeAnimee> | null = null;
function chargerFermeAnimee(): Promise<FermeAnimee> {
  fermeAnimee ??= import('./ferme-animee.ts').catch((erreur: unknown) => {
    fermeAnimee = null;
    throw erreur;
  });
  return fermeAnimee;
}

/** Part de la hauteur d'un volume simple occupée par les murs ; le reste est le toit. */
const PART_MURS = 0.72;
/** Les arceaux au-dessus d'un pan : ceux de la serre qu'il porte. */
const arceauxDuPan = (b: BatimentScene, p: PanDeSerre): readonly number[] => b.arceaux.filter((z) => Math.abs(z - p.z) <= p.profondeur / 2 + 0.001);
/** Pointe de l'arceau : le tube ne s'épaissit pas avec la serre (échelle z de l'instance). */
const arceauEpais = (largeurNef: number, hauteurArc: number): number => Math.sqrt(largeurNef * hauteurArc);

/**
 * Les bâtiments. Serres : une bâche fermée par chapelle (demi-cylindre translucide et ses deux bouts, T102) et un arceau tous les 2 m environ, chacun en UN InstancedMesh ; volumes simples (hangar,
 * magasin…) : murs et toit, chacun en un InstancedMesh. Les géométries sont uniques ; seule l'échelle
 * de l'instance change d'un bâtiment à l'autre. Les matrices se posent quand le plan change.
 */
function Batiments({ scene, toiture, couleurs = null, ombres = false }: { readonly scene: Scene; /** T128 : les toits en verre sont à l'écran ; sinon ces serres restent sous bâche. */ readonly toiture: boolean; readonly couleurs?: ReadonlyMap<string, string> | null; readonly ombres?: boolean }) {
  const invalider = useThree((s) => s.invalidate);
  const serres = useMemo(() => scene.batiments.filter((b) => b.forme !== 'volume').map((b) => (toiture ? b : sousBache(b))), [scene.batiments, toiture]);
  const ouvrants = useMemo(() => panneauxOuverts(serres), [serres]);
  const volumes = useMemo(() => scene.batiments.filter((b) => b.forme === 'volume'), [scene.batiments]);
  // T128 : les serres en verre ont leur toiture à part (./Toiture3d.tsx).
  const bachees = useMemo(() => serres.filter((b) => !estEnVerre(b)), [serres]);
  const nefs = bachees.flatMap(pansDe).length;
  const arceaux = bachees.flatMap((b) => pansDe(b).flatMap((p) => arceauxDuPan(b, p))).length;
  const rayonTube = rayonArceau(bachees.flatMap((b) => pansDe(b).map((p) => p.largeur)));
  const formes = useMemo(() => ({ arceau: geometrieArceau(ombres ? 20 : 8, rayonTube), bache: geometrieBacheFermee(ombres ? 24 : 10), murs: geometrieMurs(), mursBatis: geometrieMursBatis(), toit: geometrieToitJeu() }), [ombres, rayonTube]);
  useEffect(
    () => () => {
      for (const g of Object.values(formes)) g.dispose();
    },
    [formes],
  );
  const opacite = serres[0]?.opacite ?? 0.2;
  const mArceaux = useRef<InstancedMesh>(null);
  const mBaches = useRef<InstancedMesh>(null);
  const mMurs = useRef<InstancedMesh>(null);
  const mStructure = useRef<InstancedMesh>(null);
  // T122c : à pied, les portes de la serre où l'on est (ou que l'on approche) sont ouvertes.
  const [ouverte, setOuverte] = useState<string | null>(null);
  const structure = useMemo(() => [...piecesDeStructure(serres, ouverte), ...piecesDetail(serres, ouverte)], [serres, ouverte]);
  // T102 : la bâche s'éclaircit quand la caméra approche (sauf sous le filtre « Serres », qui a besoin d'une teinte lisible).
  const matBache = useRef<(MeshStandardMaterial & MeshLambertMaterial) | null>(null);
  const mToits = useRef<InstancedMesh>(null);

  useLayoutEffect(() => {
    const poser = (m: InstancedMesh | null, i: number, x: number, y: number, z: number, angle: number, ex: number, ey: number, ez: number): void => {
      if (m === null) return;
      temporaire.position.set(x, y, z);
      temporaire.rotation.set(0, angle, 0);
      temporaire.scale.set(ex, ey, ez);
      temporaire.updateMatrix();
      m.setMatrixAt(i, temporaire.matrix);
    };
    const couleur = new Color();
    let iArceau = 0;
    let iBache = 0;
    for (const b of bachees) {
      const cos = Math.cos(b.angle);
      const sin = Math.sin(b.angle);
      const hauteurArc = 2 * b.hauteur;
      // Repère de la serre → scène : x local = largeur, z local = longueur. Un pan par chapelle (T127 : ou par morceau de chapelle).
      for (const p of pansDe(b)) {
        poser(mBaches.current, iBache, b.x + p.x * cos + p.z * sin, 0, b.z - p.x * sin + p.z * cos, b.angle, p.largeur, hauteurArc, p.profondeur);
        // T58 : filtre « Serres » : chaque bâche prend la couleur de son abri (ouvert, fermé, estompé).
        if (couleurs !== null) mBaches.current?.setColorAt(iBache, couleur.set(couleurs.get(b.id) ?? b.couleur));
        iBache += 1;
        for (const lz of arceauxDuPan(b, p)) {
          poser(mArceaux.current, iArceau, b.x + p.x * cos + lz * sin, 0, b.z - p.x * sin + lz * cos, b.angle, p.largeur, hauteurArc, arceauEpais(p.largeur, hauteurArc));
          iArceau += 1;
        }
      }
    }
    structure.forEach((p: PieceStructure, i) => {
      poser(mStructure.current, i, p.x, p.y, p.z, p.angle, p.ex, p.ey, p.ez);
      mStructure.current?.setColorAt(i, couleur.set(p.teinte));
    });
    volumes.forEach((b, i) => {
      const murs = b.hauteur * PART_MURS;
      poser(mMurs.current, i, b.x, murs / 2, b.z, b.angle, b.largeur, murs, b.profondeur);
      mMurs.current?.setColorAt(i, couleur.set(couleurs?.get(b.id) ?? teinteMurs(b.type)));
      poser(mToits.current, i, b.x, murs, b.z, b.angle, b.largeur + 1.2, b.hauteur - murs, b.profondeur + 1);
      mToits.current?.setColorAt(i, couleur.set(teinteToit(b.type, b.couverture)));
    });
    for (const m of [mStructure.current, mArceaux.current, mBaches.current, mMurs.current, mToits.current]) {
      if (m === null) continue;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor !== null) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    }
    invalider();
  }, [bachees, volumes, structure, couleurs, formes, invalider]);

  useFrame(({ camera }) => {
    setOuverte(serreAutour(serres, camera.position, 5));
    if (couleurs !== null || bachees.length === 0) return;
    let distance = Infinity;
    for (const b of bachees) {
      const horizontale = Math.max(0, Math.hypot(camera.position.x - b.x, camera.position.z - b.z) - Math.max(b.largeur, b.profondeur) / 2);
      distance = Math.min(distance, Math.hypot(horizontale, camera.position.y));
    }
    const m = matBache.current;
    if (m === null) return;
    // T122c : de l'intérieur, la bâche se voit : un voile laiteux à travers lequel on devine le ciel.
    const dedans = serreAutour(bachees, camera.position, 0) !== null;
    m.opacity = dedans ? 0.24 : opaciteBache(Math.max(opacite, OPACITE_BACHE_RENDUE), distance);
    if (dedans === (m.side === DoubleSide)) return;
    m.side = dedans ? DoubleSide : FrontSide;
    m.emissive.set(dedans ? 0x9aa3a8 : 0);
    m.needsUpdate = true;
  });

  // T58 : filtre « Serres » allumé : bâches teintées par instance (matériau blanc), plus opaques ;
  // la clé change avec lui, pour que l'éteindre rende des maillages sans teinte.
  const teinte = couleurs === null ? '' : 's';
  const couleurBacheRendue = couleurs === null ? BACHE : COULEURS_SERRES_3D.texte;
  const opaciteRendue = couleurs === null ? Math.max(opacite, OPACITE_BACHE_RENDUE) : Math.max(opacite, 0.55);
  const bache = { color: couleurBacheRendue, transparent: true, opacity: opaciteRendue, depthWrite: false, ...(couleurs === null ? { onBeforeCompile: matiereBache, customProgramCacheKey: cleMatiereBache } : {}) };

  return (
    <>
      {structure.length > 0 && (
        <instancedMesh key={`p${String(structure.length)}${ombres ? 'o' : ''}`} ref={mStructure} args={[formes.murs, undefined, structure.length]} frustumCulled={false} castShadow={ombres} receiveShadow={ombres}>
          <meshLambertMaterial />
        </instancedMesh>
      )}
      {nefs > 0 && (
        <>
          <instancedMesh key={`a${String(arceaux)}${ombres ? 'o' : ''}`} ref={mArceaux} args={[formes.arceau, undefined, arceaux]} frustumCulled={false} castShadow={ombres}>
            {ombres ? <meshStandardMaterial color={METAL_CLAIR} roughness={0.35} metalness={0.15} /> : <meshLambertMaterial color={METAL_CLAIR} />}
          </instancedMesh>
          <instancedMesh key={`b${String(nefs)}${teinte}${ombres ? 'o' : ''}`} ref={mBaches} args={[formes.bache, undefined, nefs]} frustumCulled={false} renderOrder={1}>
            {/* « Champ » : sans l'éclat du soleil, un calcul plus léger là où les bâches se superposent. */}
            {ombres ? <meshStandardMaterial ref={matBache} {...bache} roughness={0.22} metalness={0} /> : <meshLambertMaterial ref={matBache} {...bache} />}
          </instancedMesh>
        </>
      )}
      {volumes.length > 0 && (
        <>
          <instancedMesh key={`m${String(volumes.length)}`} ref={mMurs} args={[formes.mursBatis, undefined, volumes.length]} frustumCulled={false} castShadow={ombres} receiveShadow={ombres}>
            <meshLambertMaterial vertexColors />
          </instancedMesh>
          <instancedMesh key={`t${String(volumes.length)}`} ref={mToits} args={[formes.toit, undefined, volumes.length]} frustumCulled={false} castShadow={ombres}>
            <meshLambertMaterial vertexColors side={DoubleSide} />
          </instancedMesh>
        </>
      )}
      <Panneaux panneaux={ouvrants} />
    </>
  );
}

/** Ce qu'un changement de couleurs des planches a de nouveau, pour les marques de performance. */
interface Recoloration {
  readonly semaine: number;
  readonly semaineChangee: boolean;
  readonly filtresChanges: boolean;
  readonly estompes: number;
}

/**
 * Les planches : un seul InstancedMesh. Les matrices se posent quand le plan ou la semaine change
 * (une planche vide est à plat) ; les couleurs seules changent avec un filtre.
 */
function Volumes({
  scene,
  filtres,
  filtree,
  plants,
  supports,
  rendu,
  surGeometrie,
  surCouleurs,
  ombres,
  familles,
  terre,
}: {
  readonly ombres: boolean;
  /** T122a : calque « Familles » (planches à la couleur de leur famille, à la hauteur du feuillage). Décoché : des buttes de terre. */
  readonly familles: boolean;
  /** T122a : la matière des buttes de terre, chargée avec la couche des plants. */
  readonly terre: RenduCultures['terres']['belle'] | null;
  readonly scene: Scene;
  readonly filtres: FiltresScene;
  readonly filtree: SceneFiltree;
  /** T32b : les plants de chaque volume (même ordre), ou nul tant qu'ils ne sont pas lus. */
  readonly plants: readonly (PlantsPlanche | null)[] | null;
  /** T146 : les planches hors-sol qui montrent leur support, et sa hauteur. */
  readonly supports: ReadonlyMap<string, number> | null;
  /** T71 : nul tant que la couche des plants n'est pas chargée (il n'y a alors pas de plants). */
  readonly rendu: RenduPlants | null;
  readonly surGeometrie: () => void;
  readonly surCouleurs: (r: Recoloration) => void;
}) {
  const maillage = useRef<InstancedMesh>(null);
  const planche = useMemo(() => geometrieButte(), []);
  useEffect(
    () => () => {
      planche.dispose();
    },
    [planche],
  );
  const invalider = useThree((s) => s.invalidate);
  // Les dalles : à plat, ou, de loin, un volume à la hauteur du feuillage (T32b) ; surélevées pour une gouttière hors-sol.
  const poserDalles = useCallback(() => {
    const m = maillage.current;
    if (m === null) return;
    scene.volumes.forEach((v, i) => {
      const p = plants?.[i] ?? null;
      const base = hauteurRendue(v);
      const support = supports?.get(v.id) ?? 0;
      const butte = familles ? null : butteNaturelle(base, support);
      const masse = p !== null && rendu !== null && !rendu.enDetail(i);
      const h = butte?.h ?? (masse ? hauteurDeMasse(base, p) : hauteurDalle(base, p));
      const y0 = butte?.y0 ?? (!masse && p !== null ? p.surelevationM : 0);
      temporaire.position.set(v.x, y0 + h / 2, v.z);
      temporaire.rotation.set(0, v.angle, 0);
      // T146 : hors-sol, un rail étroit sous les sacs, pas une dalle.
      temporaire.scale.set(v.longueur, h, !familles && support > 0 ? v.largeur * 0.4 : v.largeur);
      temporaire.updateMatrix();
      m.setMatrixAt(i, temporaire.matrix);
    });
    // Ni coupe par le champ, ni lancer de rayon sur ce maillage : sa sphère ne sert pas.
    m.instanceMatrix.needsUpdate = true;
  }, [scene, plants, supports, rendu, familles]);
  useLayoutEffect(() => {
    rendu?.lierDalles(poserDalles);
    poserDalles();
    invalider();
    return () => {
      rendu?.lierDalles(null);
    };
  }, [poserDalles, rendu, invalider]);
  // Compteur lu par les tests : les matrices ont été posées pour un nouveau plan ou une nouvelle semaine (pas pour les plants lus après, ni un filtre).
  useLayoutEffect(() => {
    surGeometrie();
  }, [scene, surGeometrie]);
  const precedent = useRef<{ readonly scene: Scene; readonly filtres: FiltresScene } | null>(null);
  useLayoutEffect(() => {
    const m = maillage.current;
    if (m === null) return;
    const couleur = new Color();
    let estompes = 0;
    filtree.volumes.forEach((v, i) => {
      if (v.estompe) estompes += 1;
      m.setColorAt(i, couleur.set(couleurDePlanche(scene.volumes[i] ?? v, v, familles, supports?.has(v.id) === true)));
    });
    if (m.instanceColor !== null) m.instanceColor.needsUpdate = true;
    const avant = precedent.current;
    precedent.current = { scene, filtres };
    surCouleurs({ semaine: scene.semaine, semaineChangee: avant?.scene !== scene, filtresChanges: avant?.filtres !== filtres, estompes });
    invalider();
  }, [scene, filtres, filtree, plants, supports, familles, surCouleurs, invalider]);
  return (
    <instancedMesh ref={maillage} args={[planche, undefined, scene.volumes.length]} frustumCulled={false} castShadow={ombres} receiveShadow={ombres}>
      {familles || terre === null ? <meshLambertMaterial /> : <primitive object={terre} attach="material" />}
    </instancedMesh>
  );
}

interface Orbite {
  azimut: number;
  elevation: number;
  distance: number;
  /** Le point regardé : l'origine au départ, le centre de la zone après un vol. */
  cible: Point3;
}

/** Un vol en cours : son interpolation, l'heure de départ, et ce que la marque de fin nommera. */
interface VolEnCours {
  readonly vol: Vol;
  /** T122c : le chemin, quand on descend dans l'allée ou qu'on en remonte. */
  readonly trajet: Trajet | undefined;
  readonly debut: number;
  readonly cible: string;
  /** T134 : images déjà montrées. */
  images: number;
}

/** T122b : un doigt (ou la souris) posé sur la toile, avec ce que la vue montrait à cet instant : c'est cela qu'un tap vise. */
interface Appui {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly x0: number;
  readonly y0: number;
  glisse: boolean;
  readonly seuil: number;
  readonly cadre: DOMRect;
  readonly camera: CameraThree;
}

const poseDuVol = ({ vol, trajet, debut }: VolEnCours): PoseVue => (trajet === undefined ? poseAu(vol, performance.now() - debut) : trajet.au(performance.now() - debut));

/** `prefers-reduced-motion: reduce`, relu à chaque vol (le réglage peut changer sans recharger). */
function mouvementReduit(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Caméra en orbite autour d'un point (la ferme au départ) : glissé du pointeur (bouton principal)
 * pour tourner, molette pour s'approcher, flèches du clavier (toile focalisée) aussi. Une image
 * par geste. Un clic sur une zone ou une planche (T29) lance un vol vers la zone ; les boutons de
 * la liste font de même par `pilote`. La boucle d'images ne tourne que pendant le vol.
 */
function Camera({
  rayon,
  portee,
  centre,
  scene,
  boites,
  suiviRef,
  piloteRef,
  toucherRef,
  marcheRef,
  orbiteRef,
  surGlisse,
}: {
  /** T122b : où regarde la caméra, gardé par la vue : une toile refaite reprend au même endroit. */
  readonly orbiteRef: RefObject<Orbite | null>;
  readonly rayon: number;
  readonly portee: number;
  /** Le point regardé au départ : le centre de la ferme (au sol). */
  readonly centre: Point3;
  readonly scene: Scene;
  readonly boites: readonly BoiteZone[];
  readonly suiviRef: RefObject<Suivi>;
  readonly piloteRef: RefObject<Pilote | null>;
  readonly toucherRef: RefObject<Toucher | null>;
  /** T122c : non nul tant qu'on est au sol : la pose vient du marcheur, les gestes de l'orbite se taisent. */
  readonly marcheRef: RefObject<Marcheur | null>;
  readonly surGlisse: (enCours: boolean) => void;
}) {
  const lireEtat = useThree((s) => s.get);
  const toile = useThree((s) => s.gl.domElement);
  const invalider = useThree((s) => s.invalidate);
  const enVol = useRef<VolEnCours | null>(null);
  const imageDuVol = useRef<(() => void) | null>(null);
  const sceneRef = useRef(scene);
  const boitesRef = useRef(boites);
  const porteeRef = useRef(portee);
  useLayoutEffect(() => {
    porteeRef.current = portee;
    sceneRef.current = scene;
    boitesRef.current = boites;
  }, [scene, boites, portee]);

  // Priorité 0 : avant l'image (priorité 1, ./Rendu), la pose du vol est posée sur la caméra.
  useFrame(() => {
    imageDuVol.current?.();
  }, 0);

  useEffect(() => {
    /** La scène qui porte la toile et les couches de noms, pastilles et repères. */
    const hote = toile.parentElement;
    // La barre des commandes est-elle repliée (ligne fine) ou dépliée ? Lu à l'instant du cadrage : la vue d'ensemble s'y adapte.
    const barreRepliee = (): boolean => hote?.closest('.plan3d')?.getAttribute('data-replie') !== 'non';
    // T180 : les cadrages se mesurent sur la scène, pas sur la toile : ses pixels sont figés par three jusqu'au passage du
    // `ResizeObserver`, qu'une machine chargée livre tard (« Remonter » cadrait alors la ferme pour l'écran d'avant).
    const cadreDeScene = (): DOMRect => (hote ?? toile).getBoundingClientRect();
    // Vue de départ : celle de « Vue d'ensemble » (toute la ferme cadrée, marge de 10 %), vue de biais du côté de l'azimut de départ.
    const cadre = cadreDeScene();
    const rapport = cadre.width > 0 && cadre.height > 0 ? cadre.width / cadre.height : 1;
    const vueDepart = vueOuverture(pointsDeFerme(sceneRef.current), CHAMP_DEGRES, rapport, AZIMUT_DEPART, reserveEcran(cadre.height, barreRepliee()));
    const poseDepart = vueDepart?.pose ?? null;
    const distanceDepart = poseDepart === null ? rayon * 3 : Math.hypot(poseDepart.position.x - poseDepart.cible.x, poseDepart.position.y - poseDepart.cible.y, poseDepart.position.z - poseDepart.cible.z);
    const o: Orbite = orbiteRef.current ?? {
      azimut: vueDepart?.azimut ?? AZIMUT_DEPART,
      elevation: poseDepart === null ? ELEVATION_DEPART : Math.asin((poseDepart.position.y - poseDepart.cible.y) / distanceDepart),
      distance: distanceDepart,
      cible: poseDepart?.cible ?? centre,
    };
    orbiteRef.current = o;
    if (enVol.current === null) suiviRef.current.vol = false;
    const marquerGeste = (en: boolean): void => {
      if (hote === null) return;
      if (en) hote.dataset.geste = 'oui';
      else delete hote.dataset.geste;
    };

    const poseDeOrbite = (): Pose => {
      const horizontal = o.distance * Math.cos(o.elevation);
      return {
        position: { x: o.cible.x + horizontal * Math.sin(o.azimut), y: o.cible.y + o.distance * Math.sin(o.elevation), z: o.cible.z + horizontal * Math.cos(o.azimut) },
        cible: o.cible,
      };
    };
    const orbiteDepuis = (pose: Pose): void => {
      const dx = pose.position.x - pose.cible.x;
      const dy = pose.position.y - pose.cible.y;
      const dz = pose.position.z - pose.cible.z;
      const d = Math.hypot(dx, dy, dz);
      o.cible = pose.cible;
      if (d <= 0) return;
      o.distance = d;
      o.elevation = Math.min(ELEVATION_MAX, Math.max(ELEVATION_MIN, Math.asin(dy / d)));
      if (Math.hypot(dx, dz) > 1e-9) o.azimut = Math.atan2(dx, dz);
    };
    const appliquer = (pose: PoseVue): void => {
      const { camera } = lireEtat();
      const d = Math.hypot(pose.position.x - pose.cible.x, pose.position.y - pose.cible.y, pose.position.z - pose.cible.z);
      camera.position.set(pose.position.x, pose.position.y, pose.position.z);
      camera.lookAt(pose.cible.x, pose.cible.y, pose.cible.z);
      // T122c : au sol, un plan proche assez court pour ne pas trancher les plants voisins, et un champ plus large.
      camera.near = pose.champ === undefined ? Math.max(0.1, d / 100) : 0.08;
      const champ = pose.champ ?? CHAMP_DEGRES;
      if ('fov' in camera && camera.fov !== champ) {
        camera.fov = champ;
        toile.dataset.champ = String(champ);
      }
      camera.far = d * 4 + porteeRef.current * 2 + Math.hypot(pose.cible.x, pose.cible.z);
      camera.updateProjectionMatrix();
      suiviRef.current.cible = pose.cible;
      suiviRef.current.cameraAEcrire = true;
      // T117 (règle 6) : caméra loin (au-delà de 1,5 fois la vue d'ouverture), les noms disparaissent (la feuille de style lit `data-loin`).
      if (hote !== null) {
        const loin = nomsLisibles(d, distanceDepart) ? 'non' : 'oui';
        if (hote.dataset.loin !== loin) hote.dataset.loin = loin;
      }
    };
    const placer = () => {
      appliquer(marcheRef.current?.pose() ?? poseDeOrbite());
      invalider();
    };
    placer();

    const poseCourante = (): PoseVue => {
      const v = enVol.current;
      return v === null ? (marcheRef.current?.pose() ?? poseDeOrbite()) : poseDuVol(v);
    };
    /** T122c : au sol, ou en train d'en remonter : l'orbite n'écoute pas les gestes (elle figerait la vue près du sol). */
    const auSol = (): boolean => marcheRef.current !== null || enVol.current?.trajet !== undefined;
    /** Le geste de l'utilisateur reprend la main : le vol s'arrête là où il en est. */
    const arreterVol = () => {
      if (enVol.current === null) return;
      // Arrêté sur la dernière image montrée : rien ne saute sous le doigt.
      const a = suiviRef.current.affichee;
      const pose = a === null ? poseCourante() : { position: { x: a.camera.position.x, y: a.camera.position.y, z: a.camera.position.z }, cible: a.cible };
      enVol.current = null;
      suiviRef.current.vol = false;
      orbiteDepuis(pose);
      placer();
    };

    // T134 : l'heure du dernier geste, tap sur la toile ou clic sur un bouton : le vol se compte à partir de lui.
    let geste = -Infinity;
    const noterGeste = (e: Event): void => {
      geste = e.timeStamp;
    };
    const aller: Pilote = (cible) => {
      if (cible === null) {
        placer();
        return;
      }
      // T122b : rien ne recadre la vue pendant qu'un doigt la touche ; la demande attend qu'il se lève.
      if (pointeur !== null) {
        volDemande = cible;
        return;
      }
      // Toute la ferme : exactement la vue d'ouverture (meilleur azimut, cadrage sur les vrais coins) ; le reste, la boîte de la cible.
      const glisse = typeof cible === 'function' ? cible : null;
      const boite = typeof cible === 'function' || cible.sorte === 'ferme' ? null : boiteDe(sceneRef.current, cible);
      if (typeof cible !== 'function' && cible.sorte !== 'ferme' && boite === null) return;
      const depart = poseCourante();
      const dx = depart.position.x - depart.cible.x;
      const dz = depart.position.z - depart.cible.z;
      const direction = Math.hypot(dx, dz) > 1e-9 ? { x: dx, z: dz } : { x: Math.sin(o.azimut), z: Math.cos(o.azimut) };
      const cadre = cadreDeScene();
      const rapport = cadre.width > 0 && cadre.height > 0 ? cadre.width / cadre.height : 1;
      const avant = marcheRef.current;
      const arrivee = glisse !== null ? glisse(depart) : boite === null ? (vueOuverture(pointsDeFerme(sceneRef.current), CHAMP_DEGRES, rapport, AZIMUT_DEPART, reserveEcran(cadre.height, barreRepliee()))?.pose ?? null) : cadrage(boite, CHAMP_DEGRES, rapport, direction);
      if (arrivee === null) return;
      let vol = demarrerVol(depart, arrivee, mouvementReduit());
      const trajet = marcheRef.current?.trajet(depart, arrivee, vol.dureeMs);
      if (trajet !== undefined) vol = { ...vol, dureeMs: trajet.dureeMs };
      // Tout vol qui n'est pas du marcheur lui-même (une zone, la ferme, « À prévoir ») fait quitter le sol.
      if (avant !== null && marcheRef.current === avant) {
        marcheRef.current = null;
        avant.fin();
      }
      // Le fondu, lui, garde l'heure de son voile (./a-pied.css) : la caméra change de place quand l'écran est couvert.
      const maintenant = performance.now();
      enVol.current = { vol, trajet, debut: maintenant - (trajet?.fondu === true ? 0 : avanceAuDepart(maintenant - geste)), cible: typeof cible === 'function' ? '' : cible.sorte === 'ferme' ? 'ferme' : cible.id, images: 0 };
      suiviRef.current.vol = vol.dureeMs > 0;
      if (glisse === null) suiviRef.current.vols += 1;
      toile.dataset.vols = String(suiviRef.current.vols);
      // Le vol est annoncé tout de suite (pas à la prochaine image) : qui lit `data-vol` après le clic ne voit pas « non » par erreur.
      if (vol.dureeMs > 0) {
        toile.dataset.vol = 'oui';
        suiviRef.current.volEcrit = true;
      }
      invalider();
    };
    piloteRef.current = aller;

    imageDuVol.current = () => {
      const v = enVol.current;
      if (v === null) return;
      v.images += 1;
      const arrive = volArrive(v.vol.dureeMs, performance.now() - v.debut, v.images);
      const pose = arrive ? v.vol.arrivee : poseDuVol(v);
      appliquer(pose);
      if (arrive) {
        enVol.current = null;
        suiviRef.current.vol = false;
        suiviRef.current.volFinEnAttente = v.cible;
          orbiteDepuis(pose);
      } else {
        invalider();
      }
    };

    /** Clic sur la scène : la zone touchée par le rayon du pointeur (socle, planche ou serre), ou le bâtiment. */
    const cliquer = ({ x0, y0, cadre, camera }: Appui) => {
      if (cadre.width <= 0 || cadre.height <= 0) return;
      const { raycaster } = lireEtat();
      raycaster.setFromCamera(new Vector2(((x0 - cadre.left) / cadre.width) * 2 - 1, -(((y0 - cadre.top) / cadre.height) * 2 - 1)), camera);
      const touchee = boiteSousRayon(raycaster.ray.origin, raycaster.ray.direction, boitesRef.current);
      // T119 : d'abord la planche sous le doigt (./ChoixPlanche.tsx) ; sinon le vol, comme avant.
      if (toucherRef.current?.({ x: x0 - cadre.left, y: y0 - cadre.top, camera, cadre }, touchee) === true || touchee === null) return;
      // Une serre répond par sa zone ; un bâtiment qui n'abrite aucune zone vole vers lui-même.
      if (touchee.zoneId === '' && touchee.batimentId !== undefined) aller({ sorte: 'batiment', id: touchee.batimentId });
      else aller({ sorte: 'zone', id: touchee.zoneId });
    };

    let pointeur: Appui | null = null;
    let volDemande: Parameters<Pilote>[0] | null = null;
    const bas = (e: PointerEvent) => {
      if (!e.isPrimary || e.button !== 0 || auSol()) return;
      // Un clic (T29) est un appui relâché sans avoir glissé de plus que le seuil.
      pointeur = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, glisse: false, seuil: seuilDeGlisse(e.pointerType, e.isTrusted), cadre: toile.getBoundingClientRect(), camera: (suiviRef.current.affichee?.camera ?? lireEtat().camera).clone() };
      volDemande = null;
      arreterVol();
      toile.setPointerCapture(e.pointerId);
      surGlisse(true);
    };
    // T117 (règle 3) : le pincement se suit sur toute la scène, pas sur la seule toile : un doigt posé sur un nom, une pastille
    // ou un repère compte comme un doigt posé sur la ferme. Les doigts sont suivis à la capture (avant la cible), sans les consommer.
    const doigts = new Map<number, { x: number; y: number }>();
    let pince: { readonly ecart: number; readonly distance: number } | null = null;
    let apresPincement = false;
    const ecartDesDoigts = (): number => {
      const [a, b] = [...doigts.values()];
      return a === undefined || b === undefined ? 0 : Math.hypot(a.x - b.x, a.y - b.y);
    };
    const doigtPose = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' || auSol()) return;
      if (doigts.size === 0) apresPincement = false;
      doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (doigts.size !== 2) return;
      arreterVol();
      pince = { ecart: ecartDesDoigts(), distance: o.distance };
      apresPincement = true;
      // Le glissé d'un seul doigt s'arrête : deux doigts ne font plus tourner la vue.
      if (pointeur !== null) {
        pointeur = null;
        volDemande = null;
        surGlisse(false);
      }
      marquerGeste(true);
    };
    const doigtBouge = (e: PointerEvent) => {
      const d = doigts.get(e.pointerId);
      if (d === undefined) return;
      d.x = e.clientX;
      d.y = e.clientY;
      if (pince === null || doigts.size < 2) return;
      o.distance = distanceApresPincement(pince.distance, pince.ecart, ecartDesDoigts(), { min: Math.min(distanceDepart * 0.15, pince.distance), max: Math.max(distanceDepart * 3, pince.distance) });
      placer();
    };
    const doigtLeve = (e: PointerEvent) => {
      if (!doigts.delete(e.pointerId)) return;
      if (doigts.size < 2) pince = null;
      if (doigts.size === 0) marquerGeste(false);
    };
    // Un pincement qui finit sur un nom ne l'ouvre pas.
    const clicApresPincement = (e: MouseEvent) => {
      if (!apresPincement) return;
      apresPincement = false;
      e.stopPropagation();
      e.preventDefault();
    };
    const bouge = (e: PointerEvent) => {
      if (pointeur?.id !== e.pointerId) return;
      if (!pointeur.glisse) {
        // Sous le seuil, c'est encore un clic : la vue ne bouge pas.
        if (Math.hypot(e.clientX - pointeur.x0, e.clientY - pointeur.y0) <= pointeur.seuil) return;
        pointeur.glisse = true;
        arreterVol();
        marquerGeste(true);
      }
      o.azimut -= (e.clientX - pointeur.x) * RADIANS_PAR_PX;
      o.elevation = Math.min(ELEVATION_MAX, Math.max(ELEVATION_MIN, o.elevation + (e.clientY - pointeur.y) * RADIANS_PAR_PX));
      pointeur = { ...pointeur, x: e.clientX, y: e.clientY };
      placer();
    };
    const haut = (e: PointerEvent) => {
      if (pointeur?.id !== e.pointerId) return;
      noterGeste(e);
      const appui = pointeur;
      const demande = volDemande;
      pointeur = null;
      volDemande = null;
      surGlisse(false);
      if (doigts.size <= 1) marquerGeste(false);
      if (appui.glisse) return;
      if (demande !== null) aller(demande);
      // Un appui repris par le système (`pointercancel`) n'est pas un tap.
      else if (e.type === 'pointerup') cliquer(appui);
    };
    const molette = (e: WheelEvent) => {
      if (auSol()) return;
      e.preventDefault();
      arreterVol();
      o.distance = Math.min(Math.max(distanceDepart * 3, o.distance), Math.max(Math.min(distanceDepart * 0.15, o.distance), o.distance * Math.exp(e.deltaY * 0.001)));
      placer();
    };
    const actions: Readonly<Record<string, () => void>> = {
      ArrowLeft: () => {
        o.azimut += PAS_CLAVIER;
      },
      ArrowRight: () => {
        o.azimut -= PAS_CLAVIER;
      },
      ArrowUp: () => {
        o.elevation = Math.min(ELEVATION_MAX, o.elevation + PAS_CLAVIER);
      },
      ArrowDown: () => {
        o.elevation = Math.max(ELEVATION_MIN, o.elevation - PAS_CLAVIER);
      },
      '+': () => {
        o.distance = Math.max(Math.min(distanceDepart * 0.15, o.distance), o.distance * 0.85);
      },
      '-': () => {
        o.distance = Math.min(Math.max(distanceDepart * 3, o.distance), o.distance / 0.85);
      },
    };
    const touche = (e: KeyboardEvent) => {
      const action = Object.hasOwn(actions, e.key) ? actions[e.key] : undefined;
      if (action === undefined || auSol()) return;
      arreterVol();
      action();
      e.preventDefault();
      placer();
    };
    window.addEventListener('click', noterGeste, true);
    hote?.addEventListener('pointerdown', doigtPose, true);
    hote?.addEventListener('pointermove', doigtBouge, true);
    hote?.addEventListener('pointerup', doigtLeve, true);
    hote?.addEventListener('pointercancel', doigtLeve, true);
    hote?.addEventListener('click', clicApresPincement, true);
    toile.addEventListener('pointerdown', bas);
    toile.addEventListener('pointermove', bouge);
    toile.addEventListener('pointerup', haut);
    toile.addEventListener('pointercancel', haut);
    toile.addEventListener('wheel', molette, { passive: false });
    toile.addEventListener('keydown', touche);
    return () => {
      // Un vol interrompu par une toile refaite : la nouvelle s'ouvre à son arrivée.
      if (enVol.current !== null) orbiteDepuis(enVol.current.vol.arrivee);
      if (pointeur !== null) surGlisse(false);
      piloteRef.current = null;
      imageDuVol.current = null;
      window.removeEventListener('click', noterGeste, true);
      hote?.removeEventListener('pointerdown', doigtPose, true);
      hote?.removeEventListener('pointermove', doigtBouge, true);
      hote?.removeEventListener('pointerup', doigtLeve, true);
      hote?.removeEventListener('pointercancel', doigtLeve, true);
      hote?.removeEventListener('click', clicApresPincement, true);
      marquerGeste(false);
      toile.removeEventListener('pointerdown', bas);
      toile.removeEventListener('pointermove', bouge);
      toile.removeEventListener('pointerup', haut);
      toile.removeEventListener('pointercancel', haut);
      toile.removeEventListener('wheel', molette);
      toile.removeEventListener('keydown', touche);
    };
  }, [lireEtat, toile, invalider, rayon, centre, suiviRef, piloteRef, toucherRef, marcheRef, orbiteRef, surGlisse]);
  return null;
}

/**
 * T71 : la couche des plants, demandée dès l'évaluation du morceau 3D (avant même le montage de la
 * vue) : à l'ouverture, le module est déjà là et la lecture des cultures part aussitôt, comme quand
 * la couche était dans le morceau. Échec (hors ligne avant tout précache) : redemandée à la prochaine ouverture.
 */
let couchePlants: ReturnType<typeof demanderCouchePlants> | null = null;
function demanderCouchePlants() {
  return import('./couche-plants.ts');
}
function chargerCouchePlants(): ReturnType<typeof demanderCouchePlants> {
  couchePlants ??= demanderCouchePlants().catch((erreur: unknown) => {
    couchePlants = null;
    throw erreur;
  });
  return couchePlants;
}
void chargerCouchePlants().catch(() => undefined);

/** T71 : la couche des plants chargée (./couche-plants.ts) et les cultures lues de la base. */
interface CouchePlants {
  /** T59 : la scène selon l'option « Prévu / Réalisé » (planches et liste comme les plants). */
  readonly sceneSelonMode: typeof sceneSelonMode;
  readonly occupationsParPlanche: typeof occupationsParPlanche;
  /** T59 : les plants de la semaine (moteur de T32a), la suivante calculée d'avance pendant la lecture ; compte tous les calculs. */
  readonly avance: AvancePlants;
  readonly Plants: typeof Plants;
  readonly rendu: RenduPlants;
  /** T122a : les cultures au naturel. */
  readonly Cultures: typeof Cultures;
  readonly partages: typeof partagesDeLaSemaine;
  /** T146 : les supports des planches hors-sol. */
  readonly supports: typeof supportsDe;
  readonly naturel: RenduCultures;
  readonly cultures: CulturesLues;
}

/** Une erreur dans la 3D (shader, contexte) ne casse pas l'écran : retour à la 2D. */
class GardeErreur extends Component<{ readonly surErreur: () => void; readonly children: ReactNode }, { readonly erreur: boolean }> {
  override state = { erreur: false };
  static getDerivedStateFromError(): { erreur: boolean } {
    return { erreur: true };
  }
  override componentDidCatch(erreur: Error, info: ErrorInfo): void {
    console.error('Vue 3D arrêtée', erreur, info.componentStack);
    this.props.surErreur();
  }
  override render(): ReactNode {
    return this.state.erreur ? null : this.props.children;
  }
}

// ── Liste texte (alternative accessible) ─────────────────────────────────────────────────────

/** Une ligne de la liste : la mention de récolte (T32e, Q38) n'apparaît que quand la planche forme des fruits. */
const ElementListe = memo(function ElementListe({ id, code, culture, couleur, estompe, recolte }: { readonly id: string; readonly code: string; readonly culture: string | null; readonly couleur: string; readonly estompe: boolean; readonly recolte: string }) {
  const classes = [culture === null ? 'plan3d-vide' : '', estompe ? 'plan3d-estompe' : ''].filter((c) => c !== '').join(' ');
  const mention = mentionRecolte(recolte);
  return (
    <li data-testid="element-liste-3d" data-id={id} data-culture={culture ?? ''} data-estompe={estompe ? 'oui' : 'non'} data-recolte={recolte} className={classes === '' ? undefined : classes}>
      {/* T119 : au clavier aussi, la planche s'ouvre (./ChoixPlanche.tsx écoute ce bouton). */}
      <button type="button">
        <i aria-hidden="true" style={{ background: couleur }} />
        <span className="plan3d-code">{code}</span>
        <span className="plan3d-culture">{culture ?? 'vide'}</span>
        {mention !== null && <span className="plan3d-recolte">{mention}</span>}
      </button>
    </li>
  );
});

/** Une case à cocher de filtre : le nom accessible est le libellé, la valeur est lue par les tests. */
const CaseFiltre = memo(function CaseFiltre({
  testid,
  dimension,
  valeur,
  libelle,
  coche,
  couleur,
  surBascule,
}: {
  readonly testid: string;
  readonly dimension: DimensionFiltre;
  readonly valeur: string;
  readonly libelle: string;
  readonly coche: boolean;
  readonly couleur?: string;
  readonly surBascule: (dimension: DimensionFiltre, valeur: string) => void;
}) {
  return (
    <li>
      <label className="plan3d-case">
        <input
          type="checkbox"
          data-testid={testid}
          data-valeur={valeur}
          checked={coche}
          onChange={() => {
            surBascule(dimension, valeur);
          }}
        />
        {couleur !== undefined && <i aria-hidden="true" style={{ background: couleur }} />}
        <span>{libelle}</span>
      </label>
    </li>
  );
});

/** « Tout » et « Rien » d'une dimension de filtre. */
function BoutonsToutRien({ dimension, surTout, surRien }: { readonly dimension: DimensionFiltre; readonly surTout: (d: DimensionFiltre) => void; readonly surRien: (d: DimensionFiltre) => void }) {
  return (
    <span className="plan3d-toutrien">
      <button
        type="button"
        data-testid="filtre-tout-3d"
        data-dimension={dimension}
        onClick={() => {
          surTout(dimension);
        }}
      >
        Tout
      </button>
      <button
        type="button"
        data-testid="filtre-rien-3d"
        data-dimension={dimension}
        onClick={() => {
          surRien(dimension);
        }}
      >
        Rien
      </button>
    </span>
  );
}

// ── Vue ──────────────────────────────────────────────────────────────────────────────────────

/** Nom lu du type d'un bâtiment (liste texte). */
const NOMS_TYPES: Readonly<Record<BatimentScene['type'], string>> = {
  serre_tunnel: 'serre tunnel',
  serre_chapelle: 'serre à chapelles',
  hangar: 'hangar',
  local: 'local',
  chambre_froide: 'chambre froide',
  magasin: 'magasin',
  autre: 'bâtiment',
};

const ElementBatiment = memo(function ElementBatiment({ batiment, surAller }: { readonly batiment: BatimentScene; readonly surAller: (cible: CibleVol) => void }) {
  return (
    <li data-testid="element-batiment-3d" data-id={batiment.id} data-forme={batiment.forme}>
      <span className="plan3d-code">{batiment.nom}</span>
      <span className="plan3d-culture">{NOMS_TYPES[batiment.type]}</span>
      {batiment.zoneId === null && (
        <button
          type="button"
          data-testid="aller-batiment-3d"
          data-id={batiment.id}
          className="plan3d-bouton"
          onClick={() => {
            surAller({ sorte: 'batiment', id: batiment.id });
          }}
        >
          Aller à {batiment.nom}
        </button>
      )}
    </li>
  );
});

/** T122c : un morceau chargé par le relais ./abris-differees.ts ; introuvable (hors ligne avant tout précache), la 3D reste entière sans lui. */
const parRelais = <P,>(charger: (m: typeof import('./abris-differees.ts')) => Promise<{ default: (p: P) => ReactNode }>) =>
  lazy((): Promise<{ default: (p: P) => ReactNode }> => import('./abris-differees.ts').then(charger).catch(() => ({ default: () => null })));

/**
 * T57 : les vannes, chargées à la demande. Leur arrivée ne rend que ce composant, jamais la vue (un
 * rendu de la vue redessine la scène : la 3D au repos ne dessine aucune image). Morceau introuvable
 * (hors ligne avant tout précache) : la 3D reste entière, sans repères. Chargées par un relais
 * (./vannes-differees.ts) : la liste de leurs dépendances n'alourdit pas le morceau 3D.
 * T55 : le même morceau pose les repères « Ne pas récolter » (délai avant récolte) à la date du
 * curseur (`jour` : le lundi de la semaine montrée), dans la même couche que les vannes.
 */
const VannesDifferees = parRelais<ProprietesVannes3d>((m) => m.chargerVannes3d());

/**
 * T58 : les serres (repères, fiche d'un abri, filtre « Serres »), chargées à la demande par un
 * relais (./abris-differees.ts), comme les vannes ; seulement si un bâtiment abrite une zone. Leur
 * état arrive par `surEtatAbris` ; la vue ne se redessine que si un abri est ouvert, chauffé ou
 * voilé, ou si le filtre « Serres » est allumé.
 */
const AbrisDifferes = parRelais<ProprietesAbris3d>((m) => m.chargerAbris3d());

/** T117 : le bouton « Afficher » et sa liste, chargés à la demande (budget du morceau 3D) ; sans eux la ferme reste entière, seule. */
const Calques3d = parRelais<ProprietesCalques3d>((m) => m.chargerCalques3d());

/** T61 : le lieu de rangement et la planche d'une consigne, chargés à la demande (seulement avec une cible). */
const RangementDiffere = parRelais<ProprietesRangement3d>((m) => m.chargerRangement3d());

// T119 : toucher une planche (pointage, surbrillance, fiche), à part comme les serres ; sans lui, un tap vole vers la zone.
const ChoixDiffere = parRelais<ProprietesChoixPlanche>((m) => m.chargerChoixPlanche());

const APlacer = parRelais<ProprietesAPlacer>((m) => m.chargerAPlacer());

const TravauxDifferes = parRelais<ProprietesPanneauTravaux3d>((m) => m.chargerTravaux3d());

// T120 : le temps en mois et « À prévoir ».
const TempsDiffere = parRelais<ProprietesTemps3d>((m) => m.chargerTemps3d());

// `actions` : surPlanter, surArracher, surDicter, passées telles quelles à la fiche (octets comptés, T71).
export function Vue3d({ plan, surRetour, surEchec, surModifierPlan, gerant = false, porte, fermeId, utilisateurId, rangement = null, surFermerRangement, aMontrer, temps, ...actions }: ProprietesVue3d) {
  // T28k (Q36) : le gérant place la ferme aussi au téléphone, à tout écran.
  const peutModifier = gerant && surModifierPlan !== undefined;
  const sansPlacement = useMemo(() => fermeSansPlacement(plan), [plan]);
  const nbSemaines = plan.semaines.length;
  const [semaine, setSemaine] = useState(() => {
    const dite = aMontrer == null ? -1 : plan.semaines.findLastIndex((s) => s.lundi <= aMontrer.date);
    // T190 : saison finie sans relève : sa dernière semaine, ce qui est encore en terre.
    return Math.min(Math.max(0, nbSemaines - 1), dite < 0 ? (plan.semaineCourante ?? (temps?.avis?.finie === true ? nbSemaines - 1 : 0)) : dite);
  });
  const [premiereImage, setPremiereImage] = useState(false);
  // T59 : lecture de la saison (Lecture / Pause), à 1 ou 4 semaines par seconde ; arrêt en fin de saison.
  const [enLecture, setEnLecture] = useState(false);
  const [vitesse, setVitesse] = useState<VitesseDeroule>(VITESSE_DEROULE_PAR_DEFAUT);
  const lecteur = useRef<PiloteDeroule | null>(null);
  const arreterLecture = useCallback(() => {
    lecteur.current?.arreter();
    lecteur.current = null;
    setEnLecture(false);
  }, []);
  useEffect(
    () => () => {
      lecteur.current?.arreter();
      lecteur.current = null;
    },
    [],
  );
  // T77 : les plants sont posés (le bilan de la couche est arrivé) ; « prête » attend la couche (./pret-3d.ts).
  // Rattaché à la base et à la ferme où il a été constaté : autre ferme, autre base, il ne compte plus.
  const [plantsPosesPour, setPlantsPoses] = useState<{ readonly porte: typeof porte; readonly fermeId: typeof fermeId } | null>(null);
  const [echecPour, setCoucheEnEchec] = useState<{ readonly porte: typeof porte; readonly fermeId: typeof fermeId } | null>(null);
  const plantsPoses = plantsPosesPour?.porte === porte && plantsPosesPour?.fermeId === fermeId;
  const coucheEnEchec = echecPour?.porte === porte && echecPour?.fermeId === fermeId;
  /** Dernière zone choisie par « Aller à » : citée dans l'encart, que les lecteurs d'écran annoncent (T28g). */
  const [zoneChoisie, setZoneChoisie] = useState<string | null>(null);
  const idListe = useId();
  const idBatiments = useId();
  const idPanneau = useId();
  /** T37b : au téléphone, légende, filtres et liste des planches sont derrière « Filtres » (fermé à l'ouverture) ; sur ordinateur, toujours affichés. */
  const [filtresOuverts, setFiltresOuverts] = useState(false);
  // T117 : la ferme s'ouvre seule ; la liste « Afficher » (retenue sur l'appareil) y pose noms, travaux, vannes, arrosage et chauffage.
  const [calques, setCalques] = useState<Calques>(lireCalques);
  const changerCalques = useCallback((c: Calques) => {
    setCalques(c);
    ecrireCalques(c);
  }, []);
  const familles = calques.familles === true;
  const [emplacements, setEmplacements] = useState<EmplacementsCalques>({ vannes: null, etat: null });
  // T117 : au téléphone, la barre des commandes et le panneau des travaux se replient en une ligne fine (dépliés, comme avant).
  const [replie, setReplie] = useState(true);

  // Géométrie : posée par le plan seul (la semaine ne change que les couleurs).
  const geometrie = useMemo(() => (nbSemaines === 0 ? null : versScene(plan, 0)), [plan, nbSemaines]);
  const semaineBornee = Math.min(semaine, Math.max(0, nbSemaines - 1));
  const lancerLecture = useCallback(() => {
    lecteur.current?.arreter();
    lecteur.current = piloterLecture({
      horloge: HORLOGE_LECTURE,
      semaine: semaineBornee,
      nbSemaines,
      vitesse,
      surSemaine: (s) => {
        performance.mark(MARQUE_LECTURE, { detail: { semaine: s } });
        setSemaine(s);
      },
      surFin: () => {
        lecteur.current = null;
        setEnLecture(false);
      },
    });
    setEnLecture(lecteur.current !== null);
  }, [semaineBornee, nbSemaines, vitesse]);
  // T59 : la scène de la semaine recolore la géométrie, sans refaire placements ni rangements (lecture fluide).
  const sceneBrute = useMemo(() => (geometrie === null ? null : sceneDeLaSemaine(geometrie, plan, semaineBornee)), [geometrie, plan, semaineBornee]);
  // T111 : la brume, les ombres et la prairie vont jusqu'au décor ; le cadrage reste sur la ferme (`rayon`).
  const portee = useMemo(() => (geometrie === null ? 1 : porteeDe(geometrie)), [geometrie]);
  const { centre, rayon } = useMemo(() => (geometrie === null ? { centre: { x: 0, y: 0, z: 0 }, rayon: 1 } : empriseDe(geometrie)), [geometrie]);

  // Plants (T32b) : ce que la 3D lit en plus du plan, une fois, en lecture seule ; sans lui, pas de plants.
  // T71 : la couche des plants (lecture, calcul, rendu, moteur de croissance) se charge à la demande, à
  // l'ouverture (précachée : hors ligne aussi), hors du morceau 3D : les plants ne se dessinent de toute
  // façon qu'après la lecture de la base. Module et cultures arrivent ensemble : un seul rendu de la vue.
  const [couche, setCouche] = useState<CouchePlants | null>(null);
  useEffect(() => {
    if (porte === undefined || fermeId === undefined) return undefined;
    let actif = true;
    let arreter = (): void => undefined;
    const depuis = (plan.semaines[0]?.lundi ?? '') as DateCalendaire | '';
    chargerCouchePlants()
      .then(async (m) => {
        // T146 : relues quand une récolte est saisie ; les récoltes d'avant la période affichée ne comptent pas.
        const fin = await m.suivreCultures(porte, fermeId, depuis, (cultures) => {
          if (!actif) return;
          // Le rendu des plants est créé une fois par ouverture, gardé quand le plan est relu.
          setCoucheEnEchec(null);
          setCouche((avant) => ({ sceneSelonMode: m.sceneSelonMode, occupationsParPlanche: m.occupationsParPlanche, avance: avant?.avance ?? new m.AvancePlants(), Plants: m.Plants, rendu: avant?.rendu ?? new m.RenduPlants(), Cultures: m.Cultures, partages: m.partagesDeLaSemaine, supports: m.supportsDe, naturel: avant?.naturel ?? new m.RenduCultures(), cultures }));
        });
        if (actif) arreter = fin;
        else fin();
      })
      .catch((erreur: unknown) => {
        console.error('Plants 3D : lecture impossible', erreur);
        if (actif) setCoucheEnEchec({ porte, fermeId });
      });
    return () => {
      actif = false;
      arreter();
    };
  }, [porte, fermeId, plan]);
  const lundi = plan.semaines[semaineBornee]?.lundi;
  // T100 : le vrai soleil de la ferme, « Maintenant » ou à l'heure du curseur (la même d'une semaine à l'autre).
  const soleil = useSoleil(porte, fermeId, lundi);
  const lumiere = soleil.lumiere;
  const ciel = useMemo(() => cielDe(lumiere), [lumiere]);
  // T59 : « Prévu seul » ignore les dates réelles ; par défaut, elles remplacent les prévues (T32a).
  const [prevuSeul, setPrevuSeul] = useState(false);
  const mode: ModeDates = prevuSeul ? 'prevu' : 'realise';
  const occupations = useMemo(() => (couche === null ? null : couche.occupationsParPlanche(plan)), [couche, plan]);
  // « Prévu seul » : planches et liste texte suivent la même source que les plants (aucune contradiction).
  const scene = useMemo(
    () => (sceneBrute === null || couche === null || occupations === null || lundi === undefined ? sceneBrute : couche.sceneSelonMode(sceneBrute, plan, occupations, couche.cultures, lundi as DateCalendaire, mode)),
    [sceneBrute, couche, occupations, plan, lundi, mode],
  );
  const entree = useMemo(
    () => (scene === null || couche === null || occupations === null || lundi === undefined ? null : { scene, occupations, cultures: couche.cultures, jour: lundi as DateCalendaire, mode }),
    [scene, couche, occupations, lundi, mode],
  );
  // Un seul calcul de croissance par semaine affichée (ou par changement d'option ou de données), jamais à chaque image.
  // Pendant la lecture, la semaine a souvent été calculée d'avance (au repos) : reprise telle quelle, sans
  // effet de bord sur l'avance (un second appel, en StrictMode, rend le même tableau sans recalcul).
  const plants = useMemo<readonly (PlantsPlanche | null)[] | null>(() => (entree === null || couche === null ? null : couche.avance.plantsPour(entree)), [entree, couche]);
  const partages = useMemo(() => (entree === null || couche === null || familles ? null : couche.partages(entree)), [entree, couche, familles]);
  const supports = useMemo(() => (scene === null || couche === null || plants === null ? null : couche.supports(scene, plants, couche.cultures.horsSol, couche.cultures.pains)), [scene, couche, plants]);
  // T59 : pendant la lecture, la semaine suivante se calcule quand le navigateur est au repos, pas au changement de semaine.
  useEffect(() => {
    if (!enLecture || couche === null || occupations === null || geometrie === null) return undefined;
    const suivante = semaineBornee + 1;
    const lundiSuivant = plan.semaines[suivante]?.lundi;
    if (lundiSuivant === undefined) return undefined;
    return auRepos(() => {
      const jour = lundiSuivant as DateCalendaire;
      const e = { scene: couche.sceneSelonMode(sceneDeLaSemaine(geometrie, plan, suivante), plan, occupations, couche.cultures, jour, mode), occupations, cultures: couche.cultures, jour, mode };
      const prets = couche.avance.preparer(e);
      // T132 : les partages et l'aspect des cultures aussi.
      if (!familles) couche.naturel.prevoir(e.scene, prets, couche.partages(e));
    });
  }, [enLecture, couche, occupations, geometrie, plan, semaineBornee, mode, familles]);
  const rendu = couche?.rendu ?? null;
  // T59 : les vrais calculs de plants depuis l'ouverture (préparés d'avance et faits sur place), lus par l'e2e ; écrits sans rendu.
  const vueRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (plants === null || couche === null) return;
    if (vueRef.current !== null) vueRef.current.dataset.calculsPlants = String(couche.avance.total);
  }, [plants, couche]);
  const prete = vueEstPrete({ premiereImage, couche: etatDeLaCouche({ aUneBase: porte !== undefined && fermeId !== undefined, chargee: couche !== null, echec: coucheEnEchec, montable: plants !== null }), plantsPoses });

  // Travaux du jour (T37) : les tâches de l'écran Aujourd'hui, relues quand la base change (le plan se relit à chaque écriture), en lecture seule.
  // Le moteur de l'écran Aujourd'hui se charge à part, à l'ouverture (précaché : hors ligne aussi), pour ne pas alourdir le morceau 3D.
  // T37b : les tâches cochées et pas encore relues (masques de l'écran) en sont retirées, reprises à chaque changement des masques.
  // Les fonctions du module, pas le module lui-même : garder l'espace de noms ajouterait un utilitaire au JavaScript de démarrage.
  const [travauxLus, setTravauxLus] = useState<{ readonly calculer: typeof travauxDuJour3d; readonly visibles: typeof tachesVisibles; readonly pour: typeof pourDe; readonly lecture: LectureTravaux } | null>(null);
  // T60 : « Mes travaux » ou « Tous », tel que choisi dans l'écran Aujourd'hui (null : le rôle décide).
  const [modeEquipe, setModeEquipe] = useState<ModeEquipe | null>(null);
  const [erreurTravaux, setErreurTravaux] = useState(false);
  const [masques, setMasques] = useState<Masques | null>(null);
  const [toutVoir, setToutVoir] = useState(false);
  useEffect(() => {
    if (porte === undefined || fermeId === undefined) return undefined;
    let actif = true;
    let arreter = (): void => undefined;
    import('./travaux.ts')
      .then(async (m) => {
        if (actif) {
          arreter = m.suivreMasques(porte, fermeId, () => {
            setMasques(m.masquesDe(porte, fermeId));
            setToutVoir(m.toutVoirDe(porte, fermeId));
            setModeEquipe(m.modeEquipeDe(porte, fermeId));
          });
          setMasques(m.masquesDe(porte, fermeId));
          setToutVoir(m.toutVoirDe(porte, fermeId));
          setModeEquipe(m.modeEquipeDe(porte, fermeId));
        }
        const lecture = await m.lireTravaux(porte, fermeId, m.jourDuTelephone(), undefined, utilisateurId);
        if (!actif) return;
        setTravauxLus({ calculer: m.travauxDuJour3d, visibles: m.tachesVisibles, pour: m.pourDe, lecture });
        // T148 : un ouvrier ouvre la 3D sur ses travaux.
        if (m.ouvreSurSesTravaux(lecture)) setCalques((c) => ({ ...c, travaux: true }));
        setErreurTravaux(false);
      })
      .catch((erreur: unknown) => {
        console.error('Travaux du jour 3D : lecture impossible', erreur);
        if (actif) setErreurTravaux(true);
      });
    return () => {
      actif = false;
      arreter();
    };
  }, [porte, fermeId, plan, utilisateurId]);
  const [travailActif, setTravailActif] = useState<number | null>(null);
  const jour = useMemo<TravauxDuJour3d>(
    () =>
      geometrie === null || travauxLus === null || masques === null
        ? { travaux: [], pastilles: [] }
        : travauxLus.calculer(travauxLus.visibles(travauxLus.lecture, masques, toutVoir), geometrie, travauxLus.pour(travauxLus.lecture, modeEquipe)),
    [travauxLus, masques, toutVoir, geometrie, modeEquipe],
  );
  const pastillesDessinees = useMemo<readonly PastilleDessinee[]>(() => jour.pastilles.map((pastille) => ({ pastille, retard: jour.travaux.some((t) => t.planche === pastille.planche && t.enRetard) })), [jour]);
  const couchePastilles = useRef<HTMLDivElement>(null);
  // T117 : les pastilles ne se posent que si le calque « Travaux » est coché.
  const pastillesAffichees = useMemo<readonly PastilleDessinee[]>(() => (calques.travaux ? pastillesDessinees : []), [calques.travaux, pastillesDessinees]);
  const pastillesRef = useRef(pastillesAffichees);
  const derniereCamera = useRef<CameraThree | null>(null);
  const derniereTaille = useRef<{ readonly width: number; readonly height: number } | null>(null);
  const plancheActive = travailActif === null ? null : (jour.travaux.find((t) => t.rang === travailActif)?.planche ?? null);

  // Vannes (T57) : chargées à part du morceau 3D (VannesDifferees) ; leurs repères sont posés sur la toile comme les pastilles.
  // Seule une coloration active (filtre « Irrigation », vanne choisie) redessine la vue : les repères arrivés de la base sont posés sans rendu.
  const [coloration, setColoration] = useState<{ readonly colorer: EtatVannes3d['colorer'] } | null>(null);
  // T61 : repères du rangement (lieu, planche) et mise en évidence de la planche, par-dessus les vannes.
  const [colorationRangement, setColorationRangement] = useState<{ readonly colorer: EtatRangement3d['colorer'] } | null>(null);
  const coucheRangement = useRef<HTMLDivElement>(null);
  const reperesRangement = useRef<readonly PointPose[]>([]);
  // T61 : étiquettes à la demande (chemins nommés, bâtiments), posées sur la toile comme les pastilles.
  const coucheEtiquettes = useRef<HTMLDivElement>(null);
  const pointsEtiquettes = useRef<readonly PointPose[]>([]);
  const etiquettesOuvertes = calques.noms;
  const coucheVannes = useRef<HTMLDivElement>(null);
  const reperesRef = useRef<readonly PointPose[]>([]);
  const colorationActive = useRef(false);
  // T58 : serres (repères posés sur la toile ; ouvertures et filtre « Serres » posés sur la scène).
  const coucheAbris = useRef<HTMLDivElement>(null);
  const reperesAbris = useRef<readonly PointPose[]>([]);
  const [abris, setAbris] = useState<Pick<EtatAbris3d, 'poser' | 'colorer' | 'filtre'> | null>(null);
  const abrisActifs = useRef(false);

  // Filtres (T27b) : état local à la vue, jamais écrit ni stocké ; tout est coché à chaque ouverture.
  const [filtres, setFiltres] = useState<FiltresScene>(FILTRES_TOUT);
  const options = useMemo(() => (scene === null ? { familles: [], cultures: [], zones: [] } : optionsFiltres(scene)), [scene]);
  const filtreeBrute = useMemo(() => (scene === null ? null : appliquerFiltres(scene, filtres)), [scene, filtres]);
  // T57 : filtre « Irrigation » et planches de la vanne choisie, posés sur la scène filtrée.
  const filtree = useMemo(() => {
    if (filtreeBrute === null) return null;
    const f = coloration === null ? filtreeBrute : coloration.colorer(filtreeBrute);
    const g = colorationRangement === null ? f : colorationRangement.colorer(f);
    // T58 : filtre « Serres » (filtre éteint : la scène reçue elle-même).
    return abris === null ? g : abris.colorer(g);
  }, [filtreeBrute, coloration, colorationRangement, abris]);
  // T132 : lues au clic, pour que les cases ne se refassent pas toutes à chaque semaine.
  const optionsRef = useRef(options);
  useLayoutEffect(() => {
    optionsRef.current = options;
  }, [options]);
  const basculer = useCallback((dimension: DimensionFiltre, valeur: string) => {
    const o = optionsRef.current;
    setFiltres((f) => basculerFiltre(f, dimension, valeur, dimension === 'zones' ? o.zones.map((z) => z.id) : o[dimension]));
  }, []);
  const toutCocher = useCallback((dimension: DimensionFiltre) => {
    setFiltres((f) => cocherTout(f, dimension));
  }, []);
  const toutDecocher = useCallback((dimension: DimensionFiltre) => {
    setFiltres((f) => cocherRien(f, dimension));
  }, []);
  const estCoche = (dimension: DimensionFiltre, valeur: string): boolean => filtres[dimension]?.has(valeur) ?? true;

  const suivi = useRef<Suivi>({ rendus: 0, premiere: false, semaineEnAttente: null, filtreEnAttente: null, geometries: 0, glisse: false, dernier: -1, intervalles: [], cible: { x: 0, y: 0, z: 0 }, affichee: null, vol: false, volEcrit: false, cameraAEcrire: true, vols: 0, volFinEnAttente: null, plantsEnAttente: null });
  const surEchecRef = useRef(surEchec);
  useLayoutEffect(() => {
    surEchecRef.current = surEchec;
  }, [surEchec]);

  const baseRef = useRef({ porte, fermeId });
  useLayoutEffect(() => {
    baseRef.current = { porte, fermeId };
  }, [porte, fermeId]);

  // T101 : la qualité (Champ ou Belle) : mesurée au premier lancement, repliée si la vue rame, choisie à la main sinon.
  const qualite = useQualite3d(prete);
  const noterImageRef = useRef(qualite.noterImage);
  const qualiteRef = useRef(qualite);
  useLayoutEffect(() => {
    qualiteRef.current = qualite;
  }, [qualite]);

  // T122b : la toile, son contexte WebGL et sa définition (./toile-3d.ts).
  const toileRef = useRef<HTMLCanvasElement>(null);
  const cielRef = useRef<HTMLDivElement>(null);
  const surErreur = useCallback(() => {
    surEchecRef.current(MESSAGE_ERREUR);
  }, []);
  const { racine, configuree, cle: cleToile, imageDessinee, noterDoigt } = useToile3d(toileRef, CHAMP_DEGRES, qualite, surErreur);
  const imageDessineeRef = useRef(imageDessinee);

  // T119 : ce qu'un tap franc déclenche, et la planche allumée (posés par ./ChoixPlanche.tsx).
  const toucher = useRef<Toucher | null>(null);
  const marcheur = useRef<Marcheur | null>(null);
  const orbite = useRef<Orbite | null>(null);
  const [surbrillance, setSurbrillance] = useState<ReactNode>(null);
  // T120 : les planches à prévoir, marquées dans la scène (./Temps3d.tsx).
  const [marquage, setMarquage] = useState<ReactNode>(null);
  // T59 : toucher le temps reprend la main, la lecture se met en pause.
  const allerSemaine = useCallback(
    (n: number) => {
      arreterLecture();
      setSemaine(n);
    },
    [arreterLecture],
  );
  const surImage = useCallback((etat: RootState) => {
    const { gl, camera, size, invalidate } = etat;
    const s = suivi.current;
    imageDessineeRef.current(etat);
    derniereCamera.current = camera;
    derniereTaille.current = size;
    // Taille de la toile lue par fiber (T37b) : aucune lecture de mise en page à chaque image.
    if (couchePastilles.current !== null) placerPastilles(couchePastilles.current, camera, size.width, size.height, pastillesRef.current);
    if (coucheVannes.current !== null) placerPastilles(coucheVannes.current, camera, size.width, size.height, reperesRef.current);
    if (coucheAbris.current !== null) placerPastilles(coucheAbris.current, camera, size.width, size.height, reperesAbris.current);
    if (coucheRangement.current !== null) placerPastilles(coucheRangement.current, camera, size.width, size.height, reperesRangement.current);
    if (coucheEtiquettes.current !== null) placerPastilles(coucheEtiquettes.current, camera, size.width, size.height, pointsEtiquettes.current);
    s.rendus += 1;
    const ds = gl.domElement.dataset;
    ds.rendus = String(s.rendus);
    // T122b : une image demandée par une animation compte comme celle du geste si la caméra a bougé.
    s.affichee ??= { camera: camera.clone(), cible: s.cible };
    s.affichee.camera.copy(camera);
    s.affichee.cible = s.cible;
    const voulue = imageANoter() || s.cameraAEcrire;
    // La caméra (T29), lue par les tests et, plus tard, par la voix : réécrite seulement quand elle a bougé, par gabarit.
    if (s.cameraAEcrire) {
      const { x, y, z } = camera.position;
      const c = s.cible;
      // T122c : au champ du moment, plus large au sol ; tête levée, le ciel couvre tout.
      // T122b : le ciel glisse avec l'horizon de la caméra ; quand elle plonge, il est entièrement hors de l'écran et ne se compose plus.
      const pose = `translateY(${(Math.min(1, Math.max(0, horizonEcran(camera.position, c, Math.hypot(x - c.x, z - c.z), 'fov' in camera ? camera.fov : CHAMP_DEGRES))) * 100 - 100).toFixed(1)}%)`;
      if (cielRef.current !== null && cielRef.current.style.transform !== pose) cielRef.current.style.transform = pose;
      ds.camera = `{"position":{"x":${String(x)},"y":${String(y)},"z":${String(z)}},"cible":{"x":${String(c.x)},"y":${String(c.y)},"z":${String(c.z)}}}`;
      s.cameraAEcrire = false;
    }
    if (s.plantsEnAttente !== null) {
      const b = s.plantsEnAttente;
      ds.plants = String(b.plants);
      ds.formesPlants = String(b.formes);
      ds.fruits = String(b.fruits);
      ds.balises = String(b.balises);
      ds.lignesRangs = String(b.lignesRangs);
      ds.activeEnDetail = b.activeEnDetail === null ? '' : b.activeEnDetail ? 'oui' : 'non';
      ds.hauteursPlants = b.hauteurs;
      ds.semainePlants = String(b.semaine);
      s.plantsEnAttente = null;
      setPlantsPoses(baseRef.current);
    }
    if (s.volEcrit !== s.vol) {
      ds.vol = s.vol ? 'oui' : 'non';
      s.volEcrit = s.vol;
    }
    if (s.volFinEnAttente !== null) {
      performance.mark(MARQUE_VOL_FIN, { detail: { cible: s.volFinEnAttente } });
      s.volFinEnAttente = null;
    }
    if (!s.premiere) {
      s.premiere = true;
      performance.mark(MARQUE_AFFICHEE);
      setPremiereImage(true);
    }
    if (s.semaineEnAttente !== null) {
      performance.mark(MARQUE_SEMAINE, { detail: { semaine: s.semaineEnAttente } });
      s.semaineEnAttente = null;
    }
    if (s.filtreEnAttente !== null) {
      performance.mark(MARQUE_FILTRE, { detail: { estompes: s.filtreEnAttente } });
      s.filtreEnAttente = null;
    }
    if (s.glisse) {
      const t = performance.now();
      if (s.dernier >= 0) s.intervalles.push(t - s.dernier);
      s.dernier = t;
    }
    noterImageRef.current(invalidate, voulue);
  }, []);

  const surEtatVannes = useCallback((e: EtatVannes3d) => {
    reperesRef.current = e.reperes;
    const taille = derniereTaille.current;
    if (coucheVannes.current !== null && derniereCamera.current !== null && taille !== null) placerPastilles(coucheVannes.current, derniereCamera.current, taille.width, taille.height, e.reperes);
    // Aucun état touché tant que rien n'est ni n'était coloré : pas de rendu, pas d'image.
    // `actif` : filtre « Irrigation », vanne choisie, ou planche sous délai avant récolte (T55).
    const active = e.actif;
    if (!active && !colorationActive.current) return;
    colorationActive.current = active;
    setColoration(active ? { colorer: e.colorer } : null);
  }, []);
  const surEtatAbris = useCallback((e: EtatAbris3d) => {
    reperesAbris.current = e.reperes;
    const taille = derniereTaille.current;
    if (coucheAbris.current !== null && derniereCamera.current !== null && taille !== null) placerPastilles(coucheAbris.current, derniereCamera.current, taille.width, taille.height, e.reperes);
    // Aucun rendu tant que rien n'est ni n'était à dessiner : ni ouvrant, ni porte ouverte, ni filtre.
    const actifs = e.filtre || [...e.etats.values()].some((x) => x.ouvertures.lateraux || x.ouvertures.faitage || x.ouvertures.portes || x.ouvertures.chauffage || x.ouvertures.voile);
    if (!actifs && !abrisActifs.current) return;
    abrisActifs.current = actifs;
    setAbris(actifs ? { poser: e.poser, colorer: e.colorer, filtre: e.filtre } : null);
  }, []);
  // T58 : bâtiments dessinés avec leurs ouvertures, et la teinte du filtre « Serres » de chaque bâtiment.
  const batimentsDessines = useMemo(() => (geometrie === null || abris === null ? geometrie : abris.poser(geometrie)), [geometrie, abris]);
  const couleursSerres = useMemo(() => (abris === null || !abris.filtre || filtree === null ? null : new Map(filtree.batiments.map((b) => [b.id, b.couleur]))), [abris, filtree]);
  const abritees = useMemo(() => geometrie?.batiments.some((b) => b.zoneId !== null) ?? false, [geometrie]);
  // T117 : un abri a déjà son nom (le repère de la serre) : son étiquette de bâtiment ferait double emploi et se superposerait.
  const abrisNommes = porte !== undefined && fermeId !== undefined;
  const etiquettes = useMemo(() => {
    if (geometrie === null) return [];
    const avecAbri = new Set(abrisNommes ? geometrie.batiments.filter((b) => b.zoneId !== null).map((b) => b.id) : []);
    return etiquettesScene(geometrie).filter((e) => !(e.sorte === 'batiment' && avecAbri.has(e.id)));
  }, [geometrie, abrisNommes]);
  // Étiquettes ouvertes ou fermées : replacées tout de suite (nouvelle liste, pour que la pose ne soit pas sautée).
  useLayoutEffect(() => {
    // T113 : l'étiquette d'un bâtiment se pose au-dessus de son toit, jamais dessus.
    const hauteurs = etiquettesOuvertes ? new Map((geometrie?.batiments ?? []).map((b) => [b.id, b.hauteur])) : null;
    pointsEtiquettes.current = hauteurs !== null ? etiquettes.map((e) => { const h = e.sorte === 'batiment' ? hauteurs.get(e.id) : undefined; return { pastille: h === undefined ? { x: e.x, z: e.z } : { x: e.x, z: e.z, hauteur: h + 0.3 } }; }) : [];
    const taille = derniereTaille.current;
    if (coucheEtiquettes.current !== null && derniereCamera.current !== null && taille !== null) placerPastilles(coucheEtiquettes.current, derniereCamera.current, taille.width, taille.height, pointsEtiquettes.current);
  }, [etiquettes, etiquettesOuvertes, geometrie]);
  const surEtatRangement = useCallback((e: EtatRangement3d) => {
    reperesRangement.current = e.points;
    const taille = derniereTaille.current;
    if (coucheRangement.current !== null && derniereCamera.current !== null && taille !== null) placerPastilles(coucheRangement.current, derniereCamera.current, taille.width, taille.height, e.points);
    setColorationRangement((c) => (e.evidence === null ? (c === null ? c : null) : { colorer: e.colorer }));
  }, []);
  /** Donné par la caméra : les boutons de la liste s'en servent pour voler vers une zone (T29). */
  const pilote = useRef<Pilote | null>(null);
  const aller = useCallback((cible: CibleVol) => {
    pilote.current?.(cible);
  }, []);
  // Les pastilles changent (autre jour, autre plan) : replacées tout de suite avec la dernière caméra, sans attendre une image.
  useLayoutEffect(() => {
    pastillesRef.current = pastillesAffichees;
    const taille = derniereTaille.current;
    if (couchePastilles.current !== null && derniereCamera.current !== null && taille !== null) {
      placerPastilles(couchePastilles.current, derniereCamera.current, taille.width, taille.height, pastillesAffichees);
      // T114 : les noms de bâtiments évitent les pastilles : ils sont replacés juste après elles.
      if (coucheAbris.current !== null) placerPastilles(coucheAbris.current, derniereCamera.current, taille.width, taille.height, reperesAbris.current);
    }
  }, [pastillesAffichees]);

  // Un travail choisi (tap d'une ligne, « Suivant ») : la caméra vole vers sa planche, qui est mise en évidence.
  const choisirTravail = useCallback(
    (rang: number) => {
      const planche = jour.travaux.find((t) => t.rang === rang)?.planche;
      if (planche === undefined || planche === null) return;
      setTravailActif(rang);
      aller({ sorte: 'planche', id: planche });
    },
    [jour, aller],
  );

  // Couleurs posées : la marque « semaine » ou « filtre » suit à l'image suivante (pas la première).
  const couleursPosees = useRef(false);
  const surCouleurs = useCallback((r: Recoloration) => {
    if (toileRef.current !== null) toileRef.current.dataset.estompes = String(r.estompes);
    if (couleursPosees.current) {
      if (r.semaineChangee) suivi.current.semaineEnAttente = r.semaine;
      else if (r.filtresChanges) suivi.current.filtreEnAttente = r.estompes;
    }
    couleursPosees.current = true;
  }, []);

  // Plants posés (T32b) : écrits sur la toile à l'image suivante, avec le compte de ce qui est dessiné.
  const surBilan = useCallback((b: BilanPlants) => {
    suivi.current.plantsEnAttente = b;
  }, []);

  // Matrices des planches posées (plan ou semaine, jamais un filtre) : compteur lu par les tests.
  const surGeometrie = useCallback(() => {
    suivi.current.geometries += 1;
    if (toileRef.current !== null) toileRef.current.dataset.geometries = String(suivi.current.geometries);
  }, []);

  // Navigation trop lente (médiane des intervalles d'un glissé) : retour à la 2D.
  const surGlisse = useCallback((enCours: boolean) => {
    const s = suivi.current;
    noterDoigt(enCours);
    s.glisse = enCours;
    s.dernier = -1;
    if (enCours) {
      s.intervalles = [];
      return;
    }
    const tries = [...s.intervalles].sort((a, b) => a - b);
    const mediane = tries[Math.floor(tries.length / 2)] ?? 0;
    if (tries.length >= IMAGES_JUGEES && mediane > INTERVALLE_TROP_LENT_MS) {
      // T122b : trop lent en « Belle », on allège d'abord ; le retour au plan est pour « Champ », ou un choix manuel.
      const q = qualiteRef.current;
      if (q.qualite === 'belle' && q.reglage === 'auto') q.replier();
      else surEchecRef.current(MESSAGE_TROP_LENTE);
    }
  }, [noterDoigt]);

  // Première image trop lente à venir : retour à la 2D.
  useEffect(() => {
    const minuterie = setTimeout(() => {
      if (!suivi.current.premiere) surEchecRef.current(MESSAGE_TROP_LENTE);
    }, DELAI_PREMIERE_IMAGE_MS);
    return () => {
      clearTimeout(minuterie);
    };
  }, []);

  // Ce que le pointeur peut toucher : les socles (au ras du sol) et les planches telles que dessinées.
  const boites = useMemo<readonly BoiteZone[]>(() => {
    if (filtree === null) return [];
    return [
      ...boitesDeScene(filtree, EPAISSEUR_SOCLE),
      ...filtree.volumes.map((v) => ({ zoneId: v.zoneId, ...boite(v, v.longueur, v.largeur, 0, v.hauteurRendue) })),
    ];
  }, [filtree]);

  const nbVolumes = geometrie?.volumes.length ?? 0;
  // T118 : les véhicules et les éclairages de nuit (graine fixe par ferme : mêmes trajets à chaque ouverture).
  // Le morceau de la ferme animée se charge après la première image (le morceau de la vue garde son budget de poids).
  const [animee, setAnimee] = useState<FermeAnimee | null>(null);
  // T128 : les toits en verre sont à l'écran ; d'ici là, ces serres restent sous bâche.
  const [toiture, setToiture] = useState(false);
  const [sansAnimation, setSansAnimation] = useState(false);
  const [routesSimples, cheminsSimples] = useMemo(() => [true, false].map((route) => (sansAnimation && geometrie !== null ? bandesSimples(geometrie, route) : [])) as [PanneauOuvert[], PanneauOuvert[]], [sansAnimation, geometrie]);
  useEffect(() => {
    if (!premiereImage) return undefined;
    let actif = true;
    chargerFermeAnimee()
      .then((m) => {
        if (actif) setAnimee(m);
      })
      .catch(() => {
        // Sans le morceau (hors ligne avant tout précache), ni véhicules, ni éclairages, ni décor : les routes et les chemins, eux, restent.
        if (actif) setSansAnimation(true);
      });
    return () => {
      actif = false;
    };
  }, [premiereImage]);
  // Le moteur de trajets n'est relancé que si les chemins, les emprises ou la graine changent, et la vue fermée l'arrête (./ferme-vivante-hook.ts).
  const { ferme: fermePrete, circulation, eclairages } = useFermeVivante(animee, geometrie, fermeId ?? 'ferme', auRepos);
  const nbVehicules = calques.circulation ? circulation.vehicules.length : 0;
  // T135 : la toile ne les annonce qu'une fois à l'écran.
  const [animationMontree, setAnimationMontree] = useState(false);
  const vus = (n: number): number => (animationMontree ? n : 0);
  const appelsFerme = useMemo(
    () =>
      batimentsDessines === null
        ? 0
        : appelsHorsPlants(batimentsDessines, calques.arrosage, animee === null ? 0 : animee.appelsDecor(batimentsDessines) + animee.appelsCirculation(circulation, calques.circulation) + animee.appelsEclairages(eclairages, lumiere.nuit, nbVehicules > 0)),
    [batimentsDessines, calques.arrosage, calques.circulation, animee, circulation, eclairages, lumiere.nuit, nbVehicules],
  );
  // Ce que le jumeau dessine, lu par les tests : bâtiments, arceaux (tous bâtiments), planches placées. La géométrie ne dépend pas de la semaine.
  const nbBatiments = geometrie?.batiments.length ?? 0;
  const nbArceaux = geometrie?.batiments.reduce((n, b) => n + b.arceaux.length, 0) ?? 0;
  const nbPlacees = geometrie?.volumes.filter((v) => v.placee).length ?? 0;
  // T103 : états des serres dessinés (lueur du chauffage, voile tiré), lus par les tests.
  // T117 : lueurs et voiles ne se dessinent qu'avec le calque « Arrosage et chauffage ».
  const nbLueurs = batimentsDessines === null || !calques.arrosage ? 0 : lueursChauffage(batimentsDessines.batiments).length;
  const nbVoiles = batimentsDessines === null || !calques.arrosage ? 0 : voilesTires(batimentsDessines.batiments).length;
  const libelleCourant = plan.semaines[semaineBornee]?.libelle ?? '';
  // Récolte (T32e) : les planches à récolter (non estompées), annoncées dans le panneau et l'alternative texte de la toile.
  // T55 : comptées sur la scène colorée, comme les balises dessinées (une planche sous DAR n'en a pas).
  const nbARecolter = useMemo(() => (plants === null || filtree === null ? 0 : planchesARecolter(plants, filtree).length), [plants, filtree]);
  const phraseRecolte = phrasePlanchesARecolter(nbARecolter);
  // T55 : une planche sous DAR ne se dit pas « à récolter » dans la liste (son repère dit « Ne pas récolter »).
  const recoltes = useMemo(() => (filtree?.volumes ?? []).map((v, i) => (v.dar ? 'aucune' : (plants?.[i]?.recolte.phase ?? 'aucune'))), [plants, filtree]);
  const description = `Vue 3D des planches, semaine ${libelleCourant}. ${phraseRecolte}. Glisser pour tourner, molette pour s’approcher ; au clavier, flèches et + ou -.`;

  // La scène, rendue dans la racine fiber à chaque rendu de la vue (comme le fait <Canvas>).
  useLayoutEffect(() => {
    if (!configuree || geometrie === null || scene === null || filtree === null) return;
    const r = racine.current;
    if (r === null) return;
    // T59 : la scène fiber se réconcilie tout de suite (pas dans une tâche à part) : l'image d'une nouvelle semaine part à la prochaine image.
    flushSync(() => r.render(
      <GardeErreur surErreur={surErreur}>
        <Lumieres lumiere={lumiere} rayon={portee} centre={centre} ombres={qualite.parametres.ombres} definition={qualite.parametres.definitionOmbres} />
        <Sol familles={familles} scene={geometrie} semaine={scene} lundi={lundi} rayon={portee} centre={centre} occlusion={qualite.parametres.occlusion} ombres={qualite.parametres.ombres} />
        <Batiments scene={batimentsDessines ?? geometrie} toiture={toiture} couleurs={couleursSerres} ombres={qualite.parametres.ombres} />
        <Panneaux panneaux={routesSimples} couleur={ASPHALTE} />
        <Panneaux panneaux={cheminsSimples} couleur={GRAVIER} />
        {animee !== null && <animee.FermeAnimee scene={geometrie} semaine={semaineBornee} abris={batimentsDessines ?? geometrie} etats={calques.arrosage} belle={qualite.parametres.ombres} couleurs={couleursSerres} plancheChoisie={surbrillance !== null || plancheActive !== null} surToiture={setToiture} surAnimation={setAnimationMontree} prete={fermePrete !== ''} auRepos={auRepos} circulation={circulation} circulationAffichee={calques.circulation} eclairages={eclairages} nuit={lumiere.nuit} suspendu={enLecture} />}
        <Volumes key={`planches-${String(nbVolumes)}`} scene={scene} filtres={filtres} filtree={filtree} plants={plants} supports={supports} rendu={rendu} surGeometrie={surGeometrie} surCouleurs={surCouleurs} ombres={qualite.parametres.ombres} familles={familles} terre={couche?.naturel.terres[qualite.qualite] ?? null} />
        {plants !== null && supports !== null && couche !== null && partages !== null && <couche.Cultures key={`cultures-${String(nbVolumes)}`} scene={scene} filtree={filtree} plants={plants} partages={partages} supports={supports} cultures={couche.naturel} rendu={couche.rendu} surBilan={surBilan} balises={calques.travaux} plancheActive={plancheActive} qualite={qualite.qualite} />}
        {plants !== null && couche !== null && familles && <couche.Plants key={`plants-${String(nbVolumes)}`} scene={scene} filtree={filtree} plants={plants} rendu={couche.rendu} surBilan={surBilan} balises={calques.travaux} appelsHorsPlants={appelsFerme} plancheActive={plancheActive} qualite={qualite.qualite} />}
        <Camera rayon={rayon} portee={portee} centre={centre} scene={scene} boites={boites} suiviRef={suivi} piloteRef={pilote} toucherRef={toucher} marcheRef={marcheur} orbiteRef={orbite} surGlisse={surGlisse} />
        {marquage}
        {surbrillance}
        <RenduToile surImage={surImage} qualite={qualite.qualite} allege={qualite.allege} />
      </GardeErreur>,
    ));
  });

  const libelle = libelleCourant;

  return (
    <section ref={vueRef} data-testid="vue-3d" data-etat={prete ? 'pret' : 'chargement'} data-semaine={semaineBornee} data-lecture={enLecture ? 'lecture' : 'pause'} data-calculs-plants={0} data-soleil-mode={soleil.mode} data-soleil-hauteur={soleil.hauteurDeg.toFixed(1)} data-soleil-nuit={lumiere.nuit ? 'oui' : 'non'} data-ciel-haut={lumiere.ciel.haut} data-qualite={qualite.qualite} data-qualite-reglage={qualite.reglage} data-qualite-mesure={qualite.mesure} data-replie={replie ? 'oui' : 'non'} className="plan3d" aria-label="Vue 3D">
      <div className="plan3d-tete">
        <button type="button" data-testid="retour-2d" className="plan3d-retour" aria-label="Retour au plan" onClick={surRetour}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
          <span className="plan3d-retour-court">Plan</span>
          <span className="plan3d-retour-long">Retour au plan</span>
        </button>
        <Commandes3d
          libelleSemaine={libelle}
          semaine={semaineBornee}
          nbSemaines={nbSemaines}
          surSemaine={allerSemaine}
          enLecture={enLecture}
          surLecture={enLecture ? arreterLecture : lancerLecture}
          soleil={{ mode: soleil.mode, quarts: soleil.quarts, quartsMax: QUARTS_PAR_JOUR, libelle: soleil.mode === 'jour' ? 'Jour' : libelleHeure(soleil.quarts), surMaintenant: soleil.mode === 'maintenant' ? soleil.jour : soleil.maintenant, surHeure: soleil.choisirHeure }}
          vitesse={vitesse}
          vitesses={VITESSES_DEROULE}
          surVitesse={(n) => {
            const v = VITESSES_DEROULE.find((x) => x === n) ?? VITESSE_DEROULE_PAR_DEFAUT;
            setVitesse(v);
            lecteur.current?.changerVitesse(v);
          }}
          prevuSeul={prevuSeul}
          surPrevuSeul={setPrevuSeul}
          surVueEnsemble={() => {
            aller({ sorte: 'ferme' });
          }}
          filtresOuverts={filtresOuverts}
          idPanneau={idPanneau}
          surFiltres={() => {
            setFiltresOuverts((o) => !o);
          }}
          peutModifier={peutModifier && !sansPlacement}
          surModifierPlan={surModifierPlan}
          qualite={{ reglage: qualite.reglage, libelleAuto: `Auto (${qualite.qualite === 'belle' ? 'Belle' : 'Champ'})`, surChoisir: (r) => { qualite.choisir(r as ReglageQualite); } }}
          replie={replie}
          surDeplier={() => { setReplie(false); }}
          surReplier={() => { setReplie(true); }}
          enfantsTiroir={<Suspense>{(geometrie?.aPlacer ?? []).length > 0 && <APlacer zones={geometrie?.aPlacer ?? []} gerant={peutModifier} surOuvrir={surModifierPlan} />}</Suspense>}
        />
      </div>
      {qualite.message !== null && (
        <p data-testid="message-qualite-3d" role="status" className="plan3d-message-qualite">
          {qualite.message}
        </p>
      )}
      <div className="plan3d-corps">
        <div className="plan3d-scene" style={{ background: ciel.brume }}>
          <div ref={cielRef} className="plan3d-ciel" aria-hidden="true" style={{ background: ciel.css }} />
          {sansPlacement && (
            <div data-testid="encart-placement" role="status" className="plan3d-encart">
              {peutModifier ? (
                <>
                  <p>Placez votre ferme sur la photo aérienne</p>
                  <button type="button" data-testid="modifier-plan" className="plan3d-bouton" onClick={() => { surModifierPlan(); }}>
                    Modifier le plan
                  </button>
                </>
              ) : (
                <p>Le gérant place la ferme depuis un ordinateur</p>
              )}
              {zoneChoisie !== null && <p>Vue sur la zone {zoneChoisie}</p>}
            </div>
          )}
          <canvas key={cleToile} ref={toileRef} data-testid="toile-3d" data-volumes={nbVolumes} data-batiments={nbBatiments} data-arceaux={nbArceaux} data-lueurs={nbLueurs} data-voiles={nbVoiles} data-chemins-simples={routesSimples.length + cheminsSimples.length} data-vehicules={vus(nbVehicules)} data-vehicule="" data-animation="attendue" data-eclairages={lumiere.nuit ? 'allumes' : 'eteints'} data-lampadaires={vus(eclairages.lampadaires.length)} data-fenetres={vus(eclairages.fenetres.length)} data-placees={nbPlacees} data-rendus={0} data-geometries={0} data-estompes={0} data-plants={0} data-fruits={0} data-balises={0} data-lignes-rangs={0} data-active-en-detail="" data-hors-sol={JSON.stringify([...(supports?.keys() ?? [])])} data-planches-a-recolter={nbARecolter} data-formes-plants={0} data-hauteurs-plants="{}" data-semaine-plants={-1} data-vols={0} data-vol="non" data-travaux={jour.travaux.length} data-pastilles={JSON.stringify(jour.pastilles.map((p) => ({ planche: p.planche, x: p.x, z: p.z, numeros: p.numeros })))} data-travail-actif={travailActif === null ? '' : String(travailActif)} data-planche-active={plancheActive ?? ''} data-travaux-erreur={erreurTravaux ? 'oui' : 'non'} data-champ={CHAMP_DEGRES} role="img" aria-label={description} tabIndex={0} className="plan3d-toile" />
          <CouchePastilles pastilles={pastillesAffichees} actif={plancheActive} couche={couchePastilles} />
          {calques.travaux && <Suspense><TravauxDifferes travaux={jour.travaux} actif={travailActif} surChoisir={choisirTravail} erreur={erreurTravaux} /></Suspense>}
          {porte !== undefined && fermeId !== undefined && geometrie !== null && <Suspense><VannesDifferees porte={porte} fermeId={fermeId} volumes={geometrie.volumes} couche={coucheVannes} surEtat={surEtatVannes} jour={lundi} instant={soleil.instantMs} afficherVannes={calques.vannes} afficherDar={calques.travaux} afficherArrosage={calques.arrosage} emplacementFiltre={emplacements.vannes} /></Suspense>}
          {porte !== undefined && fermeId !== undefined && geometrie !== null && abritees && (
            <Suspense>
              <AbrisDifferes porte={porte} fermeId={fermeId} batiments={geometrie.batiments} couche={coucheAbris} surEtat={surEtatAbris} afficherNoms={calques.noms} afficherEtat={calques.arrosage} emplacementFiltre={emplacements.etat} />
            </Suspense>
          )}
          {etiquettes.length > 0 && <Etiquettes3d etiquettes={etiquettes} couche={coucheEtiquettes} visibles={calques.noms} />}
          <Suspense>
            <Calques3d calques={{ ...calques, familles }} surChange={changerCalques} surEmplacements={setEmplacements} />
          </Suspense>
          {porte !== undefined && filtree !== null && (
            <Suspense>
              <ChoixDiffere porte={porte} fermeId={fermeId} utilisateurId={utilisateurId} gerant={gerant} plan={plan} semaine={semaineBornee} volumes={filtree.volumes} plants={plants} decor={filtree} cameraRef={derniereCamera} toileRef={toileRef} toucherRef={toucher} piloteRef={pilote} marcheRef={marcheur} {...actions} depart={aMontrer?.emplacementId} forme={geometrieButte} surSurbrillance={setSurbrillance} />
            </Suspense>
          )}
          {temps !== undefined && porte !== undefined && fermeId !== undefined && filtree !== null && premiereImage && (
            <Suspense>
              <TempsDiffere {...temps} porte={porte} fermeId={fermeId} plan={plan} semaine={semaineBornee} surSemaine={allerSemaine} volumes={filtree.volumes} champDegres={CHAMP_DEGRES} toileRef={toileRef} piloteRef={pilote} forme={geometrieButte} surMarquage={setMarquage} />
            </Suspense>
          )}
          {porte !== undefined && fermeId !== undefined && geometrie !== null && rangement !== null && (
            <Suspense>
              <RangementDiffere porte={porte} fermeId={fermeId} volumes={geometrie.volumes} couche={coucheRangement} cible={rangement} surEtat={surEtatRangement} surFermer={surFermerRangement} />
            </Suspense>
          )}
        </div>
        <aside id={idPanneau} data-testid="panneau-3d" className={filtresOuverts ? 'plan3d-cote' : 'plan3d-cote plan3d-cote-replie'} aria-label="Légende, filtres et liste des planches">
          {/* T37c : replié au téléphone, le panneau n'a plus de taille mais la liste des planches (l'alternative texte de la toile) reste lisible au lecteur d'écran : seul le reste est `hidden`. */}
          <div hidden={!filtresOuverts} className="plan3d-cote-reste">
          <div className="plan3d-filtres">
            <details open data-testid="legende-3d" className="plan3d-groupe">
              <summary>
                Familles <span className="plan3d-nombre">({options.familles.length})</span>
              </summary>
              <BoutonsToutRien dimension="familles" surTout={toutCocher} surRien={toutDecocher} />
              <ul role="list" className="plan3d-cases">
                {options.familles.map((cle) => (
                  <CaseFiltre key={cle} testid="filtre-famille-3d" dimension="familles" valeur={cle} libelle={nomFamille(cle)} coche={estCoche('familles', cle)} {...(familles ? { couleur: FAMILLES[cle as CleFamille].bande } : {})} surBascule={basculer} />
                ))}
              </ul>
              <p className="plan3d-vide-legende">
                <i aria-hidden="true" style={{ background: COULEUR_NEUTRE }} />
                Planche vide, à plat
                <i aria-hidden="true" style={{ background: COULEUR_ESTOMPEE }} />
                Estompée
              </p>
            </details>
            <details open className="plan3d-groupe">
              <summary>
                Zones <span className="plan3d-nombre">({options.zones.length})</span>
              </summary>
              <ul role="list" className="plan3d-cases plan3d-cases-defilantes">
                {scene?.socles.map((z) => (
                  <li key={z.id}>
                    <button
                      type="button"
                      data-testid="aller-zone-3d"
                      data-id={z.id}
                      className="plan3d-bouton"
                      onClick={() => {
                        setZoneChoisie(z.nom);
                        aller({ sorte: 'zone', id: z.id });
                      }}
                    >
                      Aller à {z.nom}
                    </button>
                  </li>
                ))}
              </ul>
              <BoutonsToutRien dimension="zones" surTout={toutCocher} surRien={toutDecocher} />
              <ul role="list" className="plan3d-cases plan3d-cases-defilantes">
                {options.zones.map((z) => (
                  <CaseFiltre key={z.id} testid="filtre-zone-3d" dimension="zones" valeur={z.id} libelle={z.nom} coche={estCoche('zones', z.id)} surBascule={basculer} />
                ))}
              </ul>
            </details>
            <details open className="plan3d-groupe">
              <summary>
                Cultures <span className="plan3d-nombre">({options.cultures.length})</span>
              </summary>
              <BoutonsToutRien dimension="cultures" surTout={toutCocher} surRien={toutDecocher} />
              <ul role="list" className="plan3d-cases plan3d-cases-defilantes">
                {options.cultures.map((c) => (
                  <CaseFiltre key={c} testid="filtre-culture-3d" dimension="cultures" valeur={c} libelle={c} coche={estCoche('cultures', c)} surBascule={basculer} />
                ))}
              </ul>
            </details>
          </div>
          {geometrie !== null && geometrie.batiments.length > 0 && (
            <>
              <h2 id={idBatiments} className="plan3d-titre-liste">
                Bâtiments
              </h2>
              <ul data-testid="liste-batiments-3d" role="list" aria-labelledby={idBatiments} className="plan3d-liste plan3d-liste-batiments">
                {geometrie.batiments.map((b) => (
                  <ElementBatiment key={b.id} batiment={b} surAller={aller} />
                ))}
              </ul>
            </>
          )}
          <p data-testid="resume-recolte-3d" role="status" className="plan3d-resume-recolte">
            {phraseRecolte}
          </p>
          <p data-testid="mention-hauteurs-3d" className="plan3d-mention">
            Hauteurs indicatives, réglables dans la fiche de l’espèce
          </p>
          </div>
          <h2 id={idListe} className="plan3d-titre-liste">
            Planches et cultures, {libelle}
          </h2>
          <ul data-testid="liste-3d" role="list" aria-labelledby={idListe} className="plan3d-liste">
            {filtree?.volumes.map((v, i) => <ElementListe key={v.id} id={v.id} code={v.code} culture={v.culture} couleur={v.couleur} estompe={v.estompe} recolte={recoltes[i] ?? 'aucune'} />)}
          </ul>
        </aside>
      </div>
    </section>
  );
}
