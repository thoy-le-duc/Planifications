/**
 * T122a — ce qui porte les cultures : pieds de gouttière, piquets et fils des tomates et des concombres, poteaux et traverses des
 * pergolas. Chaque barre est une instance d'un même barreau ; celles d'une planche se calculent une fois et se copient telles
 * quelles. three seulement pour les matrices.
 */
import { Color, Object3D } from 'three';
import { PROFIL, type Peuplement } from './peuplement.ts';
import { COULEUR_BOIS_3D } from '../../ui/jetons.ts';

/** Des barres de même épaisseur : leurs matrices et couleurs, prêtes à copier. */
export interface Barres {
  readonly n: number;
  readonly epaisseur: number;
  readonly matrices: Float32Array;
  readonly couleurs: Float32Array;
}

const FIL = 0xd9dcd6;
/** T146 : le hors-sol : des sacs clairs sur un support de métal, et l'ombre qu'il fait au sol. */
const SAC = 0xffffff;
const METAL = 0x7d878e;
/** Une ombre douce sur le sol clair, pas une fosse. */
const OMBRE = 0x8d7d5c;

const palissee = (p: Peuplement): boolean => p.profil === PROFIL.haie && p.silhouette !== 'mais' && p.silhouette !== 'asperge';
/** Le fil est à hauteur de travail tant que la culture n'y est pas, puis la suit, par pas de 10 cm. */
const hauteurDuFil = (p: Peuplement): number => Math.max(Math.min(1.9, p.sousBacheM), Math.min(p.sousBacheM, Math.ceil(p.hauteurM * 10.2) / 10));

/** Ce qui change le palissage d'une planche ; vide : elle n'en a pas. */
export function cleDePalissage(p: Peuplement): string {
  const lieu = `${p.x.toFixed(2)},${p.z.toFixed(2)},${p.longueur.toFixed(2)}`;
  if (p.profil === PROFIL.plafond) return `pergola ${lieu}`;
  if (palissee(p)) return `fil ${hauteurDuFil(p).toFixed(1)} ${String(p.rangs.length)} ${lieu}`;
  return '';
}

/** Une barre à poser : sa place, sa longueur (debout : sa hauteur ; couchée : le long de la planche), sa couleur et, couchée, sa section. */
interface Barre {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly long: number;
  readonly couche: boolean;
  readonly couleur: string | number;
  /** Épaisseur en hauteur et en travers, quand elle n'est pas ronde. */
  readonly section?: readonly [number, number];
}

/** Les barres groupées par épaisseur (la plus grande section dit de combien loin elles se voient), en matrices prêtes à copier. */
function assembler(parEpaisseur: ReadonlyMap<number, readonly Barre[]>, angle: number): readonly Barres[] {
  const t = new Object3D();
  const c = new Color();
  return [...parEpaisseur].map(([epaisseur, liste]) => {
    const matrices = new Float32Array(16 * liste.length);
    const couleurs = new Float32Array(3 * liste.length);
    liste.forEach((q, i) => {
      t.position.set(q.x, q.y, q.z);
      t.rotation.set(0, q.couche ? angle : 0, q.couche ? -Math.PI / 2 : 0, 'YXZ');
      const [haut, travers] = q.section ?? [epaisseur, epaisseur];
      t.scale.set(haut, q.long, travers);
      t.updateMatrix();
      t.matrix.toArray(matrices, 16 * i);
      c.set(q.couleur).toArray(couleurs, 3 * i);
    });
    return { n: liste.length, epaisseur, matrices, couleurs };
  });
}

/** Un sac tous les tant de mètres au moins, et le jour entre deux. */
const PAS_SAC_M = 1.1;
const JOUR_ENTRE_SACS_M = 0.28;
const SACS_MAX = 32;
const PIEDS_MAX = 12;

/**
 * T146 — le support d'une planche hors-sol, à la hauteur de travail `hauteurM` : des sacs distincts sur
 * deux rangées de pieds, et leur ombre au sol. `couleur` : celle d'un filtre, qui l'emporte sur tout.
 * `loin` : un seul long sac et l'ombre (deux barres), pour les supports qui ne sont pas devant la caméra.
 */
export function barresDuSupport(v: { readonly x: number; readonly z: number; readonly longueur: number; readonly largeur: number; readonly angle: number }, hauteurM: number, couleur: string | null = null, loin = false): readonly Barres[] {
  const parEpaisseur = new Map<number, Barre[]>();
  const cos = Math.cos(v.angle);
  const sin = Math.sin(v.angle);
  const poser = (epaisseur: number, dx: number, dz: number, y: number, long: number, couche: boolean, teinte: number, section?: readonly [number, number]): void => {
    let liste = parEpaisseur.get(epaisseur);
    if (liste === undefined) parEpaisseur.set(epaisseur, (liste = []));
    liste.push({ x: v.x + dx * cos + dz * sin, y, z: v.z - dx * sin + dz * cos, long, couche, couleur: couleur ?? teinte, ...(section === undefined ? {} : { section }) });
  };
  const travers = Math.min(0.96, v.largeur * 1.2);
  const n = loin ? 1 : Math.min(SACS_MAX, Math.max(1, Math.floor(v.longueur / PAS_SAC_M)));
  const pas = v.longueur / n;
  for (let k = 0; k < n; k += 1) poser(travers, -v.longueur / 2 + k * pas + JOUR_ENTRE_SACS_M / 2, 0, hauteurM + 0.02, pas - JOUR_ENTRE_SACS_M, true, SAC, [0.15, travers]);
  const pieds = loin ? 0 : Math.min(PIEDS_MAX, Math.max(2, Math.round(v.longueur / 2.5) + 1));
  for (const cote of [-0.5, 0.5]) {
    for (let k = 0; k < pieds; k += 1) poser(0.07, (k / (pieds - 1) - 0.5) * (v.longueur - 0.2), cote * travers * 0.8, 0, hauteurM - 0.06, false, METAL);
  }
  const ombre = v.largeur * 1.9;
  // Décalée d'un côté, comme au soleil : vue de haut, elle dit que les sacs sont en l'air.
  poser(ombre, -v.longueur / 2, v.largeur * 0.55, 0.03, v.longueur, true, OMBRE, [0.02, ombre]);
  return assembler(parEpaisseur, v.angle);
}

export function barresDe(p: Peuplement): readonly Barres[] {
  const parEpaisseur = new Map<number, Barre[]>();
  const cos = Math.cos(p.angle);
  const sin = Math.sin(p.angle);
  const poser = (epaisseur: number, dx: number, dz: number, y: number, long: number, couche: boolean, couleur: string | number): void => {
    let liste = parEpaisseur.get(epaisseur);
    if (liste === undefined) parEpaisseur.set(epaisseur, (liste = []));
    liste.push({ x: p.x + dx * cos + dz * sin, y, z: p.z - dx * sin + dz * cos, long, couche, couleur });
  };
  const fil = (epaisseur: number, dz: number, y: number, couleur: string | number): void => {
    poser(epaisseur, -p.longueur / 2, dz, y, p.longueur, true, couleur);
  };
  const piquets = (epaisseur: number, n: number, dz: number, h: number, couleur: string | number): void => {
    for (let k = 0; k < n; k += 1) poser(epaisseur, (k / (n - 1) - 0.5) * (p.longueur - 0.1), dz, 0, h, false, couleur);
  };
  if (p.profil === PROFIL.plafond) {
    const h = p.hauteurM * 0.88;
    for (const c of [-0.46, 0.46]) {
      piquets(0.09, Math.max(2, Math.round(p.longueur / 4) + 1), c * Math.max(p.largeurPlantM, p.largeur), h, COULEUR_BOIS_3D);
      fil(0.05, c * Math.max(p.largeurPlantM, p.largeur), h, COULEUR_BOIS_3D);
    }
  } else if (palissee(p)) {
    const h = hauteurDuFil(p);
    for (const r of p.rangs) {
      piquets(0.05, Math.max(2, Math.round(p.longueur / 6) + 1), r.dz, h, COULEUR_BOIS_3D);
      fil(0.018, r.dz, h, FIL);
    }
  }
  return assembler(parEpaisseur, p.angle);
}
