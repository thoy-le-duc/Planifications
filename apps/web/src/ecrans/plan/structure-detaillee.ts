/**
 * T127 : ce que la vue 3D dessine d'une grande serre en grille détaillée (tronçons inégaux, chapelles absentes) : pans du toit, poteaux,
 * gouttières, allées et emprise. Calculé ici, avec le plan, pour que le morceau de la 3D n'en porte pas le calcul (budget.json) ; les
 * règles de T108 (une rangée de poteaux par travée, d'environ la largeur d'allée) sont celles d'une grille simple.
 * Repère de la serre : x dans la largeur, z = −y dans la longueur (le tronçon 1 est du côté z positif), origine au centre.
 */
import { depuisRepereZone, empriseDeSerre, type GrilleSerre } from '@planif/core/placement';
import type { PanDeSerre, StructureDetaillee } from '../plan3d/structure-serre.ts';

/** Garde-fou : travées par tronçon, au plus (comme ../plan3d/structure-serre.ts). */
const TRAVEES_MAX = 60;
const mm = (v: number): number => Math.round(v * 1000) / 1000 + 0;

interface SerrePosee extends GrilleSerre {
  readonly centre: { readonly x: number; readonly y: number };
  readonly orientationDeg: number;
}

/** null : grille simple (ou détail inutilisable), la serre se dessine comme avant T127. */
export function structureDetaillee(b: SerrePosee): StructureDetaillee | null {
  const emprise = empriseDeSerre(b);
  const detail = b.grilleDetail;
  if (emprise === null || detail == null) return null;
  const nefs = b.nbChapelles ?? 1;
  const largeur = b.largeurM / nefs;
  const allee = detail.allees_m.length === 0 ? 0 : (b.largeurAlleeM ?? 0);
  const rangeesPoteaux: number[] = [];
  const allees: number[] = [];
  let debut = -b.longueurM / 2;
  detail.troncons_m.forEach((longueur, t) => {
    const n = allee > 0 ? Math.min(TRAVEES_MAX, Math.max(1, Math.round(longueur / allee))) : 1;
    for (let k = 0; k <= n; k += 1) rangeesPoteaux.push(mm(-(debut + (k * longueur) / n)));
    debut += longueur;
    const la = detail.allees_m[t];
    if (la === undefined) return;
    allees.push(mm(-(debut + la / 2)));
    debut += la;
  });
  /** Les chapelles `de` à `a` sur cette étendue. */
  const pan = (de: number, a: number, e: { readonly debut: number; readonly fin: number }): PanDeSerre => ({
    nef: de,
    x: -b.largeurM / 2 + ((de + a - 1) / 2) * largeur,
    z: mm(-(e.debut + e.fin) / 2),
    largeur: (a - de + 1) * largeur,
    profondeur: mm(e.fin - e.debut),
  });
  const enScene = (p: { readonly x: number; readonly y: number }): { x: number; z: number } => {
    const q = depuisRepereZone(b, p);
    return { x: q.x, z: -q.y };
  };
  const lignesPoteaux = Array.from({ length: nefs - 1 }, (_, i) => mm(-b.largeurM / 2 + (i + 1) * largeur));
  const pans = emprise.bandes.map((p) => pan(p.chapelle, p.chapelle, p));
  const [ouest, est] = [-b.largeurM / 2, b.largeurM / 2];
  // Bords compris, au millimètre.
  const tient = (p: PanDeSerre, x: number, z: number): boolean => Math.abs(x - p.x) <= p.largeur / 2 + 0.001 && Math.abs(z - p.z) <= p.profondeur / 2 + 0.001;
  const memeEtendue = (p: PanDeSerre): boolean => pans.some((q) => q.nef === p.nef + 1 && q.z === p.z && q.profondeur === p.profondeur);
  return {
    nefs,
    pans,
    pieces: {
      poteaux: [ouest, ...lignesPoteaux, est].flatMap((x) => rangeesPoteaux.filter((z) => pans.some((p) => tient(p, x, z))).map((z) => [x, z] as const)),
      // Une gouttière à l'ouest de chaque pan, et à l'est si son voisin n'a pas déjà la même.
      gouttieres: nefs === 1 ? [] : pans.flatMap((p) => (memeEtendue(p) ? [-1] : [-1, 1]).map((s) => [p.x + (s * p.largeur) / 2, p.z, p.profondeur] as const)),
      sols: allees.flatMap((z, i) => pans.filter((p) => tient(p, p.x, z)).map((p) => [p.x, z, p.largeur, detail.allees_m[i] ?? 0] as const)),
    },
    lignesPoteaux,
    rangeesPoteaux,
    gouttieres: nefs === 1 ? [] : [ouest, ...lignesPoteaux, est],
    serreModule: nefs > 1,
    allees,
    largeurAllee: allee,
    largeursAllees: detail.allees_m,
    parties: emprise.parties.map((e) => {
      const { x, z, largeur: l, profondeur } = pan(e.chapelleDebut, e.chapelleFin, e);
      return { ...enScene({ x, y: -z }), largeur: l, profondeur };
    }),
    tour: emprise.contour,
    contour: emprise.contour.map(enScene),
  };
}
