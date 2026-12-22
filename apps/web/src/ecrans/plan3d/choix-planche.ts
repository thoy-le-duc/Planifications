/**
 * T119 — la planche sous le doigt, en pixels d'écran (le doigt ne se mesure pas en mètres). Pur.
 * Contrat : ./test/contrat-planche.ts. Seules les planches comptent : ni la bâche d'une serre, ni un
 * arbre, ni un nom ne les cachent.
 */
/** Sur la planche ou à moins de tant de pixels d'elle : une cible d'au moins 44 px, même pour une planche fine. */
export const RAYON_DOIGT_PX = 22;
/** Plus étroite que ça à l'écran, la planche est « de loin » : le tap vole vers la zone. */
export const LARGEUR_CHOISISSABLE_PX = 6;

export interface PointEcran {
  readonly x: number;
  readonly y: number;
}

export interface VolumeTouchable {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly longueur: number;
  readonly largeur: number;
  readonly angle: number;
  /** Hauteur du dessus de la planche (m). */
  readonly hauteur: number;
}

export type Projeter = (x: number, y: number, z: number) => PointEcran | null;

type Point = readonly [number, number, number];

/** La part de [a, b] devant la caméra, en pixels ; `null` si les deux bouts sont derrière. */
function visible(a: Point, b: Point, projeter: Projeter): readonly [PointEcran, PointEcran] | null {
  const pa = projeter(...a);
  const pb = projeter(...b);
  if (pa !== null && pb !== null) return [pa, pb];
  let devant = pa ?? pb;
  if (devant === null) return null;
  // Dichotomie jusqu'au bord de ce que la caméra voit (le plan proche).
  const [vu, cache] = pa !== null ? [a, b] : [b, a];
  const entre = (t: number): Point => [vu[0] + (cache[0] - vu[0]) * t, vu[1] + (cache[1] - vu[1]) * t, vu[2] + (cache[2] - vu[2]) * t];
  const fixe = devant;
  for (let bas = 0, haut = 1, i = 0; i < 20; i += 1) {
    const milieu = (bas + haut) / 2;
    const p = projeter(...entre(milieu));
    if (p === null) haut = milieu;
    else {
      bas = milieu;
      devant = p;
    }
  }
  return pa !== null ? [fixe, devant] : [devant, fixe];
}

function distanceAuSegment(p: PointEcran, a: PointEcran, b: PointEcran): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

export function plancheAuDoigt(doigt: PointEcran, volumes: readonly VolumeTouchable[], projeter: Projeter): string | null {
  let meilleure: { id: string; distance: number; axe: number } | null = null;
  for (const v of volumes) {
    // Les quatre coins (convention de three, comme `coinsRectScene` ; refaits ici : importer la scène découperait le morceau 3D).
    const cos = Math.cos(v.angle);
    const sin = Math.sin(v.angle);
    const au = (sx: number, sz: number): Point => {
      const dx = (sx * v.longueur) / 2;
      const dz = (sz * v.largeur) / 2;
      return [v.x + dx * cos + dz * sin, v.hauteur, v.z - dx * sin + dz * cos];
    };
    const [a, b, c, d] = [au(-1, -1), au(1, -1), au(1, 1), au(-1, 1)];
    // Le contour coupé à ce qui est devant la caméra : de près, une longue planche passe derrière elle.
    const coins = [
      [a, b],
      [b, c],
      [c, d],
      [d, a],
    ].flatMap(([p = a, q = a]) => visible(p, q, projeter) ?? []);
    if (coins.length < 3) continue;
    const cotes = coins.map((p, i) => [p, coins[(i + 1) % coins.length] ?? p] as const);
    let aire = 0;
    let plusLong = 0;
    let bord = Number.POSITIVE_INFINITY;
    let sens = 0;
    let dedans = true;
    for (const [p, q] of cotes) {
      aire += p.x * q.y - q.x * p.y;
      plusLong = Math.max(plusLong, Math.hypot(q.x - p.x, q.y - p.y));
      bord = Math.min(bord, distanceAuSegment(doigt, p, q));
      // Dans un quadrilatère convexe, le doigt est du même côté des quatre bords.
      const cote = Math.sign((q.x - p.x) * (doigt.y - p.y) - (q.y - p.y) * (doigt.x - p.x));
      if (cote !== 0 && sens !== 0 && cote !== sens) dedans = false;
      if (cote !== 0) sens = cote;
    }
    // Largeur apparente : l'aire rapportée au plus long côté.
    if (plusLong === 0 || Math.abs(aire) / 2 / plusLong < LARGEUR_CHOISISSABLE_PX) continue;
    const distance = dedans ? 0 : bord;
    if (distance > RAYON_DOIGT_PX) continue;
    // À égalité (deux planches sous le doigt, vue rasante) : celle dont l'axe est le plus près.
    const axeVu = visible(au(-1, 0), au(1, 0), projeter);
    const axe = axeVu === null ? distance : distanceAuSegment(doigt, ...axeVu);
    if (meilleure === null || distance < meilleure.distance || (distance === meilleure.distance && axe < meilleure.axe)) meilleure = { id: v.id, distance, axe };
  }
  return meilleure?.id ?? null;
}
