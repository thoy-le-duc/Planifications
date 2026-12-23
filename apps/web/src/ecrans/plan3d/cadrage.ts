/**
 * Cadrage et vol de la caméra de la vue 3D (T29, Q30) : fonctions pures, des nombres en entrée et
 * en sortie. Ni React, ni three, ni DOM, ni horloge : le module est importable sous Node, ne
 * pèse rien au démarrage, et se teste sans navigateur. Contrat : ./test/contrat-camera.ts.
 *
 * Repère de la scène (celui de scene.ts) : x vers la droite, y vers le haut, z vers l'avant du
 * plan ; le sol est y = 0. Distances en mètres de scène, angles en radians, sauf `champVertical`
 * (degrés, comme le `fov` de three).
 */
import type { BatimentScene, Scene } from './scene.ts';

export interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Parallélépipède aligné sur les axes, tourné de `angle` autour de la verticale de son centre (convention de three). */
export interface Boite {
  readonly min: Point3;
  readonly max: Point3;
  readonly angle?: number;
}

export interface Pose {
  readonly position: Point3;
  readonly cible: Point3;
}

/** Vecteur horizontal qui va de la cible vers la caméra. */
export interface Direction {
  readonly x: number;
  readonly z: number;
}

export type CibleVol =
  | { readonly sorte: 'ferme' }
  | { readonly sorte: 'zone'; readonly id: string }
  | { readonly sorte: 'planche'; readonly id: string }
  /** T28c : un bâtiment (une serre qui abrite une zone vole vers sa zone ; un hangar, un magasin vers lui-même). */
  | { readonly sorte: 'batiment'; readonly id: string };

/**
 * Ce que le cadrage lit de la scène. Une scène écrite à la main (T29) n'a ni angle, ni contour, ni
 * bâtiments : tout ce que T28c y ajoute est facultatif ici.
 */
export interface SceneCadrable {
  readonly socles: readonly (Pick<Scene['socles'][number], 'id' | 'x' | 'z' | 'largeur' | 'profondeur'> & { readonly angle?: number; readonly batimentId?: string | null })[];
  readonly volumes: readonly (Pick<Scene['volumes'][number], 'id' | 'zoneId' | 'x' | 'z' | 'longueur' | 'largeur' | 'hauteur'> & { readonly angle?: number })[];
  readonly batiments?: readonly Pick<BatimentScene, 'id' | 'x' | 'z' | 'largeur' | 'profondeur' | 'hauteur' | 'angle'>[];
}

export interface Vol {
  readonly depart: Pose;
  readonly arrivee: Pose;
  readonly dureeMs: number;
}

/** Durée maximale d'un vol (ms). */
export const DUREE_VOL_MAX_MS = 600;
/** Part de l'écran laissée libre autour de la boîte cadrée. */
export const MARGE_CADRAGE = 0.1;
/** Plongée de la caméra sur la cible (degrés). */
export const PLONGEE_DEGRES = 45;
/** Distance minimale de la caméra à sa cible (m) : une planche minuscule ne colle pas la caméra au sol. */
export const DISTANCE_MIN_M = 3;

/** Durée d'un vol : un socle de 250 ms, plus 4 ms par mètre parcouru, plafonnée. */
const DUREE_BASE_MS = 250;
const MS_PAR_METRE = 4;
/** Profondeur minimale d'un coin devant la caméra (m), pour qu'aucun ne passe derrière. */
const PROFONDEUR_MIN_M = 1e-3;

function distance3(a: Point3, b: Point3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

// ── Les boîtes ───────────────────────────────────────────────────────────────────────────────

/** Emprise au sol et hauteur cumulées des éléments d'une cible ; `vide` tant que rien n'a été ajouté. */
interface Cumul {
  vide: boolean;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  hauteur: number;
}

function ajouter(c: Cumul, x0: number, x1: number, z0: number, z1: number, hauteur: number): void {
  c.x0 = c.vide ? x0 : Math.min(c.x0, x0);
  c.x1 = c.vide ? x1 : Math.max(c.x1, x1);
  c.z0 = c.vide ? z0 : Math.min(c.z0, z0);
  c.z1 = c.vide ? z1 : Math.max(c.z1, z1);
  c.hauteur = Math.max(c.hauteur, hauteur);
  c.vide = false;
}

/** Ajoute un rectangle tourné de `angle` (convention de three) : l'emprise est celle de ses 4 coins. */
function ajouterRect(c: Cumul, cx: number, cz: number, ex: number, ez: number, angle: number, hauteur: number): void {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = (Math.abs(ex * cos) + Math.abs(ez * sin)) / 2;
  const dz = (Math.abs(ex * sin) + Math.abs(ez * cos)) / 2;
  ajouter(c, cx - dx, cx + dx, cz - dz, cz + dz, hauteur);
}

/** La boîte d'un rectangle tourné : ses dimensions telles quelles, autour de son centre, avec son angle. */
function boiteTournee(cx: number, cz: number, ex: number, ez: number, angle: number, hauteur: number): Boite {
  const boite: Boite = { min: { x: cx - ex / 2, y: 0, z: cz - ez / 2 }, max: { x: cx + ex / 2, y: hauteur, z: cz + ez / 2 } };
  return angle === 0 ? boite : { ...boite, angle };
}

/**
 * La boîte à cadrer : toute la ferme, une zone (son socle et ses planches), une planche ou un
 * bâtiment. `null` : rien à cadrer. Une zone abritée est le rectangle de sa serre (tourné) ; une
 * ferme est l'emprise, sur les axes, des coins de chaque socle, bâtiment et planche.
 */
export function boiteDe(scene: SceneCadrable, cible: CibleVol): Boite | null {
  const batiments = scene.batiments ?? [];
  const c: Cumul = { vide: true, x0: 0, x1: 0, z0: 0, z1: 0, hauteur: 0 };
  const ajouterSocle = (s: SceneCadrable['socles'][number]): void => {
    ajouterRect(c, s.x, s.z, s.largeur, s.profondeur, s.angle ?? 0, 0);
  };
  const ajouterVolume = (v: SceneCadrable['volumes'][number]): void => {
    ajouterRect(c, v.x, v.z, v.longueur, v.largeur, v.angle ?? 0, v.hauteur);
  };
  if (cible.sorte === 'ferme') {
    scene.socles.forEach(ajouterSocle);
    scene.volumes.forEach(ajouterVolume);
    for (const b of batiments) ajouterRect(c, b.x, b.z, b.largeur, b.profondeur, b.angle, b.hauteur);
  } else if (cible.sorte === 'zone') {
    const socle = scene.socles.find((s) => s.id === cible.id);
    if (socle === undefined) throw new RangeError(`zone inconnue : ${cible.id}`);
    const serre = socle.batimentId === undefined || socle.batimentId === null ? undefined : batiments.find((b) => b.id === socle.batimentId);
    if (serre !== undefined) {
      // Zone abritée : le rectangle de la serre, tourné, de 0 à la plus haute de la serre et des planches.
      const hauteur = Math.max(serre.hauteur, ...scene.volumes.filter((v) => v.zoneId === cible.id).map((v) => v.hauteur));
      return boiteTournee(socle.x, socle.z, socle.largeur, socle.profondeur, socle.angle ?? 0, hauteur);
    }
    ajouterSocle(socle);
    scene.volumes.filter((v) => v.zoneId === cible.id).forEach(ajouterVolume);
  } else if (cible.sorte === 'batiment') {
    const b = batiments.find((x) => x.id === cible.id);
    if (b === undefined) throw new RangeError(`bâtiment inconnu : ${cible.id}`);
    return boiteTournee(b.x, b.z, b.largeur, b.profondeur, b.angle, b.hauteur);
  } else {
    const volume = scene.volumes.find((v) => v.id === cible.id);
    if (volume === undefined) throw new RangeError(`planche inconnue : ${cible.id}`);
    return boiteTournee(volume.x, volume.z, volume.longueur, volume.largeur, volume.angle ?? 0, volume.hauteur);
  }
  if (c.vide) return null;
  return { min: { x: c.x0, y: 0, z: c.z0 }, max: { x: c.x1, y: c.hauteur, z: c.z1 } };
}

/** Le décor compte dans la portée jusqu'à ce nombre de rayons de ferme : au-delà, un arbre perdu diluerait les ombres de toute la ferme. */
const PORTEE_MAX_RAYONS = 3;

/**
 * T111 : jusqu'où vont la brume, les ombres et la prairie, depuis le centre de la ferme : son rayon, ou le bout de l'arbre ou de la surface le
 * plus loin, `PORTEE_MAX_RAYONS` rayons au plus. Le cadrage, lui, ne regarde que la ferme (`empriseDe`, `pointsDeFerme`).
 */
export function porteeDe(scene: SceneCadrable & Pick<Scene, 'arbres' | 'surfaces'>): number {
  const { centre, rayon } = empriseDe(scene);
  let portee = rayon;
  const jusqua = (p: { readonly x: number; readonly z: number }, r: number): void => {
    portee = Math.max(portee, Math.hypot(p.x - centre.x, p.z - centre.z) + r);
  };
  for (const a of scene.arbres ?? []) jusqua(a, a.rayon);
  for (const s of scene.surfaces ?? []) for (const p of s.contour) jusqua(p, 0);
  return Math.min(portee, rayon * PORTEE_MAX_RAYONS);
}

/**
 * Le centre de la ferme au sol (milieu de son emprise) et son rayon : la plus grande distance d'un
 * coin de socle, de bâtiment ou de planche à ce centre (1 m au moins). La caméra s'y règle au départ.
 */
export function empriseDe(scene: SceneCadrable): { readonly centre: Point3; readonly rayon: number } {
  const boite = boiteDe(scene, { sorte: 'ferme' });
  const centre: Point3 = boite === null ? { x: 0, y: 0, z: 0 } : { x: (boite.min.x + boite.max.x) / 2, y: 0, z: (boite.min.z + boite.max.z) / 2 };
  let rayon = 1;
  const coins = (cx: number, cz: number, ex: number, ez: number, angle: number): void => {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const dx = (sx * ex) / 2;
      const dz = (sz * ez) / 2;
      rayon = Math.max(rayon, Math.hypot(cx + dx * cos + dz * sin - centre.x, cz - dx * sin + dz * cos - centre.z));
    }
  };
  for (const s of scene.socles) coins(s.x, s.z, s.largeur, s.profondeur, s.angle ?? 0);
  for (const v of scene.volumes) coins(v.x, v.z, v.longueur, v.largeur, v.angle ?? 0);
  for (const b of scene.batiments ?? []) coins(b.x, b.z, b.largeur, b.profondeur, b.angle);
  return { centre, rayon };
}

// ── Le cadrage ───────────────────────────────────────────────────────────────────────────────

/**
 * La pose qui garde la boîte entière à l'écran avec `MARGE_CADRAGE` de marge, vue à
 * `PLONGEE_DEGRES` de plongée, du côté de `direction`. La distance est la plus courte qui fait
 * tenir les 8 coins : pour chaque coin, la profondeur voulue se résout en une formule fermée
 * (la position latérale d'un coin ne dépend pas du recul le long de la ligne de visée).
 */
export function cadrage(boite: Boite, champVertical: number, rapportEcran: number, direction: Direction): Pose {
  if (!(champVertical > 0 && champVertical < 180)) throw new RangeError(`champ vertical invalide : ${String(champVertical)}`);
  if (!(rapportEcran > 0) || !Number.isFinite(rapportEcran)) throw new RangeError(`rapport d'écran invalide : ${String(rapportEcran)}`);
  const { min, max } = boite;
  if (!(min.x <= max.x && min.y <= max.y && min.z <= max.z)) throw new RangeError('boîte à l’envers (min > max)');
  const norme = Math.hypot(direction.x, direction.z);
  if (!(norme > 0) || !Number.isFinite(norme)) throw new RangeError('direction nulle ou infinie');

  const cx = (min.x + max.x) / 2;
  const cy = (min.y + max.y) / 2;
  const cz = (min.z + max.z) / 2;
  const angle = boite.angle ?? 0;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  // Repère de la caméra : v = de la cible vers la caméra (unitaire), r = droite de l'écran, h = haut de l'écran.
  const ux = direction.x / norme;
  const uz = direction.z / norme;
  const plongee = (PLONGEE_DEGRES * Math.PI) / 180;
  const vx = ux * Math.cos(plongee);
  const vy = Math.sin(plongee);
  const vz = uz * Math.cos(plongee);
  const rx = uz;
  const rz = -ux;
  // h = r × avant (avant = −v), au signe près : seules les valeurs absolues servent.
  const hx = rz * vy;
  const hy = rx * vz - rz * vx;
  const hz = -rx * vy;

  const t = Math.tan((champVertical * Math.PI) / 360);
  const utile = 1 - MARGE_CADRAGE;
  let recul = DISTANCE_MIN_M;
  for (const x of [min.x, max.x]) {
    for (const y of [min.y, max.y]) {
      for (const z of [min.z, max.z]) {
        const dx = x - cx;
        const dz = z - cz;
        const px = dx * cos + dz * sin;
        const py = y - cy;
        const pz = -dx * sin + dz * cos;
        const versCamera = px * vx + py * vy + pz * vz;
        const lateral = Math.abs(px * rx + pz * rz) / (utile * t * rapportEcran);
        const vertical = Math.abs(px * hx + py * hy + pz * hz) / (utile * t);
        recul = Math.max(recul, versCamera + Math.max(lateral, vertical, PROFONDEUR_MIN_M));
      }
    }
  }
  return {
    position: { x: cx + recul * vx, y: cy + recul * vy, z: cz + recul * vz },
    cible: { x: cx, y: cy, z: cz },
  };
}

/** Les points qui comptent pour cadrer toute la ferme : coins réels (tournés) des socles, bâtiments et planches, au sol et en hauteur. */
export function pointsDeFerme(scene: SceneCadrable): Point3[] {
  const points: Point3[] = [];
  const rect = (cx: number, cz: number, ex: number, ez: number, angle: number, hauteur: number): void => {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const dx = (sx * ex) / 2;
      const dz = (sz * ez) / 2;
      const x = cx + dx * cos + dz * sin;
      const z = cz - dx * sin + dz * cos;
      points.push({ x, y: 0, z });
      if (hauteur > 0) points.push({ x, y: hauteur, z });
    }
  };
  for (const s of scene.socles) rect(s.x, s.z, s.largeur, s.profondeur, s.angle ?? 0, 0);
  for (const v of scene.volumes) rect(v.x, v.z, v.longueur, v.largeur, v.angle ?? 0, v.hauteur);
  for (const b of scene.batiments ?? []) rect(b.x, b.z, b.largeur, b.profondeur, b.angle, b.hauteur);
  return points;
}

/**
 * Comme `cadrage`, pour un nuage de points au lieu d'une boîte : la boîte axée d'une ferme tournée
 * est bien plus grande que la ferme (ses coins sont vides) et la laisserait perdue au milieu de
 * l'écran. La cible est le milieu de l'étendue À L'ÉCRAN, le recul le plus court qui fait tenir
 * tous les points avec `MARGE_CADRAGE`. `null` si aucun point.
 */
export function cadragePoints(points: readonly Point3[], champVertical: number, rapportEcran: number, direction: Direction): Pose | null {
  if (!(champVertical > 0 && champVertical < 180)) throw new RangeError(`champ vertical invalide : ${String(champVertical)}`);
  if (!(rapportEcran > 0) || !Number.isFinite(rapportEcran)) throw new RangeError(`rapport d'écran invalide : ${String(rapportEcran)}`);
  const norme = Math.hypot(direction.x, direction.z);
  if (!(norme > 0) || !Number.isFinite(norme)) throw new RangeError('direction nulle ou infinie');
  if (points.length === 0) return null;
  const ux = direction.x / norme;
  const uz = direction.z / norme;
  const plongee = (PLONGEE_DEGRES * Math.PI) / 180;
  const v = { x: ux * Math.cos(plongee), y: Math.sin(plongee), z: uz * Math.cos(plongee) };
  const r = { x: uz, y: 0, z: -ux };
  // h = v × r (unitaire, vers le haut de l'écran).
  const h = { x: v.y * r.z - v.z * r.y, y: v.z * r.x - v.x * r.z, z: v.x * r.y - v.y * r.x };
  const point = (a: Point3, p: Point3): number => a.x * p.x + a.y * p.y + a.z * p.z;
  // T126 : ce calcul se fait au clic, avant le départ du vol. Chaque point est projeté une seule fois sur les trois axes de
  // la caméra (droite, haut, vers la caméra) ; les passes ne relisent que ces nombres, sans allouer.
  const n = points.length;
  const pr = new Float64Array(n);
  const ph = new Float64Array(n);
  const pv = new Float64Array(n);
  let [r0, r1, h0, h1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  let i = 0;
  for (const p of points) {
    const { x, y, z } = p;
    const a = r.x * x + r.y * y + r.z * z;
    const b = h.x * x + h.y * y + h.z * z;
    const c = v.x * x + v.y * y + v.z * z;
    pr[i] = a;
    ph[i] = b;
    pv[i] = c;
    i += 1;
    if (a < r0) r0 = a;
    if (a > r1) r1 = a;
    if (b < h0) h0 = b;
    if (b > h1) h1 = b;
    if (c < v0) v0 = c;
    if (c > v1) v1 = c;
  }
  const ar = (r0 + r1) / 2;
  const bh = (h0 + h1) / 2;
  const cv = (v0 + v1) / 2;
  let cible: Point3 = { x: ar * r.x + bh * h.x + cv * v.x, y: ar * r.y + bh * h.y + cv * v.y, z: ar * r.z + bh * h.z + cv * v.z };
  const t = Math.tan((champVertical * Math.PI) / 360);
  const utile = 1 - MARGE_CADRAGE;
  /** Le plus court recul qui fait tenir tous les points autour de `c` (exact pour une cible donnée). */
  const reculPour = (c: Point3): number => {
    const [cr, ch, cp] = [point(r, c), point(h, c), point(v, c)];
    let recul = DISTANCE_MIN_M;
    for (let k = 0; k < n; k += 1) {
      const lateral = Math.abs((pr[k] ?? 0) - cr) / (utile * t * rapportEcran);
      const vertical = Math.abs((ph[k] ?? 0) - ch) / (utile * t);
      const voulu = (pv[k] ?? 0) - cp + Math.max(lateral, vertical, PROFONDEUR_MIN_M);
      if (voulu > recul) recul = voulu;
    }
    return recul;
  };
  // La perspective grossit le proche : le milieu des coordonnées d'écran n'est pas celui de la scène. On recentre la cible
  // sur le milieu de l'étendue À L'ÉCRAN (quelques passes suffisent), le recul est refait à chaque passe.
  let recul = reculPour(cible);
  for (let passe = 0; passe < 12; passe += 1) {
    const [cr, ch, cp] = [point(r, cible), point(h, cible), point(v, cible)];
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let k = 0; k < n; k += 1) {
      const profondeur = recul - ((pv[k] ?? 0) - cp);
      if (!(profondeur > 0)) continue;
      const sx = ((pr[k] ?? 0) - cr) / (profondeur * t * rapportEcran);
      const sy = ((ph[k] ?? 0) - ch) / (profondeur * t);
      if (sx < x0) x0 = sx;
      if (sx > x1) x1 = sx;
      if (sy < y0) y0 = sy;
      if (sy > y1) y1 = sy;
    }
    const dx = ((x0 + x1) / 2) * recul * t * rapportEcran;
    const dy = ((y0 + y1) / 2) * recul * t;
    if (!Number.isFinite(dx + dy) || Math.hypot(dx, dy) < 1e-3) break;
    cible = { x: cible.x + dx * r.x + dy * h.x, y: cible.y + dx * r.y + dy * h.y, z: cible.z + dx * r.z + dy * h.z };
    recul = reculPour(cible);
  }
  return { position: { x: cible.x + recul * v.x, y: cible.y + recul * v.y, z: cible.z + recul * v.z }, cible };
}

/** T113 : parts de la hauteur de la toile masquées par des commandes qui flottent dessus (bouton du haut, barre du bas). */
export interface Reserve {
  readonly haut: number;
  readonly bas: number;
}
/** Part minimale de la toile qui reste libre : une réserve absurde ne réduit pas la ferme à un point. */
const LIBRE_MIN = 0.3;

/**
 * La même pose que `cadragePoints`, mais la ferme tient dans la partie libre de l'écran (hors `reserve`) : on cadre
 * pour une toile plus basse (champ et rapport réduits à la partie libre), puis on décale la caméra pour que le résultat
 * soit centré dans cette partie libre et non au milieu de la toile entière.
 */
export function cadragePointsReserve(points: readonly Point3[], champVertical: number, rapportEcran: number, direction: Direction, reserve: Reserve): Pose | null {
  const haut = Math.max(0, reserve.haut);
  const bas = Math.max(0, reserve.bas);
  const libre = Math.max(LIBRE_MIN, 1 - haut - bas);
  if (libre >= 1) return cadragePoints(points, champVertical, rapportEcran, direction);
  const t = Math.tan((champVertical * Math.PI) / 360);
  const champReduit = (2 * Math.atan(t * libre) * 180) / Math.PI;
  const pose = cadragePoints(points, champReduit, rapportEcran / libre, direction);
  if (pose === null) return null;
  // Repère de la caméra : avant (vers la cible) et haut de l'écran ; décalage le long de ce haut, au plan de la cible.
  const ax = pose.cible.x - pose.position.x;
  const ay = pose.cible.y - pose.position.y;
  const az = pose.cible.z - pose.position.z;
  const dist = Math.hypot(ax, ay, az);
  const [fx, fy, fz] = [ax / dist, ay / dist, az / dist];
  // droite = avant × y ; haut = droite × avant
  let [rx, rz] = [-fz, fx];
  const nr = Math.hypot(rx, rz);
  rx /= nr;
  rz /= nr;
  const hx = -rz * fy;
  const hy = rz * fx - rx * fz;
  const hz = rx * fy;
  const decalage = (bas - haut) * dist * t;
  const bouge = (p: Point3): Point3 => ({ x: p.x - hx * decalage, y: p.y - hy * decalage, z: p.z - hz * decalage });
  return { position: bouge(pose.position), cible: bouge(pose.cible) };
}

/**
 * La vue de départ d'une ferme : parmi 16 azimuts, celui qui la fait remplir le plus l'écran (recul le plus court) ;
 * à 2 % près, celui de `azimutPrefere` (radians). Une ferme tout en longueur se montre ainsi par son côté.
 * Rend l'azimut (direction horizontale de la cible vers la caméra : x = sin, z = cos) et la pose.
 * `reserve` (T113) : la part de la toile cachée par les commandes flottantes ; la ferme tient dans le reste.
 */
export function meilleureVueDeFerme(points: readonly Point3[], champVertical: number, rapportEcran: number, azimutPrefere: number, reserve?: Reserve): { readonly azimut: number; readonly pose: Pose } | null {
  let meilleure: { azimut: number; pose: Pose; recul: number } | null = null;
  const essais = [azimutPrefere, ...Array.from({ length: 16 }, (_, k) => (k * Math.PI) / 8)];
  for (const azimut of essais) {
    const direction = { x: Math.sin(azimut), z: Math.cos(azimut) };
    const pose = reserve === undefined ? cadragePoints(points, champVertical, rapportEcran, direction) : cadragePointsReserve(points, champVertical, rapportEcran, direction, reserve);
    if (pose === null) return null;
    const recul = distance3(pose.position, pose.cible);
    if (meilleure === null || recul < meilleure.recul * 0.98) meilleure = { azimut, pose, recul };
  }
  return meilleure === null ? null : { azimut: meilleure.azimut, pose: meilleure.pose };
}

// ── Le vol ───────────────────────────────────────────────────────────────────────────────────

/** Un vol de `depart` à `arrivee` : 0 ms (saut direct) si le mouvement est réduit, sinon 600 ms au plus. */
export function demarrerVol(depart: Pose, arrivee: Pose, mouvementReduit: boolean): Vol {
  if (mouvementReduit) return { depart, arrivee, dureeMs: 0 };
  const course = Math.max(distance3(depart.position, arrivee.position), distance3(depart.cible, arrivee.cible));
  const dureeMs = Math.min(DUREE_VOL_MAX_MS, DUREE_BASE_MS + MS_PAR_METRE * course);
  return { depart, arrivee, dureeMs };
}

function entre(a: number, b: number, p: number): number {
  return a + (b - a) * p;
}

function entrePoints(a: Point3, b: Point3, p: number): Point3 {
  return { x: entre(a.x, b.x, p), y: entre(a.y, b.y, p), z: entre(a.z, b.z, p) };
}

/** La pose `ecouleMs` après le début du vol : départ et arrivée exacts, adoucis aux deux bouts (3t² − 2t³). */
export function poseAu(vol: Vol, ecouleMs: number): Pose {
  if (ecouleMs <= 0 && vol.dureeMs > 0) return vol.depart;
  if (vol.dureeMs <= 0 || ecouleMs >= vol.dureeMs) return vol.arrivee;
  const t = ecouleMs / vol.dureeMs;
  const p = t * t * (3 - 2 * t);
  return { position: entrePoints(vol.depart.position, vol.arrivee.position, p), cible: entrePoints(vol.depart.cible, vol.arrivee.cible, p) };
}

/**
 * T134 : le temps déjà compté au départ d'un vol, `depuisGesteMs` après le dernier geste : le calcul de la vue d'arrivée ne rallonge
 * pas le vol. 100 ms au plus (pas de saut au départ) ; un vieux geste n'a pas demandé ce vol.
 */
export function avanceAuDepart(depuisGesteMs: number): number {
  return depuisGesteMs >= 0 && depuisGesteMs < 250 ? Math.min(depuisGesteMs, 100) : 0;
}

/** T134 : l'image en cours, la `images`-ième du vol, est la dernière si la suivante (à l'intervalle moyen ; la première tombe en moyenne une demi-image après le départ) viendrait trop tard. */
export function volArrive(dureeMs: number, ecouleMs: number, images: number): boolean {
  return ecouleMs + (images > 2 ? ecouleMs / (images - 0.5) : 0) >= dureeMs;
}
