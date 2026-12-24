/**
 * T122a — le rendu des cultures au naturel, hors de React : de loin, un seul maillage de couvert pour toute la ferme ; autour de la
 * caméra, de vrais plants à leur écartement réel, un maillage par silhouette. Un objet par vue ; ./Cultures.tsx le branche à fiber.
 *
 * Ce qui se dessine se choisit par rang, chaque rang coupé par le champ de la caméra et par une sphère. La portée (son rayon) tient
 * le nombre de triangles dans une enveloppe : elle se calcule pour tous les caps à la fois (huit points de vue autour du point
 * regardé), donc tourner ne la change pas. Le passage des plants au couvert se fait dans les nuanceurs, sans saut.
 *
 * L'ombre des cultures est celle du couvert entier : elle ne dépend pas de la caméra et ne se refait que quand la semaine change.
 */
import {
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InstancedMesh,
  InterleavedBufferAttribute,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  PerspectiveCamera,
  Vector3,
  type BufferGeometry,
  type Camera,
  type Material,
} from 'three';
import type { DetailPlant } from './geometries-plants.ts';
import { geometrieSilhouette, mesureSilhouette } from './geometries-silhouettes.ts';
import { materiauCouvert, materiauPlants, materiauTerre, uniformes } from './materiaux-cultures.ts';
import { barresDe, barresDuSupport, cleDePalissage, type Barres } from './palissage.ts';
import { segmentDe, type PartPlanche } from './partages.ts';
import { COUVERT_DEBUT, ecrirePlants, ecrireTroncon, FLOTTANTS_PLANT, FLOTTANTS_TRONCON, hauteurSousBache, peuplementDe, PLANTS_ENTIERS, type Peuplement, type RangNaturel } from './peuplement.ts';
import { LARGEUR_ECRAN_ETROIT_PX, type PlantsPlanche } from './plants.ts';
import type { Scene, SceneFiltree, VolumeScene } from './scene.ts';
import type { Silhouette } from './silhouettes.ts';

/** Triangles des plants proches, au plus, selon la qualité et la largeur de l'écran. */
export const ENVELOPPE_PLANTS: Readonly<Record<DetailPlant, { readonly large: number; readonly etroit: number }>> = {
  belle: { large: 110_000, etroit: 80_000 },
  champ: { large: 22_000, etroit: 14_000 },
};
/** T146 : sacs et pieds un à un pour les supports les plus proches seulement. */
const SUPPORTS_DETAILLES = 4;
const PORTEE_DETAIL_SUPPORT_M = 150;
/** Mailles d'un tronçon du couvert, le long et en travers. */
const MAILLES: Readonly<Record<DetailPlant, readonly [number, number]>> = { belle: [4, 5], champ: [3, 4] };
/**
 * Longueur (m) des tronçons : courts là où le couvert laisse place aux plants, pour que le fondu suive un cercle et non un biseau ; longs
 * au loin, où rien ne bouge. Une grille fixe le long de chaque rang : avancer ne déplace aucun sommet.
 */
const TRONCON_COURT_M = 6;
const TRONCON_LONG_M = 24;
/** Jeu autour de la zone de fondu : la caméra bouge un peu entre deux choix. */
const JEU_FONDU = 0.12;
/** Deux rangs plus proches que cela à l'écran (pixels) se dessinent d'une seule nappe. */
const RANGS_LISIBLES_PX = 1.6;
/** Un plant se dessine un à un tant qu'il fait ce nombre de pixels de large (ou quatre fois plus de haut) ; au téléphone, l'enveloppe va aux plus proches. */
const PLANT_LISIBLE_PX = { large: 2.4, etroit: 3 } as const;
const PORTEE_MAX_M = 250;
/** En « Belle », le détail complet jusqu'à cette part de la portée ; au-delà, la silhouette allégée. */
const PART_FINE = 0.42;
/**
 * T130 : à pied (œil sous cette hauteur, m), « Champ » aussi donne leur détail aux plants les plus proches (fruits ronds, feuilles
 * découpées) : jusqu'à `PRES_M` au plus, pour `PART_PRES` de son enveloppe ; la portée des plants légers se calcule sur le reste.
 */
const A_PIED_M = 2.5;
const PRES_M = 3.5;
const PART_PRES = 0.35;
/** Les plants se rechoisissent quand la caméra a bougé de cette part de sa distance au sol (m au moins) ou tourné de cet angle. */
const PAS_CAMERA = 0.03;
const PAS_CAMERA_MIN_M = 0.4;
const COS_ROTATION = Math.cos(0.04);
/** Marge autour du champ de la caméra : de quoi tourner un peu, et garder les ombres qui y entrent. */
const MARGE_M = 1.2;
const MARGE_PART = 0.05;
/** Caps d'où l'enveloppe de triangles est vérifiée, et part dont le point de vue peut changer avant de la recalculer. */
const CAPS = 12;
const PAS_PORTEE = 0.06;
/** Une barre de palissage plus fine que ce nombre de pixels ne se dessine pas. */
const BARREAU_LISIBLE_PX = 0.8;

const NOMS = ['iA', 'iB', 'iC', 'iF', 'iE'] as const;

/** Un maillage instancié à attributs entrelacés, dont la place grandit au besoin. */
class Lot {
  readonly maillage: Mesh<InstancedBufferGeometry, Material>;
  private readonly flottants: number;
  private tampon: InstancedInterleavedBuffer;
  n = 0;

  constructor(modele: BufferGeometry, materiau: Material, flottants: number) {
    this.flottants = flottants;
    const g = new InstancedBufferGeometry();
    for (const [nom, a] of Object.entries(modele.attributes)) g.setAttribute(nom, a);
    g.setIndex(modele.index);
    g.instanceCount = 0;
    this.maillage = new Mesh(g, materiau);
    this.maillage.frustumCulled = false;
    this.maillage.visible = false;
    // Avant le sol et les planches : ce qu'ils cachent n'est pas colorié pour rien.
    this.maillage.renderOrder = -1;
    this.tampon = this.allouer(64);
  }

  private allouer(places: number): InstancedInterleavedBuffer {
    const t = new InstancedInterleavedBuffer(new Float32Array(places * this.flottants), this.flottants, 1);
    t.setUsage(DynamicDrawUsage);
    NOMS.forEach((nom, i) => this.maillage.geometry.setAttribute(nom, new InterleavedBufferAttribute(t, 4, 4 * i)));
    return t;
  }

  /** Vide le lot et lui garantit `n` places. */
  preparer(n: number): void {
    this.n = 0;
    if (n * this.flottants <= this.tampon.array.length) return;
    // Un tampon de carte graphique ne grandit pas : la géométrie en reçoit un nouveau, l'ancien est rendu.
    this.maillage.geometry.dispose();
    this.tampon = this.allouer(2 ** Math.ceil(Math.log2(n)));
  }

  /** Écrit `n` instances à la suite : `ecrire` reçoit le tampon et sa première case libre. */
  ajouter(n: number, ecrire: (f: Float32Array, debut: number) => void): void {
    ecrire(this.tampon.array as Float32Array, this.n * this.flottants);
    this.n += n;
  }

  finir(): void {
    this.tampon.clearUpdateRanges();
    this.tampon.addUpdateRange(0, this.n * this.flottants);
    this.tampon.needsUpdate = true;
    this.maillage.geometry.instanceCount = this.n;
    this.maillage.visible = this.n > 0;
  }

  vider(): void {
    this.n = 0;
    this.maillage.visible = false;
  }

  liberer(): void {
    this.maillage.geometry.dispose();
  }
}

/** La bande du couvert, que son nuanceur met en forme : `position.x` le long (−0,5 à 0,5), `position.y` en travers (−1 à 1). */
function geometrieBande(long: number, travers: number): BufferGeometry {
  const p: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= long; i += 1) for (let j = 0; j <= travers; j += 1) p.push(i / long - 0.5, (2 * j) / travers - 1, 0);
  const l = travers + 1;
  for (let i = 0; i < long; i += 1) {
    for (let j = 0; j < travers; j += 1) {
      const a = i * l + j;
      index.push(a, a + 1, a + l, a + 1, a + l + 1, a + l);
    }
  }
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new Float32BufferAttribute(new Float32Array(p.length).fill(0.577), 3));
  g.setIndex(index);
  return g;
}

/** Un barreau de 1 m (de y = 0 à 1) à six pans : piquets, fils et arceaux de palissage. */
function geometrieBarreau(): BufferGeometry {
  const p: number[] = [];
  const nrm: number[] = [];
  for (let i = 0; i < 6; i += 1) {
    const [a, b] = [(Math.PI * i) / 3, (Math.PI * (i + 1)) / 3];
    const [A, B] = [[Math.cos(a) / 2, Math.sin(a) / 2], [Math.cos(b) / 2, Math.sin(b) / 2]] as const;
    p.push(A[0], 0, A[1], A[0], 1, A[1], B[0], 0, B[1], B[0], 0, B[1], A[0], 1, A[1], B[0], 1, B[1]);
    nrm.push(A[0], 0, A[1], A[0], 0, A[1], B[0], 0, B[1], B[0], 0, B[1], A[0], 0, A[1], B[0], 0, B[1]);
  }
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nrm.map((x) => 2 * x), 3));
  return g;
}

/** Le palissage d'une planche, gardé tant que sa clé ne change pas. */
interface Palissage {
  readonly cle: string;
  readonly barres: readonly Barres[];
}

/** T146 : le support d'une planche hors-sol, gardé tant que sa clé ne change pas. */
interface Support extends Palissage {
  /** Le même, réduit à deux barres. */
  readonly loin: readonly Barres[];
  readonly x: number;
  readonly z: number;
  readonly longueur: number;
}

/** Un segment de sol à hauteur de culture, coupé par le champ de la caméra. */
interface Coupe {
  readonly u0: number;
  readonly u1: number;
  /** Pied de la caméra sur la droite du segment, et carré de la distance qui l'en sépare. */
  readonly pied: number;
  readonly ecart2: number;
}

/** Un rang d'une planche visible. */
interface RangVu extends Coupe {
  readonly p: Peuplement;
  readonly r: number;
}

/** Ce que coûte un plant (triangles, de près et plus loin) et jusqu'où il se voit un à un. */
interface Cout {
  readonly fin: number;
  readonly leger: number;
  readonly lisible: number;
}

export interface BilanCultures {
  readonly plants: number;
  readonly fruits: number;
  readonly silhouettes: number;
  readonly portee: number;
  /** Planches dont les plants se dessinent un à un, entiers, au moins au plus près. */
  readonly enDetail: ReadonlySet<string>;
}

const VIDE: BilanCultures = { plants: 0, fruits: 0, silhouettes: 0, portee: 0, enDetail: new Set() };

/** Bornes [bas, haut] (m, le long de la planche) de ce qu'une sphère de rayon `rayon` autour de l'œil prend sur le segment ; nulles si rien. */
function dansLaSphere(c: Coupe, rayon: number): readonly [number, number] | null {
  const demi = rayon * rayon - c.ecart2;
  if (demi <= 0) return null;
  const l = Math.sqrt(demi);
  const bas = Math.max(c.u0, c.pied - l);
  const haut = Math.min(c.u1, c.pied + l);
  return haut > bas ? [bas, haut] : null;
}

/** Coupe la droite (cx, y, cz) + u·(cos, −sin), pour u dans ±demi, par les plans du champ élargis de `marge`. */
function couper(plans: Frustum, cx: number, y: number, cz: number, cos: number, sin: number, demi: number, marge: number, o: Vector3, ySol: number): Coupe | null {
  let u0 = -demi;
  let u1 = demi;
  for (const plan of plans.planes) {
    const n = plan.normal;
    const c0 = n.x * cx + n.y * y + n.z * cz + plan.constant + marge;
    const pente = n.x * cos - n.z * sin;
    if (Math.abs(pente) < 1e-9) {
      if (c0 < 0) return null;
    } else if (pente > 0) u0 = Math.max(u0, -c0 / pente);
    else u1 = Math.min(u1, -c0 / pente);
  }
  if (u1 <= u0) return null;
  const pied = (o.x - cx) * cos - (o.z - cz) * sin;
  return { u0, u1, pied, ecart2: (cx + pied * cos - o.x) ** 2 + (cz - pied * sin - o.z) ** 2 + (o.y - ySol) ** 2 };
}

/** Le point du sol que la caméra regarde, à quelle distance et de quelle hauteur (sinus). */
function regard(camera: Camera): { readonly cible: Vector3; readonly d: number; readonly s: number } {
  const e = camera.matrixWorld.elements;
  const s = Math.max(0.1, e[9]);
  const d = e[13] / s;
  return { cible: new Vector3(e[12] - e[8] * d, 0, e[14] - e[10] * d), d, s };
}

const HAUT = new Vector3(0, 1, 0);
/** Distance (m) de l'œil au plus près d'une planche, au moins un mètre, et marge dont le champ s'élargit pour elle. */
const distanceA = (p: Peuplement, o: Vector3): number => Math.max(1, Math.sqrt((p.x - o.x) ** 2 + o.y ** 2 + (p.z - o.z) ** 2) - p.longueur / 2);
const margeDe = (p: Peuplement, distance: number): number => MARGE_M + MARGE_PART * distance + p.largeurPlantM / 2 + p.hauteurM / 2;
/** Entre deux caps vérifiés, le coût réel dépasse un peu le calcul : l'enveloppe garde ce jeu. */
const JEU_ENVELOPPE = 0.85;
/** Planches cultivées d'une petite ferme, au plus. */
const PETITE_FERME = 40;
/** Ce que la planche visée peut prendre en plus, en part de l'enveloppe. */
const DEBORD_ACTIVE = 1.65;

/** Ce qu'une planche montrait à la semaine d'avant : repris tel quel si rien n'a changé. */
interface Precedent {
  readonly plants: PlantsPlanche;
  readonly teinte: string | null;
  readonly x: number;
  readonly z: number;
  readonly longueur: number;
  readonly angle: number;
  readonly q: Peuplement;
}
/** Deux semaines où une planche a le même aspect : même culture, même taille, mêmes fruits, même feuillage. */
function memeAspect(a: PlantsPlanche, b: PlantsPlanche): boolean {
  return (
    a.hauteurM === b.hauteurM &&
    a.stade === b.stade &&
    a.jaunissement === b.jaunissement &&
    a.structureM === b.structureM &&
    a.surelevationM === b.surelevationM &&
    a.recolte.phase === b.recolte.phase &&
    a.recolte.maturite === b.recolte.maturite &&
    a.semis?.espece === b.semis?.espece &&
    a.semis?.croissance === b.semis?.croissance &&
    a.semis?.ecartM === b.semis?.ecartM &&
    a.semis?.largeurAdulteM === b.semis?.largeurAdulteM &&
    a.semis?.quinconce === b.semis?.quinconce &&
    a.semis?.rangs.length === b.semis?.rangs.length &&
    (a.semis?.rangs.every((dz, i) => dz === b.semis?.rangs[i]) ?? true)
  );
}

export class RenduCultures {
  /** Tout ce que les cultures dessinent. */
  readonly groupe = new Group();
  /** La matière des buttes, par qualité. */
  readonly terres = { belle: materiauTerre(false), champ: materiauTerre(true) };
  private readonly uniformes = uniformes();
  private readonly plants = { belle: materiauPlants(this.uniformes, true), champ: materiauPlants(this.uniformes, false) };
  private readonly matCouvert = { belle: materiauCouvert(this.uniformes, false), champ: materiauCouvert(this.uniformes, true) };
  private readonly couverts = { belle: this.nouveauCouvert('belle'), champ: this.nouveauCouvert('champ') };
  /** Le couvert de toute la ferme, dessiné dans la seule carte d'ombres de « Belle ». */
  private readonly ombre = this.nouveauCouvert('champ');
  private readonly lots = new Map<string, Lot>();
  /** Lots préparés, pas encore passés par une image. */
  private readonly enChauffe = new Set<string>();
  /** Les deux faces : on voit dans le bout d'un sac (T146). */
  private readonly matBarreaux = new MeshLambertMaterial({ side: DoubleSide });
  private readonly barreau = geometrieBarreau();
  private barreaux: InstancedMesh | null = null;
  /** Les barres posées sur ce maillage, dans l'ordre. */
  private dressees: readonly Barres[] = [];
  private readonly palissages = new Map<string, Palissage>();
  /** T146 : les supports des planches hors-sol, qu'elles portent des plants ou non. */
  private supports: readonly Support[] = [];
  /** Hauteur sous bâche de chaque planche : elle ne change qu'avec les bâtiments. */
  private readonly baches = new Map<string, number>();
  private batiments: Scene['batiments'] | null = null;
  private peuplements: readonly Peuplement[] = [];
  private precedents = new Map<string, Precedent>();
  /** T132 : ce que la semaine suivante aura de nouveau, calculé d'avance pendant la lecture. */
  private prevus = new Map<string, Precedent>();
  private aRefaire = true;
  private cleOmbre = '';
  private clePortee = '';
  private silhouettes: ReadonlySet<Silhouette> = new Set();
  private readonly coutsParPlanche = new Map<Peuplement, Cout>();
  private lisibleDesCouts = 0;
  private detail: DetailPlant = 'champ';
  private avecPres = false;
  private presM = 0;
  private bilan: BilanCultures = VIDE;
  private readonly choix = { x: Infinity, y: 0, z: 0, dx: 0, dy: 0, dz: 0, h: 0 };
  /** Le point de vue pour lequel la portée a été calculée : point regardé, distance, hauteur (sinus), et la portée. */
  private readonly vue = { x: Infinity, z: 0, d: 1, s: 0, portee: 0 };
  private readonly cles = new WeakMap<Peuplement, string>();
  /** T132 : la caméra de la dernière image et son enveloppe, et la portée qu'elles donneront à la semaine suivante si elles ne changent pas. */
  private derniere: { readonly camera: Camera; readonly enveloppe: number } | null = null;
  private prevue: { readonly liste: readonly Peuplement[]; readonly vue: string; readonly portee: number } | null = null;
  private readonly champ = new Frustum();
  private readonly matrice = new Matrix4();
  private readonly sonde = new PerspectiveCamera();

  constructor() {
    const o = this.ombre.maillage;
    // Zéro instance à l'écran, toutes dans la passe des ombres.
    o.geometry.instanceCount = 0;
    o.onBeforeShadow = () => {
      o.geometry.instanceCount = this.ombre.n;
    };
    o.onAfterShadow = () => {
      o.geometry.instanceCount = 0;
    };
    o.customDepthMaterial = this.matCouvert.champ.ombre;
    this.groupe.add(this.couverts.belle.maillage, this.couverts.champ.maillage, o);
  }

  private nouveauCouvert(detail: DetailPlant): Lot {
    return new Lot(geometrieBande(...MAILLES[detail]), this.matCouvert[detail].dessin, FLOTTANTS_TRONCON);
  }

  private get couvert(): Lot {
    return this.couverts[this.detail];
  }

  /** L'heure du vent (s), en « Belle ». */
  vent(t: number): void {
    this.uniformes.uTemps.value = t;
  }

  fixerQualite(detail: DetailPlant): void {
    if (detail !== this.detail) {
      this.couvert.vider();
      this.aRefaire = true;
    }
    this.detail = detail;
    this.couvert.maillage.receiveShadow = detail === 'belle';
  }

  /** La planche visée a changé : les plants se rechoisissent à la prochaine image. */
  rechoisir(): void {
    this.choix.x = Infinity;
  }

  /** Les cultures de la scène, une à une : d'une planche, ou de chacune de ses parts. `f` reçoit la clé qui les suit d'une semaine à l'autre. */
  private static parcourir(scene: Scene, plants: readonly (PlantsPlanche | null)[], partages: ReadonlyMap<string, readonly PartPlanche[]>, f: (p: PlantsPlanche, v: VolumeScene, cle: string, i: number) => void): void {
    scene.volumes.forEach((v, i) => {
      const parts = partages.get(v.id);
      const p = plants[i] ?? null;
      if (parts !== undefined) for (const x of parts) f(x.plants, segmentDe(v, x.de, x.a), `${v.id}/${x.occupationId}`, i);
      else if (p !== null) f(p, v, v.id, i);
    });
  }

  /** L'aspect d'une culture : celui préparé d'avance s'il convient, celui de la semaine d'avant s'il n'a pas changé, sinon calculé. */
  private aspect(p: PlantsPlanche, v: VolumeScene, teinte: string | null, cle: string): Precedent | null {
    for (const memoire of [this.prevus, this.precedents]) {
      const a = memoire.get(cle);
      if (a?.teinte === teinte && a.x === v.x && a.z === v.z && a.longueur === v.longueur && a.angle === v.angle && (a.plants === p || memeAspect(a.plants, p))) return a;
    }
    let bache = this.baches.get(v.id);
    if (bache === undefined) this.baches.set(v.id, (bache = hauteurSousBache(v, this.batiments ?? [])));
    const q = peuplementDe(p, v, teinte, bache, cle);
    return q === null ? null : { plants: p, teinte, x: v.x, z: v.z, longueur: v.longueur, angle: v.angle, q };
  }

  /** T132 : prépare la semaine suivante, quand le navigateur est au repos ; rien ne change à l'écran. Les filtres sont supposés rester. */
  prevoir(scene: Scene, plants: readonly (PlantsPlanche | null)[], partages: ReadonlyMap<string, readonly PartPlanche[]>): void {
    if (this.batiments !== scene.batiments) return;
    const prevus = new Map<string, Precedent>();
    RenduCultures.parcourir(scene, plants, partages, (p, v, cle) => {
      const a = this.aspect(p, v, this.precedents.get(cle)?.teinte ?? null, cle);
      if (a !== null) prevus.set(cle, { ...a, plants: p });
    });
    this.prevus = prevus;
    const liste = [...prevus.values()].map((a) => a.q);
    this.prevue = null;
    if (this.derniere !== null && this.cleDePortee(liste) !== this.clePortee) {
      const { camera, enveloppe } = this.derniere;
      this.prevue = { liste, vue: this.pointDeVue(camera, enveloppe), portee: this.calculerPortee(liste, camera, enveloppe) };
    }
  }

  /** Ce dont la portée dépend : la qualité et ce qui est planté. Elle se garde quand les cultures poussent. */
  private cleDePortee(liste: readonly Peuplement[]): string {
    return `${this.detail} ${liste
      .map((p) => {
        let c = this.cles.get(p);
        if (c === undefined) this.cles.set(p, (c = `${p.silhouette}${p.pas.toFixed(2)}${String(p.rangs.length)}`));
        return c;
      })
      .join()}`;
  }

  /** La semaine, un filtre ou la qualité ont changé : tout se rechoisit à la prochaine image. */
  peupler(scene: Scene, filtree: SceneFiltree, plants: readonly (PlantsPlanche | null)[], partages: ReadonlyMap<string, readonly PartPlanche[]> = new Map(), supports: ReadonlyMap<string, number> = new Map()): void {
    if (this.batiments !== scene.batiments) {
      this.batiments = scene.batiments;
      this.baches.clear();
      this.precedents.clear();
      this.prevus.clear();
    }
    const liste: Peuplement[] = [];
    const suivants = new Map<string, Precedent>();
    RenduCultures.parcourir(scene, plants, partages, (p, v, cle, i) => {
      const f = filtree.volumes[i];
      if (f === undefined) return;
      const a = this.aspect(p, v, f.estompe || f.couleur !== scene.volumes[i]?.couleur ? f.couleur : null, cle);
      if (a === null) return;
      suivants.set(cle, a);
      liste.push(a.q);
    });
    const supportsRefaits = this.porter(scene, filtree, supports);
    // Rien n'a changé (hiver, filtre sans effet) : ce qui est à l'écran reste, ombres comprises.
    if (!this.aRefaire && !supportsRefaits && liste.length === this.peuplements.length && liste.every((q, i) => q === this.peuplements[i])) return;
    this.aRefaire = false;
    this.precedents = suivants;
    this.peuplements = liste;
    this.silhouettes = new Set(liste.map((p) => p.silhouette));
    this.coutsParPlanche.clear();
    this.choix.x = Infinity;
    const clePortee = this.cleDePortee(liste);
    if (clePortee !== this.clePortee) this.vue.x = Infinity;
    this.clePortee = clePortee;
    this.chauffer();
    this.palisser();
    if (this.detail === 'belle') this.ombrer();
    else {
      this.ombre.vider();
      this.cleOmbre = '';
    }
  }

  /** Le couvert entier, pour la carte d'ombres. Une salade ne porte pas d'ombre qui se voie : seules les cultures un peu hautes. */
  private ombrer(): void {
    const hauts = this.peuplements.filter((p) => p.hauteurM > 0.18 && p.couverture > 0.05);
    // Une carte d'ombres coûte une image entière : elle attend que les cultures aient poussé d'une dizaine de centimètres.
    const cle = hauts.map((p) => `${String(p.graine)}:${p.hauteurM.toFixed(1)}:${p.couverture.toFixed(1)}`).join();
    if (cle === this.cleOmbre) return;
    this.cleOmbre = cle;
    const troncons = (p: Peuplement): number => Math.ceil(p.longueur / TRONCON_LONG_M);
    this.ombre.preparer(hauts.reduce((n, p) => n + p.rangs.length * troncons(p), 0));
    for (const p of hauts) {
      const n = troncons(p);
      this.ombre.ajouter(p.rangs.length * n, (f, debut) => {
        p.rangs.forEach((_, r) => {
          for (let k = 0; k < n; k += 1) ecrireTroncon(f, debut + (r * n + k) * FLOTTANTS_TRONCON, p, r, ((k / n) - 0.5) * p.longueur, (((k + 1) / n) - 0.5) * p.longueur);
        });
      });
    }
    this.ombre.finir();
    const o = this.ombre.maillage;
    o.geometry.instanceCount = 0;
    o.castShadow = true;
    // La vue refait la carte d'ombres quand ce nombre change (./toile-3d.ts).
    o.userData.versionOmbre = Number(o.userData.versionOmbre ?? 0) + 1;
  }

  /**
   * Les silhouettes présentes se préparent à l'image suivante, avec un plant de taille nulle : géométrie envoyée et nuanceur compilé
   * avant que la caméra n'arrive, pas pendant son vol.
   */
  private chauffer(): void {
    for (const s of this.silhouettes) {
      for (const d of this.detail === 'belle' ? (['belle', 'champ'] as const) : (['champ'] as const)) {
        const cle = `${s}/${d}`;
        if (this.lots.has(cle)) continue;
        const l = this.lot(cle, s, d);
        l.ajouter(1, (f, debut) => f.fill(0, debut, debut + FLOTTANTS_PLANT));
        l.finir();
        this.enChauffe.add(cle);
      }
    }
  }

  /** T146 : les supports de la semaine ; vrai s'ils ont changé. */
  private porter(scene: Scene, filtree: SceneFiltree, hauteurs: ReadonlyMap<string, number>): boolean {
    const avant = new Map(this.supports.map((s) => [s.cle, s]));
    const suivants = scene.volumes.flatMap((v, i): Support[] => {
      const hauteur = hauteurs.get(v.id);
      const f = filtree.volumes[i];
      if (hauteur === undefined || f === undefined) return [];
      const couleur = f.estompe || f.couleur !== v.couleur ? f.couleur : null;
      const cle = `${v.id} ${String(hauteur)} ${String(couleur)} ${v.x.toFixed(2)},${v.z.toFixed(2)},${v.longueur.toFixed(2)},${v.largeur.toFixed(2)},${v.angle.toFixed(3)}`;
      return [avant.get(cle) ?? { cle, x: v.x, z: v.z, longueur: v.longueur, barres: barresDuSupport(v, hauteur, couleur), loin: barresDuSupport(v, hauteur, couleur, true) }];
    });
    const change = suivants.length !== this.supports.length || suivants.some((s, i) => s !== this.supports[i]);
    this.supports = suivants;
    return change;
  }

  /** Le palissage de chaque planche, refait seulement quand sa culture ou sa hauteur change. */
  private palisser(): void {
    const presents = new Set<string>();
    for (const p of this.peuplements) {
      const cle = cleDePalissage(p);
      if (cle === '') continue;
      const id = `${p.id}/${String(p.graine)}`;
      presents.add(id);
      if (this.palissages.get(id)?.cle !== cle) this.palissages.set(id, { cle, barres: barresDe(p) });
    }
    for (const id of this.palissages.keys()) if (!presents.has(id)) this.palissages.delete(id);
  }

  private cout(p: Peuplement): Cout {
    const lisible = this.uniformes.uLisible.value;
    if (lisible !== this.lisibleDesCouts) {
      this.lisibleDesCouts = lisible;
      this.coutsParPlanche.clear();
    }
    let c = this.coutsParPlanche.get(p);
    if (c === undefined) {
      c = { fin: mesureSilhouette(p.silhouette, this.detail).triangles, leger: mesureSilhouette(p.silhouette, 'champ').triangles, lisible: Math.min(PORTEE_MAX_M, lisible * p.tailleVueM) };
      this.coutsParPlanche.set(p, c);
    }
    return c;
  }

  /** Jusqu'où les plants ont leur détail, pour une portée `rayon` ; 0 : nulle part. */
  private rayonFin(rayon: number): number {
    return this.detail === 'belle' ? rayon * PART_FINE : Math.min(rayon, this.presM);
  }

  /** T130 : triangles que le détail ajoute aux plants légers, jusqu'à `rayon`. */
  private surplusDePres(vus: readonly RangVu[], rayon: number): number {
    return vus.reduce((n, v) => {
      const rang = v.p.rangs[v.r];
      if (rang === undefined) return n;
      const [k0, k1] = RenduCultures.plantsA(v, rang, v.p.pas, rayon);
      return n + (k1 - k0) * (mesureSilhouette(v.p.silhouette, 'belle').triangles - this.cout(v.p).leger);
    }, 0);
  }

  /** T130 : « Champ » à pied : le plus grand rayon (`max` au plus) dont le détail tient dans `reserve` triangles. */
  private rayonDePres(vus: readonly RangVu[], max: number, reserve: number): number {
    if (this.surplusDePres(vus, max) <= reserve) return max;
    let [bas, haut] = [0, max];
    for (let i = 0; i < 9; i += 1) {
      const m = (bas + haut) / 2;
      if (this.surplusDePres(vus, m) > reserve) haut = m;
      else bas = m;
    }
    return bas;
  }

  /** Bornes (k0, k1 exclu) des plants du rang jusqu'à `rayon`. */
  private static plantsA(v: Coupe, rang: RangNaturel, pas: number, rayon: number): readonly [number, number] {
    const b = dansLaSphere(v, rayon);
    if (b === null) return [0, 0];
    const k0 = Math.max(0, Math.ceil((b[0] - rang.debut) / pas));
    const k1 = Math.min(rang.nombre, Math.floor((b[1] - rang.debut) / pas) + 1);
    return k1 > k0 ? [k0, k1] : [0, 0];
  }

  /**
   * La plus grande portée qui tient l'enveloppe, quel que soit le cap autour du point regardé. Elle se garde tant que ce point, la
   * distance et la hauteur changent peu : tourner ne la recalcule pas.
   */
  private porteePour(camera: Camera, enveloppe: number): number {
    const { cible, d, s } = regard(camera);
    const v = this.vue;
    this.derniere = { camera, enveloppe };
    if (Math.hypot(cible.x - v.x, cible.z - v.z) < PAS_PORTEE * d && Math.abs(d - v.d) < PAS_PORTEE * v.d && Math.abs(s - v.s) < PAS_PORTEE) return v.portee;
    Object.assign(v, { x: cible.x, z: cible.z, d, s });
    const p = this.prevue;
    const prete = p !== null && p.liste.length === this.peuplements.length && p.liste.every((q, i) => q === this.peuplements[i]) && p.vue === this.pointDeVue(camera, enveloppe);
    v.portee = prete ? p.portee : this.calculerPortee(this.peuplements, camera, enveloppe);
    return v.portee;
  }

  /** Tout ce dont la portée dépend, hors cultures. */
  private pointDeVue(camera: Camera, enveloppe: number): string {
    return [this.detail, enveloppe, this.uniformes.uLisible.value, ...camera.matrixWorld.elements, ...camera.projectionMatrix.elements].join();
  }

  private calculerPortee(peuplements: readonly Peuplement[], camera: Camera, enveloppe: number): number {
    const { cible, d, s } = regard(camera);
    const c = Math.sqrt(1 - Math.min(1, s * s));
    const champ = new Frustum();
    const caps: { readonly coupe: Coupe; readonly densite: number; readonly cout: Cout }[][] = [];
    const proches = peuplements.map((p) => ({ p, cout: this.cout(p), cos: Math.cos(p.angle), sin: Math.sin(p.angle) })).filter(({ p, cout }) => Math.hypot(p.x - cible.x, p.z - cible.z) < d + cout.lisible + p.longueur / 2);
    for (let k = 0; k < CAPS; k += 1) {
      const a = (2 * Math.PI * k) / CAPS;
      this.sonde.position.set(cible.x + d * c * Math.cos(a), d * s, cible.z + d * c * Math.sin(a));
      this.sonde.up.copy(HAUT);
      this.sonde.lookAt(cible);
      this.sonde.updateMatrixWorld();
      champ.setFromProjectionMatrix(this.matrice.multiplyMatrices(camera.projectionMatrix, this.sonde.matrixWorldInverse));
      caps.push(
        proches.flatMap(({ p, cout, cos, sin }) => {
          const coupe = couper(champ, p.x, p.surelevationM + p.hauteurM / 2, p.z, cos, sin, p.longueur / 2, margeDe(p, distanceA(p, this.sonde.position)), this.sonde.position, p.surelevationM);
          return coupe === null ? [] : [{ coupe, cout, densite: p.rangs.length / p.pas }];
        }),
      );
    }
    const prise = (c: Coupe, rayon: number): number => {
      const demi = rayon * rayon - c.ecart2;
      return demi <= 0 ? 0 : Math.max(0, Math.min(c.u1, c.pied + Math.sqrt(demi)) - Math.max(c.u0, c.pied - Math.sqrt(demi)));
    };
    /** Un cap au moins dépasse-t-il l'enveloppe à cette portée ? */
    const trop = (portee: number): boolean =>
      caps.some((vus) => {
        let n = 0;
        for (const { coupe, cout, densite } of vus) {
          const rayon = Math.min(portee, cout.lisible);
          const tous = prise(coupe, rayon);
          if (tous > 0) n += densite * (tous * cout.leger + (cout.fin === cout.leger ? 0 : prise(coupe, this.rayonFin(rayon)) * (cout.fin - cout.leger)));
          if (n > enveloppe) return true;
        }
        return false;
      });
    let haut = proches.reduce((m, { cout }) => Math.max(m, cout.lisible), 0);
    let bas = haut;
    if (trop(haut)) {
      bas = 0;
      for (let i = 0; i < 9; i += 1) {
        const m = (bas + haut) / 2;
        if (trop(m)) haut = m;
        else bas = m;
      }
    }
    return bas;
  }

  /** Choisit et pose ce qui se dessine si la caméra a assez bougé ; rend le bilan, le même objet tant que rien ne change. */
  suivre(camera: Camera, hauteurPx: number, largeurPx: number, active: string | null = null): BilanCultures {
    const e = camera.matrixWorld.elements;
    const [ox, oy, oz] = [e[12], e[13], e[14]];
    const [dx, dy, dz] = [e[8], e[9], e[10]];
    const c = this.choix;
    const seuil = Math.max(PAS_CAMERA_MIN_M, PAS_CAMERA * oy);
    if (c.h === hauteurPx && Math.hypot(ox - c.x, oy - c.y, oz - c.z) < seuil && dx * c.dx + dy * c.dy + dz * c.dz > COS_ROTATION) return this.bilan;
    if (c.h !== hauteurPx) this.vue.x = Infinity;
    Object.assign(c, { x: ox, y: oy, z: oz, dx, dy, dz, h: hauteurPx });
    this.presM = 0;
    const ecran = largeurPx < LARGEUR_ECRAN_ETROIT_PX ? 'etroit' : 'large';
    const aPied = this.detail === 'champ' && oy < A_PIED_M;
    // Un mètre vu à la distance d fait `pixels / d` pixels.
    const pixels = (camera.projectionMatrix.elements[5] * hauteurPx) / 2;
    this.uniformes.uLisible.value = pixels / PLANT_LISIBLE_PX[ecran];
    const oeil = this.uniformes.uOeil.value.set(ox, oy, oz);
    this.champ.setFromProjectionMatrix(this.matrice.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));

    const rangs: RangVu[] = [];
    const nappes: RangVu[] = [];
    for (const p of this.peuplements) {
      const cos = Math.cos(p.angle);
      const sin = Math.sin(p.angle);
      const distance = distanceA(p, oeil);
      const marge = margeDe(p, distance);
      const coupe = (dzRang: number, y: number): Coupe | null => couper(this.champ, p.x + dzRang * sin, y + p.hauteurM / 2, p.z + dzRang * cos, cos, sin, p.longueur / 2, marge, oeil, y);
      const [r0, r1] = p.rangs;
      if (r0 !== undefined && r1 !== undefined && (Math.abs(r1.dz - r0.dz) * pixels) / distance < RANGS_LISIBLES_PX) {
        const v = coupe(0, r0.y);
        if (v !== null) nappes.push({ ...v, p, r: 0 });
        continue;
      }
      p.rangs.forEach((rang, r) => {
        const v = coupe(rang.dz, rang.y);
        if (v !== null) rangs.push({ ...v, p, r });
      });
    }
    // T130 : la part du détail de près n'est retirée à la portée que pour ce qu'il coûte vraiment ; rien de proche, rien de retiré.
    const reserve = aPied ? PART_PRES * ENVELOPPE_PLANTS.champ[ecran] : 0;
    const pres = aPied ? this.rayonDePres(rangs, PRES_M, reserve) : 0;
    const detail = pres > 0 ? this.surplusDePres(rangs, pres) : 0;
    if (detail > 0 !== this.avecPres) {
      this.avecPres = detail > 0;
      this.vue.x = Infinity;
    }
    const enveloppe = ENVELOPPE_PLANTS[this.detail][ecran] - detail;
    let portee = this.porteePour(camera, JEU_ENVELOPPE * enveloppe);
    // Petite ferme vue d'ensemble : tout est à peu près à la même distance, et la portée commune à tous les caps ne prendrait aucun
    // plant. Ce cap-ci en montre alors ce que l'enveloppe permet.
    if (this.peuplements.length <= PETITE_FERME && this.prixDes(rangs, portee) === 0) {
      let haut = rangs.reduce((m, v) => Math.max(m, this.cout(v.p).lisible), 0);
      if (this.prixDes(rangs, haut) <= enveloppe) portee = haut;
      else {
        for (let i = 0; i < 9; i += 1) {
          const m = (portee + haut) / 2;
          if (this.prixDes(rangs, m) > enveloppe) haut = m;
          else portee = m;
        }
      }
    }
    // La planche visée par « Suivant » garde ses plants (T37b), quitte à déborder un peu.
    const visee = active === null ? undefined : this.peuplements.find((p) => p.id === active);
    const atteinte = visee === undefined ? 0 : this.jusquA(visee, oeil);
    const plafond = atteinte > portee ? enveloppe * DEBORD_ACTIVE : enveloppe;
    portee = Math.max(portee, atteinte);
    // Vue de très haut, un cap entre deux caps vérifiés peut prendre beaucoup plus : l'enveloppe tient quand même.
    while (portee > 1 && this.prixDes(rangs, portee) > plafond) portee *= 0.94;
    this.uniformes.uPortee.value = portee;
    this.presM = Math.min(pres, portee);
    this.planter(rangs, portee);
    this.couvrir(rangs, nappes, portee);
    this.dresser(oeil, pixels);
    return this.bilan;
  }

  /** La portée qu'il faut pour que les plants d'une planche soient entiers en son point le plus proche. */
  private jusquA(p: Peuplement, o: Vector3): number {
    const cos = Math.cos(p.angle);
    const sin = Math.sin(p.angle);
    const u = Math.max(-p.longueur / 2, Math.min(p.longueur / 2, (o.x - p.x) * cos - (o.z - p.z) * sin));
    return (1.05 * (Math.hypot(p.x + u * cos - o.x, p.z - u * sin - o.z, o.y - p.surelevationM) + p.largeur / 2)) / PLANTS_ENTIERS;
  }

  /** Triangles des plants que ces rangs dessineraient jusqu'à `portee`. */
  private prixDes(vus: readonly RangVu[], portee: number): number {
    let n = 0;
    for (const v of vus) {
      const rang = v.p.rangs[v.r];
      if (rang === undefined) continue;
      const { fin, leger, lisible } = this.cout(v.p);
      const rayon = Math.min(portee, lisible);
      const [k0, k1] = RenduCultures.plantsA(v, rang, v.p.pas, rayon);
      const [f0, f1] = RenduCultures.plantsA(v, rang, v.p.pas, this.rayonFin(rayon));
      n += (k1 - k0) * leger + (f1 - f0) * (fin - leger);
    }
    return n;
  }

  /** Les plants, un à un, jusqu'à la portée. */
  private planter(vus: readonly RangVu[], portee: number): void {
    const morceaux: { readonly lot: string; readonly v: RangVu; readonly k0: number; readonly k1: number; readonly d: DetailPlant }[] = [];
    const besoins = new Map<string, number>();
    const silhouettes = new Set<Silhouette>();
    const enDetail = new Set<string>();
    let plants = 0;
    let fruits = 0;
    const prendre = (v: RangVu, k0: number, k1: number, d: DetailPlant): void => {
      if (k1 <= k0) return;
      const s = v.p.silhouette;
      const lot = `${s}/${d}`;
      silhouettes.add(s);
      besoins.set(lot, (besoins.get(lot) ?? 0) + k1 - k0);
      morceaux.push({ lot, v, k0, k1, d });
      plants += k1 - k0;
      if (v.p.eclat > 0 && v.p.tailleFruit > 0) fruits += (k1 - k0) * mesureSilhouette(s, d).fruits;
    };
    for (const v of vus) {
      const rang = v.p.rangs[v.r];
      if (rang === undefined) continue;
      const rayon = Math.min(portee, this.cout(v.p).lisible);
      const [k0, k1] = RenduCultures.plantsA(v, rang, v.p.pas, rayon);
      const [f0, f1] = RenduCultures.plantsA(v, rang, v.p.pas, this.rayonFin(rayon));
      if (f1 > f0) {
        prendre(v, k0, f0, 'champ');
        prendre(v, f0, f1, 'belle');
        prendre(v, f1, k1, 'champ');
      } else prendre(v, k0, k1, 'champ');
      const proche = Math.max(0, Math.abs(v.pied) - v.p.longueur / 2);
      if (v.ecart2 + proche ** 2 < (rayon * PLANTS_ENTIERS) ** 2) enDetail.add(v.p.id);
    }
    for (const [cle, lot] of this.lots) if (!besoins.has(cle) && !this.enChauffe.has(cle)) lot.vider();
    this.enChauffe.clear();
    for (const { lot, v, k0, k1, d } of morceaux) {
      const l = this.lot(lot, v.p.silhouette, d);
      const n = besoins.get(lot);
      // Premier morceau de ce lot : il fait place à tous les siens.
      if (n !== undefined) l.preparer(n);
      besoins.delete(lot);
      l.ajouter(k1 - k0, (f, debut) => {
        ecrirePlants(f, debut, v.p, v.r, k0, k1);
      });
    }
    for (const lot of new Set(morceaux.map((m) => m.lot))) this.lots.get(lot)?.finir();
    this.bilan = { plants, fruits, silhouettes: silhouettes.size, portee, enDetail };
  }

  /** Le couvert, au-delà des plants : rien là où ils sont entiers, des tronçons courts dans le fondu, longs plus loin. */
  private couvrir(rangs: readonly RangVu[], nappes: readonly RangVu[], portee: number): void {
    const troncons: { readonly p: Peuplement; readonly r: number | null; readonly u0: number; readonly u1: number }[] = [];
    const suivant = (v: RangVu, r: number | null): void => {
      const { p } = v;
      if (p.couverture <= 0.02) return;
      const rayon = Math.min(portee, this.cout(p).lisible);
      const dedans = rayon * COUVERT_DEBUT * (1 - JEU_FONDU);
      const dehors = rayon * PLANTS_ENTIERS * (1 + JEU_FONDU);
      const debut = -p.longueur / 2;
      const distance2 = (u: number): number => (u - v.pied) ** 2 + v.ecart2;
      const decouper = (pas: number, k0: number, k1: number, fin: boolean): void => {
        for (let k = k0; k < k1; k += 1) {
          const u0 = debut + k * pas;
          const u1 = Math.min(-debut, u0 + pas);
          if (u1 <= v.u0 || u0 >= v.u1 || u1 - u0 < 1e-3) continue;
          const proche2 = distance2(Math.min(u1, Math.max(u0, v.pied)));
          if (Math.max(distance2(u0), distance2(u1)) < dedans * dedans) continue;
          if (!fin && proche2 < dehors * dehors) decouper(TRONCON_COURT_M, Math.round((k * pas) / TRONCON_COURT_M), Math.round(((k + 1) * pas) / TRONCON_COURT_M), true);
          else troncons.push({ p, r, u0, u1 });
        }
      };
      decouper(TRONCON_LONG_M, 0, Math.ceil(p.longueur / TRONCON_LONG_M), false);
    };
    for (const v of rangs) suivant(v, v.r);
    for (const v of nappes) suivant(v, null);
    this.couvert.preparer(troncons.length);
    this.couvert.ajouter(troncons.length, (f, debut) => {
      troncons.forEach((t, i) => {
        ecrireTroncon(f, debut + i * FLOTTANTS_TRONCON, t.p, t.r, t.u0, t.u1);
      });
    });
    this.couvert.finir();
  }

  /** Le palissage assez proche pour se voir. */
  private dresser(oeil: Vector3, pixels: number): void {
    const lisibles = (x: number, z: number, longueur: number, barres: readonly Barres[]): Barres[] => {
      const distance = Math.hypot(x - oeil.x, oeil.y, z - oeil.z) - longueur / 2;
      return barres.filter((b) => (b.epaisseur * pixels) / Math.max(1, distance) >= BARREAU_LISIBLE_PX);
    };
    const eloignement = (s: Support): number => Math.hypot(s.x - oeil.x, oeil.y, s.z - oeil.z) - s.longueur / 2;
    const detailles = new Set(this.supports.filter((s) => eloignement(s) < PORTEE_DETAIL_SUPPORT_M).sort((a, b) => eloignement(a) - eloignement(b)).slice(0, SUPPORTS_DETAILLES));
    const visibles = [
      // Dans l'ordre de la ferme, pas de la distance : tourner ne recopie rien.
      ...this.supports.flatMap((s) => lisibles(s.x, s.z, s.longueur, detailles.has(s) ? s.barres : s.loin)),
      ...this.peuplements.flatMap((p) => {
        const palissage = this.palissages.get(`${p.id}/${String(p.graine)}`);
        return palissage === undefined ? [] : lisibles(p.x, p.z, p.longueur, palissage.barres);
      }),
    ];
    // T132 : les mêmes barres qu'à la pose d'avant : rien à recopier, rien à renvoyer à la carte graphique.
    if (visibles.length === this.dressees.length && visibles.every((b, i) => b === this.dressees[i])) return;
    this.dressees = visibles;
    const n = visibles.reduce((t, b) => t + b.n, 0);
    let m = this.barreaux;
    if (n > (m?.instanceMatrix.count ?? 0)) {
      if (m !== null) {
        this.groupe.remove(m);
        m.dispose();
      }
      m = new InstancedMesh(this.barreau, this.matBarreaux, 2 ** Math.ceil(Math.log2(Math.max(64, n))));
      m.instanceColor = new InstancedBufferAttribute(new Float32Array(3 * m.instanceMatrix.count), 3);
      m.frustumCulled = false;
      m.renderOrder = -1;
      this.barreaux = m;
      this.groupe.add(m);
    }
    if (m === null) return;
    let i = 0;
    for (const b of visibles) {
      m.instanceMatrix.array.set(b.matrices, 16 * i);
      m.instanceColor?.array.set(b.couleurs, 3 * i);
      i += b.n;
    }
    m.count = n;
    m.visible = n > 0;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor !== null) m.instanceColor.needsUpdate = true;
  }

  private lot(cle: string, s: Silhouette, d: DetailPlant): Lot {
    let l = this.lots.get(cle);
    if (l === undefined) {
      l = new Lot(geometrieSilhouette(s, d), this.plants[this.detail], FLOTTANTS_PLANT);
      this.lots.set(cle, l);
      this.groupe.add(l.maillage);
    }
    l.maillage.material = this.plants[this.detail];
    l.maillage.receiveShadow = this.detail === 'belle';
    return l;
  }

  liberer(): void {
    for (const l of [this.couverts.belle, this.couverts.champ, this.ombre, ...this.lots.values()]) l.liberer();
    this.barreaux?.dispose();
    this.barreau.dispose();
    for (const m of [this.plants.belle, this.plants.champ, this.matCouvert.belle.dessin, this.matCouvert.belle.ombre, this.matCouvert.champ.dessin, this.matCouvert.champ.ombre, this.matBarreaux, this.terres.belle, this.terres.champ]) m.dispose();
  }
}
