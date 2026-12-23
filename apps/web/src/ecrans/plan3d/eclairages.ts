/**
 * T118 (règle 4) — les éclairages de nuit : lampadaires le long des chemins et de la route du bord (un tous les 25 à 40 m
 * environ), fenêtres éclairées des bâtiments (magasin, hangar, local…), phares et feux arrière des véhicules. Pur : ni React ni
 * three ; le dessin (matériaux émissifs et halos instanciés, aucune vraie source de lumière) est dans ./Animation3d.tsx.
 * Contrat : ./eclairages.test.ts.
 */
import { DIMENSIONS_VEHICULES, el, type EntreeCirculation, type EtatVehicule, type SorteVehicule } from './circulation.ts';
import type { Lumiere } from './lumiere.ts';
import { lignesDe, plusProche } from './reseau-chemins.ts';
import type { PointScene } from './scene.ts';
import { partiesDe } from './parties-serre.ts';

export interface Lampadaire {
  readonly x: number;
  readonly z: number;
}

export interface Fenetre {
  readonly x: number;
  /** Hauteur (m) du centre de la fenêtre. */
  readonly y: number;
  readonly z: number;
  /** Orientation (radians, rotation y de three) du plan de la fenêtre : celle de sa façade. */
  readonly angle: number;
  readonly largeur: number;
  readonly hauteur: number;
  /** Normale sortante de la façade (unitaire) : le halo se pose un peu devant. */
  readonly nx: number;
  readonly nz: number;
}

export interface Eclairages {
  readonly lampadaires: readonly Lampadaire[];
  readonly fenetres: readonly Fenetre[];
}

/** Hauteur (m) du feu d'un lampadaire. */
export const HAUTEUR_LAMPADAIRE_M = 5.2;
const ECART_LAMPADAIRES_M = 32;
const ECART_MIN_M = 25;
const DECALAGE_ROUTE_M = 5.9;
const MARGE_BORD_CHEMIN_M = 0.7;
/** Un mât laisse au moins cela (m) au bord de toute route, chemin ou passage. */
const DEGAGEMENT_M = 0.5;
const MAX_LAMPADAIRES = 120;
const ECART_MINI_ENTRE_LAMPES_M = 8;

type Entree = Pick<EntreeCirculation, 'volumes' | 'batiments' | 'chemins'>;

/** Vrai de nuit : le soleil de T100 (heure réelle ou curseur d'heure) est sous l'horizon. */
export const eclairagesAllumes = (lumiere: Pick<Lumiere, 'nuit'>): boolean => lumiere.nuit;

const dansRect = (p: PointScene, cx: number, cz: number, ex: number, ez: number, angle: number): boolean => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return Math.abs((p.x - cx) * c - (p.z - cz) * s) < ex / 2 && Math.abs((p.x - cx) * s + (p.z - cz) * c) < ez / 2;
};

/** Des points régulièrement espacés (25 à 40 m) le long d'un tronçon, et la normale (à droite) de chaque tronçon. */
function repartir(a: PointScene, b: PointScene): { readonly p: PointScene; readonly nx: number; readonly nz: number }[] {
  const l = Math.hypot(b.x - a.x, b.z - a.z);
  if (l < ECART_MIN_M * 0.4) return [];
  const n = Math.max(1, Math.round(l / ECART_LAMPADAIRES_M));
  const dx = (b.x - a.x) / l;
  const dz = (b.z - a.z) / l;
  return Array.from({ length: n }, (_, i) => {
    const t = ((i + 0.5) / n) * l;
    return { p: { x: a.x + dx * t, z: a.z + dz * t }, nx: dz, nz: -dx };
  });
}

/** Les lampadaires, les fenêtres. `route` : l'anneau de la route du bord (sans répéter le premier point), s'il existe. */
export function genererEclairages(entree: Entree, route?: readonly PointScene[] | null): Eclairages {
  const obstacles = [
    ...entree.batiments.flatMap((b) => partiesDe(b)).map((b) => ({ cx: b.x, cz: b.z, ex: b.largeur, ez: b.profondeur, angle: b.angle })),
    ...entree.volumes.filter((v) => v.placee).map((v) => ({ cx: v.x, cz: v.z, ex: v.longueur, ez: v.largeur, angle: v.angle })),
  ];
  // T133 : ni sur une route ni sur un chemin (un mât posé au bord de l'un pouvait tomber au milieu de l'autre, à une jonction).
  const lignes = lignesDe(entree.chemins ?? []);
  const libre = (p: PointScene): boolean => !obstacles.some((r) => dansRect(p, r.cx, r.cz, r.ex, r.ez, r.angle)) && !lignes.some((l) => plusProche(p, l.points).d < l.largeur / 2 + DEGAGEMENT_M);
  const lampadaires: Lampadaire[] = [];
  const poser = (p: PointScene, nx: number, nz: number, decalage: number): void => {
    if (lampadaires.length >= MAX_LAMPADAIRES) return;
    // De l'autre côté du chemin si le premier se trouve dans une emprise.
    const candidats = [{ x: p.x + nx * decalage, z: p.z + nz * decalage }, { x: p.x - nx * decalage, z: p.z - nz * decalage }];
    const l = candidats.find(libre);
    if (l === undefined) return;
    if (lampadaires.some((q) => Math.hypot(q.x - l.x, q.z - l.z) < ECART_MINI_ENTRE_LAMPES_M)) return;
    lampadaires.push(l);
  };
  for (const c of entree.chemins ?? []) {
    // T133 : un passage dans l'herbe n'est pas éclairé.
    if (c.nature === 'piste') continue;
    for (const g of c.segments) {
      const dx = (Math.sin(g.angle) * g.longueur) / 2;
      const dz = (Math.cos(g.angle) * g.longueur) / 2;
      const a = { x: g.cx - dx, z: g.cz - dz };
      const b = { x: g.cx + dx, z: g.cz + dz };
      for (const k of repartir(a, b)) poser(k.p, k.nx, k.nz, c.largeur / 2 + MARGE_BORD_CHEMIN_M);
    }
  }
  if (route !== undefined && route !== null && route.length >= 2) {
    // La route est droite et ouverte : les lampadaires la longent, du côté opposé à la ferme.
    const centres = [...entree.batiments.map((b) => ({ x: b.x, z: b.z })), ...entree.volumes.filter((v) => v.placee).map((v) => ({ x: v.x, z: v.z }))];
    const cx = centres.length === 0 ? 0 : centres.reduce((t, p) => t + p.x, 0) / centres.length;
    const cz = centres.length === 0 ? 0 : centres.reduce((t, p) => t + p.z, 0) / centres.length;
    const longueurs = route.slice(1).map((b, i) => {
      const a = el(route, i);
      return Math.hypot(b.x - a.x, b.z - a.z);
    });
    const tour = longueurs.reduce((t, l) => t + l, 0);
    const nLampes = Math.max(1, Math.round(tour / ECART_LAMPADAIRES_M));
    const pas = tour / nLampes;
    let cumul = 0;
    let prochaine = pas / 2;
    longueurs.forEach((l, i) => {
      const a = el(route, i);
      const b = el(route, i + 1);
      while (l > 0 && prochaine < cumul + l) {
        const t = (prochaine - cumul) / l;
        const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
        let nx = (b.z - a.z) / l;
        let nz = -(b.x - a.x) / l;
        if (nx * (p.x - cx) + nz * (p.z - cz) < 0) {
          nx = -nx;
          nz = -nz;
        }
        poser(p, nx, nz, DECALAGE_ROUTE_M);
        prochaine += pas;
      }
      cumul += l;
    });
  }

  const fenetres: Fenetre[] = [];
  for (const b of entree.batiments) {
    // Les serres sont des bâches : leurs fenêtres seraient celles de la structure, qui reste sombre et translucide.
    if (b.type === 'serre_tunnel' || b.type === 'serre_chapelle') continue;
    const hauteurMurs = 3;
    const c = Math.cos(b.angle);
    const s = Math.sin(b.angle);
    const local = (dx: number, dz: number): PointScene => ({ x: b.x + dx * c + dz * s, z: b.z - dx * s + dz * c });
    // Quatre façades : les deux longues (normale selon z local) puis les deux bouts (normale selon x local).
    // Les deux façades longues seulement (assez de fenêtres pour la nuit, peu de triangles). `largeur` est selon x local, `profondeur` (la
    // longueur du bâtiment dans le plan) selon z local : la façade longue est celle qui s'étend selon la plus grande des deux.
    const longueSelonZ = b.profondeur >= b.largeur;
    const facades: readonly { readonly longueur: number; readonly decal: number; readonly sur: 'x' | 'z'; readonly signe: 1 | -1 }[] = longueSelonZ
      ? [
          { longueur: b.profondeur, decal: b.largeur / 2, sur: 'x', signe: 1 },
          { longueur: b.profondeur, decal: b.largeur / 2, sur: 'x', signe: -1 },
        ]
      : [
          { longueur: b.largeur, decal: b.profondeur / 2, sur: 'z', signe: 1 },
          { longueur: b.largeur, decal: b.profondeur / 2, sur: 'z', signe: -1 },
        ];
    for (const f of facades) {
      const n = Math.max(1, Math.min(3, Math.floor(f.longueur / 3.5)));
      for (let i = 0; i < n; i += 1) {
        const u = (((i + 0.5) / n) - 0.5) * f.longueur * 0.8;
        const p = f.sur === 'z' ? local(u, f.signe * (f.decal + 0.04)) : local(f.signe * (f.decal + 0.04), u);
        const sortant = f.sur === 'z' ? { x: s * f.signe, z: c * f.signe } : { x: c * f.signe, z: -s * f.signe };
        fenetres.push({ x: p.x, y: hauteurMurs * 0.55, z: p.z, angle: f.sur === 'z' ? b.angle : b.angle + Math.PI / 2, largeur: 1.1, hauteur: 1.0, nx: sortant.x, nz: sortant.z });
      }
    }
  }
  return { lampadaires, fenetres };
}

export interface FeuxVehicule {
  readonly phares: readonly { readonly x: number; readonly y: number; readonly z: number }[];
  readonly feux: readonly { readonly x: number; readonly y: number; readonly z: number }[];
}

/** Les deux phares (devant) et les deux feux arrière (derrière) d'un véhicule à son état. */
export function feuxDuVehicule(sorte: SorteVehicule, etat: EtatVehicule): FeuxVehicule {
  const d = DIMENSIONS_VEHICULES[sorte];
  const avant = { x: Math.sin(etat.cap), z: Math.cos(etat.cap) };
  const droite = { x: avant.z, z: -avant.x };
  const yAvant = sorte === 'tracteur' ? 1.05 : 0.62;
  const yArriere = sorte === 'tracteur' ? 1.5 : 0.75;
  // Le tracteur porte ses feux arrière au dos de la cabine, pas au bout des grandes roues.
  const arriere = sorte === 'tracteur' ? 1.15 : d.longueur / 2;
  const cote = d.largeur * 0.36;
  const poser = (longitudinal: number, lateral: number, y: number) => ({ x: etat.x + avant.x * longitudinal + droite.x * lateral, y, z: etat.z + avant.z * longitudinal + droite.z * lateral });
  return {
    phares: [poser(d.longueur / 2 + 0.02, -cote, yAvant), poser(d.longueur / 2 + 0.02, cote, yAvant)],
    feux: [poser(-arriere - 0.02, -cote, yArriere), poser(-arriere - 0.02, cote, yArriere)],
  };
}

/**
 * Appels de dessin des éclairages (règle 4 : 2 au plus) : un maillage émissif (lampadaires, fenêtres, feux ; toujours là s'il y a
 * des lampadaires ou des fenêtres, car leurs mâts et leurs vitres font partie du décor) et un maillage de halos, la nuit seulement.
 */
export function appelsEclairages(e: Eclairages, allumes: boolean, vehiculesAllumes: boolean): number {
  const fixes = e.lampadaires.length + e.fenetres.length > 0;
  const emissifs = fixes || (allumes && vehiculesAllumes) ? 1 : 0;
  const halos = allumes && (fixes || vehiculesAllumes) ? 1 : 0;
  return emissifs + halos;
}

