/**
 * T142 — plantations pérennes (asperges, kiwis, pivoines) : quelles planches (« les 13 à droite »,
 * « le reste »), quelle date (une année seule reste une année), quelles lignes écrire. Le même code
 * pour la dictée (serveur et téléphone) et pour l'écran de saisie. Pur : ni base, ni réseau, ni horloge.
 * Contrat : ./plantation.test.ts.
 */
import { analyserDate, type DateCalendaire } from '../dates/index.ts';
import { cleNom, designes } from '../dictee/noms.ts';
import type { PointLocal, PrecisionDatePlantation } from '../domaine/index.ts';
import type { LigneOutil } from '../outils/donnees.ts';
import { recoltesDePlantation, type JugementRecoltes } from '../outils/perenne-de-recolte.ts';
import { DATE_SANS_FIN } from '../planification/occupations.ts';
import { depuisRepereZone, repereZone } from '../placement/repere.ts';

export type { PrecisionDatePlantation };

// ── Où sont les planches ─────────────────────────────────────────────────────────────────────

/** Place d'une planche dans le repère de la ferme : x vers l'est, y vers le nord ; cap dans [0, 360[. */
export interface SurPlan {
  readonly x: number;
  readonly y: number;
  readonly capDeg: number;
}

export interface PlancheSurPlan {
  readonly id: string;
  readonly code: string;
  /** Null : pas placée sur le plan. */
  readonly surPlan: SurPlan | null;
}

export interface EmplacementPlace {
  readonly id: string;
  readonly code: string;
  /** Placement dans le repère de la zone (T28a) ; null : pas placée. */
  readonly placementXM: number | null;
  readonly placementYM: number | null;
  readonly orientationDeg: number | null;
}

export interface ZonePlacee {
  readonly contour: readonly PointLocal[] | null;
}
export interface BatimentPlace {
  readonly centre: PointLocal;
  readonly orientationDeg: number;
}

const tour = (deg: number): number => ((deg % 360) + 360) % 360;

/** `zone` et `batiment` : ceux qui donnent leur repère aux planches (voir `porteurDeZone`). */
export function planchesSurLePlan(zone: ZonePlacee, batiment: BatimentPlace | null, emplacements: readonly EmplacementPlace[]): readonly PlancheSurPlan[] {
  const repere = repereZone(zone, batiment);
  return emplacements.map(({ id, code, placementXM: x, placementYM: y, orientationDeg }) => {
    if (repere === null || x === null || y === null || orientationDeg === null) return { id, code, surPlan: null };
    return { id, code, surPlan: { ...depuisRepereZone(repere, { x, y }), capDeg: tour(repere.orientationDeg + orientationDeg) } };
  });
}

export interface ZoneDeLaFerme extends ZonePlacee {
  readonly id: string;
  readonly zoneParenteId: string | null;
}
export interface BatimentDeLaFerme extends BatimentPlace {
  readonly zoneId: string | null;
}

/**
 * Ce qui donne leur repère aux planches d'une zone (T91, règle 3, comme la vue 3D) : le bâtiment de la
 * zone racine ; sinon le contour de la zone elle-même ; sinon celui de la racine.
 */
export function porteurDeZone(zoneId: string, zones: readonly ZoneDeLaFerme[], batiments: readonly BatimentDeLaFerme[]): { readonly zone: ZonePlacee; readonly batiment: BatimentPlace | null } {
  const zone = zones.find((z) => z.id === zoneId);
  let racine = zone;
  const vues = new Set<string>();
  while (racine?.zoneParenteId != null && !vues.has(racine.id)) {
    vues.add(racine.id);
    const parente = racine.zoneParenteId;
    racine = zones.find((z) => z.id === parente);
  }
  const batiment = racine === undefined ? undefined : batiments.find((b) => b.zoneId === racine.id);
  if (batiment !== undefined) return { zone: { contour: null }, batiment };
  const contour = zone !== undefined && repereZone(zone) !== null ? zone.contour : (racine?.contour ?? null);
  return { zone: { contour }, batiment: null };
}

// ── Quelles planches ─────────────────────────────────────────────────────────────────────────

export type GroupePlanches =
  | { readonly sorte: 'zone' }
  | { readonly sorte: 'liste'; readonly ids: readonly string[] }
  /** Droite = l'est du plan, nord en haut. */
  | { readonly sorte: 'cote'; readonly cote: 'droite' | 'gauche'; readonly nombre: number }
  | { readonly sorte: 'reste' };

export type ErreurChoix =
  /** Rangs est-ouest : « à droite » ne veut rien dire, la question est posée. */
  | 'rangs_est_ouest'
  | 'planches_non_placees'
  | 'trop_peu_de_planches'
  /** Deux planches bout à bout, à la limite du compte : laquelle est dedans ne se devine pas. */
  | 'cote_ambigu'
  | 'aucune_planche'
  | 'chevauchement'
  | 'planche_inconnue';

export interface OptionsChoix {
  /** Planches déjà prises par une plantation en place, ou citées ailleurs : hors du « reste ». */
  readonly occupees?: readonly string[];
  /** Réponse à la question des rangs est-ouest. */
  readonly droiteVers?: 'nord' | 'sud';
}

export type ResultatChoix =
  | { readonly ok: true; readonly groupes: readonly (readonly string[])[]; readonly nonPlacees: readonly string[] }
  | { readonly ok: false; readonly erreur: ErreurChoix; readonly planches: readonly string[] };

const RAD = Math.PI / 180;
/** Au-delà de cet angle avec le nord-sud, des rangs courent est-ouest. */
const LIMITE_EST_OUEST_DEG = 45;
/** Deux planches plus proches que cela d'un côté à l'autre sont dans le même alignement. */
const MEME_ALIGNEMENT_M = 0.2;

/** Écart d'un cap avec l'axe nord-sud, de 0 à 90°. */
function ecartAuNord(capDeg: number): number {
  const c = tour(capDeg) % 180;
  return Math.min(c, 180 - c);
}

type Placee = PlancheSurPlan & { readonly surPlan: SurPlan };
const estPlacee = (p: PlancheSurPlan): p is Placee => p.surPlan !== null;

/** Axe moyen des rangs (un rang n'a pas de sens : 10° et 190°, c'est pareil), en degrés. */
function axeMoyen(planches: readonly Placee[]): number {
  let s = 0;
  let c = 0;
  for (const p of planches) {
    s += Math.sin(2 * p.surPlan.capDeg * RAD);
    c += Math.cos(2 * p.surPlan.capDeg * RAD);
  }
  return Math.atan2(s, c) / 2 / RAD;
}

/** Éloignement de chaque planche vers la droite, mesuré en travers des rangs. */
function versLaDroite(planches: readonly Placee[], droiteVers: 'nord' | 'sud' | null): (p: Placee) => number {
  const axe = axeMoyen(planches);
  let [dx, dy] = [Math.cos(axe * RAD), -Math.sin(axe * RAD)];
  if (droiteVers !== null) {
    // Des rangs de sens trop différents pour avoir un travers commun : le nord-sud du plan.
    if (Math.abs(dy) < 0.5) [dx, dy] = [0, 1];
    const sens = droiteVers === 'nord' ? Math.sign(dy) : -Math.sign(dy);
    [dx, dy] = [dx * sens, dy * sens];
  }
  return ({ surPlan }) => surPlan.x * dx + surPlan.y * dy;
}

/** D'ouest en est ; ce qui n'est pas placé à la fin, par code. */
function dOuestEnEst(a: PlancheSurPlan, b: PlancheSurPlan): number {
  if (a.surPlan !== null && b.surPlan !== null) return a.surPlan.x - b.surPlan.x || a.surPlan.y - b.surPlan.y || a.code.localeCompare(b.code, 'fr', { numeric: true });
  if (a.surPlan !== null) return -1;
  if (b.surPlan !== null) return 1;
  return a.code.localeCompare(b.code, 'fr', { numeric: true });
}

/**
 * Les planches de chaque groupe demandé, parmi celles de LA zone. « Le reste » se compte une fois tous
 * les autres groupes pris. Rien n'est deviné : au moindre doute, une erreur et aucune planche.
 */
export function choisirPlanches(planches: readonly PlancheSurPlan[], groupes: readonly GroupePlanches[], options: OptionsChoix = {}): ResultatChoix {
  const refus = (erreur: ErreurChoix, ids: readonly string[] = []): ResultatChoix => ({ ok: false, erreur, planches: ids });
  if (planches.length === 0) return refus('aucune_planche');
  const triees = [...planches].sort(dOuestEnEst);
  const nonPlacees = triees.filter((p) => p.surPlan === null).map((p) => p.id);
  const connues = new Set(planches.map((p) => p.id));

  let rangees: readonly Placee[] = [];
  let eloignement: (p: Placee) => number = () => 0;
  if (groupes.some((g) => g.sorte === 'cote')) {
    if (nonPlacees.length > 0) return refus('planches_non_placees', nonPlacees);
    const placees = triees.filter(estPlacee);
    const estOuest = placees.filter((p) => ecartAuNord(p.surPlan.capDeg) >= LIMITE_EST_OUEST_DEG);
    if (estOuest.length > 0 && options.droiteVers === undefined) return refus('rangs_est_ouest', estOuest.map((p) => p.id));
    eloignement = versLaDroite(placees, estOuest.length === 0 ? null : (options.droiteVers ?? null));
    rangees = [...placees].sort((a, b) => eloignement(a) - eloignement(b));
  }

  const prises = new Set<string>();
  const choisis: (ReadonlySet<string> | null)[] = [];
  for (const g of groupes) {
    if (g.sorte === 'reste') {
      choisis.push(null);
      continue;
    }
    let ids: readonly string[];
    if (g.sorte === 'zone') ids = triees.map((p) => p.id);
    else if (g.sorte === 'liste') {
      const inconnues = g.ids.filter((id) => !connues.has(id));
      if (inconnues.length > 0) return refus('planche_inconnue', inconnues);
      ids = g.ids;
    } else {
      if (!Number.isSafeInteger(g.nombre) || g.nombre < 1) return refus('aucune_planche');
      if (g.nombre > rangees.length) return refus('trop_peu_de_planches');
      const coupe = g.cote === 'gauche' ? g.nombre : rangees.length - g.nombre;
      const [avant, apres] = [rangees[coupe - 1], rangees[coupe]];
      if (avant !== undefined && apres !== undefined && eloignement(apres) - eloignement(avant) < MEME_ALIGNEMENT_M) return refus('cote_ambigu', [avant.id, apres.id]);
      ids = (g.cote === 'gauche' ? rangees.slice(0, coupe) : rangees.slice(coupe)).map((p) => p.id);
    }
    if (ids.length === 0) return refus('aucune_planche');
    const deuxFois = ids.filter((id) => prises.has(id));
    if (deuxFois.length > 0) return refus('chevauchement', deuxFois);
    for (const id of ids) prises.add(id);
    choisis.push(new Set(ids));
  }
  if (choisis.filter((c) => c === null).length > 1) return refus('chevauchement');

  const horsReste = new Set([...prises, ...(options.occupees ?? [])]);
  const reste = new Set(triees.filter((p) => !horsReste.has(p.id)).map((p) => p.id));
  const resultat = choisis.map((c) => triees.filter((p) => (c ?? reste).has(p.id)).map((p) => p.id));
  if (resultat.some((ids) => ids.length === 0)) return refus('aucune_planche');
  return { ok: true, groupes: resultat, nonPlacees };
}

// ── Quand ────────────────────────────────────────────────────────────────────────────────────

/** Une asperge ou un kiwi peut avoir été planté bien avant la première saison de l'appli. */
export const ANNEE_PLANTATION_MIN = 1900;
export const ANNEE_PLANTATION_MAX = 2100;

export interface DatePlantation {
  readonly datePlantation: DateCalendaire;
  readonly precisionDate: PrecisionDatePlantation;
}

/** Une année seule est rangée au 1er janvier avec la précision 'annee' ; null si ce n'est pas une date possible. */
export function datePlantationDe(dit: { readonly annee: number } | { readonly date: string }): DatePlantation | null {
  const seule = 'annee' in dit;
  const lue = analyserDate(seule ? `${String(dit.annee)}-01-01` : dit.date);
  if (!lue.ok) return null;
  const annee = Number(lue.date.slice(0, 4));
  return annee < ANNEE_PLANTATION_MIN || annee > ANNEE_PLANTATION_MAX ? null : { datePlantation: lue.date, precisionDate: seule ? 'annee' : 'jour' };
}

/** « 2019 » ou « 15/03/2019 » : jamais un 1er janvier pour une année seule. */
export function dateEnClair(datePlantation: string, precisionDate: string | null): string {
  const [annee = '', mois = '', jour = ''] = datePlantation.split('-');
  return precisionDate === 'annee' ? annee : `${jour}/${mois}/${annee}`;
}

/**
 * « plantée en 2019 », « plantée le 15/03/2019 ». Précision absente (ligne d'avant T142) : le jour.
 * `aujourdhui` donné et date encore à venir (T154) : « à planter le 15/03/2027 ».
 */
export const libellePlantee = (datePlantation: string, precisionDate: string | null, aujourdhui?: string): string =>
  `${aujourdhui !== undefined && datePlantation > aujourdhui ? 'à planter' : 'plantée'} ${precisionDate === 'annee' ? 'en' : 'le'} ${dateEnClair(datePlantation, precisionDate)}`;

// ── Les lignes écrites ───────────────────────────────────────────────────────────────────────

/** Toute la planche : sa longueur, ou ses pains sur une gouttière (T51). */
export type PlaceDePlantation = { readonly id: string; readonly longueurM: number } | { readonly id: string; readonly pains: number };

export interface DemandePlantation extends DatePlantation {
  readonly fermeId: string;
  readonly especeId: string;
  readonly varieteId: string | null;
  /** Null : non dit. */
  readonly nombrePlants: number | null;
  readonly emplacements: readonly PlaceDePlantation[];
  /** T154 : prévue, pas encore en terre : pas de début réel. */
  readonly aVenir?: boolean;
}

type Ligne = Readonly<Record<string, string | number | null>>;

/** La plantation et une occupation par planche, ouverte (sans fin) depuis la plantation ; sans horodatages. */
export function preparerPlantation(d: Omit<DemandePlantation, 'datePlantation'> & { readonly datePlantation: string }, nouvelId: () => string): { readonly plantation: Ligne; readonly occupations: readonly Ligne[] } {
  const id = nouvelId();
  return {
    plantation: {
      id,
      ferme_id: d.fermeId,
      espece_id: d.especeId,
      variete_id: d.varieteId,
      date_plantation: d.datePlantation,
      precision_date: d.precisionDate,
      nombre_plants: d.nombrePlants,
      date_arrachage: null,
      supprime_le: null,
    },
    occupations: d.emplacements.map((e) => ({
      id: nouvelId(),
      ferme_id: d.fermeId,
      emplacement_id: e.id,
      serie_id: null,
      plantation_id: id,
      evenement_id: null,
      longueur_m: 'longueurM' in e ? e.longueurM : null,
      nombre_places: 'pains' in e ? e.pains : null,
      position_m: null,
      prevu_du: d.datePlantation,
      prevu_au: DATE_SANS_FIN,
      reel_du: d.aVenir === true ? null : d.datePlantation,
      reel_au: null,
      supprime_le: null,
    })),
  };
}

// ── Arracher, corriger (T154) ────────────────────────────────────────────────────────────────

/** Lignes `plantation` et `occupation` telles que la base les rend (colonnes en plus ignorées). */
type LigneLue = Readonly<Record<string, unknown>>;

interface PlantationLue {
  readonly plantation: LigneLue;
  /** Toutes les occupations de la plantation. */
  readonly occupations: readonly LigneLue[];
}

const texteDe = (v: unknown): string => (typeof v === 'string' ? v : '');
const texteOuNul = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const nombreOuNul = (v: unknown): number | null => (typeof v === 'number' ? v : null);
const active = (o: LigneLue): boolean => texteOuNul(o.supprime_le) === null;

export type ErreurArrachage = 'date_invalide' | 'avant_plantation' | 'aucune_planche' | 'planche_inconnue';

export interface OccupationArrachee {
  readonly id: string;
  readonly plantation_id: string;
  readonly reel_du: string;
  readonly reel_au: string;
}

export type ResultatArrachage =
  | {
      readonly ok: true;
      /** La copie qui porte les planches arrachées ; null : toute la plantation l'est, elle garde sa ligne. */
      readonly nouvelle: Ligne | null;
      readonly arrachee: { readonly id: string; readonly date_arrachage: string };
      readonly occupations: readonly OccupationArrachee[];
    }
  | { readonly ok: false; readonly erreur: ErreurArrachage };

/**
 * Arracher à une date, toute la plantation (`emplacementIds` absent) ou une partie. Une partie : l'origine
 * garde son identifiant, ses campagnes et ses planches restantes ; les occupations arrachées passent, sans
 * changer d'identifiant, sur une copie. Rien n'est effacé.
 *
 * Le nombre de plants valait pour l'ensemble et ne se partage pas sans deviner : il reste sur l'origine, la
 * copie n'en a pas (il ne se compte pas deux fois) ; à l'appelant de le dire.
 */
export function arracherPlantation(d: PlantationLue & { readonly date: string; readonly emplacementIds?: readonly string[] }, nouvelId: () => string): ResultatArrachage {
  const { plantation: p, date } = d;
  if (!analyserDate(date).ok) return { ok: false, erreur: 'date_invalide' };
  const datePlantation = texteDe(p.date_plantation);
  if (date < datePlantation) return { ok: false, erreur: 'avant_plantation' };
  const siennes = d.occupations.filter(active);
  const enPlace = texteOuNul(p.date_arrachage) === null ? siennes.filter((o) => texteOuNul(o.reel_au) === null) : [];
  const citees = new Set(d.emplacementIds ?? enPlace.map((o) => texteDe(o.emplacement_id)));
  if (citees.size === 0) return { ok: false, erreur: 'aucune_planche' };
  const arrachees = enPlace.filter((o) => citees.has(texteDe(o.emplacement_id)));
  if (new Set(arrachees.map((o) => o.emplacement_id)).size < citees.size) return { ok: false, erreur: 'planche_inconnue' };

  const entiere = arrachees.length === enPlace.length;
  const id = entiere ? texteDe(p.id) : nouvelId();
  // Des planches déjà arrachées plus tard une à une : la plantation finit avec la dernière.
  const fin = entiere ? siennes.reduce((m, o) => (texteDe(o.reel_au) > m ? texteDe(o.reel_au) : m), date) : date;
  return {
    ok: true,
    nouvelle: entiere
      ? null
      : {
          id,
          ferme_id: texteDe(p.ferme_id),
          espece_id: texteDe(p.espece_id),
          variete_id: texteOuNul(p.variete_id),
          date_plantation: datePlantation,
          precision_date: texteOuNul(p.precision_date) ?? 'jour',
          nombre_plants: null,
          date_arrachage: date,
          supprime_le: null,
        },
    arrachee: { id, date_arrachage: fin },
    // Prévue et jamais notée plantée : ce qui s'arrache avait été planté, à sa date.
    occupations: arrachees.map((o) => ({ id: texteDe(o.id), plantation_id: id, reel_du: texteOuNul(o.reel_du) ?? datePlantation, reel_au: date })),
  };
}

/** Les planches encore à elle, plantation arrachée ; null sinon. */
const arrachees = ({ plantation, occupations }: PlantationLue): readonly LigneLue[] | null => (texteOuNul(plantation.date_arrachage) === null ? null : occupations.filter(active));

/** Défaire un arrachage après coup : la partie arrachée rouvre telle quelle, à part. Rien n'est réuni par déduction. */
export function annulerArrachage(partie: PlantationLue): { readonly ok: true; readonly occupations: readonly { readonly id: string; readonly reel_au: null }[] } | { readonly ok: false; readonly erreur: 'pas_arrachee' } {
  const siennes = arrachees(partie);
  return siennes === null ? { ok: false, erreur: 'pas_arrachee' } : { ok: true, occupations: siennes.map((o) => ({ id: texteDe(o.id), reel_au: null })) };
}

/** L'arrachage a eu lieu un autre jour : ses planches suivent ; une planche arrachée plus tôt, à part, garde le sien. */
export function corrigerDateArrachage(
  partie: PlantationLue,
  date: string,
):
  | { readonly ok: true; readonly date_arrachage: string; readonly occupations: readonly { readonly id: string; readonly reel_au: string }[] }
  | { readonly ok: false; readonly erreur: 'pas_arrachee' | 'date_invalide' | 'avant_plantation' } {
  const siennes = arrachees(partie);
  if (siennes === null) return { ok: false, erreur: 'pas_arrachee' };
  if (!analyserDate(date).ok) return { ok: false, erreur: 'date_invalide' };
  if (date < texteDe(partie.plantation.date_plantation)) return { ok: false, erreur: 'avant_plantation' };
  const suivent = siennes.filter((o) => o.reel_au === partie.plantation.date_arrachage);
  const autres = siennes.filter((o) => !suivent.includes(o)).map((o) => texteDe(o.reel_au));
  return { ok: true, date_arrachage: [date, ...autres].reduce((m, d) => (d > m ? d : m)), occupations: suivent.map((o) => ({ id: texteDe(o.id), reel_au: date })) };
}

export interface CorrectionPlantation {
  readonly datePlantation?: string;
  readonly precisionDate?: PrecisionDatePlantation;
  /** Null : sans préciser. */
  readonly varieteId?: string | null;
  /** Null : non dit. */
  readonly nombrePlants?: number | null;
}

export type ResultatCorrection =
  | {
      readonly ok: true;
      readonly plantation: { readonly date_plantation: string; readonly precision_date: string; readonly variete_id: string | null; readonly nombre_plants: number | null };
      readonly occupations: readonly { readonly id: string; readonly prevu_du: string; readonly reel_du: string | null }[];
    }
  | { readonly ok: false; readonly erreur: 'date_invalide' | 'apres_arrachage' }
  | { readonly ok: false; readonly erreur: 'apres_campagne'; readonly annee: number }
  /** `sansCulture` (T178) : elle ne dit que ses planches, et n'aurait plus de culture ; sinon, c'est celle d'une de ses campagnes. */
  | { readonly ok: false; readonly erreur: 'apres_recolte'; readonly le: string; readonly sansCulture?: true };

/** T178 : récoltes en vigueur sans série ni campagne, et occupations des pérennes, sur les planches d'une plantation. */
export interface SurPlace {
  readonly recoltes: readonly LigneOutil[];
  readonly occupations: readonly LigneOutil[];
}

/** Ce qui a déjà eu lieu sur la plantation : on n'a pas planté après. */
export interface SuiteDePlantation {
  /** Années de ses campagnes. */
  readonly campagnes?: readonly number[];
  /** Jours de ses récoltes en vigueur, notées sur une campagne. */
  readonly recoltes?: readonly string[];
  /** T178 : les récoltes qui ne disent que leurs planches, et les pérennes de ces planches (`recoltesDePlantation`). */
  readonly surPlace?: SurPlace;
}

/** T178 : ce que deviendraient les récoltes de ses planches si la plantation datait de ce jour. */
export function recoltesSiPlantee(plantationId: string, { recoltes, occupations }: SurPlace = { recoltes: [], occupations: [] }, date: string): JugementRecoltes {
  const sienne = (o: LigneOutil): boolean => o.plantation_id === plantationId;
  return recoltesDePlantation(recoltes, occupations.filter(sienne), occupations.map((o) => (sienne(o) ? { ...o, prevu_du: date, reel_du: date } : o)));
}

/**
 * Corriger la date, la variété ou le nombre de plants ; un champ absent ne change pas. Les occupations suivent
 * la date. `aujourdhui` donné : une date corrigée encore à venir n'a pas de début réel, une date passée en a un ;
 * sinon le début réel suit seulement s'il existait. Une date après une campagne ou une récolte est refusée.
 */
export function corrigerPlantation({ plantation: p, occupations, campagnes = [], recoltes = [], surPlace }: PlantationLue & SuiteDePlantation, c: CorrectionPlantation, aujourdhui?: string): ResultatCorrection {
  const avant = texteDe(p.date_plantation);
  const date = c.datePlantation ?? avant;
  const precision = c.precisionDate ?? texteOuNul(p.precision_date) ?? 'jour';
  if (!analyserDate(date).ok || (precision === 'annee' && !date.endsWith('-01-01'))) return { ok: false, erreur: 'date_invalide' };
  const siennes = occupations.filter(active);
  const fins = [texteOuNul(p.date_arrachage), ...siennes.map((o) => texteOuNul(o.reel_au))].filter((f) => f !== null);
  if (fins.some((f) => f < date)) return { ok: false, erreur: 'apres_arrachage' };
  const change = date !== avant || precision !== (texteOuNul(p.precision_date) ?? 'jour');
  if (change) {
    const annee = Math.min(...campagnes);
    if (Number(date.slice(0, 4)) > annee) return { ok: false, erreur: 'apres_campagne', annee };
    const [perdue] = recoltesSiPlantee(texteDe(p.id), surPlace, date).perdues.map((r) => r.date).sort();
    const [le] = [...recoltes].sort();
    if (le !== undefined && date > le && (perdue === undefined || le <= perdue)) return { ok: false, erreur: 'apres_recolte', le };
    if (perdue !== undefined) return { ok: false, erreur: 'apres_recolte', le: perdue, sansCulture: true };
  }
  const reel = (o: LigneLue): string | null => {
    const du = texteOuNul(o.reel_du);
    if (aujourdhui !== undefined && change) return date > aujourdhui ? null : date;
    return du === null ? null : date;
  };
  return {
    ok: true,
    plantation: {
      date_plantation: date,
      precision_date: precision,
      variete_id: c.varieteId === undefined ? texteOuNul(p.variete_id) : c.varieteId,
      nombre_plants: c.nombrePlants === undefined ? nombreOuNul(p.nombre_plants) : c.nombrePlants,
    },
    occupations: siennes.map((o) => ({ id: texteDe(o.id), prevu_du: date, reel_du: reel(o) })),
  };
}

// ── Espèces ──────────────────────────────────────────────────────────────────────────────────

export interface EspecePerennable {
  readonly id: string;
  readonly nom: string;
  readonly perenne: boolean;
  /** Fausse : de la bibliothèque commune. */
  readonly deLaFerme: boolean;
}

/**
 * Une pérenne de la bibliothèque commune s'efface devant l'espèce de la ferme de même nom (accents,
 * casse et pluriel ignorés : « Asperges »), qui est alors pérenne elle aussi, quoi qu'ait dit l'import.
 * Les annuelles ne changent pas : leurs homonymes de la bibliothèque portent des itinéraires.
 */
export function especesSansDoublon<T extends EspecePerennable>(especes: readonly T[]): readonly T[] {
  const deLaFerme = especes.filter((e) => e.deLaFerme);
  const effacees = new Set<T>();
  const perennes = new Set<T>();
  for (const e of especes) {
    if (e.deLaFerme || !e.perenne) continue;
    const siennes = designes(e.nom, deLaFerme);
    if (siennes.length > 0) effacees.add(e);
    for (const s of siennes) perennes.add(s);
  }
  return especes.filter((e) => !effacees.has(e)).map((e) => (perennes.has(e) && !e.perenne ? { ...e, perenne: true } : e));
}

/**
 * T154 : toutes les espèces du même nom que celle-ci, elle comprise, de la ferme ou de la bibliothèque. Laquelle est
 * retenue pour un nom dicté dépend de l'ordre de la liste : une plantation compte donc sous chacune. Une espèce
 * absente de la liste ne vaut que pour elle-même.
 */
export function especesHomonymes(especes: readonly { readonly id: string; readonly nom: string }[]): (id: string) => readonly string[] {
  const parNom = new Map<string, string[]>();
  for (const e of especes) parNom.set(cleNom(e.nom), [...(parNom.get(cleNom(e.nom)) ?? []), e.id]);
  const noms = new Map(especes.map((e) => [e.id, cleNom(e.nom)]));
  return (id) => parNom.get(noms.get(id) ?? '') ?? [id];
}
