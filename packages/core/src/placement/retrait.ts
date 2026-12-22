/**
 * T97 : « Retirer ce bâtiment » et « Vider le plan » (docs/backlog/T97-retirer-plan.md) : ce qui sera retiré, ce qui est gardé et pourquoi, dans
 * l'ordre d'écriture que la porte et le serveur acceptent. Pur : des lignes de la ferme ouverte et un jour, ni base, ni réseau, ni horloge.
 *
 * Ce qui retient (décisions du chef, relecture critique) :
 * - l'historique de culture, quelle que soit sa date (mémoire de rotation) : une planche qui a une occupation dont la série ou la plantation existe
 *   encore (même terminée, annulée, arrachée), un assolement (même d'une saison finie) ou une récolte ; une zone qui a un assolement ou une telle
 *   planche. Une occupation dont la série et la plantation sont supprimées ne retient rien. « Actif » (série prévue ou en cours, plantation en place,
 *   assolement d'une saison pas finie au jour donné) ou non, seule la raison change (« historique : 4 séries ») ;
 * - une sous-zone gardée garde ses ancêtres (« contient … ») ;
 * - une zone n'est jamais laissée sans forme : un bâtiment dont la zone abritée est gardée est gardé, avec ses lieux de rangement ; la zone
 *   d'un bâtiment gardé est gardée (« abritée par … ») ; retirer un bâtiment ne vise jamais une zone abritée par un autre bâtiment ;
 * - un lieu de rangement qui range encore des outils ou des places est gardé, avec son bâtiment ou son point du plan.
 * - rien ne retient un arbre, un bassin ou une cour (T111) : « Vider le plan » les retire tous ; retirer un bâtiment n'y touche pas.
 * Une zone gardée n'emporte pas ses planches libres : elles sont retirées. Rien n'est jamais effacé : le retrait est une suppression douce, et
 * l'historique de culture ne bouge pas.
 */

/** Écritures au plus par lot : ECRITURES_MAX_PAR_LOT du cœur (le test le vérifie), sans charger le module des saisies dans ce morceau. */
const ECRITURES_MAX_PAR_LOT = 500;

/** Lignes NON supprimées de la ferme ouverte, colonnes de la base en camelCase. */
export interface FermePourRetrait {
  readonly batiments: readonly { readonly id: string; readonly nom: string; readonly zoneId: string | null }[];
  readonly zones: readonly { readonly id: string; readonly nom: string; readonly parentId: string | null }[];
  /** Tous les emplacements : planches, rangs et gouttières (même règles de rétention ; la sorte n'entre pas dans le calcul). */
  readonly planches: readonly { readonly id: string; readonly code: string; readonly zoneId: string; readonly sorte?: string }[];
  readonly chemins: readonly { readonly id: string }[];
  /** T111 : le décor du plan ; absents : aucun. */
  readonly arbres?: readonly { readonly id: string }[];
  readonly surfaces?: readonly { readonly id: string }[];
  /** Les points du plan. */
  readonly points: readonly { readonly id: string; readonly nom?: string }[];
  /** Les lieux de rangement, posés sur un bâtiment ou sur un point du plan. */
  readonly lieux: readonly { readonly id: string; readonly batimentId: string | null; readonly pointId: string | null }[];
  readonly places: readonly { readonly id: string; readonly lieuId: string; readonly nom: string }[];
  readonly outils: readonly { readonly id: string; readonly lieuId: string }[];
  /** Série ou plantation supprimée : null. */
  readonly occupations: readonly {
    readonly emplacementId: string;
    readonly serie: { readonly id: string; readonly statut: string } | null;
    readonly plantation: { readonly id: string; readonly dateArrachage: string | null } | null;
  }[];
  readonly assolements: readonly { readonly id: string; readonly zoneId: string | null; readonly emplacementId: string | null; readonly saisonFin: string }[];
  /** Les récoltes (évènements) et les emplacements qu'elles touchent. */
  readonly recoltes: readonly { readonly emplacementIds: readonly string[] }[];
}

export type PorteeRetrait = { readonly sorte: 'batiment'; readonly batimentId: string } | { readonly sorte: 'plan' };

export type TableRetrait = 'lieu_rangement' | 'emplacement' | 'batiment' | 'zone' | 'chemin' | 'point_plan' | 'arbre' | 'surface_plan';

export interface ComptesRetrait {
  readonly batiments: number;
  readonly zones: number;
  readonly planches: number;
  readonly chemins: number;
  readonly points: number;
  readonly lieux: number;
  /** T111 : absents quand il n'y en a pas. */
  readonly arbres?: number;
  readonly surfaces?: number;
}

export interface Retrait {
  /** L'ordre d'écriture : lieux, planches, bâtiments, zones (sous-zones avant leur parente), chemins, points du plan, arbres, surfaces. Vide si refusé. */
  readonly ordre: readonly { readonly table: TableRetrait; readonly id: string }[];
  readonly comptes: ComptesRetrait;
  /** Ce qui est gardé et pourquoi : les zones (ordre de la ferme), puis les lieux, bâtiments et points retenus par un rangement. */
  readonly gardes: readonly { readonly id: string; readonly nom: string; readonly raison: string }[];
  /** « 1 bâtiment, 1 zone, 2 planches seront retirés », ou « Rien à retirer ». */
  readonly resume: string;
  /** Au-delà de ECRITURES_MAX_PAR_LOT écritures : pourquoi rien ne sera écrit. */
  readonly refus: string | null;
}

const SERIES_ACTIVES: readonly string[] = ['prevue', 'en_cours'];

/** « 1 série », « 2 séries » ; `plusieurs` pour les pluriels irréguliers. */
const compte = (n: number, un: string, plusieurs = `${un}s`): string => `${String(n)} ${n > 1 ? plusieurs : un}`;

/** Ce qui sera retiré et ce qui sera gardé, pour un bâtiment ou pour tout le plan. Sans mutation, jamais d'exception sur une ferme bien formée. */
export function calculerRetrait(ferme: FermePourRetrait, portee: PorteeRetrait, aujourdhui: string): Retrait {
  // ── L'historique de culture de chaque planche : séries, plantations, assolements, récoltes ; et ce qui en est actif ──
  const ajouter = (m: Map<string, Set<string>>, cle: string, v: string): void => {
    m.set(cle, (m.get(cle) ?? new Set()).add(v));
  };
  const series = new Map<string, Set<string>>();
  const plantations = new Map<string, Set<string>>();
  const assolements = new Map<string, Set<string>>();
  const recoltes = new Map<string, Set<string>>();
  const actives = new Set<string>();
  for (const o of ferme.occupations) {
    if (o.serie !== null) {
      ajouter(series, o.emplacementId, o.serie.id);
      if (SERIES_ACTIVES.includes(o.serie.statut)) actives.add(o.emplacementId);
    }
    if (o.plantation !== null) {
      ajouter(plantations, o.emplacementId, o.plantation.id);
      if (o.plantation.dateArrachage === null || o.plantation.dateArrachage > aujourdhui) actives.add(o.emplacementId);
    }
  }
  const assolementsDeZone = new Map<string, Set<string>>();
  const zonesActives = new Set<string>();
  for (const a of ferme.assolements) {
    const cle = a.emplacementId ?? a.zoneId;
    if (cle === null) continue;
    if (a.emplacementId !== null) ajouter(assolements, a.emplacementId, a.id);
    else ajouter(assolementsDeZone, cle, a.id);
    if (a.saisonFin >= aujourdhui) {
      if (a.emplacementId !== null) actives.add(a.emplacementId);
      else zonesActives.add(cle);
    }
  }
  ferme.recoltes.forEach((r, i) => {
    for (const e of r.emplacementIds) ajouter(recoltes, e, String(i));
  });
  const historique = (p: string): boolean => series.has(p) || plantations.has(p) || assolements.has(p) || recoltes.has(p);
  const planchesRetenues = new Set(ferme.planches.filter((p) => historique(p.id)).map((p) => p.id));
  const planchesParZone = new Map<string, string[]>();
  for (const p of ferme.planches) planchesParZone.set(p.zoneId, [...(planchesParZone.get(p.zoneId) ?? []), p.id]);

  // ── Les lieux de rangement retenus (outils ou places) : ils retiennent leur bâtiment ou leur point ──
  const outilsParLieu = new Map<string, number>();
  for (const o of ferme.outils) outilsParLieu.set(o.lieuId, (outilsParLieu.get(o.lieuId) ?? 0) + 1);
  const placesParLieu = new Map<string, string[]>();
  for (const p of ferme.places) placesParLieu.set(p.lieuId, [...(placesParLieu.get(p.lieuId) ?? []), p.nom]);
  const rangement = (l: { readonly id: string }): { readonly outils: number; readonly places: number } => ({ outils: outilsParLieu.get(l.id) ?? 0, places: placesParLieu.get(l.id)?.length ?? 0 });
  const lieuxRetenus = new Set(ferme.lieux.filter((l) => rangement(l).outils + rangement(l).places > 0).map((l) => l.id));
  const rangeDans = new Map<string, { outils: number; places: number }>();
  for (const l of ferme.lieux) {
    const cible = l.batimentId ?? l.pointId;
    if (!lieuxRetenus.has(l.id) || cible === null) continue;
    const avant = rangeDans.get(cible) ?? { outils: 0, places: 0 };
    rangeDans.set(cible, { outils: avant.outils + rangement(l).outils, places: avant.places + rangement(l).places });
  }

  // ── La portée : les bâtiments et les zones que le geste vise ──
  const batimentVise = portee.sorte === 'batiment' ? ferme.batiments.find((b) => b.id === portee.batimentId) : undefined;
  const batimentsVises = portee.sorte === 'plan' ? ferme.batiments : batimentVise === undefined ? [] : [batimentVise];
  const vise = new Set(batimentsVises.map((b) => b.id));
  const filles = new Map<string, string[]>();
  for (const z of ferme.zones) if (z.parentId !== null) filles.set(z.parentId, [...(filles.get(z.parentId) ?? []), z.id]);
  const parent = new Map(ferme.zones.map((z) => [z.id, z.parentId]));
  const abritePar = new Map(ferme.batiments.flatMap((b) => (b.zoneId === null ? [] : [[b.zoneId, b] as const])));
  // Une zone abritée par un bâtiment que le geste ne vise pas reste hors de portée, avec tout son contenu : elle est seulement dite gardée.
  const horsPortee = new Map<string, string>();
  let zonesVisees: Set<string>;
  if (portee.sorte === 'plan') {
    zonesVisees = new Set(ferme.zones.map((z) => z.id));
  } else {
    zonesVisees = new Set();
    const depart = batimentVise?.zoneId;
    for (const pile = depart != null && parent.has(depart) ? [depart] : []; pile.length > 0; ) {
      const z = pile.pop() ?? '';
      const autre = abritePar.get(z);
      if (autre !== undefined && !vise.has(autre.id)) {
        horsPortee.set(z, autre.nom);
        continue;
      }
      zonesVisees.add(z);
      pile.push(...(filles.get(z) ?? []));
    }
  }

  // ── Ce qui est gardé : jusqu'à ce que rien ne change (zones et bâtiments se retiennent l'un l'autre) ──
  type Raison = { readonly sorte: 'propre' } | { readonly sorte: 'contient' } | { readonly sorte: 'abritee'; readonly par: string };
  const gardees = new Map<string, Raison>();
  const garder = (z: string, r: Raison): boolean => {
    if (gardees.has(z) || !(zonesVisees.has(z) || horsPortee.has(z))) return false;
    gardees.set(z, r);
    return true;
  };
  for (const [z, par] of horsPortee) garder(z, { sorte: 'abritee', par });
  for (const z of zonesVisees) if (assolementsDeZone.has(z) || (planchesParZone.get(z) ?? []).some((p) => planchesRetenues.has(p))) garder(z, { sorte: 'propre' });
  const batimentsGardes = new Set(batimentsVises.filter((b) => rangeDans.has(b.id)).map((b) => b.id));
  for (let change = true; change; ) {
    change = false;
    for (const z of [...gardees.keys()]) {
      for (let c = parent.get(z) ?? null, k = 0; c !== null && k <= ferme.zones.length; c = parent.get(c) ?? null, k++) change = garder(c, { sorte: 'contient' }) || change;
    }
    for (const b of batimentsVises) {
      if (b.zoneId !== null && gardees.has(b.zoneId) && !batimentsGardes.has(b.id)) {
        batimentsGardes.add(b.id);
        change = true;
      }
      if (b.zoneId !== null && batimentsGardes.has(b.id)) change = garder(b.zoneId, { sorte: 'abritee', par: b.nom }) || change;
    }
  }

  // ── Les raisons ──
  const raisonDeZone = (id: string): string => {
    const r = gardees.get(id);
    if (r?.sorte === 'abritee') return `abritée par ${r.par}`;
    if (r?.sorte === 'contient') return `contient ${ferme.zones.filter((z) => z.parentId === id && gardees.has(z.id)).map((z) => z.nom).join(', ')}`;
    const compter = (m: Map<string, Set<string>>, propres?: Set<string>): number => {
      const tous = new Set(propres ?? []);
      for (const p of planchesParZone.get(id) ?? []) for (const v of m.get(p) ?? []) tous.add(v);
      return tous.size;
    };
    const n = [compter(series), compter(plantations), compter(assolements, assolementsDeZone.get(id)), compter(recoltes)];
    const parties = [
      n[0] ? compte(n[0], 'série') : '',
      n[1] ? compte(n[1], 'plantation') : '',
      n[2] ? compte(n[2], 'assolement') : '',
      n[3] ? compte(n[3], 'récolte') : '',
    ].filter((x) => x !== '');
    const actif = zonesActives.has(id) || (planchesParZone.get(id) ?? []).some((p) => actives.has(p));
    return `${actif ? '' : 'historique : '}${parties.join(', ')}`;
  };
  const deRangement = (r: { readonly outils: number; readonly places: number }): string => (r.outils > 0 ? compte(r.outils, 'outil') : compte(r.places, 'place'));
  const nomDuLieu = (l: FermePourRetrait['lieux'][number]): string => {
    const nom = l.batimentId !== null ? ferme.batiments.find((b) => b.id === l.batimentId)?.nom : ferme.points.find((p) => p.id === l.pointId)?.nom;
    return [nom ?? '', ...(placesParLieu.get(l.id) ?? [])].filter((x) => x !== '').join(', ');
  };
  // Les lieux visés : ceux des bâtiments visés (tous, pour vider le plan, avec ceux des points).
  const lieuxVises = ferme.lieux.filter((l) => (l.batimentId !== null ? vise.has(l.batimentId) : portee.sorte === 'plan'));
  const raisons = new Map([...gardees.keys()].map((z) => [z, raisonDeZone(z)]));
  const gardes = [
    ...ferme.zones.filter((z) => gardees.has(z.id)).map((z) => ({ id: z.id, nom: z.nom, raison: raisons.get(z.id) ?? '' })),
    ...lieuxVises.filter((l) => lieuxRetenus.has(l.id)).map((l) => {
      const r = rangement(l);
      return { id: l.id, nom: nomDuLieu(l), raison: r.outils > 0 ? compte(r.outils, 'outil rangé', 'outils rangés') : compte(r.places, 'place') };
    }),
    ...batimentsVises.flatMap((b) => {
      if (!batimentsGardes.has(b.id)) return [];
      const r = rangeDans.get(b.id);
      if (r !== undefined) return [{ id: b.id, nom: b.nom, raison: `rangement de ${deRangement(r)}` }];
      const zone = ferme.zones.find((z) => z.id === b.zoneId);
      return [{ id: b.id, nom: b.nom, raison: `abrite ${zone?.nom ?? ''}${(raisons.get(zone?.id ?? '') ?? '').startsWith('historique') ? ' (historique)' : ''}` }];
    }),
    ...(portee.sorte === 'plan'
      ? ferme.points.flatMap((p) => {
          const r = rangeDans.get(p.id);
          return r === undefined ? [] : [{ id: p.id, nom: p.nom ?? '', raison: `rangement de ${deRangement(r)}` }];
        })
      : []),
  ];

  // ── L'ordre d'écriture : lieux, planches, bâtiments, zones (les plus profondes d'abord), chemins, points ──
  const profondeur = (id: string): number => {
    let n = 0;
    for (let c = parent.get(id) ?? null; c !== null && n <= ferme.zones.length; c = parent.get(c) ?? null) n++;
    return n;
  };
  // Un bâtiment gardé garde ses lieux ; un point qui range encore garde le sien.
  const lieux = lieuxVises.filter((l) => !lieuxRetenus.has(l.id) && !(l.batimentId !== null && batimentsGardes.has(l.batimentId))).map((l) => l.id);
  const planches = ferme.planches.filter((p) => zonesVisees.has(p.zoneId) && !planchesRetenues.has(p.id)).map((p) => p.id);
  const batiments = batimentsVises.filter((b) => !batimentsGardes.has(b.id)).map((b) => b.id);
  const zones = ferme.zones
    .filter((z) => zonesVisees.has(z.id) && !gardees.has(z.id))
    .map((z, rang) => ({ id: z.id, rang, p: profondeur(z.id) }))
    .sort((a, b) => b.p - a.p || a.rang - b.rang)
    .map((z) => z.id);
  const chemins = portee.sorte === 'plan' ? ferme.chemins.map((c) => c.id) : [];
  const points = portee.sorte === 'plan' ? ferme.points.filter((p) => !rangeDans.has(p.id)).map((p) => p.id) : [];
  const arbres = portee.sorte === 'plan' ? (ferme.arbres ?? []) : [];
  const surfaces = portee.sorte === 'plan' ? (ferme.surfaces ?? []) : [];
  const ordre = [
    ...lieux.map((id) => ({ table: 'lieu_rangement' as const, id })),
    ...planches.map((id) => ({ table: 'emplacement' as const, id })),
    ...batiments.map((id) => ({ table: 'batiment' as const, id })),
    ...zones.map((id) => ({ table: 'zone' as const, id })),
    ...chemins.map((id) => ({ table: 'chemin' as const, id })),
    ...points.map((id) => ({ table: 'point_plan' as const, id })),
    ...arbres.map(({ id }) => ({ table: 'arbre' as const, id })),
    ...surfaces.map(({ id }) => ({ table: 'surface_plan' as const, id })),
  ];
  const comptes: ComptesRetrait = {
    batiments: batiments.length,
    zones: zones.length,
    planches: planches.length,
    chemins: chemins.length,
    points: points.length,
    lieux: lieux.length,
    ...(arbres.length === 0 ? {} : { arbres: arbres.length }),
    ...(surfaces.length === 0 ? {} : { surfaces: surfaces.length }),
  };
  const refus =
    ordre.length > ECRITURES_MAX_PAR_LOT
      ? `Trop d’éléments pour un seul retrait : retirez d’abord quelques serres${arbres.length > 0 ? ' ou des arbres, un par un' : ' une par une'} (${String(ordre.length)} éléments, ${String(ECRITURES_MAX_PAR_LOT)} au plus).`
      : null;
  return { ordre: refus === null ? ordre : [], comptes, gardes, resume: resumer(comptes), refus };
}

/** « 2 bâtiments, 1 zone seront retirés », « 1 planche sera retirée », « Rien à retirer ». */
function resumer(c: ComptesRetrait): string {
  const parties = [
    c.batiments > 0 ? compte(c.batiments, 'bâtiment') : '',
    c.zones > 0 ? compte(c.zones, 'zone') : '',
    c.planches > 0 ? compte(c.planches, 'planche') : '',
    c.chemins > 0 ? compte(c.chemins, 'chemin') : '',
    c.points > 0 ? compte(c.points, 'point du plan', 'points du plan') : '',
    c.lieux > 0 ? compte(c.lieux, 'lieu de rangement', 'lieux de rangement') : '',
    (c.arbres ?? 0) > 0 ? compte(c.arbres ?? 0, 'arbre') : '',
    (c.surfaces ?? 0) > 0 ? compte(c.surfaces ?? 0, 'bassin ou cour', 'bassins et cours') : '',
  ].filter((x) => x !== '');
  const total = c.batiments + c.zones + c.planches + c.chemins + c.points + c.lieux + (c.arbres ?? 0) + (c.surfaces ?? 0);
  if (total === 0) return 'Rien à retirer';
  if (total > 1) return `${parties.join(', ')} seront retirés`;
  return `${parties.join('')} ${c.zones + c.planches === 1 ? 'sera retirée' : 'sera retiré'}`;
}
