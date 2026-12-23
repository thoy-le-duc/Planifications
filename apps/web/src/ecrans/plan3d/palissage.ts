/**
 * T122a — ce qui porte les cultures : pieds de gouttière, piquets et fils des tomates et des concombres, poteaux et traverses des
 * pergolas. Chaque barre est une instance d'un même barreau ; celles d'une planche se calculent une fois et se copient telles
 * quelles. three seulement pour les matrices.
 */
import { Color, Object3D } from 'three';
import { PROFIL, type Peuplement } from './peuplement.ts';
import { piedsDeGouttiere } from './plants.ts';
import { COULEUR_BOIS_3D } from '../../ui/jetons.ts';

/** Des barres de même épaisseur : leurs matrices et couleurs, prêtes à copier. */
export interface Barres {
  readonly n: number;
  readonly epaisseur: number;
  readonly matrices: Float32Array;
  readonly couleurs: Float32Array;
}

const ACIER = 0xc9cdc8;
const FIL = 0xd9dcd6;

const palissee = (p: Peuplement): boolean => p.profil === PROFIL.haie && p.silhouette !== 'mais' && p.silhouette !== 'asperge';
/** Le fil est à hauteur de travail tant que la culture n'y est pas, puis la suit, par pas de 10 cm. */
const hauteurDuFil = (p: Peuplement): number => Math.max(Math.min(1.9, p.sousBacheM), Math.min(p.sousBacheM, Math.ceil(p.hauteurM * 10.2) / 10));

/** Ce qui change le palissage d'une planche ; vide : elle n'en a pas. */
export function cleDePalissage(p: Peuplement): string {
  const lieu = `${p.x.toFixed(2)},${p.z.toFixed(2)},${p.longueur.toFixed(2)}`;
  if (p.profil === PROFIL.plafond) return `pergola ${lieu}`;
  if (palissee(p)) return `fil ${hauteurDuFil(p).toFixed(1)} ${String(p.rangs.length)} ${lieu}`;
  return p.surelevationM > 0 ? `gouttiere ${lieu}` : '';
}

export function barresDe(p: Peuplement): readonly Barres[] {
  const parEpaisseur = new Map<number, { x: number; y: number; z: number; long: number; couche: boolean; couleur: string | number }[]>();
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
  if (p.surelevationM > 0) for (const dz of [-0.3, 0.3]) piquets(0.05, piedsDeGouttiere(p.longueur), dz * p.largeur, p.surelevationM, ACIER);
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
  const t = new Object3D();
  const c = new Color();
  return [...parEpaisseur].map(([epaisseur, liste]) => {
    const matrices = new Float32Array(16 * liste.length);
    const couleurs = new Float32Array(3 * liste.length);
    liste.forEach((q, i) => {
      t.position.set(q.x, q.y, q.z);
      t.rotation.set(0, q.couche ? p.angle : 0, q.couche ? -Math.PI / 2 : 0, 'YXZ');
      t.scale.set(epaisseur, q.long, epaisseur);
      t.updateMatrix();
      t.matrix.toArray(matrices, 16 * i);
      c.set(q.couleur).toArray(couleurs, 3 * i);
    });
    return { n: liste.length, epaisseur, matrices, couleurs };
  });
}
