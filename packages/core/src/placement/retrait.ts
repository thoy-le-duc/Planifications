/**
 * T97 : « Retirer ce bâtiment » et « Vider le plan » (docs/backlog/T97-retirer-plan.md) : ce qui sera retiré, ce qui est gardé et pourquoi, dans
 * l'ordre d'écriture que la porte et le serveur acceptent. Pur : des lignes de la ferme ouverte et un jour, ni base, ni réseau, ni horloge.
 *
 * Ce qui retient (règle 1, comme `verifierZoneVide` et « ce qui retient une planche » de parcellaire/ecritures.ts, rejouées par la porte) :
 * - une planche : une série prévue ou en cours, une plantation en place (pas arrachée, ou arrachée après aujourd'hui), un assolement d'une
 *   saison qui finit aujourd'hui ou après ;
 * - une zone : un assolement d'une telle saison, une planche retenue, une sous-zone gardée (ses ancêtres sont alors gardés aussi) ;
 * - un lieu de rangement qui range encore des outils ou des places (décision du chef) : il est gardé, avec son bâtiment (et la zone que ce
 *   bâtiment abrite) ou son point du plan.
 * Rien n'est jamais effacé : le retrait est une suppression douce, et l'historique de culture ne bouge pas.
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
}

export type PorteeRetrait = { readonly sorte: 'batiment'; readonly batimentId: string } | { readonly sorte: 'plan' };

export type TableRetrait = 'lieu_rangement' | 'emplacement' | 'batiment' | 'zone' | 'chemin' | 'point_plan';

export interface ComptesRetrait {
  readonly batiments: number;
  readonly zones: number;
  readonly planches: number;
  readonly chemins: number;
  readonly points: number;
  readonly lieux: number;
}

export interface Retrait {
  /** L'ordre d'écriture : lieux, planches, bâtiments, zones (sous-zones avant leur parente), chemins, points du plan. Vide si refusé. */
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
  // ── Ce qui retient les planches et les zones (règle 1) ──
  const seriesParPlanche = new Map<string, Set<string>>();
  const plantationsParPlanche = new Map<string, Set<string>>();
  const ajouter = (m: Map<string, Set<string>>, cle: string, v: string): void => {
    m.set(cle, (m.get(cle) ?? new Set()).add(v));
  };
  for (const o of ferme.occupations) {
    if (o.serie !== null && SERIES_ACTIVES.includes(o.serie.statut)) ajouter(seriesParPlanche, o.emplacementId, o.serie.id);
    if (o.plantation !== null && (o.plantation.dateArrachage === null || o.plantation.dateArrachage > aujourdhui)) ajouter(plantationsParPlanche, o.emplacementId, o.plantation.id);
  }
  const assolementsParPlanche = new Map<string, Set<string>>();
  const assolementsParZone = new Map<string, Set<string>>();
  for (const a of ferme.assolements) {
    if (a.saisonFin < aujourdhui) continue;
    if (a.emplacementId !== null) ajouter(assolementsParPlanche, a.emplacementId, a.id);
    else if (a.zoneId !== null) ajouter(assolementsParZone, a.zoneId, a.id);
  }
  const planchesRetenues = new Set(ferme.planches.filter((p) => seriesParPlanche.has(p.id) || plantationsParPlanche.has(p.id) || assolementsParPlanche.has(p.id)).map((p) => p.id));

  // ── Les lieux de rangement retenus (décision du chef) : ils retiennent leur bâtiment, et la zone qu'il abrite, ou leur point ──
  const outilsParLieu = new Map<string, number>();
  for (const o of ferme.outils) outilsParLieu.set(o.lieuId, (outilsParLieu.get(o.lieuId) ?? 0) + 1);
  const placesParLieu = new Map<string, string[]>();
  for (const p of ferme.places) placesParLieu.set(p.lieuId, [...(placesParLieu.get(p.lieuId) ?? []), p.nom]);
  const lieuxRetenus = ferme.lieux.filter((l) => (outilsParLieu.get(l.id) ?? 0) > 0 || (placesParLieu.get(l.id)?.length ?? 0) > 0);
  const rangement = (l: { readonly id: string }): { readonly outils: number; readonly places: number } => ({ outils: outilsParLieu.get(l.id) ?? 0, places: placesParLieu.get(l.id)?.length ?? 0 });
  const batimentsRetenus = new Map<string, { outils: number; places: number }>();
  const pointsRetenus = new Map<string, { outils: number; places: number }>();
  for (const l of lieuxRetenus) {
    const r = rangement(l);
    const cible = l.batimentId !== null ? { m: batimentsRetenus, id: l.batimentId } : l.pointId !== null ? { m: pointsRetenus, id: l.pointId } : null;
    if (cible === null) continue;
    const avant = cible.m.get(cible.id) ?? { outils: 0, places: 0 };
    cible.m.set(cible.id, { outils: avant.outils + r.outils, places: avant.places + r.places });
  }
  const zonesAbritantes = new Map<string, string>();
  for (const b of ferme.batiments) if (b.zoneId !== null && batimentsRetenus.has(b.id)) zonesAbritantes.set(b.zoneId, b.nom);

  // ── La portée : ce que le geste vise ──
  const batimentVise = portee.sorte === 'batiment' ? ferme.batiments.find((b) => b.id === portee.batimentId) : undefined;
  const filles = new Map<string, string[]>();
  for (const z of ferme.zones) if (z.parentId !== null) filles.set(z.parentId, [...(filles.get(z.parentId) ?? []), z.id]);
  let zonesVisees: Set<string>;
  if (portee.sorte === 'plan') {
    zonesVisees = new Set(ferme.zones.map((z) => z.id));
  } else {
    zonesVisees = new Set(batimentVise?.zoneId != null && ferme.zones.some((z) => z.id === batimentVise.zoneId) ? [batimentVise.zoneId] : []);
    for (const pile = [...zonesVisees]; pile.length > 0; ) {
      for (const f of filles.get(pile.pop() ?? '') ?? []) {
        if (zonesVisees.has(f)) continue;
        zonesVisees.add(f);
        pile.push(f);
      }
    }
  }
  const batimentsVises = portee.sorte === 'plan' ? ferme.batiments : batimentVise === undefined ? [] : [batimentVise];
  const idsBatimentsVises = new Set(batimentsVises.map((b) => b.id));
  const lieuxVises = portee.sorte === 'plan' ? ferme.lieux : ferme.lieux.filter((l) => l.batimentId !== null && idsBatimentsVises.has(l.batimentId));

  // ── Zones gardées : retenues pour elles-mêmes, puis leurs ancêtres (parmi les zones visées) ──
  const parent = new Map(ferme.zones.map((z) => [z.id, z.parentId]));
  const planchesParZone = new Map<string, string[]>();
  for (const p of ferme.planches) planchesParZone.set(p.zoneId, [...(planchesParZone.get(p.zoneId) ?? []), p.id]);
  const gardees = new Set<string>();
  for (const z of ferme.zones) {
    if (!zonesVisees.has(z.id)) continue;
    const retenue = assolementsParZone.has(z.id) || zonesAbritantes.has(z.id) || (planchesParZone.get(z.id) ?? []).some((p) => planchesRetenues.has(p));
    if (!retenue) continue;
    for (let c: string | null = z.id, k = 0; c !== null && zonesVisees.has(c) && !gardees.has(c) && k <= ferme.zones.length; c = parent.get(c) ?? null, k++) gardees.add(c);
  }

  // ── Les raisons ──
  const raisonDeZone = (id: string): string => {
    const series = new Set<string>();
    const plantations = new Set<string>();
    const assolements = new Set(assolementsParZone.get(id) ?? []);
    for (const p of planchesParZone.get(id) ?? []) {
      for (const s of seriesParPlanche.get(p) ?? []) series.add(s);
      for (const s of plantationsParPlanche.get(p) ?? []) plantations.add(s);
      for (const s of assolementsParPlanche.get(p) ?? []) assolements.add(s);
    }
    const propres = [
      ...(series.size > 0 ? [compte(series.size, 'série')] : []),
      ...(plantations.size > 0 ? [compte(plantations.size, 'plantation')] : []),
      ...(assolements.size > 0 ? [compte(assolements.size, 'assolement')] : []),
      ...(zonesAbritantes.has(id) ? [`abrite ${zonesAbritantes.get(id) ?? ''}`] : []),
    ];
    if (propres.length > 0) return propres.join(', ');
    const contenues = ferme.zones.filter((z) => z.parentId === id && gardees.has(z.id)).map((z) => z.nom);
    return `contient ${contenues.join(', ')}`;
  };
  const deRangement = (r: { readonly outils: number; readonly places: number }): string => (r.outils > 0 ? compte(r.outils, 'outil') : compte(r.places, 'place'));
  const nomDuLieu = (l: FermePourRetrait['lieux'][number]): string => {
    const nom = l.batimentId !== null ? ferme.batiments.find((b) => b.id === l.batimentId)?.nom : ferme.points.find((p) => p.id === l.pointId)?.nom;
    return [nom ?? '', ...(placesParLieu.get(l.id) ?? [])].filter((x) => x !== '').join(', ');
  };
  const lieuxGardes = lieuxVises.filter((l) => lieuxRetenus.includes(l));
  const gardes = [
    ...ferme.zones.filter((z) => gardees.has(z.id)).map((z) => ({ id: z.id, nom: z.nom, raison: raisonDeZone(z.id) })),
    ...lieuxGardes.map((l) => {
      const r = rangement(l);
      return { id: l.id, nom: nomDuLieu(l), raison: r.outils > 0 ? compte(r.outils, 'outil rangé', 'outils rangés') : compte(r.places, 'place') };
    }),
    ...batimentsVises.flatMap((b) => {
      const r = batimentsRetenus.get(b.id);
      return r === undefined ? [] : [{ id: b.id, nom: b.nom, raison: `rangement de ${deRangement(r)}` }];
    }),
    ...(portee.sorte === 'plan'
      ? ferme.points.flatMap((p) => {
          const r = pointsRetenus.get(p.id);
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
  const lieux = lieuxVises.filter((l) => !lieuxRetenus.includes(l)).map((l) => l.id);
  const planches = ferme.planches.filter((p) => zonesVisees.has(p.zoneId) && !planchesRetenues.has(p.id)).map((p) => p.id);
  const batiments = batimentsVises.filter((b) => !batimentsRetenus.has(b.id)).map((b) => b.id);
  const zones = ferme.zones
    .filter((z) => zonesVisees.has(z.id) && !gardees.has(z.id))
    .map((z, rang) => ({ id: z.id, rang, p: profondeur(z.id) }))
    .sort((a, b) => b.p - a.p || a.rang - b.rang)
    .map((z) => z.id);
  const chemins = portee.sorte === 'plan' ? ferme.chemins.map((c) => c.id) : [];
  const points = portee.sorte === 'plan' ? ferme.points.filter((p) => !pointsRetenus.has(p.id)).map((p) => p.id) : [];
  const ordre = [
    ...lieux.map((id) => ({ table: 'lieu_rangement' as const, id })),
    ...planches.map((id) => ({ table: 'emplacement' as const, id })),
    ...batiments.map((id) => ({ table: 'batiment' as const, id })),
    ...zones.map((id) => ({ table: 'zone' as const, id })),
    ...chemins.map((id) => ({ table: 'chemin' as const, id })),
    ...points.map((id) => ({ table: 'point_plan' as const, id })),
  ];
  const comptes: ComptesRetrait = { batiments: batiments.length, zones: zones.length, planches: planches.length, chemins: chemins.length, points: points.length, lieux: lieux.length };
  const refus =
    ordre.length > ECRITURES_MAX_PAR_LOT
      ? `Trop d’éléments pour un seul retrait : retirez d’abord quelques serres une par une (${String(ordre.length)} éléments, ${String(ECRITURES_MAX_PAR_LOT)} au plus).`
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
  ].filter((x) => x !== '');
  const total = c.batiments + c.zones + c.planches + c.chemins + c.points + c.lieux;
  if (total === 0) return 'Rien à retirer';
  if (total > 1) return `${parties.join(', ')} seront retirés`;
  return `${parties.join('')} ${c.zones + c.planches === 1 ? 'sera retirée' : 'sera retiré'}`;
}
