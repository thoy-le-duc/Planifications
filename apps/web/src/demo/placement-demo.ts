/**
 * T28c — placement de la ferme de démo : de quoi montrer le jumeau 3D en ligne (serres en tunnels,
 * chapelles, magasin, hangar, un champ au contour en L). Pur : prend les lignes fusionnées de la
 * démo (./fusion.ts) et en rend de nouvelles, avec l'origine du plan, des serres, un contour et des
 * placements de planches ; les lignes d'origine ne sont pas modifiées.
 *
 * Disposition, dans un repère de la ferme tourné de 12° (toutes les serres sont parallèles, comme
 * sur une vraie exploitation) : de gauche à droite la serre à chapelles, deux tunnels et la serre
 * des fraises ; le magasin et le hangar devant ; le champ au nord. Une planche du tunnel 2 reste
 * sans placement, pour montrer le rangement automatique. T118 : et des chemins (route, allée, accès au magasin et au hangar, piste). Valeurs arrondies au millimètre : ce
 * sont celles du moteur (`validerPlacement`, `validerContour`) qui font foi, tests à l'appui.
 *
 * Ces lignes sont des lignes de la démo, jamais envoyées nulle part (la synchro n'est pas branchée).
 */
import { depuisRepereZone, repereZone, versRepereZone, type RepereZone } from '@planif/core';
import type { Ligne } from './fusion.ts';

type Tables = ReadonlyMap<string, readonly Ligne[]>;

/**
 * Lieu de la ferme fictive (T28i, Q36) : un grand champ ouvert de la plaine du Tarn et de la
 * Garonne, au sud de Moissac (Tarn-et-Garonne), entouré de vergers sous filets et de serres,
 * comme le maraîchage et l'arboriculture de la région. Relevé sur l'orthophoto IGN : aucune
 * construction à moins de 100 m, donc aucune exploitation désignée. Coordonnées fixes, arrondies
 * à 3 décimales (~100 m). L'origine du plan et la position météo sont au même endroit : la météo
 * de la démo et la photo parlent du même lieu. Les jeux de test partagés (44,35 N, 2,57 E)
 * restent intacts : seule la ferme de la démo est déplacée.
 */
const LIEU_DEMO = { latitude: 44.091, longitude: 1.071 } as const;
const ORIGINE_PLAN = JSON.stringify(LIEU_DEMO);
/** Cap des serres (degrés, sens horaire depuis le nord). */
const CAP = 12;
const CAP_PERPENDICULAIRE = CAP + 90;
const REPERE_FERME: RepereZone = { centre: { x: 0, y: 0 }, orientationDeg: CAP };

const mm = (n: number): number => Math.round(n * 1000) / 1000;
/** Point (u, v) du repère des serres → repère de la ferme, au millimètre. */
function dansLaFerme(u: number, v: number): { x: number; y: number } {
  const p = depuisRepereZone(REPERE_FERME, { x: u, y: v });
  return { x: mm(p.x), y: mm(p.y) };
}

interface DescriptionBatiment {
  readonly id: number;
  readonly nom: string;
  readonly type: 'serre_tunnel' | 'serre_chapelle' | 'hangar' | 'magasin';
  readonly longueurM: number;
  readonly largeurM: number;
  readonly hauteurM: number;
  readonly u: number;
  readonly v: number;
  readonly cap: number;
  /** Nom de la zone abritée (une zone de la démo), ou nul. */
  readonly zone: string | null;
  readonly chapelles?: number;
  /** T128 : la couverture ; absente : l'aspect d'avant. */
  readonly couverture?: 'verre_solaire' | 'solaire';
}

const BATIMENTS: readonly DescriptionBatiment[] = [
  { id: 0xb1, nom: 'Serre à chapelles', type: 'serre_chapelle', longueurM: 36, largeurM: 16, hauteurM: 4.5, u: -17, v: 0, cap: CAP, zone: 'Serre M1', chapelles: 3, couverture: 'verre_solaire' },
  { id: 0xb2, nom: 'Tunnel 1', type: 'serre_tunnel', longueurM: 32, largeurM: 9.2, hauteurM: 3.5, u: 0, v: 0, cap: CAP, zone: 'Tunnel 1' },
  { id: 0xb3, nom: 'Tunnel 2', type: 'serre_tunnel', longueurM: 32, largeurM: 6.4, hauteurM: 3.2, u: 14, v: -2, cap: CAP, zone: 'Tunnel 2' },
  { id: 0xb4, nom: 'Serre des fraises', type: 'serre_tunnel', longueurM: 34, largeurM: 4.5, hauteurM: 3, u: 24, v: 0, cap: CAP, zone: 'Serre fraises' },
  { id: 0xb5, nom: 'Magasin', type: 'magasin', longueurM: 16, largeurM: 8, hauteurM: 4.2, u: -6, v: -36, cap: CAP_PERPENDICULAIRE, zone: null },
  { id: 0xb6, nom: 'Hangar à matériel', type: 'hangar', longueurM: 20, largeurM: 9, hauteurM: 5.5, u: 18, v: -38, cap: CAP_PERPENDICULAIRE, zone: null, couverture: 'solaire' },
];

/** Planches des zones abritées : position (x', y') dans le repère de la serre, cap relatif 0 (le long de la serre). */
const PLANCHES_ABRITEES: Readonly<Record<string, readonly (readonly [string, number, number])[]>> = {
  'Serre M1': [
    ['C2-P01', -5, 0],
    ['C3-P01', 2, 0],
    ['C3-P02', 5, 0],
  ],
  'Tunnel 1': [-3.85, -2.75, -1.65, -0.55, 0.55, 1.65, 2.75, 3.85].map((x, i) => [`T1-P0${String(i + 1)}`, x, 0] as const),
  // T2-P07 n'a pas de place choisie : le rangement automatique la loge dans le tunnel.
  'Tunnel 2': [
    ['T2-P01', -2.2, 0],
    ['T2-P02', -1.1, 0],
    ['T2-P03', 0, 0],
    ['T2-P05', 1.1, 0],
  ],
  'Serre fraises': [['S1-G01', 0, 0]],
};

/** Le champ : un L de 26 m sur 36 m dans le repère des serres, centré 52 m au nord, et ses rangs (u, de gauche à droite). */
const CHAMP = { zone: 'Plein champ', u: 0, v: 52, forme: [[-13, -18], [13, -18], [13, 2], [4, 2], [4, 18], [-13, 18]] as const, rangs: [['PC-P01', -11], ['PC-P02', -8.5], ['PC-P03', -6], ['PC-P04', -3.5]] as const };

/**
 * T118 (relecture) : les chemins de la ferme de démo, en points (u, v) du repère des serres : une route à l'ouest, une allée devant les
 * serres (entre elles et le magasin), un accès au magasin et un au hangar, une piste à l'est qui remonte vers le champ. Aucun ne traverse
 * un bâtiment ni une planche ; les accès finissent à la façade (la circulation décorative les rogne à la marge d'un véhicule).
 */
const CHEMINS: readonly { readonly id: number; readonly nom: string; readonly largeurM: number; readonly nature?: 'route' | 'piste'; readonly points: readonly (readonly [number, number])[] }[] = [
  { id: 0xc1, nom: 'Route', nature: 'route', largeurM: 6, points: [[-50, -70], [-50, 85]] },
  { id: 0xc2, nom: 'Allée des serres', largeurM: 4, points: [[-50, -25], [36, -25]] },
  { id: 0xc3, nom: 'Accès au magasin', largeurM: 3, points: [[-6, -25], [-6, -32]] },
  { id: 0xc4, nom: 'Accès au hangar', largeurM: 3, points: [[18, -25], [18, -33.5]] },
  { id: 0xc5, nom: 'Piste est', nature: 'piste', largeurM: 3, points: [[36, -25], [36, 30], [18, 30]] },
];

/**
 * T111 : le décor fictif, en points (u, v) du repère des serres : une haie au nord, un petit verger à l'est, des noyers et des feuillus au
 * sud, des conifères au coin nord-est ; un bassin près du champ et la cour du magasin. Rien sur un chemin, un bâtiment ni une planche.
 */
type ArbreDemo = readonly [u: number, v: number, rayonM: number, hauteurM: number];
const suite = (n: number, f: (i: number) => ArbreDemo): readonly ArbreDemo[] => Array.from({ length: n }, (_, i) => f(i));
const ARBRES: readonly { readonly sorte: string; readonly groupe: string; readonly arbres: readonly ArbreDemo[] }[] = [
  { sorte: 'arbuste', groupe: 'Haie du nord', arbres: suite(12, (i) => [-20 + i * 3.4, 76 + (i % 2) * 0.6, 1.9, 2.4 + (i % 3) * 0.4]) },
  { sorte: 'fruitier', groupe: 'Verger', arbres: suite(12, (i) => [45 + (i % 3) * 6.5, -8 + Math.floor(i / 3) * 7, 2.2, 3.8 + (i % 2) * 0.4]) },
  { sorte: 'noyer', groupe: 'Noyers', arbres: suite(4, (i) => [-38 + i * 12, -58 - (i % 2) * 3, 4.6, 9 + (i % 2)]) },
  { sorte: 'feuillu', groupe: 'Bosquet', arbres: [[-37, 24, 3.6, 9.5], [-42, 31, 3.1, 8], [-35, 34, 3.3, 8.8], [-40, 41, 3.8, 10.5], [14, -58, 3.4, 9], [26, -60, 3, 8]] },
  { sorte: 'conifere', groupe: 'Sapins', arbres: [[43, 40, 2.4, 9.5], [48, 45, 2.7, 11.5], [42, 49, 2.3, 9], [50, 53, 2.5, 10.5]] },
];
const SURFACES: readonly { readonly genre: 'bassin' | 'cour'; readonly nom: string; readonly points: readonly (readonly [number, number])[] }[] = [
  { genre: 'bassin', nom: 'Bassin d’irrigation', points: [[19, 38], [27, 36.5], [33, 40], [34, 48], [29, 54], [21, 53], [17.5, 46]] },
  { genre: 'cour', nom: 'Cour du magasin', points: [[-19, -47], [6, -47], [6, -28], [-19, -28]] },
];

const texte = (v: string | number | null | undefined): string => (v === null || v === undefined ? '' : String(v));

/** Remplace des lignes d'une table, sans toucher aux autres. */
function modifier(lignes: readonly Ligne[] | undefined, f: (l: Ligne) => Ligne): Ligne[] {
  return (lignes ?? []).map(f);
}

export function placerLaDemo(tables: Tables): Map<string, Ligne[]> {
  const sortie = new Map<string, Ligne[]>();
  for (const [nom, lignes] of tables) sortie.set(nom, [...lignes]);
  const ferme = sortie.get('ferme')?.[0];
  if (ferme === undefined) return sortie;
  // Noms parlants et uniques pour la démo (les jeux de test partagés les appellent « Serre » et « Serre 1 »).
  const RENOMMAGES: Readonly<Record<string, string>> = { Serre: 'Serre M1', 'Serre 1': 'Serre fraises' };
  sortie.set('zone', modifier(sortie.get('zone'), (l) => (typeof l.nom === 'string' && Object.hasOwn(RENOMMAGES, l.nom) && !l.zone_parente_id ? { ...l, nom: RENOMMAGES[l.nom] ?? l.nom } : l)));
  const zones = sortie.get('zone') ?? [];
  const zoneParNom = new Map(zones.filter((z) => z.zone_parente_id === null || z.zone_parente_id === undefined).map((z) => [texte(z.nom), texte(z.id)]));
  const horodatage = texte(ferme.cree_le);

  // Origine du plan : avant tout placement (règle du serveur, T28s).
  sortie.set('ferme', modifier(sortie.get('ferme'), (l) => (l.id === ferme.id ? { ...l, origine_plan: ORIGINE_PLAN, position: ORIGINE_PLAN } : l)));

  // Bâtiments, une serre par zone abritée (zones présentes dans la démo seulement).
  const batiments: Ligne[] = [];
  const reperes = new Map<string, RepereZone>();
  for (const b of BATIMENTS) {
    const zoneId = b.zone === null ? null : (zoneParNom.get(b.zone) ?? null);
    if (b.zone !== null && zoneId === null) continue;
    const centre = dansLaFerme(b.u, b.v);
    batiments.push({
      id: `0192f0c1-de00-7000-8000-${b.id.toString(16).padStart(12, '0')}`,
      ferme_id: texte(ferme.id),
      nom: b.nom,
      type: b.type,
      longueur_m: b.longueurM,
      largeur_m: b.largeurM,
      hauteur_m: b.hauteurM,
      centre_x_m: centre.x,
      centre_y_m: centre.y,
      orientation_deg: b.cap,
      zone_id: zoneId,
      nb_chapelles: b.chapelles ?? null,
      couverture: b.couverture ?? null,
      cree_le: horodatage,
      modifie_le: horodatage,
      supprime_le: null,
    });
    if (zoneId !== null) reperes.set(zoneId, { centre, orientationDeg: b.cap });
  }
  sortie.set('batiment', batiments);

  // Le champ : contour en L (sens antihoraire, comme le veut le moteur), repère de la zone par le moteur.
  const champId = zoneParNom.get(CHAMP.zone);
  const centreChamp = dansLaFerme(CHAMP.u, CHAMP.v);
  const repereChamp: RepereZone = { centre: centreChamp, orientationDeg: CAP };
  const contour = CHAMP.forme.map(([u, v]) => {
    const p = depuisRepereZone(repereChamp, { x: u, y: v });
    return { x: mm(p.x), y: mm(p.y) };
  });
  const reperePlacementChamp = repereZone({ contour });
  if (champId !== undefined && reperePlacementChamp !== null) {
    sortie.set('zone', modifier(sortie.get('zone'), (l) => (l.id === champId ? { ...l, contour: JSON.stringify(contour) } : l)));
    reperes.set(champId, reperePlacementChamp);
  }

  // Planches : dans le repère de leur zone.
  const placements = new Map<string, { x: number; y: number; orientationDeg: number }>();
  const idZone = (nom: string): string | undefined => zoneParNom.get(nom);
  for (const [nomZone, planches] of Object.entries(PLANCHES_ABRITEES)) {
    const zoneId = idZone(nomZone);
    if (zoneId === undefined || !reperes.has(zoneId)) continue;
    for (const [code, x, y] of planches) placements.set(code, { x, y, orientationDeg: 0 });
  }
  if (champId !== undefined && reperePlacementChamp !== null) {
    for (const [code, u] of CHAMP.rangs) {
      const p = versRepereZone(reperePlacementChamp, depuisRepereZone(repereChamp, { x: u, y: 0 }));
      placements.set(code, { x: mm(p.x), y: mm(p.y), orientationDeg: mm((((CAP - reperePlacementChamp.orientationDeg) % 360) + 360) % 360) });
    }
  }
  sortie.set(
    'emplacement',
    modifier(sortie.get('emplacement'), (l) => {
      const p = placements.get(texte(l.code));
      return p === undefined ? l : { ...l, placement_x_m: p.x, placement_y_m: p.y, orientation_deg: p.orientationDeg };
    }),
  );
  // Chemins (T61) : lignes ouvertes dans le repère de la ferme.
  sortie.set(
    'chemin',
    CHEMINS.map((c) => ({
      id: `0192f0c1-ce00-7000-8000-${c.id.toString(16).padStart(12, '0')}`,
      ferme_id: texte(ferme.id),
      nom: c.nom,
      points: JSON.stringify(c.points.map(([u, v]) => dansLaFerme(u, v))),
      largeur_m: c.largeurM,
      nature: c.nature ?? null,
      cree_le: horodatage,
      modifie_le: horodatage,
      supprime_le: null,
    })),
  );
  // T111 : arbres, bassin et cour, dans le repère de la ferme.
  const commun = { ferme_id: texte(ferme.id), cree_le: horodatage, modifie_le: horodatage, supprime_le: null };
  const plantes = ARBRES.flatMap(({ sorte, groupe, arbres }) => arbres.map(([u, v, rayonM, hauteurM]) => ({ sorte, groupe, p: dansLaFerme(u, v), rayonM, hauteurM })));
  sortie.set(
    'arbre',
    plantes.map((a, i) => ({ id: `0192f0c1-a100-7000-8000-${(i + 1).toString(16).padStart(12, '0')}`, x_m: a.p.x, y_m: a.p.y, rayon_m: a.rayonM, hauteur_m: a.hauteurM, sorte: a.sorte, groupe: a.groupe, ...commun })),
  );
  sortie.set(
    'surface_plan',
    SURFACES.map((s, i) => ({ id: `0192f0c1-5a00-7000-8000-${(i + 1).toString(16).padStart(12, '0')}`, genre: s.genre, nom: s.nom, contour: JSON.stringify(s.points.map(([u, v]) => dansLaFerme(u, v))), ...commun })),
  );
  return sortie;
}
