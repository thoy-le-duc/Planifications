/**
 * T122c — la ferme à hauteur d'homme : où se poser pour voir une planche, comment avancer sans
 * traverser ni paroi ni bâtiment, comment descendre et remonter. Pur : ni three, ni React, ni DOM ;
 * mêmes repères que ./scene.ts (mètres, y vers le haut, rotations de three). Contrat : ./test/contrat-allee.ts.
 *
 * Ce qui arrête : les bâtiments pleins, les parois des serres (que l'on franchit aux portes des
 * pignons), les cultures plus hautes que `ENJAMBABLE_M` et les arbres. On glisse le long. Un pas
 * n'est refusé que s'il enfonce davantage dans un obstacle : si une culture haute pousse là où l'on
 * se tient (autre semaine), on peut toujours en sortir.
 */
import type { Point3, Pose } from './cadrage.ts';
import type { BatimentScene } from './scene.ts';

export interface PointSol {
  readonly x: number;
  readonly z: number;
}

export interface PlancheMonde extends PointSol {
  readonly id: string;
  readonly zoneId: string;
  readonly longueur: number;
  readonly largeur: number;
  readonly angle: number;
  /** Haut de ce qui y pousse (m). */
  readonly haut: number;
}

export interface DonneesMonde {
  readonly planches: readonly PlancheMonde[];
  readonly batiments: readonly Pick<BatimentScene, 'id' | 'zoneId' | 'x' | 'z' | 'largeur' | 'profondeur' | 'hauteur' | 'angle' | 'forme' | 'nefs' | 'pans'>[];
  readonly arbres?: readonly (PointSol & { readonly rayon: number; readonly hauteur: number })[] | undefined;
}

/** Où l'on se tient et où l'on regarde : cap (x = sin, z = cos) et inclinaison (positive : vers le haut), en radians. */
export interface Regard extends PointSol {
  readonly cap: number;
  readonly inclinaison: number;
}

export interface PoseVue extends Pose {
  /** Champ vertical (degrés) ; absent : celui de la vue d'en haut. */
  readonly champ?: number;
}

export interface Trajet {
  readonly dureeMs: number;
  readonly au: (ecouleMs: number) => PoseVue;
  /** Le chemin passerait à travers une bâche ou un bâtiment : on change de place au milieu d'un fondu. */
  readonly fondu?: boolean;
}

/** Un rectangle au sol, tourné ; `rx`, `rz` : ses demi-côtés. */
interface Rect extends PointSol {
  readonly cos: number;
  readonly sin: number;
  readonly rx: number;
  readonly rz: number;
}

interface Obstacle extends Rect {
  /** Distance à garder (m) ; un arbre est un point avec une grande marge. */
  readonly marge: number;
  /** Portes d'un pignon : on y est mené quand on pousse contre lui. */
  readonly portes?: readonly PointSol[];
}

export interface Monde {
  readonly planches: readonly (Rect & { readonly id: string; readonly zoneId: string; readonly haut: number })[];
  /** T127 : une serre en L compte autant d'entrées que de parties, sous le même `id`. */
  readonly batiments: readonly (Rect & { readonly id: string; readonly zoneId: string | null; readonly hauteur: number; readonly plein: boolean })[];
  readonly obstacles: readonly Obstacle[];
  /** Les parois et les murs seuls (sans cultures ni arbres). */
  readonly parois: readonly Obstacle[];
  readonly centre: PointSol;
  readonly rayon: number;
}

export const HAUTEUR_OEIL_M = 1.65;
/** Le terrain de la scène est plat (./terrain-3d.ts) : un relief se lirait ici. */
const SOL_M = 0;
/** Plus haute, une culture se longe ; plus basse, elle s'enjambe. */
const ENJAMBABLE_M = 1;
const MARGE_MUR_M = 0.3;
const MARGE_PAROI_M = 0.15;
const MARGE_CULTURE_M = 0.12;
/** Champ vertical au sol (degrés) : plus large que d'en haut, l'écran d'un téléphone tenu droit est étroit. */
const CHAMP_AU_SOL = 68;
const CHAMP_EN_HAUT = 40;
/** On ne s'éloigne pas plus de la ferme. */
const ABORDS_M = 25;
const PAS_M = 0.1;
const TOLERANCE = 1e-6;

const borne = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
const rect = (x: number, z: number, longX: number, longZ: number, angle: number): Rect => ({ x, z, cos: Math.cos(angle), sin: Math.sin(angle), rx: longX / 2, rz: longZ / 2 });
const versScene = (r: Rect, lx: number, lz: number): PointSol => ({ x: r.x + lx * r.cos + lz * r.sin, z: r.z - lx * r.sin + lz * r.cos });
const versLocal = (r: Rect, p: PointSol): PointSol => ({ x: (p.x - r.x) * r.cos - (p.z - r.z) * r.sin, z: (p.x - r.x) * r.sin + (p.z - r.z) * r.cos });

/** Distance signée au rectangle (négative dedans) et direction qui en éloigne. */
function ecartA(r: Rect, p: PointSol): { readonly d: number; readonly nx: number; readonly nz: number } {
  const l = versLocal(r, p);
  const ex = Math.abs(l.x) - r.rx;
  const ez = Math.abs(l.z) - r.rz;
  let nx = Math.max(ex, 0);
  let nz = Math.max(ez, 0);
  let d = Math.hypot(nx, nz);
  if (d === 0) {
    d = Math.max(ex, ez);
    nx = ex > ez ? 1 : 0;
    nz = 1 - nx;
  } else {
    nx /= d;
    nz /= d;
  }
  nx *= l.x < 0 ? -1 : 1;
  nz *= l.z < 0 ? -1 : 1;
  return { d, nx: nx * r.cos + nz * r.sin, nz: -nx * r.sin + nz * r.cos };
}

/** Hauteur des yeux sous un tunnel : la bâche reste au-dessus de la tête. */
const oeilSous = (hauteur: number): number => Math.min(HAUTEUR_OEIL_M, hauteur - 0.35);

/** Un pan de serre dans son repère : une chapelle d'un tenant. */
interface Pan {
  readonly nef: number;
  readonly x: number;
  readonly z: number;
  readonly largeur: number;
  readonly profondeur: number;
}

/** Les pans d'une serre : ceux de sa grille détaillée (T127), sinon un par chapelle, d'un bout à l'autre. */
function pansDe(b: DonneesMonde['batiments'][number]): readonly Pan[] {
  const largeur = b.largeur / b.nefs;
  return b.pans ?? Array.from({ length: b.nefs }, (_, i) => ({ nef: i + 1, x: (i + 0.5) * largeur - b.largeur / 2, z: 0, largeur, profondeur: b.profondeur }));
}

/** Ce qui reste de l'intervalle [z0, z1] une fois retirés les voisins : là où une chapelle donne sur le dehors. */
function decouverts(z0: number, z1: number, voisins: readonly Pan[]): (readonly [number, number])[] {
  const restes: (readonly [number, number])[] = [];
  let debut = z0;
  for (const v of [...voisins].sort((a, b) => a.z - a.profondeur / 2 - (b.z - b.profondeur / 2))) {
    const fin = Math.min(z1, v.z - v.profondeur / 2);
    if (fin - debut > 0.01) restes.push([debut, fin]);
    debut = Math.max(debut, v.z + v.profondeur / 2);
  }
  if (z1 - debut > 0.01) restes.push([debut, z1]);
  return restes;
}

/**
 * Les parois d'une serre, pan par pan : ses longs côtés là où aucune chapelle voisine ne les borde, en tenant compte de l'arrondi à
 * hauteur de tête, et ses pignons, ouverts à la porte. Entre deux chapelles et dans l'allée intérieure, rien.
 */
function paroisDe(b: DonneesMonde['batiments'][number], r: Rect): Obstacle[] {
  const parois: Obstacle[] = [];
  const pans = pansDe(b);
  const poser = (lx: number, lz: number, largeur: number, longueur: number, portes?: readonly PointSol[]): void => {
    if (largeur > 0 && longueur > 0) parois.push({ ...rect(0, 0, largeur, longueur, b.angle), ...versScene(r, lx, lz), marge: MARGE_PAROI_M, ...(portes && { portes }) });
  };
  const tete = (oeilSous(b.hauteur) + 0.1) / b.hauteur;
  for (const p of pans) {
    const demi = p.largeur / 2;
    const arrondi = borne(demi * (1 - Math.sqrt(Math.max(0, 1 - tete * tete))), 0.1, demi / 2);
    const porte = borne(p.largeur * 0.35, 1, 1.4) / 2;
    for (const sens of [-1, 1]) {
      const voisins = pans.filter((q) => q.nef === p.nef + sens);
      for (const [z0, z1] of decouverts(p.z - p.profondeur / 2, p.z + p.profondeur / 2, voisins)) poser(p.x + sens * (demi - arrondi / 2), (z0 + z1) / 2, arrondi, z1 - z0);
      const bout = p.z + (sens * p.profondeur) / 2;
      const portes = [versScene(r, p.x, bout)];
      for (const cote of [-1, 1]) poser(p.x + (cote * (demi + porte)) / 2, bout, demi - porte, 0.1, portes);
    }
  }
  return parois;
}

export function mondeDe({ planches, batiments, arbres = [] }: DonneesMonde): Monde {
  const lits = planches.map((v) => ({ ...rect(v.x, v.z, v.longueur, v.largeur, v.angle), id: v.id, zoneId: v.zoneId, haut: v.haut }));
  const murs = batiments.flatMap((b) => {
    const entier = rect(b.x, b.z, b.largeur, b.profondeur, b.angle);
    const commun = { id: b.id, zoneId: b.zoneId, hauteur: b.hauteur, plein: b.forme === 'volume' };
    return b.pans?.map((p) => ({ ...rect(0, 0, p.largeur, p.profondeur, b.angle), ...versScene(entier, p.x, p.z), ...commun })) ?? [{ ...entier, ...commun }];
  });
  const parois = batiments.flatMap((b): Obstacle[] => {
    const r = rect(b.x, b.z, b.largeur, b.profondeur, b.angle);
    return b.forme === 'volume' ? [{ ...r, marge: MARGE_MUR_M }] : paroisDe(b, r);
  });
  const tout = [...lits, ...murs];
  const centre = { x: tout.reduce((s, r) => s + r.x, 0) / Math.max(1, tout.length), z: tout.reduce((s, r) => s + r.z, 0) / Math.max(1, tout.length) };
  return {
    planches: lits,
    batiments: murs,
    parois,
    obstacles: [
      ...parois,
      ...lits.filter((l) => l.haut > ENJAMBABLE_M).map((l) => ({ ...l, marge: MARGE_CULTURE_M })),
      // Un grand arbre se contourne au tronc ; un arbuste ou un fruitier, à son feuillage.
      ...arbres.map((a) => ({ ...rect(a.x, a.z, 0, 0, 0), marge: a.hauteur * 0.24 > 1.9 ? a.rayon * 0.15 + 0.3 : a.rayon })),
    ],
    centre,
    rayon: ABORDS_M + tout.reduce((m, r) => Math.max(m, Math.hypot(r.x - centre.x, r.z - centre.z) + Math.hypot(r.rx, r.rz)), 0),
  };
}

export function hauteurOeil(monde: Monde, p: PointSol): number {
  let h = HAUTEUR_OEIL_M;
  for (const b of monde.batiments) if (!b.plein && ecartA(b, p).d < 0) h = Math.min(h, oeilSous(b.hauteur));
  return SOL_M + h;
}

// ── Avancer ──────────────────────────────────────────────────────────────────────────────────

/** De combien on est trop près (0 : assez loin). */
const enfonce = (o: Obstacle, p: PointSol): number => Math.max(0, o.marge - ecartA(o, p).d);

export function avancer(monde: Monde, de: PointSol, dx: number, dz: number): PointSol {
  const course = Math.hypot(dx, dz);
  const n = Math.ceil(course / PAS_M);
  let p = de;
  for (let i = 0; i < n; i += 1) {
    let [vx, vz] = [dx / n, dz / n];
    let suivant: PointSol | null = null;
    // Trois essais : tout droit, puis en glissant le long d'un obstacle, puis de deux.
    for (let essai = 0; essai < 3; essai += 1) {
      const vise = { x: p.x + vx, z: p.z + vz };
      const depuis = p;
      const gene = monde.obstacles.find((o) => enfonce(o, vise) > enfonce(o, depuis) + TOLERANCE);
      if (gene === undefined) {
        suivant = vise;
        break;
      }
      const { nx, nz } = ecartA(gene, vise);
      // Repoussé juste au bord : ce qui reste du pas longe l'obstacle.
      const contre = enfonce(gene, depuis) - enfonce(gene, vise);
      vx -= contre * nx;
      vz -= contre * nz;
      const porte = gene.portes?.reduce((a, b) => (Math.hypot(a.x - depuis.x, a.z - depuis.z) <= Math.hypot(b.x - depuis.x, b.z - depuis.z) ? a : b));
      if (porte !== undefined && Math.hypot(vx, vz) < -contre) {
        // De face contre un pignon : ce qui poussait dans la paroi mène vers la porte, le long d'elle.
        const versPorte = (porte.x - p.x) * -nz + (porte.z - p.z) * nx;
        const pas = borne(versPorte, contre, -contre);
        vx = pas * -nz;
        vz = pas * nx;
      }
    }
    if (suivant === null) break;
    const loin = (q: PointSol): number => Math.hypot(q.x - monde.centre.x, q.z - monde.centre.z);
    if (loin(suivant) > monde.rayon && loin(suivant) > loin(p)) break;
    p = suivant;
  }
  return p;
}

// ── Se poser ─────────────────────────────────────────────────────────────────────────────────

/** Le point est dans le rectangle élargi de `m` : sans racine ni objet, il est lu des milliers de fois par recherche. */
function dansRect(r: Rect, p: PointSol, m: number): boolean {
  const dx = p.x - r.x;
  const dz = p.z - r.z;
  return Math.abs(dx * r.cos - dz * r.sin) < r.rx + m && Math.abs(dx * r.sin + dz * r.cos) < r.rz + m;
}

/** Un pied se pose là : hors de toute planche (basse ou haute) et loin de tout obstacle. */
const posable = (monde: Pick<Monde, 'planches' | 'obstacles'>, p: PointSol): boolean => !monde.planches.some((l) => dansRect(l, p, 0.1 - TOLERANCE)) && !monde.obstacles.some((o) => dansRect(o, p, o.marge));
/** La serre (toutes ses parties) ou le bâtiment qui contient la planche : on y reste. Dehors : partout. */
function resteChezSoi(monde: Monde, lit: Rect): (p: PointSol) => boolean {
  const abri = monde.batiments.find((b) => dansRect(b, lit, 0));
  if (abri === undefined) return () => true;
  const parties = monde.batiments.filter((b) => b.id === abri.id);
  return (p) => parties.some((b) => dansRect(b, p, TOLERANCE));
}
/** Une paroi ou un mur coupe la ligne droite entre les deux points. */
function separes(parois: readonly Rect[], a: PointSol, b: PointSol): boolean {
  const vers = { x: b.x - a.x, y: 0, z: b.z - a.z };
  return parois.some((o) => (entree(o, 1, { ...a, y: 0.5 }, vers) ?? Infinity) <= 1);
}

/** On se tient à tant du milieu de la planche, et on regarde ce milieu : la planche file devant soi. */
const RECUL_M = 4;
/** Largeur d'allée utile à côté d'une planche. */
const ALLEE_MAX_M = 1.2;
/** Plus près d'une paroi que cela, on la choisit en dernier. */
const CONTRE_PAROI_M = 0.8;

const regardVers = (monde: Monde, p: PointSol, vise: PointSol): Regard => {
  const d = Math.max(0.5, Math.hypot(vise.x - p.x, vise.z - p.z));
  return { x: p.x, z: p.z, cap: Math.atan2(vise.x - p.x, vise.z - p.z), inclinaison: Math.max(-0.9, -Math.atan2(hauteurOeil(monde, p) - 0.4, d)) };
};

/** On ne cherche pas plus loin (m) : au-delà, ce n'est plus « près de la planche ». */
const RECHERCHE_M = 12;

/** Le point posable le plus près de `de`, du même côté des parois ; seuls comptent les voisins. */
function pointLibre(monde: Monde, de: PointSol): PointSol | null {
  const proche = (r: Rect): boolean => ecartA(r, de).d < RECHERCHE_M + 1;
  const voisins = { planches: monde.planches.filter(proche), obstacles: monde.obstacles.filter((o) => ecartA(o, de).d < RECHERCHE_M + o.marge) };
  const parois = monde.parois.filter(proche);
  for (let r = 0; r <= RECHERCHE_M; r += 0.5) {
    const n = Math.max(1, Math.ceil((2 * Math.PI * r) / 0.9));
    for (let k = 0; k < n; k += 1) {
      const p = { x: de.x + r * Math.cos((2 * Math.PI * k) / n), z: de.z + r * Math.sin((2 * Math.PI * k) / n) };
      if (posable(voisins, p) && !separes(parois, de, p)) return p;
    }
  }
  return null;
}

/**
 * À côté de la planche, dans la bande libre qui la borde. Une culture haute se regarde du bord opposé, le long du rang :
 * de face et de si près, une grappe remplirait l'écran.
 */
function posteDeCote(monde: Monde, lit: Monde['planches'][number], recul: number, cap: number): Regard | null {
  const haute = lit.haut > ENJAMBABLE_M;
  const chezSoi = resteChezSoi(monde, lit);
  let meilleur: { readonly regard: Regard; readonly note: number } | null = null;
  for (const bout of [-1, 1]) {
    for (const cote of [-1, 1]) {
      let [debut, fin] = [-1, -1];
      for (let e = 0.1; e <= ALLEE_MAX_M + TOLERANCE; e += 0.05) {
        const p = versScene(lit, bout * recul, cote * (lit.rz + e));
        // Une paroi, et c'est déjà dehors (la planche elle-même peut mordre sur l'arrondi de la bâche).
        if (monde.parois.some((o) => ecartA(o, p).d < 0) || !chezSoi(p)) break;
        if (posable(monde, p)) {
          if (debut < 0) debut = e;
          fin = e;
        } else if (debut >= 0) break;
      }
      if (debut < 0 || debut > 0.6) continue;
      const p = versScene(lit, bout * recul, cote * (lit.rz + Math.min(0.6, haute ? fin : (debut + fin) / 2)));
      const regard = regardVers(monde, p, haute ? versScene(lit, -bout * recul, (cote * lit.rz) / 2) : lit);
      // Contre la bâche, les arceaux barreraient l'écran : la planche de rive se regarde depuis l'intérieur.
      const bord = monde.parois.some((o) => ecartA(o, p).d < CONTRE_PAROI_M);
      // Une vraie allée d'abord, dans le sens où l'on regardait déjà.
      const note = Math.min(fin - debut, 0.6) + 2 * Math.cos(regard.cap - cap) - (bord ? 1 : 0);
      if (meilleur === null || note > meilleur.note) meilleur = { regard, note };
    }
  }
  return meilleur?.regard ?? null;
}

/** Planches collées : au bout de la planche, qui file devant soi. */
function posteAuBout(monde: Monde, lit: Rect, cap: number): Regard | null {
  const sens = Math.sin(cap) * lit.cos - Math.cos(cap) * lit.sin >= 0 ? -1 : 1;
  const chezSoi = resteChezSoi(monde, lit);
  for (const bout of [sens, -sens]) {
    const fin = versScene(lit, bout * lit.rx, 0);
    for (let e = 0.2; e <= 1.5; e += 0.1) {
      const p = versScene(lit, bout * (lit.rx + e), 0);
      if (posable(monde, p) && !separes(monde.parois, fin, p) && chezSoi(p)) return regardVers(monde, p, versScene(lit, bout * Math.max(0, lit.rx - RECUL_M), 0));
    }
  }
  return null;
}

/** Aucune place : sur la couture entre deux planches, du côté sans paroi ; à défaut, dans la planche. */
function posteFaute(monde: Monde, lit: Rect, recul: number): PointSol {
  const essais = [-1, 1].flatMap((bout) => [1, -1].map((cote) => versScene(lit, bout * recul, cote * (lit.rz + 0.03))));
  return essais.find((p) => monde.parois.every((o) => enfonce(o, p) === 0)) ?? versScene(lit, -recul, 0);
}

export function regardPlanche(monde: Monde, id: string, cap: number): Regard | null {
  const lit = monde.planches.find((l) => l.id === id);
  if (lit === undefined) return null;
  const recul = borne(lit.rx - 0.3, 0, RECUL_M);
  const cote = posteDeCote(monde, lit, recul, cap);
  if (cote !== null) return cote;
  return posteAuBout(monde, lit, cap) ?? regardVers(monde, pointLibre(monde, lit) ?? posteFaute(monde, lit, recul), lit);
}

export function regardZone(monde: Monde, zoneId: string, cap: number): Regard | null {
  // Une serre en plusieurs parties : la plus grande.
  const serre = monde.batiments.filter((b) => b.zoneId === zoneId).reduce<Monde['batiments'][number] | undefined>((a, b) => (a !== undefined && a.rx * a.rz >= b.rx * b.rz ? a : b), undefined);
  const lits = monde.planches.filter((l) => l.zoneId === zoneId);
  const milieu = serre ?? { x: lits.reduce((s, l) => s + l.x / lits.length, 0), z: lits.reduce((s, l) => s + l.z / lits.length, 0) };
  // La planche la plus au milieu ; sans planche, l'axe de la serre.
  const [lit] = [...lits].sort((a, b) => Math.hypot(a.x - milieu.x, a.z - milieu.z) - Math.hypot(b.x - milieu.x, b.z - milieu.z));
  if (lit !== undefined) return regardPlanche(monde, lit.id, cap);
  if (serre === undefined) return null;
  const p = pointLibre(monde, serre);
  if (p === null) return null;
  const sens = Math.sin(cap) * serre.sin + Math.cos(cap) * serre.cos >= 0 ? 1 : -1;
  return regardVers(monde, p, versScene(serre, 0, sens * serre.rz));
}

export function poseDe(monde: Monde, r: Regard): PoseVue {
  const position = { x: r.x, y: hauteurOeil(monde, r), z: r.z };
  return { position, cible: viser(position, r.cap, r.inclinaison, RECUL_M), champ: CHAMP_AU_SOL };
}

const viser = (p: Point3, cap: number, inclinaison: number, d: number): Point3 => ({
  x: p.x + d * Math.cos(inclinaison) * Math.sin(cap),
  y: p.y + d * Math.sin(inclinaison),
  z: p.z + d * Math.cos(inclinaison) * Math.cos(cap),
});

// ── Descendre et remonter ────────────────────────────────────────────────────────────────────

const adouci = (t: number): number => {
  const p = borne(t, 0, 1);
  return p * p * (3 - 2 * p);
};

/** Cap, inclinaison et distance de la cible. */
export function viseeDe({ position: p, cible: c }: Pose): { readonly cap: number; readonly inclinaison: number; readonly d: number } {
  const [dx, dy, dz] = [c.x - p.x, c.y - p.y, c.z - p.z];
  const plat = Math.hypot(dx, dz);
  return { cap: Math.atan2(dx, dz), inclinaison: Math.atan2(dy, plat), d: Math.hypot(plat, dy) };
}

/** Le vol traverse un bâtiment, plein ou bâché ; au ras du sol, une paroi. */
function traverse(monde: Monde, au: (t: number) => Point3, auSol: boolean): boolean {
  if (auSol && separes(monde.parois, au(0), au(1))) return true;
  for (let i = 1; i <= 60; i += 1) {
    const p = au(i / 60);
    if (monde.batiments.some((b) => (b.plein || !auSol) && p.y < b.hauteur + 0.3 && ecartA(b, p).d < 0.3)) return true;
  }
  return false;
}

/** Durée d'un fondu : on change de place au milieu, l'écran couvert. */
const FONDU_MS = 300;

/**
 * Le regard tourne en angles (jamais de bascule), par le plus court. En descendant, on vient d'abord
 * au-dessus de l'allée, puis on se pose ; on remonte de même, à l'envers : on ne rase pas les toits.
 */
export function trajet(monde: Monde, depart: PoseVue, arrivee: PoseVue, dureeMs: number): Trajet {
  const [a, b] = [depart.position, arrivee.position];
  const descend = a.y >= b.y;
  const lieu = (t: number): Point3 => {
    const plat = adouci(descend ? t / 0.75 : (t - 0.25) / 0.75);
    const haut = adouci(descend ? (t - 0.15) / 0.85 : t / 0.85);
    return { x: a.x + (b.x - a.x) * plat, y: a.y + (b.y - a.y) * haut, z: a.z + (b.z - a.z) * plat };
  };
  const [va, vb] = [viseeDe(depart), viseeDe(arrivee)];
  const tour = Math.atan2(Math.sin(vb.cap - va.cap), Math.cos(vb.cap - va.cap));
  const [ca, cb] = [depart.champ ?? CHAMP_EN_HAUT, arrivee.champ ?? CHAMP_EN_HAUT];
  const auSol = Math.max(a.y, b.y) < HAUTEUR_OEIL_M + 0.5;
  let duree = dureeMs;
  if (dureeMs > 0 && traverse(monde, lieu, auSol)) {
    if (!auSol) return { dureeMs: FONDU_MS, fondu: true, au: (ms) => (ms < FONDU_MS / 2 ? depart : arrivee) };
    duree = 0;
  }
  return {
    dureeMs: duree,
    au: (ecouleMs) => {
      if (ecouleMs >= duree) return arrivee;
      const t = Math.max(0, ecouleMs) / duree;
      const q = adouci(t);
      const position = lieu(t);
      return { position, cible: viser(position, va.cap + tour * q, va.inclinaison + (vb.inclinaison - va.inclinaison) * q, va.d + (vb.d - va.d) * q), champ: ca + (cb - ca) * q };
    },
  };
}

// ── Toucher ──────────────────────────────────────────────────────────────────────────────────

/** Où le rayon entre dans la boîte posée sur `r`, de `SOL_M` à `haut` ; `null` s'il la manque. */
function entree(r: Rect, haut: number, o: Point3, d: Point3): number | null {
  const lo = versLocal(r, o);
  const ld = { x: d.x * r.cos - d.z * r.sin, z: d.x * r.sin + d.z * r.cos };
  let [debut, fin] = [0, Infinity];
  for (const [p, v, bas, sommet] of [[lo.x, ld.x, -r.rx, r.rx], [lo.z, ld.z, -r.rz, r.rz], [o.y, d.y, SOL_M, haut]] as const) {
    if (v === 0) {
      if (p < bas || p > sommet) return null;
      continue;
    }
    const [t1, t2] = [(bas - p) / v, (sommet - p) / v];
    debut = Math.max(debut, Math.min(t1, t2));
    fin = Math.min(fin, Math.max(t1, t2));
  }
  return debut <= fin ? debut : null;
}

export function plancheVisee(monde: Monde, origine: Point3, direction: Point3): string | null {
  let proche: { readonly id: string | null; readonly t: number } = { id: null, t: Infinity };
  const essayer = (id: string | null, t: number | null): void => {
    if (t !== null && t < proche.t) proche = { id, t };
  };
  for (const b of monde.batiments) if (b.plein) essayer(null, entree(b, b.hauteur, origine, direction));
  for (const l of monde.planches) essayer(l.id, entree(l, l.haut, origine, direction));
  return proche.id;
}

/** Les planches qu'aucun bâtiment plein ne cache, vues de `p` (leur point le plus proche). */
export function planchesEnVue(monde: Monde, p: PointSol): ReadonlySet<string> {
  const pleins = monde.batiments.filter((b) => b.plein);
  return new Set(
    monde.planches
      .filter((l) => {
        const q = versLocal(l, p);
        const c = versScene(l, borne(q.x, -l.rx, l.rx), borne(q.z, -l.rz, l.rz));
        const t = pleins.map((b) => entree(b, 1, { ...p, y: 0.5 }, { x: c.x - p.x, y: 0, z: c.z - p.z }));
        return t.every((x) => x === null || x > 1);
      })
      .map((l) => l.id),
  );
}
