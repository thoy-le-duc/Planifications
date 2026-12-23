/**
 * T118 (règle 4) — les éclairages de nuit : lampadaires contre les bâtiments, fenêtres éclairées des bâtiments (magasin, hangar, local…), phares et feux arrière des véhicules. Pur : ni React ni
 * three ; le dessin (matériaux émissifs et halos instanciés, aucune vraie source de lumière) est dans ./Animation3d.tsx.
 * Contrat : ./eclairages.test.ts.
 */
import { DIMENSIONS_VEHICULES, type EntreeCirculation, type EtatVehicule, type SorteVehicule } from './circulation.ts';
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
/** Distance (m) d'un mât à sa façade. */
const ECART_FACADE_M = 0.6;
/** Un mât laisse au moins cela (m) au bord de toute route, chemin ou passage. */
const DEGAGEMENT_M = 0.5;
const MAX_LAMPADAIRES = 120;
/** Serres et tunnels : des bâches, ni mât ni fenêtre. */
const estAbri = (type: string): boolean => type === 'serre_tunnel' || type === 'serre_chapelle';

type Entree = Pick<EntreeCirculation, 'volumes' | 'batiments' | 'chemins'>;

/** Vrai de nuit : le soleil de T100 (heure réelle ou curseur d'heure) est sous l'horizon. */
export const eclairagesAllumes = (lumiere: Pick<Lumiere, 'nuit'>): boolean => lumiere.nuit;

const dansRect = (p: PointScene, cx: number, cz: number, ex: number, ez: number, angle: number): boolean => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return Math.abs((p.x - cx) * c - (p.z - cz) * s) < ex / 2 && Math.abs((p.x - cx) * s + (p.z - cz) * c) < ez / 2;
};

/** Les lampadaires (T133 : contre les bâtiments seulement, une ferme de campagne n'éclaire ni sa route ni ses chemins) et les fenêtres. */
export function genererEclairages(entree: Entree): Eclairages {
  const obstacles = [
    ...entree.batiments.flatMap((b) => partiesDe(b)).map((b) => ({ cx: b.x, cz: b.z, ex: b.largeur, ez: b.profondeur, angle: b.angle })),
    ...entree.volumes.filter((v) => v.placee).map((v) => ({ cx: v.x, cz: v.z, ex: v.longueur, ez: v.largeur, angle: v.angle })),
  ];
  const lignes = lignesDe(entree.chemins ?? []);
  const libre = (p: PointScene): boolean => !obstacles.some((r) => dansRect(p, r.cx, r.cz, r.ex, r.ez, r.angle)) && !lignes.some((l) => plusProche(p, l.points).d < l.largeur / 2 + DEGAGEMENT_M);
  const lampadaires: Lampadaire[] = [];
  for (const b of entree.batiments) {
    if (estAbri(b.type)) continue;
    // Aux deux bouts d'une façade longue ; de l'autre côté si la place est prise (une voie, un bâtiment voisin).
    const long = b.profondeur >= b.largeur;
    const [demiLong, demiTravers] = [Math.max(b.profondeur, b.largeur) / 2, Math.min(b.profondeur, b.largeur) / 2];
    for (const bout of [-1, 1]) {
      const place = [1, -1]
        .map((cote) => {
          const [le, travers] = [bout * (demiLong - 0.6), cote * (demiTravers + ECART_FACADE_M)];
          const [dx, dz] = long ? [travers, le] : [le, travers];
          return { x: b.x + dx * Math.cos(b.angle) + dz * Math.sin(b.angle), z: b.z - dx * Math.sin(b.angle) + dz * Math.cos(b.angle) };
        })
        .find(libre);
      if (place !== undefined && lampadaires.length < MAX_LAMPADAIRES) lampadaires.push(place);
    }
  }

  const fenetres: Fenetre[] = [];
  for (const b of entree.batiments) {
    // Les serres sont des bâches : leurs fenêtres seraient celles de la structure, qui reste sombre et translucide.
    if (estAbri(b.type)) continue;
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

