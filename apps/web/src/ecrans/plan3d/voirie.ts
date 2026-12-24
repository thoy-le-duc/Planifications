/**
 * T133 — ce qui se voit des routes, des chemins et des passages, en boîtes plates rangées par matière, de la plus basse à la plus haute (dessinées
 * ensemble par ./Voirie3d.tsx) : route en enrobé avec son axe en pointillés et ses bas-côtés d'herbe, chemin en gravier clair, passage en deux traces de
 * roues dans l'herbe. Chaque matière a sa hauteur : aux jonctions, la route passe par-dessus sans scintiller. Un bout raccordé
 * (./reseau-chemins.ts) se prolonge jusqu'à l'axe de l'autre. Pur : ni React ni three. Contrat : ./voirie-3d.test.ts.
 */
import { ASPHALTE, BAS_COTE, BORD_CHEMIN, GRAVIER, MARQUAGE_ROUTE, TRACE_ROUES } from './palette-3d.ts';
import { ecart, el, lignesDe, raccord, type LigneVoie } from './reseau-chemins.ts';
import type { CheminScene, PointScene } from './scene.ts';

export interface BoiteVoirie {
  readonly x: number;
  /** Centre en hauteur : le dessus est y + ey / 2. */
  readonly y: number;
  readonly z: number;
  readonly angle: number;
  readonly ex: number;
  readonly ey: number;
  readonly ez: number;
}
export type MatiereVoirie = 'enrobe' | 'axe' | 'bas_cote' | 'gravier' | 'trace';
export interface CoucheVoirie {
  readonly matiere: MatiereVoirie;
  /** 0xRRGGBB */
  readonly couleur: number;
  readonly boites: readonly BoiteVoirie[];
}

/** Couleur et hauteur du dessus (m), de dessous en dessus. */
const MATIERES: Readonly<Record<MatiereVoirie, { readonly couleur: number; readonly dessus: number }>> = {
  bas_cote: { couleur: BAS_COTE, dessus: 0.025 },
  trace: { couleur: TRACE_ROUES, dessus: 0.045 },
  gravier: { couleur: GRAVIER, dessus: 0.07 },
  enrobe: { couleur: ASPHALTE, dessus: 0.1 },
  axe: { couleur: MARQUAGE_ROUTE, dessus: 0.12 },
};
/** Les boîtes s'enfoncent un peu : leur tranche ne laisse pas de jour au-dessus de l'herbe. */
const ENFONCE_M = 0.05;
const LARGEUR_BAS_COTE_M = 1.3;
const AXE = { largeur: 0.22, trait: 3, vide: 5 } as const;
/** Deux traces de roues : la voie d'un tracteur, resserrée sur un passage étroit. */
const TRACE = { largeur: 0.5, demiVoie: 0.8 } as const;
/** Un virage plus franc que cela (radians) reçoit un raccord arrondi. */
const VIRAGE_MIN = 0.05;
const COTES_RACCORD = 4;

/** La ligne prolongée, à ses bouts raccordés, jusqu'à l'axe de l'autre ; la route ne se prolonge que vers une route. */
function prolongee(l: LigneVoie, lignes: readonly LigneVoie[]): PointScene[] {
  const autres = lignes.filter((o) => o.id !== l.id && (l.nature === 'route' ? o.nature === 'route' : l.nature === 'piste' || o.nature !== 'piste'));
  const [debut, fin] = [raccord(el(l.points, 0), autres), raccord(el(l.points, l.points.length - 1), autres)];
  return [...(debut !== null && debut.d > 0.05 ? [debut.q] : []), ...l.points, ...(fin !== null && fin.d > 0.05 ? [fin.q] : [])];
}

/** La parallèle à la ligne, à `d` mètres à droite (négatif : à gauche), ses virages en onglet (bornés dans les coudes serrés). */
function parallele(points: readonly PointScene[], d: number): PointScene[] {
  const normale = (i: number): PointScene => {
    const [a, b] = [el(points, i), el(points, i + 1)];
    const l = ecart(a, b) || 1;
    return { x: -(b.z - a.z) / l, z: (b.x - a.x) / l };
  };
  return points.map((p, i) => {
    const n1 = normale(Math.max(0, i - 1));
    const n2 = normale(Math.min(points.length - 2, i));
    const k = d / Math.max(0.5, 1 + n1.x * n2.x + n1.z * n2.z);
    return { x: p.x + (n1.x + n2.x) * k, z: p.z + (n1.z + n2.z) * k };
  });
}

/** Les matières présentes, chacune avec ses boîtes ; aucune sans chemin. */
export function couchesVoirie(chemins: readonly CheminScene[]): CoucheVoirie[] {
  const boites = new Map<MatiereVoirie, BoiteVoirie[]>();
  const poser = (m: MatiereVoirie, x: number, z: number, angle: number, ex: number, ez: number): void => {
    const ey = MATIERES[m].dessus + ENFONCE_M;
    const liste = boites.get(m) ?? [];
    boites.set(m, liste);
    liste.push({ x, y: MATIERES[m].dessus - ey / 2, z, angle, ex, ey, ez });
  };
  const bande = (m: MatiereVoirie, points: readonly PointScene[], largeur: number): void => {
    points.slice(1).forEach((b, i) => {
      const a = el(points, i);
      poser(m, (a.x + b.x) / 2, (a.z + b.z) / 2, Math.atan2(b.x - a.x, b.z - a.z), largeur, ecart(a, b));
    });
  };
  /** Un octogone à chaque virage (quatre rectangles croisés) : ni entaille dehors, ni coin qui dépasse. */
  const virages = (m: MatiereVoirie, points: readonly PointScene[], largeur: number): void => {
    for (let i = 1; i + 1 < points.length; i += 1) {
      const [a, p, b] = [el(points, i - 1), el(points, i), el(points, i + 1)];
      const cap = Math.atan2(p.x - a.x, p.z - a.z);
      const tourne = Math.atan2(b.x - p.x, b.z - p.z) - cap;
      if (Math.abs(Math.atan2(Math.sin(tourne), Math.cos(tourne))) < VIRAGE_MIN) continue;
      const demi = Math.PI / (2 * COTES_RACCORD);
      for (let k = 0; k < COTES_RACCORD; k += 1) poser(m, p.x, p.z, cap + (k * Math.PI) / COTES_RACCORD, largeur, largeur * Math.tan(demi));
    }
  };
  /** L'axe : des traits réguliers sur toute la longueur, coupés aux virages. */
  const pointilles = (points: readonly PointScene[]): void => {
    let parcouru = 0;
    points.slice(1).forEach((b, i) => {
      const a = el(points, i);
      const l = ecart(a, b);
      const pas = AXE.trait + AXE.vide;
      for (let s = Math.floor(parcouru / pas) * pas; s < parcouru + l; s += pas) {
        const [s0, s1] = [Math.max(parcouru, s + AXE.vide / 2), Math.min(parcouru + l, s + AXE.vide / 2 + AXE.trait)];
        if (s1 - s0 < 0.3) continue;
        const t = ((s0 + s1) / 2 - parcouru) / l;
        poser('axe', a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, Math.atan2(b.x - a.x, b.z - a.z), AXE.largeur, s1 - s0);
      }
      parcouru += l;
    });
  };
  const lignes = lignesDe(chemins);
  for (const l of lignes) {
    const points = prolongee(l, lignes);
    if (l.nature === 'route') {
      bande('enrobe', points, l.largeur);
      virages('enrobe', points, l.largeur);
      for (const cote of [1, -1]) bande('bas_cote', parallele(points, (cote * (l.largeur + LARGEUR_BAS_COTE_M)) / 2), LARGEUR_BAS_COTE_M);
      virages('bas_cote', points, l.largeur + 2 * LARGEUR_BAS_COTE_M);
      pointilles(points);
    } else if (l.nature === 'piste') {
      const largeur = Math.min(TRACE.largeur, l.largeur / 4);
      const demiVoie = Math.min(TRACE.demiVoie, (l.largeur - largeur) / 2);
      for (const cote of [1, -1]) bande('trace', parallele(points, cote * demiVoie), largeur);
    } else {
      bande('gravier', points, l.largeur);
      virages('gravier', points, l.largeur);
    }
  }
  return [...boites].sort(([a], [b]) => MATIERES[a].dessus - MATIERES[b].dessus).map(([matiere, b]) => ({ matiere, couleur: MATIERES[matiere].couleur, boites: b }));
}

/** T130 : la terre et l'herbe rase de part et d'autre d'un chemin : sous le gravier, qu'elles débordent de `BORD_CHEMIN_M`. */
const BORD_CHEMIN_M = 0.6;
export function bordsDeChemin(couches: readonly CoucheVoirie[]): CoucheVoirie[] {
  return couches.flatMap((c) => {
    if (c.matiere !== 'gravier') return [];
    const dessus = 0.03;
    const ey = dessus + ENFONCE_M;
    return [{ matiere: 'bas_cote', couleur: BORD_CHEMIN, boites: c.boites.map((b) => ({ ...b, y: dessus - ey / 2, ey, ex: b.ex + 2 * BORD_CHEMIN_M })) }];
  });
}
