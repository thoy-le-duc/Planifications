/**
 * T95 : la fiche « Importer un plan » (docs/backlog/T95-importer-un-plan.md), chargée à la demande par l'éditeur (au toucher de
 * « Importer un plan ») et rendue par le menu « Ajouter » (./zone-ecran.tsx) : elle n'alourdit ni le démarrage ni le morceau de
 * l'éditeur (budget.json). Contrat du DOM : ./test/contrat-import.ts ; format du fichier : docs/plan-prepare.md.
 *
 * Le fichier se choisit sur l'appareil et se lit en local (`File.text()`) : aucun envoi, aucun stockage hors du brouillon. Sa lecture
 * est celle du cœur (`lirePlanPrepare`, toutes les erreurs avec leur chemin) ; s'y ajoutent les noms de zones déjà pris dans la ferme
 * (rien n'est renommé en silence) et ce que l'appli refuserait à l'enregistrement (`refusDeLAppli`). Tout texte du fichier est rendu
 * comme du texte par React, jamais comme du HTML.
 *
 * « Poser au centre de la vue » n'écrit rien : il met au brouillon de l'éditeur, comme la fiche de la serre (T89) et la duplication
 * (T90), les zones (parentes d'abord), les planches, les bâtiments avec leur grille et les contours ; le plan posé par le cœur
 * (`poserPlan`). Un seul « Enregistrer » de l'éditeur écrit tout (`avecCreation`), et l'annulation de l'éditeur le défait.
 *
 * N'importe pas le morceau de l'éditeur : des types, React, le cœur et le morceau de la zone (./zone-ecran.tsx).
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  ECRITURES_MAX_PLAN,
  TAILLE_MAX_PLAN_OCTETS,
  ARBRES_MAX_PAR_FERME,
  centreDuPlan,
  cheminsDejaPresents,
  decorDejaPresent,
  depuisRepereZone,
  ecartDeTailleCalage,
  echelleDuCalage,
  elementsDejaPresents,
  elementsTropLoin,
  lirePlanPrepare,
  nomDePlan,
  poserPlan,
  poserPlanCale,
  poserPlanDeuxPoints,
  quartDeTourCalage,
  refusDeLAppli,
  reperesDuPlan,
  repereZone,
  validerContour,
  versRepereZone,
  zonesSansContour,
  type CheminDeLaFerme,
  type DecorDeLaFerme,
  type ElementsDejaPresents,
  type FermeDeLImport,
  type PlanBatiment,
  type PlanPose,
  type PlanPrepare,
  type Repere,
  type RepereZone,
} from '@planif/core/placement';
// Par le morceau de la zone, déjà chargé avec l'éditeur : pas de morceau partagé de plus à citer (comme ./duplication.tsx).
import { ajouterCreation, decouperSerres, estArbre, estSurface, type Decor } from './zone-ecran.tsx';
import type { CreationSerre, GrilleCreee, PlancheCreee } from './creation-serre.ts';
import type { Batiment, Planche, Zone } from './donnees.ts';
import type { Point } from './tuiles.ts';
import type * as ModuleChemins from './chemins.tsx';
import type { ChangementPlacement } from '@planif/sync';
import type { OutilsDuCalage, OutilsDuDecor } from './dupliquer-bouton.tsx';

/** Écritures au plus par enregistrement (ECRITURES_MAX_PAR_LOT du cœur ; ECRITURES_MAX_PLAN lui est égal). */
const ECRITURES_MAX = ECRITURES_MAX_PLAN;
/** Orientation du plan saisie : de 0 à 359°. */
const ORIENTATION_MAX = 359;

const mm = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const cap = (v: number): number => {
  const c = mm(((v % 360) + 360) % 360);
  return c >= 360 ? 0 : c;
};
const pluriel = (n: number, un: string): string => `${String(n)} ${un}${n > 1 ? 's' : ''}`;
const bassinsEtCours = (n: number): string => (n > 1 ? `${String(n)} bassins et cours` : '1 bassin ou cour');
const estSerre = (t: string): boolean => t === 'serre_tunnel' || t === 'serre_chapelle';

// ── Ce que « Poser » met au brouillon (pur) ──────────────────────────────────────────────────────

/**
 * Écritures de l'enregistrement du plan : une création par zone, par planche, par bâtiment, par arbre et par surface (T111), et le contour de chaque zone qui en
 * a un dans l'appli. C'est le lot que `avecCreation` donnera à `porte.placer` (réserve 1 du testeur : les contours comptent).
 */
export function ecrituresDuPlan(plan: PlanPrepare): number {
  return plan.zones.length + plan.planches.length + plan.batiments.length + (plan.zones.length - zonesSansContour(plan).size) + (plan.arbres?.length ?? 0) + (plan.surfaces?.length ?? 0) + (plan.chemins?.length ?? 0);
}

export interface ResultatImport {
  readonly creation: CreationSerre;
  readonly batiments: readonly Batiment[];
  /** Les planches placées (repère de leur zone, comme T89). */
  readonly planches: readonly Planche[];
  /** Contour de chaque zone qui en a un, repère de la ferme, au millimètre. */
  readonly contours: ReadonlyMap<string, readonly Point[]>;
  /** Le premier bâtiment, à choisir. */
  readonly premier: string | null;
  /** Planches placées hors de la case, de la bande, du bâtiment ou du contour de leur zone (avertissement, non bloquant). */
  readonly hors: number;
  /** T111 : arbres et surfaces, repère de la ferme, au millimètre. La couronne et la hauteur sont celles du fichier, même à l'échelle. */
  readonly decor: readonly Decor[];
}

/** Les zones du plan, chaque parente avant ses sous-zones (le plan lu n'a pas de boucle). */
function zonesEnOrdre(plan: PlanPrepare): PlanPrepare['zones'] {
  const rangees: PlanPrepare['zones'][number][] = [];
  const vues = new Set<string>();
  for (let restantes = [...plan.zones]; restantes.length > 0; ) {
    const pretes = restantes.filter((z) => z.parent === null || vues.has(z.parent));
    if (pretes.length === 0) break;
    for (const z of pretes) {
      rangees.push(z);
      vues.add(z.ref);
    }
    restantes = restantes.filter((z) => !vues.has(z.ref));
  }
  return rangees;
}

const aire = (c: readonly Point[]): number => Math.abs(c.reduce((s, a, i) => s + a.x * (c[(i + 1) % c.length]?.y ?? 0) - (c[(i + 1) % c.length]?.x ?? 0) * a.y, 0)) / 2;
/** Surface écrite : positive et sous le plafond de la base (10 km²), sinon inconnue. */
const surface = (v: number): number | null => (v > 0 && v <= 10_000_000 ? mm(v) : null);

/** Les 4 coins d'un rectangle (repère de la ferme) : longueur au cap du repère, largeur à sa droite. */
const coinsDe = (repere: RepereZone, longueurM: number, largeurM: number): Point[] =>
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a = 0, b = 0]) => depuisRepereZone(repere, { x: (a * largeurM) / 2, y: (b * longueurM) / 2 }));

/** Tolérance de « dedans » : un bord commun, aux arrondis près, n'est pas un dépassement. */
const TOLERANCE_M = 0.005;

/** Distance du point p au segment [a, b]. */
function auSegment(p: Point, a: Point, b: Point): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Le point est dans le polygone, ou sur son bord à la tolérance près. */
function dedans(p: Point, poly: readonly Point[]): boolean {
  let impair = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[i], poly[j]];
    if (a === undefined || b === undefined) return false;
    if (auSegment(p, a, b) <= TOLERANCE_M) return true;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) impair = !impair;
  }
  return impair;
}

/**
 * Le plan posé au brouillon (le plan est accepté : ni erreur, ni refus de l'appli). `posee` est sa pose (`poserPlan` ou, T96,
 * `poserPlanCale`), élément pour élément.
 */
export function preparerImport(plan: PlanPrepare, posee: PlanPose, nouvelId: () => string): ResultatImport {
  const ids = new Map(plan.zones.map((z) => [z.ref, nouvelId()]));
  const idDe = (ref: string | null): string | null => (ref === null ? null : (ids.get(ref) ?? null));
  const sansContour = zonesSansContour(plan);
  const parRef = new Map(plan.zones.map((z, i) => [z.ref, { z, i }]));

  // Bâtiments : posés, avec leur grille (comme T89), chacun abritant sa zone.
  const grilles: Record<string, GrilleCreee> = {};
  const batiments: Batiment[] = plan.batiments.map((b, i) => {
    const p = posee.batiments[i];
    const id = nouvelId();
    // L'allée au millimètre, comme la base l'exige (les mesures du bâtiment le sont aussi à l'écriture).
    const allee = b.grille?.largeur_allee_m;
    const grille: GrilleCreee = { nb_chapelles: b.grille?.nb_chapelles ?? null, nb_troncons: b.grille?.nb_troncons ?? null, largeur_allee_m: allee === undefined ? null : mm(allee) };
    grilles[id] = grille;
    return {
      id,
      nom: b.nom.trim(),
      type: b.type,
      centre: { x: mm(p?.centre.x ?? 0), y: mm(p?.centre.y ?? 0) },
      orientationDeg: cap(p?.orientationDeg ?? 0),
      longueurM: b.longueurM,
      largeurM: b.largeurM,
      hauteurM: b.hauteurM,
      zoneId: idDe(b.zone),
      couverture: b.couverture ?? null,
      nouveau: true,
      ligne: { ...grille },
    };
  });
  const abri = new Map(plan.batiments.flatMap((b, i) => (b.zone === null ? [] : [[b.zone, i] as const])));

  // Type d'abri : celui du fichier ; sinon celui de la serre qui abrite la zone, ou de la zone parente (comme T89).
  const types = new Map<string, string | null>();
  const ordre = zonesEnOrdre(plan);
  for (const z of ordre) {
    const b = abri.get(z.ref);
    const serre = b === undefined ? undefined : plan.batiments[b];
    const herite = serre !== undefined && estSerre(serre.type) ? (serre.type === 'serre_tunnel' ? 'tunnel' : 'serre') : z.parent === null ? null : (types.get(z.parent) ?? null);
    types.set(z.ref, z.typeAbri ?? herite);
  }

  const contours = new Map<string, readonly Point[]>();
  const zones: Zone[] = ordre.map((z) => {
    const id = idDe(z.ref) ?? '';
    // Le contour tel que l'éditeur l'écrira (au millimètre ; ignoré pour une zone abritée ou une case de serre).
    if (!sansContour.has(z.ref)) contours.set(id, (posee.zones[parRef.get(z.ref)?.i ?? -1]?.contour ?? []).map((p) => ({ x: mm(p.x), y: mm(p.y) })));
    const zone: Zone = { id, nom: z.nom.trim(), contour: null, parenteId: idDe(z.parent), typeAbri: types.get(z.ref) ?? null };
    // T112b : un plan qui déclare `chapelles` et `troncon` se pose directement en module (le cœur a vérifié la grille).
    const chapelles = z.chapelles ?? null;
    if (chapelles === null && z.troncon === undefined) return zone;
    return { ...zone, chapelleDebut: chapelles?.debut ?? null, chapelleFin: chapelles?.fin ?? null, troncon: z.troncon ?? null };
  });
  // Les cases (ou bandes) des serres, comme l'éditeur les dessinera (T86, T88).
  const bandes = decouperSerres(zones, batiments).bandes;

  // Pour chaque zone : le repère de ses planches (comme T89 et T91), sa forme sur le terrain (repère de la ferme) et sa surface.
  const reperes = new Map<string, RepereZone>();
  const formes = new Map<string, readonly Point[]>();
  const surfaces: Record<string, number> = {};
  for (const z of ordre) {
    const id = idDe(z.ref) ?? '';
    const b = abri.get(z.ref);
    const batiment = b === undefined ? undefined : batiments[b];
    const bande = bandes.get(id);
    const contour = contours.get(id);
    let s: number | null = null;
    if (batiment !== undefined) {
      const r = { centre: batiment.centre, orientationDeg: batiment.orientationDeg };
      reperes.set(z.ref, r);
      formes.set(z.ref, coinsDe(r, batiment.longueurM, batiment.largeurM));
      s = surface(batiment.longueurM * batiment.largeurM);
    } else if (bande !== undefined) {
      // Une case ou une bande : le repère de la serre, sa forme et son aire.
      reperes.set(z.ref, bande.repere);
      formes.set(z.ref, bande.contour);
      s = surface(bande.bande.largeurM * bande.bande.longueurM);
    } else if (contour !== undefined) {
      const ecrit = validerContour(contour);
      const r = ecrit.ok ? repereZone({ contour: ecrit.valeur }) : null;
      if (r !== null) reperes.set(z.ref, r);
      formes.set(z.ref, contour);
      s = surface(aire(contour));
    } else if (z.parent !== null && sansContour.has(z.ref)) {
      // Une sous-zone de serre sans case (plus de sous-zones que de cases) : le repère de la serre, aucune forme.
      const serre = batiments[abri.get(z.parent) ?? -1];
      if (serre !== undefined) reperes.set(z.ref, { centre: serre.centre, orientationDeg: serre.orientationDeg });
      formes.set(z.ref, []);
    }
    if (s !== null) surfaces[id] = s;
  }
  // T91 : une sous-zone sans repère à elle garde ses planches dans celui de sa zone racine.
  const racine = (ref: string): string => {
    let r = ref;
    for (let k = 0, p = parRef.get(r)?.z.parent ?? null; p !== null && k <= plan.zones.length; k++, p = parRef.get(r)?.z.parent ?? null) r = p;
    return r;
  };
  const repereDe = (ref: string): RepereZone | undefined => reperes.get(ref) ?? reperes.get(racine(ref));
  const formeDe = (ref: string): readonly Point[] | undefined => formes.get(ref) ?? formes.get(racine(ref));

  const creees: PlancheCreee[] = [];
  const planches: Planche[] = [];
  let hors = 0;
  plan.planches.forEach((p, i) => {
    const id = nouvelId();
    const zoneId = idDe(p.zone) ?? '';
    const code = p.code.trim();
    creees.push({ id, zoneId, code, longueurM: p.longueurM, largeurM: p.largeurM });
    const r = repereDe(p.zone);
    const place = posee.planches[i];
    // Sans repère (zone ni placée ni abritée), la planche est créée sans placement : on la place ensuite dans l'éditeur.
    if (r === undefined || place === undefined) return;
    const local = versRepereZone(r, place.centre);
    planches.push({ id, zoneId, code, longueurM: p.longueurM, largeurM: p.largeurM, placement: { x: mm(local.x), y: mm(local.y), orientation_deg: cap(place.orientationDeg - r.orientationDeg) } });
    const forme = formeDe(p.zone);
    if (forme !== undefined && !coinsDe(place, p.longueurM, p.largeurM).every((c) => dedans(c, forme))) hors++;
  });

  const auMm = (p: Point): Point => ({ x: mm(p.x), y: mm(p.y) });
  const decor: Decor[] = [
    ...(plan.arbres ?? []).flatMap((a, i): Decor[] => {
      const p = posee.arbres?.[i];
      return p === undefined ? [] : [{ id: nouvelId(), centre: auMm(p.centre), rayonM: a.rayonM, hauteurM: a.hauteurM, sorte: a.sorte, groupe: a.groupe?.trim() ?? null }];
    }),
    ...(plan.surfaces ?? []).flatMap((s, i): Decor[] => {
      const p = posee.surfaces?.[i];
      return p === undefined ? [] : [{ id: nouvelId(), genre: s.genre, nom: s.nom.trim(), contour: p.contour.map(auMm) }];
    }),
    ...(plan.chemins ?? []).flatMap((c, i): Decor[] => {
      const p = posee.chemins?.[i];
      return p === undefined ? [] : [{ id: nouvelId(), nom: c.nom?.trim() ?? null, nature: c.nature, largeurM: c.largeurM, points: p.points.map(auMm) }];
    }),
  ];

  return { decor, creation: { grilles, zones, surfaces, planches: creees, reprises: [] }, batiments, planches, contours, premier: batiments[0]?.id ?? null, hors };
}

// ── T96 : ce qui sera créé ───────────────────────────────────────────────────────────────────────

/** T111 : les arbres et les surfaces (T133 : les chemins) du plan qui ne seront pas créés (indices). */
type DecorExclu = ReturnType<typeof decorDejaPresent> & { readonly chemins?: readonly number[] };
const DECOR_GARDE: DecorExclu = { arbres: [], surfaces: [] };
/** Tout le décor du plan déjà dans la ferme, chemins compris. */
const decorExcluDe = (plan: PlanPrepare, pose: PlanPose, decor: readonly Decor[], echelle?: Parameters<typeof decorDejaPresent>[3]): DecorExclu => ({
  ...decorDejaPresent(plan, pose, decorDeLaFerme(decor), echelle),
  chemins: cheminsDejaPresents(plan, pose, decor.filter((d): d is Decor & CheminDeLaFerme => 'points' in d), echelle),
});

/**
 * Le plan et sa pose sans ce qui est déjà dans la ferme (`exclus` d'`elementsDejaPresents`) : le plan se pose en entier (le calage et le
 * centre de la vue en dépendent), puis on retire ce qui ne sera pas créé. Un bâtiment gardé dont la zone est écartée n'abrite plus rien.
 * T111 : `decor`, les arbres et les surfaces écartés (`decorDejaPresent`).
 */
export function ceQuiSeraCree(plan: PlanPrepare, pose: PlanPose, exclus: ElementsDejaPresents['exclus'], decor: DecorExclu = DECOR_GARDE): { readonly plan: PlanPrepare; readonly pose: PlanPose } {
  const [b, z, p] = [new Set(exclus.batiments), new Set(exclus.zones), new Set(exclus.planches)];
  const [a, s, c] = [new Set(decor.arbres), new Set(decor.surfaces), new Set(decor.chemins)];
  const zonesEcartees = new Set(plan.zones.filter((_x, i) => z.has(i)).map((x) => x.ref));
  const garde = <T,>(liste: readonly T[], ecartes: ReadonlySet<number>): T[] => liste.filter((_x, i) => !ecartes.has(i));
  return {
    plan: {
      nom: plan.nom,
      batiments: garde(plan.batiments, b).map((x) => (x.zone !== null && zonesEcartees.has(x.zone) ? { ...x, zone: null } : x)),
      zones: garde(plan.zones, z),
      planches: garde(plan.planches, p),
      ...(plan.arbres === undefined ? {} : { arbres: garde(plan.arbres, a) }),
      ...(plan.surfaces === undefined ? {} : { surfaces: garde(plan.surfaces, s) }),
      ...(plan.chemins === undefined ? {} : { chemins: garde(plan.chemins, c) }),
    },
    pose: {
      batiments: garde(pose.batiments, b),
      zones: garde(pose.zones, z),
      planches: garde(pose.planches, p),
      ...(pose.arbres === undefined ? {} : { arbres: garde(pose.arbres, a) }),
      ...(pose.surfaces === undefined ? {} : { surfaces: garde(pose.surfaces, s) }),
      ...(pose.chemins === undefined ? {} : { chemins: garde(pose.chemins, c) }),
    },
  };
}

// ── Le dessin de l'aperçu ────────────────────────────────────────────────────────────────────────

/** Les 4 coins d'un rectangle, repère du fichier (y vers le sud) : longueur au cap θ, largeur à sa droite. */
function coins(r: { readonly x: number; readonly y: number; readonly longueurM: number; readonly largeurM: number; readonly orientationDeg: number }): string {
  const t = (r.orientationDeg * Math.PI) / 180;
  const [ux, uy] = [Math.sin(t) * (r.longueurM / 2), -Math.cos(t) * (r.longueurM / 2)];
  const [vx, vy] = [Math.cos(t) * (r.largeurM / 2), Math.sin(t) * (r.largeurM / 2)];
  return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a = 0, b = 0]) => `${String(mm(r.x + a * ux + b * vx))},${String(mm(r.y + a * uy + b * vy))}`).join(' ');
}

const TRAIT = { vectorEffect: 'non-scaling-stroke', strokeWidth: 1 } as const;
const STYLE_ZONE = { fill: 'color-mix(in srgb, var(--couleur-pousse) 30%, transparent)', stroke: 'var(--couleur-sur-foret)' } as const;
const STYLE_BATIMENT = { fill: 'color-mix(in srgb, var(--couleur-surface) 60%, transparent)', stroke: 'var(--couleur-encre)' } as const;
const STYLE_ARBRE = { fill: 'color-mix(in srgb, var(--couleur-foret) 55%, transparent)', stroke: 'none' } as const;
const STYLE_SURFACE = { fill: 'color-mix(in srgb, var(--couleur-encre) 12%, transparent)', stroke: 'var(--couleur-encre)' } as const;
const STYLE_CHEMIN = { fill: 'none', stroke: 'var(--couleur-secondaire)', strokeLinejoin: 'round' } as const;
const STYLE_PLANCHE = { fill: 'var(--couleur-orange)', stroke: 'none' } as const;

/**
 * Un dessin simple du plan (le repère du fichier est celui du SVG : y vers le bas, le sud). Rectangle englobant par une boucle (jamais
 * un étalement de toute la liste dans Math.min, qui plante au-delà de ~100 000 points) ; appelé une fois par plan lu (la fiche le garde, `useMemo`).
 */
function Dessin({ plan, exclus, decor }: { readonly plan: PlanPrepare; readonly exclus: ElementsDejaPresents['exclus']; readonly decor: DecorExclu }): ReactElement {
  // T96 : ce qui est déjà dans la ferme se dessine estompé.
  const estompe = (liste: readonly number[], i: number): { readonly opacity?: number } => (liste.includes(i) ? { opacity: 0.3 } : {});
  const ecarte = (liste: readonly number[], i: number): 'true' | undefined => (liste.includes(i) ? 'true' : undefined);
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  const etendre = (x: number, y: number, d: number): void => {
    x0 = Math.min(x0, x - d);
    x1 = Math.max(x1, x + d);
    y0 = Math.min(y0, y - d);
    y1 = Math.max(y1, y + d);
  };
  for (const z of plan.zones) for (const [x, y] of z.contour) etendre(x, y, 0);
  for (const r of plan.batiments) etendre(r.x, r.y, Math.max(r.longueurM, r.largeurM) / 2);
  for (const r of plan.planches) etendre(r.x, r.y, Math.max(r.longueurM, r.largeurM) / 2);
  for (const s of plan.surfaces ?? []) for (const [x, y] of s.contour) etendre(x, y, 0);
  for (const a of plan.arbres ?? []) etendre(a.x, a.y, a.rayonM);
  for (const c of plan.chemins ?? []) for (const [x, y] of c.points) etendre(x, y, c.largeurM / 2);
  // Le centre du plan, marqué d'un point : c'est lui qui va au centre de la vue.
  const c = centreDuPlan(plan);
  if (x0 > x1) [x0, x1, y0, y1] = [c.x - 1, c.x + 1, c.y - 1, c.y + 1];
  const marge = Math.max(x1 - x0, y1 - y0, 1) * 0.04;
  const vue = [x0 - marge, y0 - marge, x1 - x0 + 2 * marge, y1 - y0 + 2 * marge].map((v) => String(mm(v))).join(' ');
  return (
    <svg data-testid="dessin-import-plan" viewBox={vue} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Dessin du plan, le nord en haut" style={{ width: '100%', maxHeight: '40vh', background: 'var(--couleur-fond)' }}>
      {plan.surfaces?.map((s, i) => (
        <polygon key={`s${String(i)}`} points={s.contour.map(([x, y]) => `${String(x)},${String(y)}`).join(' ')} {...TRAIT} data-ecarte={ecarte(decor.surfaces, i)} style={{ ...STYLE_SURFACE, ...estompe(decor.surfaces, i) }} />
      ))}
      {plan.chemins?.map((c, i) => (
        <polyline key={`c${String(i)}`} points={c.points.map(([x, y]) => `${String(x)},${String(y)}`).join(' ')} strokeWidth={c.nature === 'piste' ? 0.6 : c.largeurM} data-ecarte={ecarte(decor.chemins ?? [], i)} style={{ ...STYLE_CHEMIN, ...estompe(decor.chemins ?? [], i) }} />
      ))}
      {plan.zones.map((z, i) => (
        <polygon key={`z${z.ref}`} points={z.contour.map(([x, y]) => `${String(x)},${String(y)}`).join(' ')} {...TRAIT} data-ecarte={ecarte(exclus.zones, i)} style={{ ...STYLE_ZONE, ...estompe(exclus.zones, i) }} />
      ))}
      {plan.batiments.map((b, i) => (
        <polygon key={`b${b.ref}`} points={coins(b)} {...TRAIT} data-ecarte={ecarte(exclus.batiments, i)} style={{ ...STYLE_BATIMENT, ...estompe(exclus.batiments, i) }} />
      ))}
      {plan.planches.map((p, i) => (
        // Deux planches peuvent porter le même code dans deux zones : le rang les distingue.
        <polygon key={`p${String(i)}`} points={coins(p)} {...TRAIT} data-ecarte={ecarte(exclus.planches, i)} style={{ ...STYLE_PLANCHE, ...estompe(exclus.planches, i) }} />
      ))}
      {plan.arbres?.map((a, i) => (
        <circle key={`a${String(i)}`} cx={mm(a.x)} cy={mm(a.y)} r={a.rayonM} data-ecarte={ecarte(decor.arbres, i)} style={{ ...STYLE_ARBRE, ...estompe(decor.arbres, i) }} />
      ))}
      <circle cx={mm(c.x)} cy={mm(c.y)} r={mm(marge / 2)} style={{ fill: 'var(--couleur-encre)' }} />
    </svg>
  );
}

// ── T99 : le calage en deux taps sur la photo ────────────────────────────────────────────────────

/** T111 : ce que l'import sait du décor de la ferme (brouillon compris). */
const decorDeLaFerme = (decor: readonly Decor[]): DecorDeLaFerme => ({
  arbres: decor.flatMap((d) => (!estArbre(d) ? [] : [{ x: d.centre.x, y: d.centre.y, sorte: d.sorte }])),
  surfaces: decor.flatMap((d) => (estSurface(d) ? [{ genre: d.genre, nom: d.nom }] : [])),
});
/** Le nombre d'éléments à créer. */
const elements = (plan: PlanPrepare): number => plan.batiments.length + plan.zones.length + plan.planches.length + (plan.arbres?.length ?? 0) + (plan.surfaces?.length ?? 0) + (plan.chemins?.length ?? 0);
/** La ferme dépasserait-elle son nombre d'arbres au plus ? (La porte et le serveur le refuseraient.) */
const tropDArbres = (reste: PlanPrepare, decor: readonly Decor[]): boolean => (reste.arbres?.length ?? 0) > 0 && decor.filter(estArbre).length + (reste.arbres?.length ?? 0) > ARBRES_MAX_PAR_FERME;
const TROP_D_ARBRES = 'La ferme dépasserait 2\u00a0000 arbres, le maximum.';

/** La valeur de l'option « 2 points sur la photo » de « Caler sur ». */
const DEUX_POINTS = 'deux-points';

/**
 * Attend deux touchers sur la carte, sans rien poser ni choisir entre les deux, puis pose le plan par les deux repères (`poserPlanDeuxPoints`).
 * L'éditeur sait déjà router les touchers vers un module du tracé (celui des chemins, T61), afficher son panneau et bloquer « Enregistrer » pendant
 * le tracé : la fiche y installe un module du calage, de même forme, qui porte le bandeau. Ainsi l'éditeur n'a rien de plus à porter (plafond de T13r).
 * Le tracé garde les points touchés (`points`) et le dernier refus (`nom`) ; il se ferme au second toucher réussi ou sur « Abandonner ».
 */
function attendreDeuxPoints(
  plan: PlanPrepare,
  exclus: ElementsDejaPresents['exclus'],
  reperes: readonly [Repere, Repere],
  [installer, trace, , annoncer]: NonNullable<ProprietesFicheImport['calage']>,
  deja: number,
  decor: readonly Decor[],
  auBrouillon: (reste: PlanPrepare, pose: PlanPose) => void,
): void {
  /** Le plan posé par les deux touchers et mis au brouillon, ou pourquoi il ne l'est pas (rien n'est alors posé). */
  const poserPar = (touches: readonly [Point, Point]): string | null => {
    const r = poserPlanDeuxPoints(plan, touches, reperes);
    if (!r.ok) return r.erreur;
    // Tout le plan à l'échelle, puis les limites de T95 sur ce qui sera créé.
    const fois = <T extends { readonly longueurM: number; readonly largeurM: number }>(e: T, d: { readonly longueurM: number; readonly largeurM: number } | undefined): T => ({ ...e, longueurM: mm(d?.longueurM ?? e.longueurM), largeurM: mm(d?.largeurM ?? e.largeurM) });
    // La largeur d'allée de la grille suit l'échelle, comme la longueur et la largeur (relecture T99).
    const allee = (b: PlanBatiment, a: number | null | undefined): PlanBatiment => (b.grille === null || typeof a !== 'number' ? b : { ...b, grille: { ...b.grille, largeur_allee_m: mm(a) } });
    const aLEchelle: PlanPrepare = { ...plan, batiments: plan.batiments.map((b, i) => fois(allee(b, r.dimensions.allees[i]), r.dimensions.batiments[i])), planches: plan.planches.map((x, i) => fois(x, r.dimensions.planches[i])) };
    const { plan: reste, pose } = ceQuiSeraCree(aLEchelle, r.pose, exclus, decorExcluDe(aLEchelle, r.pose, decor));
    const refus = refusDeLAppli(reste);
    if (refus.length > 0) return `${refus.join(' ')} Recommencez.`;
    if (elementsTropLoin(pose, reste) > 0) return 'Le plan posé sortirait des 5\u00a0000 m autour de l’origine de la ferme : recommencez.';
    if (ecrituresDuPlan(reste) + deja > ECRITURES_MAX) {
      const suite = deja > 0 ? 'enregistrez d’abord, puis recommencez.' : 'coupez le fichier en deux, ou calez-le sur un bâtiment déjà dans la ferme.';
      return `Trop d’écritures pour un seul enregistrement (${String(ECRITURES_MAX)} au plus) : ${suite}`;
    }
    // T111 : tout peut être déjà là une fois l'échelle connue (les arbres se reconnaissent à leur place).
    if (elements(reste) === 0) return 'Tout ce plan est déjà dans la ferme : il n’y a rien à créer. Abandonnez.';
    if (tropDArbres(reste, decor)) return `${TROP_D_ARBRES} Abandonnez, puis retirez des arbres.`;
    auBrouillon(reste, pose);
    annoncer(r.avertissement);
    return null;
  };
  const module = {
    nouveau: (id: string): ModuleChemins.BrouillonChemin => ({ id, points: [], largeurM: 1, nom: '', termine: false }),
    // Premier toucher : gardé ; second : le plan se pose (le tracé se ferme) ou le refus est dit et l'on recommence au premier.
    poser: (b: ModuleChemins.BrouillonChemin, local: Point): ModuleChemins.BrouillonChemin | null => {
      const premier = b.points[0];
      if (premier === undefined) return { ...b, points: [local], nom: '' };
      const refus = poserPar([premier, local]);
      return refus === null ? null : { ...b, points: [], nom: refus };
    },
    terminer: (b: ModuleChemins.BrouillonChemin): ModuleChemins.BrouillonChemin => b,
    touche: (_b: ModuleChemins.BrouillonChemin, cle: string): ModuleChemins.BrouillonChemin | null | undefined => (cle === 'Escape' ? null : undefined),
    changements: (): ChangementPlacement[] => [],
    raison: (): string => 'Touchez d’abord les deux points du plan sur la photo, ou « Abandonner »',
    TraceSurPlan: ({ b, versEcran, taille }: { readonly b: ModuleChemins.BrouillonChemin; readonly versEcran: (p: Point) => Point; readonly taille: { readonly w: number; readonly h: number } }): ReactElement => (
      <svg className="pl-svg" width={taille.w} height={taille.h} aria-hidden="true">
        {b.points.map((pt, i) => {
          const e = versEcran(pt);
          // Le point déjà touché, au rang près.
          return <circle key={i} cx={e.x} cy={e.y} r={8} style={{ fill: 'var(--couleur-orange)', stroke: 'var(--couleur-surface)', strokeWidth: 2 }} />;
        })}
      </svg>
    ),
    PanneauChemin: ({ b, surChange }: ModuleChemins.ProprietesPanneauChemin): ReactElement => (
      <div role="status" data-testid="bandeau-calage-import" className="pl-panneau">
        <p className="pl-resume-serre">{b.points.length === 0 ? `Touchez sur la photo : ${reperes[0].nom}` : `Touchez : ${reperes[1].nom}`}</p>
        {b.nom !== '' && (
          <p role="alert" data-testid="refus-calage-import" className="pl-message pl-erreur">
            {b.nom}
          </p>
        )}
        <button
          type="button"
          className="pl-bouton"
          onClick={() => {
            surChange(null);
          }}
        >
          Abandonner
        </button>
      </div>
    ),
  };
  annoncer(null);
  // Le module du calage a la forme de celui des chemins ; seul `poser` peut fermer le tracé (null), ce que l'éditeur fait déjà pour Échap.
  installer(module as typeof ModuleChemins);
  trace(module.nouveau('calage-deux-points'));
}

// ── La fiche ─────────────────────────────────────────────────────────────────────────────────────

type Etat<T> = (maj: (avant: T) => T) => void;

/**
 * Ce que la fiche fait dans l'éditeur, dans cet ordre (le tableau de « Dupliquer », reçu du menu « Ajouter ») : se fermer ; à
 * « Poser », mettre au brouillon les bâtiments, les planches, la création ; choisir le premier bâtiment ; les changements déjà au
 * brouillon (comptés avec ceux du plan contre 500) ; les contours.
 */
export type EditeurDeLImport = readonly [
  fermer: () => void,
  batiments: Etat<ReadonlyMap<string, Batiment>>,
  planches: Etat<ReadonlyMap<string, Planche>>,
  creation: Etat<CreationSerre | null>,
  choisir: (id: string) => void,
  deja: number,
  contours: Etat<ReadonlyMap<string, readonly Point[]>>,
];

export interface ProprietesFicheImport {
  /** Les zones de la ferme (celles du brouillon comprises), nulles tant qu'elles ne sont pas lues : une zone du plan déjà là n'est pas recréée. */
  readonly zones: readonly Zone[] | null;
  /** T96 : les bâtiments de la ferme, placés (ceux du brouillon compris) : un bâtiment du plan déjà là n'est pas recréé, et sert de calage. */
  readonly batiments: readonly Batiment[] | null;
  /** Centre de la vue, repère de la ferme. */
  readonly centre: Point;
  readonly nouvelId: () => string;
  readonly editeur: EditeurDeLImport;
  /** T111 : le décor de la ferme (brouillon compris), et de quoi y ajouter celui du plan. */
  readonly decor?: OutilsDuDecor;
  /**
   * T99 : de quoi caler en deux taps sur la photo : installer le module du tracé de l'éditeur, ouvrir le tracé, et annoncer l'échelle une fois posé.
   * Absent : l'option « 2 points sur la photo » n'est pas proposée.
   */
  readonly calage?: readonly [...OutilsDuCalage, annoncer: (message: string | null) => void];
}

/** Ce que la fiche sait du fichier choisi. */
type Lu = { readonly etat: 'vide' } | { readonly etat: 'lecture' } | { readonly etat: 'refus'; readonly erreurs: readonly string[] } | { readonly etat: 'plan'; readonly plan: PlanPrepare };

/** En mètres, virgule décimale : « 28,8 ». */
const metres = (v: number): string => String(mm(v)).replace('.', ',');

/** Un nombre saisi (virgule ou point) ; vide ou illisible : NaN. */
const lu = (texte: string): number => (texte.trim() === '' ? Number.NaN : Number(texte.trim().replace(',', '.')));

const FOCALISABLES = 'button:not([disabled]), input:not([disabled]), select:not([disabled])';

const SANS_DECOR: OutilsDuDecor = [[], () => undefined];

/** La fiche « Importer un plan ». */
export function FicheImport(p: ProprietesFicheImport): ReactElement {
  const [fermer, batiments, planches, creation, choisir, deja, contours] = p.editeur;
  const [decor, majDecor] = p.decor ?? SANS_DECOR;
  const idTitre = useId();
  const idAide = useId();
  const ref = useRef<HTMLDivElement>(null);
  // Le dernier fichier choisi : une lecture plus ancienne qui finit après lui est ignorée.
  const tour = useRef(0);
  const [fichier, setFichier] = useState<Lu>({ etat: 'vide' });
  const [orientation, setOrientation] = useState('0');
  // T96 : le calage choisi (ref du bâtiment dans le plan, '' : centre de la vue ; null : le premier bâtiment commun), et le demi-tour.
  const [choixCalage, setChoixCalage] = useState<string | null>(null);
  const [retourne, setRetourne] = useState(false);
  // Relecture T99 : « Poser » en deux points touché pendant le tracé d'un chemin (lancé derrière la fiche) : rien ne démarre, la fiche dit pourquoi.
  const [cheminEnCours, setCheminEnCours] = useState(false);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('input')?.focus();
  }, []);

  function choisirFichier(f: File | undefined): void {
    const n = ++tour.current;
    setChoixCalage(null);
    setRetourne(false);
    if (f === undefined) {
      setFichier({ etat: 'vide' });
      return;
    }
    // Plus de 1 Mo : refusé avant toute lecture.
    if (f.size > TAILLE_MAX_PLAN_OCTETS) {
      setFichier({ etat: 'refus', erreurs: ['fichier : plus de 1 Mo, il n’est pas lu (coupez le plan en plusieurs fichiers)'] });
      return;
    }
    setFichier({ etat: 'lecture' });
    f.text().then(
      (texte) => {
        if (n !== tour.current) return;
        const r = lirePlanPrepare(texte);
        setFichier(r.ok ? { etat: 'plan', plan: r.plan } : { etat: 'refus', erreurs: r.erreurs });
      },
      () => {
        if (n === tour.current) setFichier({ etat: 'refus', erreurs: ['fichier : illisible sur cet appareil'] });
      },
    );
  }

  // Ce qui ne dépend que du plan lu et de la ferme se calcule une fois par fichier, jamais à chaque chiffre tapé dans l'orientation :
  // éléments déjà présents (T96), refus, écritures, planches hors de leur zone, dessin.
  const plan = fichier.etat === 'plan' ? fichier.plan : null;
  const ferme = useMemo((): FermeDeLImport | null => (p.zones === null || p.batiments === null ? null : { zones: p.zones, batiments: p.batiments.map((b) => ({ nom: b.nom, centre: b.centre, orientationDeg: b.orientationDeg, longueurM: b.longueurM, largeurM: b.largeurM })) }), [p.zones, p.batiments]);
  const presents = useMemo(() => (plan === null || ferme === null ? null : elementsDejaPresents(plan, ferme)), [plan, ferme]);
  const reste = useMemo(() => (plan === null || presents === null ? null : ceQuiSeraCree(plan, { batiments: [], zones: [], planches: [] }, presents.exclus).plan), [plan, presents]);
  // Sans les zones et les bâtiments de la ferme, on ne saurait pas ce qui y est déjà : rien n'est importé.
  const refus = useMemo(() => (plan === null ? [] : reste === null ? ['ferme : ses zones et ses bâtiments ne sont pas encore lus, réessayez dans un instant'] : refusDeLAppli(reste)), [plan, reste]);
  const erreurs = fichier.etat === 'refus' ? fichier.erreurs : refus;
  const accepte = useMemo(() => (plan !== null && presents !== null && reste !== null && refus.length === 0 ? { plan, presents, reste } : null), [plan, presents, reste, refus]);
  // Les planches hors de leur zone, une fois par fichier (la pose n'y change rien).
  const hors = useMemo(() => {
    if (accepte === null) return 0;
    let n = 0;
    // Les planches hors de leur zone ne dépendent pas de la pose (un déplacement et une rotation gardent les formes) : posé en 0.
    return preparerImport(accepte.reste, poserPlan(accepte.reste, { centre: { x: 0, y: 0 }, orientationDeg: 0 }), () => String(++n)).hors;
  }, [accepte]);

  // T96 : le calage. Par défaut le premier bâtiment du plan déjà dans la ferme ; « Centre de la vue » (''), le comportement de T95.
  const calages = accepte?.presents.calages ?? [];
  // T99 : « 2 points sur la photo », proposé en premier quand le plan a des repères (ceux du fichier ou ceux de son plus grand bâtiment), et
  // choisi par défaut quand le fichier a une clé `reperes` (décision du chef). Sans clé `reperes`, il n'est proposé que sans calage de T96.
  const reperes = useMemo(() => (accepte === null ? null : reperesDuPlan(accepte.plan)), [accepte]);
  const avecReperes = accepte?.plan.reperes !== undefined;
  const deuxPointsPropose = reperes !== null && p.calage !== undefined && (avecReperes || calages.length === 0);
  // T111 (décision du chef) : un arbre ne se reconnaît qu'à sa place. Si la ferme a déjà des arbres et qu'un bâtiment du plan y est, le calage
  // sur ce bâtiment passe devant les `reperes` : deux touchers à la main, même à 1 m près, doubleraient tous les arbres.
  const fermeAvecArbres = decor.some(estArbre);
  const refCalage = choixCalage ?? (deuxPointsPropose && avecReperes && !(fermeAvecArbres && calages.length > 0) ? DEUX_POINTS : calages[0] === undefined ? '' : (accepte?.plan.batiments[calages[0].batiment]?.ref ?? ''));
  const enDeuxPoints = deuxPointsPropose && refCalage === DEUX_POINTS;
  const calage = useMemo(() => {
    if (accepte === null || refCalage === '') return null;
    const i = accepte.plan.batiments.findIndex((b) => b.ref === refCalage);
    const duPlan = accepte.plan.batiments[i];
    const deLaFerme = duPlan === undefined ? undefined : ferme?.batiments.find((b) => nomDePlan(b.nom) === nomDePlan(duPlan.nom));
    return duPlan === undefined || deLaFerme === undefined ? null : { i, duPlan, deLaFerme, ecart: ecartDeTailleCalage(duPlan, deLaFerme), quartDeTour: quartDeTourCalage(duPlan, deLaFerme) };
  }, [accepte, refCalage, ferme]);
  const cap0 = lu(orientation);
  const orientationValide = calage !== null || enDeuxPoints || (cap0 >= 0 && cap0 <= ORIENTATION_MAX);
  // Ce qui dépend de la pose : le plan se pose en entier (calé ou au centre de la vue), puis on retire ce qui ne sera pas créé.
  const entiere = useMemo(() => {
    // En deux points, la pose attend les deux touchers : les limites sont vérifiées à ce moment-là.
    if (accepte === null || !orientationValide || enDeuxPoints) return null;
    return calage === null
      ? poserPlan(accepte.plan, { centre: p.centre, orientationDeg: cap0 })
      : poserPlanCale(accepte.plan, { batiment: calage.i, centre: calage.deLaFerme.centre, orientationDeg: calage.deLaFerme.orientationDeg, quartDeTour: calage.quartDeTour }, retourne);
  }, [accepte, orientationValide, enDeuxPoints, calage, cap0, retourne, p.centre]);
  // T111 : un arbre se reconnaît à la place où le plan le pose, une surface à son nom : ce qui sera créé dépend donc de la pose.
  // Calé, il se reconnaît aussi à l'échelle du bâtiment : le premier import a pu se faire en deux points. Ce qui est créé garde sa place (T96).
  const decorExclu = useMemo(() => {
    if (accepte === null) return DECOR_GARDE;
    const echelle = calage === null ? undefined : { centre: calage.deLaFerme.centre, k: echelleDuCalage(calage.duPlan, calage.deLaFerme) };
    return decorExcluDe(accepte.plan, entiere ?? { batiments: [], zones: [], planches: [] }, decor, echelle);
  }, [accepte, entiere, decor, calage]);
  const cree = useMemo(() => (accepte === null ? null : ceQuiSeraCree(accepte.plan, entiere ?? { batiments: [], zones: [], planches: [] }, accepte.presents.exclus, decorExclu)), [accepte, entiere, decorExclu]);
  const pose = entiere === null ? null : (cree?.pose ?? null);
  // Le dessin n'est refait que si ce qui est écarté change vraiment, pas à chaque chiffre de l'orientation.
  const cleDecor = JSON.stringify(decorExclu);
  const dessin = useMemo(() => (accepte === null ? null : <Dessin plan={accepte.plan} exclus={accepte.presents.exclus} decor={JSON.parse(cleDecor) as DecorExclu} />), [accepte, cleDecor]);
  const ecrituresDuReste = useMemo(() => (accepte === null ? 0 : ecrituresDuPlan({ ...accepte.reste, arbres: [], surfaces: [], chemins: [] })), [accepte]);
  // Les éléments créés qui sortiraient des 5 000 m autour de l'origine de la ferme, ou du centre de leur zone.
  const loin = useMemo(() => (cree === null || pose === null ? 0 : elementsTropLoin(pose, cree.plan)), [cree, pose]);
  const rien = cree !== null && elements(cree.plan) === 0;
  /** Des arbres dans le plan et dans la ferme, et une pose à la main : ils peuvent être créés en double. */
  const risqueDoublons = accepte !== null && fermeAvecArbres && (accepte.plan.arbres?.length ?? 0) > 0 && calage === null;
  // En deux points, on ne sait pas encore lesquels sont déjà là : les plafonds se jugent après les touchers (`attendreDeuxPoints`).
  const arbresInconnus = risqueDoublons && enDeuxPoints;
  const ecrituresSansArbres = ecrituresDuReste + (cree?.plan.surfaces?.length ?? 0) + (cree?.plan.chemins?.length ?? 0) + deja;
  const ecrituresAuPlus = ecrituresSansArbres + (cree?.plan.arbres?.length ?? 0);
  const ecritures = arbresInconnus ? ecrituresSansArbres : ecrituresAuPlus;
  const plafondIncertain = arbresInconnus && cree !== null && (ecrituresAuPlus > ECRITURES_MAX || tropDArbres(cree.plan, decor));
  const raison =
    accepte === null
      ? null
      : rien
        ? 'Tout ce plan est déjà dans la ferme : il n’y a rien à créer.'
        : !orientationValide
          ? `L’orientation va de 0 à ${String(ORIENTATION_MAX)}°.`
          : loin > 0
            ? `${pluriel(loin, 'élément')} serai${loin > 1 ? 'en' : ''}t à plus de 5\u00a0000 m de l’origine du plan de la ferme, ou du centre de sa zone pour une planche : ${calage === null ? 'déplacez la vue vers la ferme' : 'vérifiez le bâtiment de calage'}, ou les coordonnées du fichier.`
            : cree !== null && !arbresInconnus && tropDArbres(cree.plan, decor)
              ? `${TROP_D_ARBRES} Retirez-en avant d’importer ce plan.`
            : ecritures > ECRITURES_MAX
              ? deja > 0
                ? `Avec les changements déjà au brouillon, l’enregistrement demanderait ${String(ecritures)} écritures, ${String(ECRITURES_MAX)} au plus : enregistrez d’abord, puis importez ce plan.`
                : `Ce plan demande ${String(ecritures)} écritures en un seul enregistrement (contours compris), ${String(ECRITURES_MAX)} au plus : coupez le plan en deux fichiers.`
              : null;

  const [arbresCrees, surfacesCreees, cheminsCrees] = [cree?.plan.arbres?.length ?? 0, cree?.plan.surfaces?.length ?? 0, cree?.plan.chemins?.length ?? 0];
  const cheminsExclus = decorExclu.chemins?.length ?? 0;
  // Déjà dans la ferme : les bâtiments et les zones par leur nom, puis (T111) les surfaces, et les arbres d'une seule ligne.
  const dejaLa = [
    ...(accepte?.presents.presents ?? []),
    ...decorExclu.surfaces.map((i) => accepte?.plan.surfaces?.[i]?.nom ?? ''),
    ...(decorExclu.arbres.length > 0 ? [pluriel(decorExclu.arbres.length, 'arbre')] : []),
    ...(cheminsExclus > 0 ? [pluriel(cheminsExclus, 'chemin')] : []),
  ];
  const nbDejaLa = (accepte?.presents.presents.length ?? 0) + decorExclu.surfaces.length + decorExclu.arbres.length + cheminsExclus;

  /** Met au brouillon ce qui sera créé, posé (comme T89 et T90) ; choisit le premier bâtiment. */
  function auBrouillon(reste: PlanPrepare, posee: PlanPose): void {
    const r = preparerImport(reste, posee, p.nouvelId);
    batiments((avant) => new Map([...avant, ...r.batiments.map((b): [string, Batiment] => [b.id, b])]));
    planches((avant) => new Map([...avant, ...r.planches.map((x): [string, Planche] => [x.id, x])]));
    // T111 : un plan qui n'a que du décor ne crée ni serre ni parcelle.
    if (reste.batiments.length + reste.zones.length + reste.planches.length > 0) creation((avant) => ajouterCreation(avant, r.creation));
    if (r.decor.length > 0) majDecor((avant) => new Map([...avant, ...r.decor.map((d): [string, Decor] => [d.id, d])]));
    contours((avant) => new Map([...avant, ...r.contours]));
    if (r.premier !== null) choisir(r.premier);
  }

  function poser(): void {
    // Le bouton est désactivé dans ces cas ; la garde reste (réserve 1 : rien au brouillon au-delà de 500 écritures).
    if (accepte === null || raison !== null) return;
    if (enDeuxPoints) {
      // Les touchers iraient au chemin en cours, pas au calage : le chemin reste intact.
      if (p.calage[2] !== null) {
        setCheminEnCours(true);
        return;
      }
      fermer();
      attendreDeuxPoints(accepte.plan, accepte.presents.exclus, reperes, p.calage, deja, decor, auBrouillon);
      return;
    }
    if (pose === null || cree === null) return;
    fermer();
    auBrouillon(cree.plan, pose);
  }

  return (
    <div className="pl-voile-modale">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitre}
        data-testid="fiche-import-plan"
        className="pl-modale"
        onKeyDown={(e) => {
          if (e.key === 'Escape') fermer();
          if (e.key === 'Tab') {
            const tous = [...e.currentTarget.querySelectorAll<HTMLElement>(FOCALISABLES)];
            const bout = e.shiftKey ? tous[0] : tous.at(-1);
            if (bout !== undefined && document.activeElement === bout) {
              e.preventDefault();
              (e.shiftKey ? tous.at(-1) : tous[0])?.focus();
            }
          }
          // Rien de ce qui se tape dans la fiche n'atteint l'éditeur (Ctrl+Z, Entrée).
          e.stopPropagation();
        }}
      >
        <h3 id={idTitre}>Importer un plan</h3>
        <label className="pl-champ">
          <span>Fichier du plan (.json)</span>
          <input
            type="file"
            accept=".json,application/json"
            data-testid="fichier-plan"
            onChange={(e) => {
              choisirFichier(e.currentTarget.files?.[0]);
            }}
          />
        </label>
        {fichier.etat === 'lecture' && <p role="status">Lecture du fichier…</p>}
        {erreurs.length > 0 && (
          <div role="alert" data-testid="erreurs-import-plan" className="pl-message pl-erreur">
            <p>Ce plan n’est pas importé, rien n’est changé :</p>
            <ul className="pl-import-erreurs">
              {erreurs.map((m, i) => (
                // Deux erreurs peuvent avoir le même texte : le rang les distingue.
                <li key={i} data-testid="erreur-import-plan">
                  {m}
                </li>
              ))}
            </ul>
          </div>
        )}
        {accepte !== null && (
          <>
            <p data-testid="nom-import-plan" className="pl-resume-serre">
              {accepte.plan.nom}
            </p>
            {/* Ce qui sera créé : sans ce qui est déjà dans la ferme (T96). */}
            <p data-testid="compte-import-plan" data-batiments={accepte.reste.batiments.length} data-zones={accepte.reste.zones.length} data-planches={accepte.reste.planches.length} data-arbres={arbresCrees} data-surfaces={surfacesCreees}>
              {`${pluriel(accepte.reste.batiments.length, 'bâtiment')}, ${pluriel(accepte.reste.zones.length, 'zone')}, ${pluriel(accepte.reste.planches.length, 'planche')}${arbresCrees > 0 ? `, ${pluriel(arbresCrees, 'arbre')}` : ''}${surfacesCreees > 0 ? `, ${bassinsEtCours(surfacesCreees)}` : ''}${cheminsCrees > 0 ? `, ${pluriel(cheminsCrees, 'chemin')}` : ''}`}
            </p>
            {nbDejaLa > 0 && (
              <div role="status" data-testid="deja-presents-import-plan" className="pl-message pl-message-info">
                <p>
                  {nbDejaLa > 1
                    ? `${String(nbDejaLa)} éléments déjà dans la ferme : ils ne seront pas recréés, ni modifiés, ni déplacés, avec leur contenu.`
                    : '1 élément déjà dans la ferme : il ne sera pas recréé, ni modifié, ni déplacé, avec son contenu.'}
                </p>
                <ul className="pl-import-erreurs">
                  {dejaLa.map((nom, i) => (
                    // Un bâtiment et une zone peuvent porter le même nom : le rang les distingue.
                    <li key={i}>{nom}</li>
                  ))}
                </ul>
              </div>
            )}
            {dessin}
            {hors > 0 && (
              <p role="status" data-testid="avertissement-import-plan" data-planches={hors} className="pl-aide">
                {hors > 1
                  ? `${String(hors)} planches sont hors de la case ou du contour de leur zone : vérifiez-les après la pose.`
                  : '1 planche est hors de la case ou du contour de sa zone : vérifiez-la après la pose.'}
              </p>
            )}
            {accepte.presents.calagesAmbigus.map((a) => (
              <p key={a.nom} role="status" data-testid="calage-ambigu-import-plan" className="pl-aide">
                {`${String(a.nombre)} bâtiments s’appellent ${a.nom} dans la ferme : renommez-en un pour caler dessus.`}
              </p>
            ))}
            {(calages.length > 0 || deuxPointsPropose) && (
              <label className="pl-champ">
                <span>Caler sur</span>
                <select
                  aria-label="Caler sur"
                  data-testid="calage-import-plan"
                  value={refCalage}
                  onChange={(e) => {
                    setChoixCalage(e.target.value);
                    setRetourne(false);
                  }}
                >
                  {deuxPointsPropose && <option value={DEUX_POINTS}>2 points sur la photo</option>}
                  {calages.map((c) => {
                    const r = accepte.plan.batiments[c.batiment]?.ref ?? '';
                    return (
                      <option key={r} value={r}>
                        {c.nom}
                      </option>
                    );
                  })}
                  <option value="">Centre de la vue</option>
                </select>
              </label>
            )}
            {enDeuxPoints ? (
              <p className="pl-aide">{`Après « Poser », touchez sur la photo « ${reperes[0].nom} », puis « ${reperes[1].nom} » : le plan se pose et se met à l’échelle de lui-même.`}</p>
            ) : calage === null ? (
              <label className="pl-champ">
                <span>Orientation du plan (°)</span>
                <input
                  aria-label="Orientation du plan (°)"
                  type="number"
                  min={0}
                  max={ORIENTATION_MAX}
                  step="any"
                  inputMode="decimal"
                  autoComplete="off"
                  value={orientation}
                  onChange={(e) => {
                    setOrientation(e.target.value);
                  }}
                />
              </label>
            ) : (
              <>
                <button
                  type="button"
                  className="pl-bouton"
                  data-testid="retourner-import-plan"
                  aria-pressed={retourne}
                  onClick={() => {
                    setRetourne(!retourne);
                  }}
                >
                  Retourner de 180°
                </button>
                {calage.quartDeTour && (
                  <p role="status" data-testid="calage-quart-de-tour-import-plan" className="pl-aide">
                    {`« ${calage.duPlan.nom} » a sa longueur et sa largeur inversées entre le plan et la ferme : le calage le tourne de 90° de plus.`}
                  </p>
                )}
                {calage.ecart !== null && (
                  <p role="status" data-testid="ecart-taille-import-plan" className="pl-aide">
                    {`« ${calage.duPlan.nom} » mesure ${metres(calage.ecart.plan.longueurM)} × ${metres(calage.ecart.plan.largeurM)} m dans le plan, et ${metres(calage.ecart.ferme.longueurM)} × ${metres(calage.ecart.ferme.largeurM)} m dans la ferme : vérifiez qu’il s’agit bien du même bâtiment.`}
                  </p>
                )}
              </>
            )}
            {risqueDoublons && (
              <p role="status" data-testid="avertissement-arbres-import-plan" className="pl-message pl-message-info">
                {`La ferme a déjà des arbres : posé à la main, le plan ne les reconnaît qu’à moins de 50 cm de leur place. Les arbres déjà là peuvent être créés en double.${calages.length > 0 ? ' Pour l’éviter, calez le plan sur un bâtiment.' : ''}`}
              </p>
            )}
            {calage !== null && fermeAvecArbres && arbresCrees > 0 && (
              <p role="status" data-testid="avertissement-arbres-import-plan" className="pl-message pl-message-info">
                {`La ferme a déjà des arbres, et ${arbresCrees > 1 ? `${pluriel(arbresCrees, 'arbre')} du plan n’y ont pas été reconnus. S’ils sont nouveaux, posez le plan. Sinon, ils seraient créés en double` : '1 arbre du plan n’y a pas été reconnu. S’il est nouveau, posez le plan. Sinon, il serait créé en double'} : vérifiez le bâtiment de calage et son sens.`}
              </p>
            )}
            {plafondIncertain && raison === null && (
              <p role="status" data-testid="avertissement-plafond-import-plan" className="pl-aide">
                {`Ce plan peut dépasser les limites (${String(ECRITURES_MAX)} écritures par enregistrement, 2\u00a0000 arbres dans la ferme), selon les arbres déjà là : ce sera vérifié après les deux touchers.`}
              </p>
            )}
            {raison !== null && (
              <p id={idAide} data-testid="aide-import-plan" className="pl-aide">
                {raison}
              </p>
            )}
            <p className="pl-aide">
              {enDeuxPoints
                ? 'Rien n’est écrit avant « Enregistrer ».'
                : calage === null
                ? 'Le plan se pose au centre de la vue, tourné de l’orientation choisie. Rien n’est écrit avant « Enregistrer ».'
                : `Le plan se pose sur « ${calage.duPlan.nom} » de la ferme, à sa place et dans son sens. Rien n’est écrit avant « Enregistrer ».`}
            </p>
          </>
        )}
        {cheminEnCours && enDeuxPoints && (
          <p role="alert" className="pl-message pl-erreur">
            Terminez ou abandonnez d’abord le chemin en cours, puis posez le plan.
          </p>
        )}
        <div className="pl-modale-actions">
          {accepte !== null && (
            <button type="button" className="pl-bouton pl-principal" disabled={raison !== null} aria-describedby={raison === null ? undefined : idAide} onClick={poser}>
              {enDeuxPoints ? 'Poser en deux points sur la photo' : calage === null ? 'Poser au centre de la vue' : `Poser calé sur « ${calage.duPlan.nom} »`}
            </button>
          )}
          <button
            type="button"
            className="pl-bouton"
            onClick={() => {
              fermer();
            }}
          >
            Annuler
          </button>
        </div>
      </div>
    </div>
  );
}
