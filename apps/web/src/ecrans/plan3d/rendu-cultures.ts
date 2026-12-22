/**
 * T122a — le rendu des cultures au naturel, hors de React : de loin, un seul maillage de couvert pour toute la ferme ; autour de la
 * caméra, de vrais plants à leur écartement réel, un maillage par silhouette. Les plants visibles se choisissent par rang, en
 * coupant chaque rang par le champ de la caméra et par une sphère : la portée (son rayon) se règle d'elle-même pour que le
 * nombre de triangles tienne dans une enveloppe. Elle varie continûment, et le passage de l'un à l'autre se fait dans les
 * nuanceurs : aucun saut à l'image. Un objet par vue ; ./Cultures.tsx le branche à fiber.
 */
import { Color, Frustum, Group, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Matrix4, Mesh, DynamicDrawUsage, Float32BufferAttribute, InstancedMesh, MeshLambertMaterial, Object3D, type BufferGeometry, type Camera, type Material } from 'three';
import { geometrieSilhouette, mesureSilhouette } from './geometries-silhouettes.ts';
import type { DetailPlant } from './geometries-plants.ts';
import { materiauCouvert, materiauPlants, materiauTerre, uniformes } from './materiaux-cultures.ts';
import { FLOTTANTS_PLANT, FLOTTANTS_TRONCON, hauteurSousBache, peuplementDe, plantsDuRang, PLANTS_ENTIERS, PROFIL, tronconsDe, type Peuplement } from './peuplement.ts';
import { LARGEUR_ECRAN_ETROIT_PX, piedsDeGouttiere, type PlantsPlanche } from './plants.ts';
import type { Scene, SceneFiltree } from './scene.ts';
import type { Silhouette } from './silhouettes.ts';
import { COULEUR_BOIS_3D } from '../../ui/jetons.ts';

/** Triangles des plants proches, au plus, selon la qualité et la largeur de l'écran. */
export const ENVELOPPE_PLANTS: Readonly<Record<DetailPlant, { readonly large: number; readonly etroit: number }>> = {
  belle: { large: 180_000, etroit: 100_000 },
  champ: { large: 22_000, etroit: 20_000 },
};
/** Triangles du couvert de toute la ferme, au plus : les tronçons s'allongent pour y tenir. */
export const ENVELOPPE_COUVERT: Readonly<Record<DetailPlant, number>> = { belle: 24_000, champ: 9_000 };
/** Mailles d'un tronçon du couvert, le long et en travers. */
const MAILLES: Readonly<Record<DetailPlant, readonly [number, number]>> = { belle: [6, 6], champ: [3, 4] };
const TRONCON_MIN_M = 4;
/** Un plant se dessine un à un tant qu'il fait ce nombre de pixels de large (ou quatre fois plus de haut) ; au téléphone, l'enveloppe va aux plus proches. */
const PLANT_LISIBLE_PX = { large: 2.4, etroit: 3 } as const;
const PORTEE_MAX_M = 250;
/** En « Belle », le détail complet jusqu'à cette part de la portée ; au-delà, la silhouette allégée. */
const PART_FINE = 0.42;
/** Les plants se rechoisissent quand la caméra a bougé de cette part de sa distance au sol (m au moins) ou tourné de cet angle. */
const PAS_CAMERA = 0.03;
const PAS_CAMERA_MIN_M = 0.4;
const COS_ROTATION = Math.cos(0.04);
/** Marge autour du champ de la caméra : de quoi tourner un peu, et garder les ombres qui y entrent. */
const MARGE_M = 1.2;
const MARGE_PART = 0.05;

const NOMS = ['iA', 'iB', 'iC', 'iF', 'iE'] as const;

/** Un maillage instancié à attributs entrelacés, dont la place grandit au besoin. */
class Lot {
  readonly maillage: Mesh<InstancedBufferGeometry, Material>;
  private readonly flottants: number;
  private tampon: InstancedInterleavedBuffer;
  n = 0;

  constructor(modele: BufferGeometry, materiau: Material, ombre: Material, flottants: number) {
    this.flottants = flottants;
    const g = new InstancedBufferGeometry();
    for (const [nom, a] of Object.entries(modele.attributes)) g.setAttribute(nom, a);
    g.setIndex(modele.index);
    g.instanceCount = 0;
    this.maillage = new Mesh(g, materiau);
    this.maillage.customDepthMaterial = ombre;
    this.maillage.frustumCulled = false;
    this.maillage.visible = false;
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

  ajouter(f: Float32Array): void {
    this.tampon.array.set(f, this.n * this.flottants);
    this.n += f.length / this.flottants;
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

/** Un rang d'une planche, coupé par le champ de la caméra : ce qui peut se dessiner, avant la portée. */
interface RangVu {
  readonly p: Peuplement;
  readonly r: number;
  /** Bornes dans le champ, le long de la planche (m, depuis son milieu). */
  readonly u0: number;
  readonly u1: number;
  /** Pied de la caméra sur la droite du rang, et carré de la distance qui l'en sépare. */
  readonly pied: number;
  readonly ecart2: number;
  /** Triangles d'un plant, de près et plus loin. */
  readonly fin: number;
  readonly leger: number;
  /** Portée propre à cette culture : au-delà, ses plants sont trop petits à l'écran. */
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

export class RenduCultures {
  /** Tout ce que les cultures dessinent. */
  readonly groupe = new Group();
  readonly terre = materiauTerre();
  private readonly uniformes = uniformes();
  private readonly plantsBelle = materiauPlants(this.uniformes, true);
  private readonly plantsChamp = materiauPlants(this.uniformes, false);
  private readonly matCouvert = { belle: materiauCouvert(this.uniformes, false), champ: materiauCouvert(this.uniformes, true) };
  private readonly couverts = { belle: this.nouveauCouvert('belle'), champ: this.nouveauCouvert('champ') };
  private readonly lots = new Map<string, Lot>();
  /** Lots préparés, pas encore passés par une image. */
  private readonly enChauffe = new Set<string>();
  private readonly matBarreaux = new MeshLambertMaterial();
  private readonly barreau = geometrieBarreau();
  private barreaux: InstancedMesh | null = null;
  private peuplements: readonly Peuplement[] = [];
  /** Plants d'un rang, calculés à la première approche et gardés jusqu'à la semaine suivante. */
  private readonly rangs = new Map<string, Float32Array>();
  private detail: DetailPlant = 'champ';
  private ombres = false;
  private bilan: BilanCultures = VIDE;
  private readonly choix = { x: Infinity, y: 0, z: 0, dx: 0, dy: 0, dz: 0, h: 0 };
  private readonly champ = new Frustum();
  private readonly matrice = new Matrix4();

  constructor() {
    this.groupe.add(this.couverts.belle.maillage, this.couverts.champ.maillage);
  }

  private nouveauCouvert(detail: DetailPlant): Lot {
    return new Lot(geometrieBande(...MAILLES[detail]), this.matCouvert[detail].dessin, this.matCouvert[detail].ombre, FLOTTANTS_TRONCON);
  }

  private get couvert(): Lot {
    return this.couverts[this.detail];
  }

  /** L'heure du vent (s), en « Belle ». */
  vent(t: number): void {
    this.uniformes.uTemps.value = t;
  }

  fixerQualite(detail: DetailPlant): void {
    if (detail !== this.detail) this.couvert.vider();
    this.detail = detail;
    this.ombres = detail === 'belle';
    this.couvert.maillage.castShadow = this.ombres;
    this.couvert.maillage.receiveShadow = this.ombres;
  }

  /** La semaine, un filtre ou la qualité ont changé : le couvert est refait, les plants se rechoisissent à la prochaine image. */
  peupler(scene: Scene, filtree: SceneFiltree, plants: readonly (PlantsPlanche | null)[]): void {
    const liste: Peuplement[] = [];
    plants.forEach((p, i) => {
      const v = scene.volumes[i];
      const f = filtree.volumes[i];
      if (p === null || v === undefined || f === undefined) return;
      const q = peuplementDe(p, v, f.estompe || f.couleur !== v.couleur ? f.couleur : null, hauteurSousBache(v, scene.batiments));
      if (q !== null) liste.push(q);
    });
    this.peuplements = liste;
    this.rangs.clear();
    this.choix.x = Infinity;
    const metres = liste.reduce((s, p) => s + p.longueur * p.rangs.length, 0);
    const morceaux = ENVELOPPE_COUVERT[this.detail] / (2 * MAILLES[this.detail][0] * MAILLES[this.detail][1]);
    // Chaque rang coûte au moins un tronçon : le reste de l'enveloppe se partage au mètre.
    const rangs = liste.reduce((s, p) => s + p.rangs.length, 0);
    const longueurMax = Math.max(TRONCON_MIN_M, metres / Math.max(1, morceaux - rangs));
    const troncons = liste.map((p) => tronconsDe(p, longueurMax));
    this.couvert.preparer(troncons.reduce((s, t) => s + t.length, 0) / FLOTTANTS_TRONCON);
    for (const t of troncons) this.couvert.ajouter(t);
    this.couvert.finir();
    this.chauffer();
    this.palisser();
  }

  /**
   * Les silhouettes présentes se préparent à l'image suivante, avec un plant de taille nulle : géométrie envoyée et nuanceur compilé
   * avant que la caméra n'arrive, pas pendant son vol.
   */
  private chauffer(): void {
    const rien = new Float32Array(FLOTTANTS_PLANT);
    for (const s of new Set(this.peuplements.map((p) => p.silhouette))) {
      for (const d of this.detail === 'belle' ? (['belle', 'champ'] as const) : (['champ'] as const)) {
        const cle = `${s}/${d}`;
        if (this.lots.has(cle)) continue;
        const l = this.lot(cle, s, d);
        l.ajouter(rien);
        l.finir();
        this.enChauffe.add(cle);
      }
    }
  }

  /** Pieds de gouttière, piquets et fils des cultures palissées, poteaux et traverses des pergolas : un seul maillage. */
  private palisser(): void {
    const pieces: { x: number; y: number; z: number; angle: number; long: number; e: number; couche: boolean; couleur: string | number }[] = [];
    const BOIS = COULEUR_BOIS_3D;
    for (const p of this.peuplements) {
      const cos = Math.cos(p.angle);
      const sin = Math.sin(p.angle);
      const lieu = (dx: number, dz: number): { x: number; z: number } => ({ x: p.x + dx * cos + dz * sin, z: p.z - dx * sin + dz * cos });
      const fil = (dz: number, y: number, e: number, couleur: string | number): void => {
        pieces.push({ ...lieu(-p.longueur / 2, dz), y, angle: p.angle, long: p.longueur, e, couche: true, couleur });
      };
      const piquets = (n: number, dz: number, h: number, e: number, couleur: string | number): void => {
        for (let k = 0; k < n; k += 1) pieces.push({ ...lieu(n === 1 ? 0 : (k / (n - 1) - 0.5) * (p.longueur - 0.1), dz), y: 0, angle: 0, long: h, e, couche: false, couleur });
      };
      if (p.surelevationM > 0) for (const dz of [-0.3, 0.3]) piquets(piedsDeGouttiere(p.longueur), dz * p.largeur, p.surelevationM, 0.05, 0xc9cdc8);
      if (p.profil === PROFIL.plafond) {
        const l = Math.max(p.largeurPlantM, p.largeur) / 2;
        for (const c of [-0.92, 0.92]) {
          piquets(Math.max(2, Math.round(p.longueur / 4) + 1), c * l, p.hauteurM * 0.88, 0.09, BOIS);
          fil(c * l, p.hauteurM * 0.88, 0.05, BOIS);
        }
      } else if (p.profil === PROFIL.haie && p.silhouette !== 'mais' && p.silhouette !== 'asperge') {
        // Le fil est à hauteur de travail tant que la culture n'y est pas, puis la suit.
        const h = Math.max(Math.min(1.9, p.sousBacheM), p.hauteurM * 1.02);
        for (const r of p.rangs) {
          piquets(Math.max(2, Math.round(p.longueur / 6) + 1), r.dz, h, 0.05, BOIS);
          fil(r.dz, h, 0.018, 0xd9dcd6);
        }
      }
    }
    if (this.barreaux !== null) {
      this.groupe.remove(this.barreaux);
      this.barreaux.dispose();
      this.barreaux = null;
    }
    if (pieces.length === 0) return;
    const m = new InstancedMesh(this.barreau, this.matBarreaux, pieces.length);
    m.frustumCulled = false;
    m.castShadow = this.ombres;
    const t = new Object3D();
    const c = new Color();
    pieces.forEach((q, i) => {
      t.position.set(q.x, q.y, q.z);
      t.rotation.set(0, q.angle, q.couche ? -Math.PI / 2 : 0, 'YXZ');
      t.scale.set(q.e, q.long, q.e);
      t.updateMatrix();
      m.setMatrixAt(i, t.matrix);
      m.setColorAt(i, c.set(q.couleur));
    });
    this.barreaux = m;
    this.groupe.add(m);
  }

  /** Les rangs que le champ de la caméra croise, avec la part qui s'y trouve. */
  private rangsVus(ox: number, oy: number, oz: number): RangVu[] {
    const vus: RangVu[] = [];
    for (const p of this.peuplements) {
      const cos = Math.cos(p.angle);
      const sin = Math.sin(p.angle);
      const rayon = Math.hypot(p.longueur, p.largeur) / 2;
      const d = Math.hypot(p.x - ox, p.z - oz);
      const lisible = Math.min(PORTEE_MAX_M, this.uniformes.uLisible.value * p.tailleVueM);
      if (d - rayon > lisible) continue;
      const fin = mesureSilhouette(p.silhouette, this.detail).triangles;
      const leger = mesureSilhouette(p.silhouette, 'champ').triangles;
      const yMilieu = p.surelevationM + p.hauteurM / 2;
      const marge = MARGE_M + MARGE_PART * Math.max(0, d - rayon) + p.largeurPlantM / 2 + p.hauteurM / 2;
      p.rangs.forEach((rang, r) => {
        const cx = p.x + rang.dz * sin;
        const cz = p.z + rang.dz * cos;
        // Le rang est un segment : chaque plan du champ en retire un bout.
        let u0 = -p.longueur / 2;
        let u1 = p.longueur / 2;
        for (const plan of this.champ.planes) {
          const n = plan.normal;
          const c0 = n.x * cx + n.y * yMilieu + n.z * cz + plan.constant + marge;
          const pente = n.x * cos - n.z * sin;
          if (Math.abs(pente) < 1e-9) {
            if (c0 < 0) u1 = u0 - 1;
          } else if (pente > 0) u0 = Math.max(u0, -c0 / pente);
          else u1 = Math.min(u1, -c0 / pente);
        }
        if (u1 <= u0) return;
        const pied = (ox - cx) * cos - (oz - cz) * sin;
        const px = cx + pied * cos;
        const pz = cz - pied * sin;
        vus.push({ p, r, u0, u1, pied, ecart2: (px - ox) ** 2 + (pz - oz) ** 2 + (oy - rang.y) ** 2, fin, leger, lisible });
      });
    }
    return vus;
  }

  /** Bornes (k0, k1 exclu) des plants du rang à portée `portee`. */
  private static bornes(v: RangVu, portee: number): readonly [number, number] {
    const demi = Math.min(portee, v.lisible) ** 2 - v.ecart2;
    const rang = v.p.rangs[v.r];
    if (demi <= 0 || rang === undefined) return [0, 0];
    const l = Math.sqrt(demi);
    const k0 = Math.max(0, Math.ceil((Math.max(v.u0, v.pied - l) - rang.debut) / v.p.pas));
    const k1 = Math.min(rang.nombre, Math.floor((Math.min(v.u1, v.pied + l) - rang.debut) / v.p.pas) + 1);
    return k1 > k0 ? [k0, k1] : [0, 0];
  }

  /** Choisit et pose les plants proches si la caméra a assez bougé ; rend le bilan, le même objet tant que rien ne change. */
  suivre(camera: Camera, hauteurPx: number, largeurPx: number): BilanCultures {
    const e = camera.matrixWorld.elements;
    const [ox, oy, oz] = [e[12], e[13], e[14]];
    const [dx, dy, dz] = [e[8], e[9], e[10]];
    const c = this.choix;
    const seuil = Math.max(PAS_CAMERA_MIN_M, PAS_CAMERA * oy);
    if (c.h === hauteurPx && Math.hypot(ox - c.x, oy - c.y, oz - c.z) < seuil && dx * c.dx + dy * c.dy + dz * c.dz > COS_ROTATION) return this.bilan;
    Object.assign(c, { x: ox, y: oy, z: oz, dx, dy, dz, h: hauteurPx });
    this.matrice.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.champ.setFromProjectionMatrix(this.matrice);

    const ecran = largeurPx < LARGEUR_ECRAN_ETROIT_PX ? 'etroit' : 'large';
    // Un mètre vu à la distance d fait projection[5] × hauteur / 2 / d pixels.
    this.uniformes.uLisible.value = (camera.projectionMatrix.elements[5] * hauteurPx) / (2 * PLANT_LISIBLE_PX[ecran]);
    const vus = this.rangsVus(ox, oy, oz);
    const enveloppe = ENVELOPPE_PLANTS[this.detail][ecran];
    const cout = (portee: number): number => vus.reduce((s, v) => {
      const [k0, k1] = RenduCultures.bornes(v, portee);
      const [f0, f1] = RenduCultures.bornes(v, portee * PART_FINE);
      return s + (k1 - k0) * v.leger + (f1 - f0) * (v.fin - v.leger);
    }, 0);
    let portee = vus.reduce((m, v) => Math.max(m, v.lisible), 0);
    if (cout(portee) > enveloppe) {
      let bas = 0;
      for (let i = 0; i < 12; i += 1) {
        const m = (bas + portee) / 2;
        if (cout(m) > enveloppe) portee = m;
        else bas = m;
      }
      portee = bas;
    }
    this.uniformes.uPortee.value = portee;
    this.uniformes.uOeil.value.set(ox, oy, oz);
    this.poser(vus, portee);
    return this.bilan;
  }

  private poser(vus: readonly RangVu[], portee: number): void {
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
      const [k0, k1] = RenduCultures.bornes(v, portee);
      const [f0, f1] = this.detail === 'belle' ? RenduCultures.bornes(v, portee * PART_FINE) : [k1, k1];
      if (f1 > f0) {
        prendre(v, k0, f0, 'champ');
        prendre(v, f0, f1, 'belle');
        prendre(v, f1, k1, 'champ');
      } else prendre(v, k0, k1, 'champ');
      const proche = Math.max(0, Math.abs(v.pied) - v.p.longueur / 2);
      if (v.ecart2 + proche ** 2 < (Math.min(portee, v.lisible) * PLANTS_ENTIERS) ** 2) enDetail.add(v.p.id);
    }
    for (const [cle, lot] of this.lots) if (!besoins.has(cle) && !this.enChauffe.has(cle)) lot.vider();
    this.enChauffe.clear();
    for (const { lot, v, k0, k1, d } of morceaux) {
      const l = this.lot(lot, v.p.silhouette, d);
      const n = besoins.get(lot);
      // Premier morceau de ce lot : il fait place à tous les siens.
      if (n !== undefined) l.preparer(n);
      besoins.delete(lot);
      const cle = `${v.p.id}/${String(v.r)}`;
      let f = this.rangs.get(cle);
      if (f === undefined) {
        f = plantsDuRang(v.p, v.r);
        this.rangs.set(cle, f);
      }
      l.ajouter(f.subarray(k0 * FLOTTANTS_PLANT, k1 * FLOTTANTS_PLANT));
    }
    for (const lot of new Set(morceaux.map((m) => m.lot))) this.lots.get(lot)?.finir();
    this.bilan = { plants, fruits, silhouettes: silhouettes.size, portee, enDetail };
  }

  private lot(cle: string, s: Silhouette, d: DetailPlant): Lot {
    let l = this.lots.get(cle);
    if (l === undefined) {
      l = new Lot(geometrieSilhouette(s, d), this.plants.dessin, this.plants.ombre, FLOTTANTS_PLANT);
      this.lots.set(cle, l);
      this.groupe.add(l.maillage);
    }
    l.maillage.material = this.plants.dessin;
    l.maillage.customDepthMaterial = this.plants.ombre;
    l.maillage.castShadow = this.ombres;
    l.maillage.receiveShadow = this.ombres;
    return l;
  }

  /** Les matériaux des plants : balancés par le vent en « Belle ». */
  private get plants(): ReturnType<typeof materiauPlants> {
    return this.detail === 'belle' ? this.plantsBelle : this.plantsChamp;
  }

  liberer(): void {
    for (const l of [this.couverts.belle, this.couverts.champ, ...this.lots.values()]) l.liberer();
    this.barreaux?.dispose();
    this.barreau.dispose();
    for (const m of [this.plantsBelle, this.plantsChamp, this.matCouvert.belle, this.matCouvert.champ]) {
      m.dessin.dispose();
      m.ombre.dispose();
    }
    this.matBarreaux.dispose();
    this.terre.dispose();
  }
}
