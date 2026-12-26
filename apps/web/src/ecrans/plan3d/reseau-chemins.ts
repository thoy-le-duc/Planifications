/**
 * T133 — les lignes des routes, chemins et passages de la scène, et leurs raccordements : partagés par le dessin (./voirie.ts) et la
 * circulation (./circulation.ts), pour que ce qui roule passe là où la jonction se voit. Pur, sans React ni three.
 */
import type { CheminScene, PointScene } from './scene.ts';

/** L'élément d'un tableau dont l'indice est connu valide (une exception sinon : un défaut du moteur, jamais une donnée). */
export function el<T>(tableau: readonly T[], i: number): T {
  const v = tableau[i];
  if (v === undefined) throw new Error(`indice ${String(i)} hors du tableau`);
  return v;
}

export type NatureVoie = 'route' | 'chemin' | 'piste';
/** Un chemin en ligne ouverte (repère de la scène), sans points confondus. */
export interface LigneVoie {
  readonly id: string;
  readonly nature: NatureVoie;
  readonly largeur: number;
  readonly points: readonly PointScene[];
}

export const ecart = (a: PointScene, b: PointScene): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Les extrémités d'un segment (cx, cz, longueur, angle) : la direction est (sin angle, cos angle), dans un sens ou dans l'autre. */
function extremites(g: CheminScene['segments'][number]): [PointScene, PointScene] {
  const dx = (Math.sin(g.angle) * g.longueur) / 2;
  const dz = (Math.cos(g.angle) * g.longueur) / 2;
  return [{ x: g.cx - dx, z: g.cz - dz }, { x: g.cx + dx, z: g.cz + dz }];
}

/** Les chemins de la scène en lignes : les segments se suivent, chacun se lit dans le sens qui part du bout du précédent. */
export function lignesDe(chemins: readonly CheminScene[]): LigneVoie[] {
  return chemins.flatMap((c) => {
    const segments = c.segments.filter((g) => g.longueur > 1e-3).map(extremites);
    const [premier, second] = segments;
    if (premier === undefined) return [];
    const pres = (p: PointScene, s: readonly [PointScene, PointScene]): number => Math.min(ecart(p, s[0]), ecart(p, s[1]));
    const points = second !== undefined && pres(premier[0], second) < pres(premier[1], second) ? [premier[1], premier[0]] : [...premier];
    for (const s of segments.slice(1)) points.push(ecart(el(points, points.length - 1), s[0]) <= ecart(el(points, points.length - 1), s[1]) ? s[1] : s[0]);
    return [{ id: c.id, nature: c.nature ?? 'chemin', largeur: c.largeur, points }];
  });
}

/** Le point de la ligne le plus proche de `p`, et sa distance. */
export function plusProche(p: PointScene, points: readonly PointScene[]): { readonly d: number; readonly q: PointScene } {
  let [d2, qx, qz] = [Infinity, p.x, p.z];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const a = points[i] ?? p;
    const b = points[i + 1] ?? p;
    const l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / l2));
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < d2) [d2, qx, qz] = [d, x, z];
  }
  return { d: Math.sqrt(d2), q: { x: qx, z: qz } };
}

/** Un bout à moins de 3 m du bord d'une autre ligne la rejoint. */
const RACCORD_M = 3;

/** Où le bout `p` se raccorde parmi `autres` : le point le plus proche sur leur axe, ou null. */
export function raccord(p: PointScene, autres: readonly LigneVoie[]): { readonly d: number; readonly q: PointScene; readonly ligne: LigneVoie } | null {
  let meilleur: { d: number; q: PointScene; ligne: LigneVoie } | null = null;
  for (const ligne of autres) {
    // T177 : d'abord écarter, sans rien allouer, une ligne dont chaque segment est à plus de `bord` en x ou en z : elle ne peut pas raccorder.
    const bord = ligne.largeur / 2 + RACCORD_M;
    const pts = ligne.points;
    let loin = true;
    for (let i = 1; loin && i < pts.length; i += 1) {
      const a = pts[i - 1] ?? p;
      const b = pts[i] ?? p;
      loin = (a.x - p.x > bord && b.x - p.x > bord) || (p.x - a.x > bord && p.x - b.x > bord) || (a.z - p.z > bord && b.z - p.z > bord) || (p.z - a.z > bord && p.z - b.z > bord);
    }
    if (loin) continue;
    const k = plusProche(p, ligne.points);
    if (k.d < bord && (meilleur === null || k.d < meilleur.d)) meilleur = { ...k, ligne };
  }
  return meilleur;
}
