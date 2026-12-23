/**
 * T128 — les serres en verre et panneaux solaires. Chaque chapelle porte deux petits pans : l'un en verre, l'autre en panneaux (le plus
 * tourné vers le sud), en dents de scie, d'un tenant au-dessus de l'allée ; des parois vitrées sur un soubassement clair ; et le pan
 * de panneaux d'un hangar. Pur : ni React, ni three. Repère de la scène (+x = est, +z = sud), mètres.
 *
 * Le dessin (./Toiture3d.tsx) est chargé avec la ferme animée, après la première image. Deux maillages en tout, quel que soit le nombre
 * de serres : l'opaque (panneaux, soubassements) et le verre. Une seule teinte de verre : l'ordre des vitres entre elles ne change
 * rien à l'image, aucun tri n'est nécessaire.
 */
import { gouttiereVitree, pansDe, type PanDeSerre } from './structure-serre.ts';
import { teinteToit } from './palette-3d.ts';
import type { BatimentScene } from './scene.ts';

export interface Coin {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
export interface Pan { readonly sorte: 'verre' | 'panneaux'; readonly coins: readonly [Coin, Coin, Coin, Coin] }
export interface Paroi { readonly sorte: 'vitre' | 'soubassement'; readonly coins: readonly [Coin, Coin, Coin, Coin] }

/** Le verre laisse voir les cultures ; le reflet du ciel s'y ajoute en vue rasante (./Toiture3d.tsx). */
export const OPACITE_VERRE = 0.34;
export const TEINTE_VERRE = 0xc4d6e4;
export const TEINTE_SOUBASSEMENT = 0xdfe3df;
export const TEINTE_PANNEAU = teinteToit('hangar', 'solaire');
const HAUTEUR_SOUBASSEMENT_M = 0.6;

/** Repère de la serre (x = largeur, z = longueur) → scène. */
function versScene(b: BatimentScene): (x: number, y: number, z: number) => Coin {
  const [cos, sin] = [Math.cos(b.angle), Math.sin(b.angle)];
  return (x, y, z) => ({ x: b.x + x * cos + z * sin, y, z: b.z - x * sin + z * cos });
}

const estVitree = (b: BatimentScene): boolean => gouttiereVitree(b) !== null;

/** Le côté (±1 selon x local) le plus tourné vers le sud ; à égalité (faîtage nord-sud), l'ouest. */
function coteSud(b: BatimentScene): 1 | -1 {
  const sud = -Math.sin(b.angle);
  if (Math.abs(sud) > 1e-6) return sud > 0 ? 1 : -1;
  return Math.cos(b.angle) < 0 ? 1 : -1;
}

/** Les deux pans d'un toit de faîtage (x, haut), de z0 à z1 : le sud d'abord. Coins : deux au faîtage, deux à la gouttière. */
function deuxPans(b: BatimentScene, x: number, demi: number, bas: number, haut: number, z0: number, z1: number): readonly [Pan['coins'], Pan['coins']] {
  const p = versScene(b);
  const pan = (cote: number): Pan['coins'] => [p(x, haut, z0), p(x, haut, z1), p(x + cote * demi, bas, z1), p(x + cote * demi, bas, z0)];
  const sud = coteSud(b);
  return [pan(sud), pan(-sud)];
}

/** Les pans du toit d'une serre en verre, deux par chapelle (ou par morceau de chapelle, T127) ; rien pour tout autre bâtiment. */
export function toitureVitree(b: BatimentScene): readonly Pan[] {
  const bas = gouttiereVitree(b);
  if (bas === null) return [];
  return pansDe(b).flatMap((m): Pan[] => {
    const [sud, nord] = deuxPans(b, m.x, m.largeur / 2, bas, b.hauteur, m.z - m.profondeur / 2, m.z + m.profondeur / 2);
    return [
      { sorte: b.couverture === 'verre_solaire' ? 'panneaux' : 'verre', coins: sud },
      { sorte: 'verre', coins: nord },
    ];
  });
}

/** Un bord au sol de l'emprise, de (x0, z0) à (x1, z1), repère de la serre ; `pignon` : le bout d'une chapelle. */
interface Bord {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  readonly pignon: boolean;
}

/** Le tour de l'emprise réelle : le bout de chaque pan, et ses longs côtés là où aucune chapelle voisine ne le touche. */
function tour(b: BatimentScene): Bord[] {
  const pans = pansDe(b);
  const etendue = (p: PanDeSerre): [number, number] => [p.z - p.profondeur / 2, p.z + p.profondeur / 2];
  return pans.flatMap((p) => {
    const [z0, z1] = etendue(p);
    const bords: Bord[] = [z0, z1].map((z) => ({ x0: p.x - p.largeur / 2, z0: z, x1: p.x + p.largeur / 2, z1: z, pignon: true }));
    for (const cote of [-1, 1]) {
      const x = p.x + (cote * p.largeur) / 2;
      let debut = z0;
      const voisins = pans.filter((q) => q.nef === p.nef + cote).map(etendue).sort((u, v) => u[0] - v[0]);
      for (const [v0, v1] of [...voisins, [z1, z1]] as const) {
        const fin = Math.min(v0, z1);
        if (fin - debut > 0.001) bords.push({ x0: x, z0: debut, x1: x, z1: fin, pignon: false });
        debut = Math.max(debut, v1);
      }
    }
    return bords;
  });
}

const paroi = (b: BatimentScene, { x0, z0, x1, z1 }: Bord, bas: number, haut: number): Paroi['coins'] => {
  const p = versScene(b);
  return [p(x0, haut, z0), p(x1, haut, z1), p(x1, bas, z1), p(x0, bas, z0)];
};

/** Les parois d'une serre en verre : soubassement clair, puis vitre jusqu'à la gouttière, sur le seul tour de l'emprise réelle. */
export function paroisVitrees(b: BatimentScene): readonly Paroi[] {
  const haut = gouttiereVitree(b);
  if (haut === null) return [];
  const pied = Math.min(HAUTEUR_SOUBASSEMENT_M, haut / 2);
  return tour(b).flatMap((bord): Paroi[] => [
    { sorte: 'soubassement', coins: paroi(b, bord, 0, pied) },
    { sorte: 'vitre', coins: paroi(b, bord, pied, haut) },
  ]);
}

/** Vu de haut et de loin, le verre renvoie le ciel : jusqu'à moitié moins transparent, d'où des bandes claires ; il s'éclaircit en approchant. */
const RENVOI_DE_LOIN = 0.6;
/** De l'intérieur, le ciel et les cultures du dehors se voient à travers. */
const PART_DE_L_INTERIEUR = 0.35;

/** Opacité du verre d'un toit dont la part `part` se voit (0 à 1), vu de dedans ou de dehors. */
export const opaciteVerreDuToit = (part: number, dedans: boolean): number => OPACITE_VERRE * (dedans ? PART_DE_L_INTERIEUR : part * (1 + RENVOI_DE_LOIN * part));

/** De près la toiture s'efface, de loin elle est pleine (m) ; un fondu régulier entre les deux. */
const EFFACEE_M = 45;
const PLEINE_M = 110;

/** Part de la toiture qui se dessine : sous le toit elle reste au-dessus de la tête, sinon elle ne cache jamais la planche choisie. */
export function opaciteToiture({ distanceM, dedans, plancheChoisie }: { readonly distanceM: number; readonly dedans: boolean; readonly plancheChoisie: boolean }): number {
  if (dedans) return 1;
  if (plancheChoisie) return 0;
  return Math.min(1, Math.max(0, (distanceM - EFFACEE_M) / (PLEINE_M - EFFACEE_M)));
}

/** Distance (m) de la caméra à l'emprise du bâtiment et à son toit : ce qui commande l'effacement. */
export function distanceAuToit(b: BatimentScene, p: Coin): number {
  const [dx, dz, cos, sin] = [p.x - b.x, p.z - b.z, Math.cos(b.angle), Math.sin(b.angle)];
  const ecart = (v: number, taille: number): number => Math.max(0, Math.abs(v) - taille / 2);
  return Math.hypot(ecart(dx * cos - dz * sin, b.largeur), ecart(dx * sin + dz * cos, b.profondeur), Math.max(0, p.y - b.hauteur));
}

// ── Les maillages ────────────────────────────────────────────────────────────────────────────

/** Taille visée d'un panneau et d'une vitre (m) : le long du faîtage, dans la pente. */
const PANNEAU_M = [1.05, 1.75] as const;
const VITRE_M = [2.4, 2.6] as const;
/** Sans joint : toute la face est au milieu d'une seule case. */
const SANS_JOINT = null;
/** Le pan de panneaux d'un hangar se pose juste au-dessus de sa couverture. */
const SAILLIE_M = 0.12;
/** Vus de haut, de larges chéneaux clairs séparent les chapelles ; ils s'effacent avec le toit (m, de chaque côté de la gouttière). */
const DEMI_CHENEAU_M = 0.55;
const CHENEAU_AU_DESSUS_M = 0.25;
const DEMI_FAITIERE_M = 0.09;
/** Débords du toit d'un bâtiment (m), ceux de la vue 3D. */
export const DEBORD_TOIT = { largeur: 1.2, profondeur: 1, partMurs: 0.72 } as const;
/** Passage laissé dans le soubassement, devant chaque porte de pignon (comme ./detail-abris.ts). */
const largeurPassage = (largeurNef: number): number => Math.min(1.4, largeurNef * 0.35);

/** Les sommets d'un bâtiment dans un maillage ; `toit` : ceux de sa toiture (le reste, parois et soubassement, ne s'efface pas). */
export interface Plage {
  readonly batiment: BatimentScene;
  readonly debut: number;
  readonly toit: number;
  /** Dans l'opaque, la fin des panneaux : ensuite viennent les chéneaux et les faîtières, clairs ; égal à `fin` dans le verre. */
  readonly cheneaux: number;
  readonly fin: number;
}
export interface Maillage {
  readonly positions: readonly number[];
  readonly normales: readonly number[];
  /** Place dans le quadrillage des joints : une case par panneau ou par vitre. */
  readonly cases: readonly number[];
  readonly plages: readonly Plage[];
}

class Faces {
  readonly positions: number[] = [];
  readonly normales: number[] = [];
  readonly cases: number[] = [];

  get nombre(): number {
    return this.positions.length / 3;
  }

  /** Un quadrilatère (deux premiers coins en haut), tourné vers `dehors` (un point du côté extérieur). */
  quad([a, b, c, d]: Pan['coins'], dedans: Coin, taille: readonly [number, number] | typeof SANS_JOINT): void {
    const nb = (longueur: number, pas: number): number => Math.max(1, Math.round(longueur / pas));
    const longueur = (p: Coin, q: Coin): number => Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
    const u = taille === null ? 0 : nb(longueur(a, b), taille[0]);
    const v = taille === null ? 0 : nb(longueur(a, d), taille[1]);
    const o = taille === null ? 0.5 : 0;
    this.triangle([a, d, b], dedans, [[o, o], [o, o + v], [o + u, o]]);
    this.triangle([b, d, c], dedans, [[o + u, o], [o, o + v], [o + u, o + v]]);
  }

  /** Les sommets sont rangés pour que la face regarde à l'opposé de `dedans`. */
  triangle([a, b, c]: readonly [Coin, Coin, Coin], dedans: Coin, [ca, cb, cc]: readonly [readonly number[], readonly number[], readonly number[]] = [[0.5, 0.5], [0.5, 0.5], [0.5, 0.5]]): void {
    const [ux, uy, uz, vx, vy, vz] = [b.x - a.x, b.y - a.y, b.z - a.z, c.x - a.x, c.y - a.y, c.z - a.z];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx] as const;
    const sens = n[0] * (a.x - dedans.x) + n[1] * (a.y - dedans.y) + n[2] * (a.z - dedans.z) < 0 ? -1 : 1;
    const norme = sens * Math.hypot(...n);
    for (const p of sens === 1 ? [a, b, c] : [a, c, b]) {
      this.positions.push(p.x, p.y, p.z);
      this.normales.push(n[0] / norme, n[1] / norme, n[2] / norme);
    }
    this.cases.push(...ca, ...(sens === 1 ? [...cb, ...cc] : [...cc, ...cb]));
  }

  maillage(plages: readonly Plage[]): Maillage {
    return { positions: this.positions, normales: this.normales, cases: this.cases, plages };
  }
}

/** Le pan de panneaux d'un bâtiment `solaire` qui n'est pas une serre : le plus tourné vers le sud, au-dessus de sa couverture. */
function panSolaire(b: BatimentScene): Pan['coins'] | null {
  if (b.forme !== 'volume' || b.couverture !== 'solaire') return null;
  const demiLongueur = (b.profondeur + DEBORD_TOIT.profondeur) / 2;
  return deuxPans(b, 0, (b.largeur + DEBORD_TOIT.largeur) / 2, b.hauteur * DEBORD_TOIT.partMurs + SAILLIE_M, b.hauteur + SAILLIE_M, -demiLongueur, demiLongueur)[0];
}

/** Y a-t-il du verre ou des panneaux à dessiner ? */
export const aUneToiture = (batiments: readonly BatimentScene[]): boolean => batiments.some((b) => estVitree(b) || panSolaire(b) !== null);

/** Les deux maillages de tous les bâtiments, chacun avec la place de chaque bâtiment ; un maillage sans plage ne se dessine pas. */
export function maillagesToiture(batiments: readonly BatimentScene[]): { readonly opaque: Maillage; readonly verre: Maillage } {
  const opaque = new Faces();
  const verre = new Faces();
  const plages: { readonly opaque: Plage[]; readonly verre: Plage[] } = { opaque: [], verre: [] };
  for (const b of batiments) {
    const solaire = panSolaire(b);
    if (!estVitree(b) && solaire === null) continue;
    const debuts = [opaque.nombre, verre.nombre] as const;
    const p = versScene(b);
    const haut = gouttiereVitree(b) ?? 0;
    const pied = Math.min(HAUTEUR_SOUBASSEMENT_M, haut / 2);
    if (haut > 0) {
      const pans = pansDe(b);
      const passage = largeurPassage(b.largeur / b.nefs) / 2;
      for (const bord of tour(b)) {
        const milieu = { x: (bord.x0 + bord.x1) / 2, z: (bord.z0 + bord.z1) / 2 };
        // Le pan que borde cette paroi, pour savoir de quel côté est l'intérieur.
        const pan = pans.find((q) => Math.abs(milieu.x - q.x) <= q.largeur / 2 + 0.001 && Math.abs(milieu.z - q.z) <= q.profondeur / 2 + 0.001);
        const dedans = p(pan?.x ?? 0, pied / 2, pan?.z ?? 0);
        // Une porte à chaque pignon : le soubassement s'y interrompt.
        const morceaux = bord.pignon ? [{ ...bord, x1: milieu.x - passage }, { ...bord, x0: milieu.x + passage }] : [bord];
        for (const m of morceaux) opaque.quad(paroi(b, m, 0, pied), dedans, SANS_JOINT);
        verre.quad(paroi(b, bord, pied, haut), dedans, VITRE_M);
      }
    }
    const toits = [opaque.nombre, verre.nombre] as const;
    const sousToit = (coins: Pan['coins']): Coin => ({ ...coins[0], y: coins[0].y - 100 });
    for (const f of toitureVitree(b)) (f.sorte === 'panneaux' ? opaque : verre).quad(f.coins, sousToit(f.coins), f.sorte === 'panneaux' ? PANNEAU_M : VITRE_M);
    if (solaire !== null) opaque.quad(solaire, sousToit(solaire), PANNEAU_M);
    const finPanneaux = opaque.nombre;
    if (haut > 0) {
      // La faîtière et les chéneaux, puis les triangles des pignons, au bout de chaque chapelle.
      for (const m of pansDe(b)) {
        const bandeClaire = (x0: number, x1: number, y: number): void => {
          const [z0, z1] = [m.z - m.profondeur / 2, m.z + m.profondeur / 2];
          const bande: Pan['coins'] = [p(x0, y, z0), p(x0, y, z1), p(x1, y, z1), p(x1, y, z0)];
          opaque.quad(bande, sousToit(bande), SANS_JOINT);
        };
        bandeClaire(m.x - DEMI_FAITIERE_M, m.x + DEMI_FAITIERE_M, b.hauteur);
        for (const cote of [-1, 1]) {
          const bord = m.x + (cote * m.largeur) / 2;
          bandeClaire(bord, bord - cote * Math.min(DEMI_CHENEAU_M, m.largeur / 8), haut + CHENEAU_AU_DESSUS_M);
        }
        for (const bout of [-1, 1]) {
          const z = m.z + (bout * m.profondeur) / 2;
          verre.triangle([p(m.x - m.largeur / 2, haut, z), p(m.x + m.largeur / 2, haut, z), p(m.x, b.hauteur, z)], p(m.x, haut, m.z));
        }
      }
    }
    if (opaque.nombre > debuts[0]) plages.opaque.push({ batiment: b, debut: debuts[0], toit: toits[0], cheneaux: finPanneaux, fin: opaque.nombre });
    if (verre.nombre > debuts[1]) plages.verre.push({ batiment: b, debut: debuts[1], toit: toits[1], cheneaux: verre.nombre, fin: verre.nombre });
  }
  return { opaque: opaque.maillage(plages.opaque), verre: verre.maillage(plages.verre) };
}
