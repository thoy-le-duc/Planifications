/**
 * T143 — des mots d'une question aux planches, à la culture et aux jours de la ferme. Ce qui est inconnu
 * ou se lit de deux façons n'est jamais remplacé par autre chose : la réponse le dit, avec deux exemples.
 */
import { planchesDites } from '../dictee/index.ts';
import { cleNom, designes, motsDe } from '../dictee/noms.ts';
import type { DateCalendaire } from '../dates/index.ts';
import type { Emplacement } from '../domaine/index.ts';
import { jourMois } from '../phyto/index.ts';
import { EXEMPLES_QUESTIONS, type ArgsOutil, type NomQuestion } from './catalogue.ts';
import { emplacementDeLigne, texte, texteOuNul, type LignesPlan } from './donnees.ts';
import { periodeDite, type Periode } from './periode.ts';

export interface ReponseOutil {
  /** Faux : question, zone ou culture pas comprise ; `detail` porte alors deux exemples. */
  readonly compris: boolean;
  /** Une phrase courte. */
  readonly phrase: string;
  readonly detail: readonly string[];
  /** Les planches dont parle la réponse, pour les voir dans la 3D. */
  readonly emplacementIds: readonly string[];
  /** Le jour dont on parle ('AAAA-MM-JJ'). */
  readonly date: string;
  /** Seulement si le téléphone n'est pas à jour : l'instant de sa dernière synchro, ou null. */
  readonly donneesDu?: string | null;
}

export interface ContexteOutil {
  /** 'AAAA-MM-JJ' */
  readonly aujourdhui: string;
  /** Faux : un traitement ou une récolte notés ailleurs peuvent manquer. */
  readonly donneesAJour: boolean;
  /** « Dicter ici » : la planche ou la zone quand la phrase n'en dit pas. */
  readonly ici?: string | null;
  /** Le jour où la phrase a été dite, si ce n'est pas aujourd'hui (gardée hors ligne) : « demain » s'y lit. */
  readonly jourDicte?: string;
  /** La phrase entière : elle peut parler d'un traitement qui n'est pas encore noté. */
  readonly phrase?: string;
}

export interface PlanLu {
  readonly zones: ReadonlyMap<string, { readonly id: string; readonly nom: string; readonly parente: string | null }>;
  /** Triés par zone, puis par code. */
  readonly emplacements: readonly Emplacement[];
  readonly parId: ReadonlyMap<string, Emplacement>;
  readonly especes: ReadonlyMap<string, string>;
  readonly varietes: ReadonlyMap<string, { readonly especeId: string; readonly nom: string }>;
}

const COLLATEUR = new Intl.Collator('fr', { numeric: true });
export const comparerNoms = (a: string, b: string): number => COLLATEUR.compare(a, b);

export function lirePlan(l: LignesPlan): PlanLu {
  const toutes = new Map(l.zones.map((z) => [texte(z.id), { id: texte(z.id), nom: texte(z.nom), parente: texteOuNul(z.zone_parente_id) }]));
  // Une zone dont un parent est supprimé (donc absent) l'est aussi, avec ses planches (T11b).
  const vivante = (id: string, vues: ReadonlySet<string> = new Set()): boolean => {
    const z = toutes.get(id);
    return z !== undefined && !vues.has(id) && (z.parente === null || vivante(z.parente, new Set([...vues, id])));
  };
  const zones = new Map([...toutes].filter(([id]) => vivante(id)));
  const nomZone = (e: Emplacement) => zones.get(e.zoneId)?.nom ?? '';
  const emplacements = l.emplacements
    .map(emplacementDeLigne)
    .filter((e) => zones.has(e.zoneId))
    .sort((a, b) => (a.zoneId === b.zoneId ? 0 : comparerNoms(nomZone(a), nomZone(b)) || (a.zoneId < b.zoneId ? -1 : 1)) || comparerNoms(a.code, b.code) || (a.id < b.id ? -1 : 1));
  return {
    zones,
    emplacements,
    parId: new Map(emplacements.map((e) => [e.id, e])),
    especes: new Map(l.especes.map((e) => [texte(e.id), texte(e.nom)])),
    varietes: new Map(l.varietes.map((v) => [texte(v.id), { especeId: texte(v.espece_id), nom: texte(v.nom) }])),
  };
}

export interface Lieu {
  readonly nom: string;
  /** Une planche seule : son nom dit déjà laquelle. */
  readonly seule: boolean;
  readonly emplacements: readonly Emplacement[];
}

export interface CultureDite {
  readonly nom: string;
  readonly correspond: (especeId: string | null, varieteId: string | null) => boolean;
  /** T161 : la phrase dit une variété : les espèces de cette variété. */
  readonly especesDeVariete?: ReadonlySet<string>;
}

export interface Demande {
  /** Null : la phrase ne dit pas où. */
  readonly lieu: Lieu | null;
  readonly culture: CultureDite | null;
  readonly periode: Periode;
  readonly aujourdhui: DateCalendaire;
}

export const incomprise = (phrase: string, date: string, detail: readonly string[] = []): ReponseOutil => ({
  compris: false,
  phrase,
  detail: [...detail, `Vous pouvez demander : ${EXEMPLES_QUESTIONS.join(' ou ')}.`],
  emplacementIds: [],
  date,
});

/** « E1 P3 » : un code n'est unique que dans sa zone. */
export const nomPlanche = (plan: PlanLu, e: Emplacement): string => `${plan.zones.get(e.zoneId)?.nom ?? ''} ${e.code}`.trim();

export const nomCulture = (plan: PlanLu, especeId: string | null, varieteId: string | null): string => {
  const variete = varieteId === null ? undefined : plan.varietes.get(varieteId);
  return [(especeId === null ? undefined : plan.especes.get(especeId)) ?? 'Culture', variete?.nom].filter((x) => x !== undefined).join(' ');
};

/** Une zone et toutes ses sous-zones. */
function avecSousZones(plan: PlanLu, zoneId: string): ReadonlySet<string> {
  const ids = new Set([zoneId]);
  // Un ensemble se parcourt avec ce qu'on y ajoute en route.
  for (const id of ids) for (const z of plan.zones.values()) if (z.parente === id) ids.add(z.id);
  return ids;
}

function lieuDit(args: ArgsOutil, plan: PlanLu, ici: string | null): Lieu | null | string {
  const planche = (e: Emplacement): Lieu => ({ nom: nomPlanche(plan, e), seule: true, emplacements: [e] });
  const zone = (id: string): Lieu => {
    const ids = avecSousZones(plan, id);
    return { nom: plan.zones.get(id)?.nom ?? '', seule: false, emplacements: plan.emplacements.filter((e) => ids.has(e.zoneId)) };
  };
  const plancheIci = ici === null ? undefined : plan.parId.get(ici);
  if (args.zone === undefined && args.planche === undefined) return plancheIci !== undefined ? planche(plancheIci) : ici !== null && plan.zones.has(ici) ? zone(ici) : null;

  let ou: Lieu | null = null;
  if (args.zone !== undefined) {
    const zones = designes(args.zone, [...plan.zones.values()], true);
    if (zones.length > 1) return `Plusieurs zones s’appellent « ${args.zone} » : impossible de choisir.`;
    if (zones[0] !== undefined) ou = zone(zones[0].id);
    else {
      // « T2-P03 » pris pour une zone : le code exact d'une planche, s'il est seul.
      const cle = cleNom(args.zone);
      const [seule, autre] = plan.emplacements.filter((e) => cleNom(e.code) === cle);
      if (seule === undefined || autre !== undefined || args.planche !== undefined) return `Je ne connais pas la zone « ${args.zone} ».`;
      return planche(seule);
    }
  } else if (plancheIci !== undefined || (ici !== null && plan.zones.has(ici))) ou = zone(plancheIci?.zoneId ?? ici ?? '');
  if (args.planche === undefined) return ou;
  const trouvees = planchesDites(args.planche, ou?.emplacements ?? plan.emplacements);
  if (trouvees.length === 0) return `Je ne trouve pas la planche « ${args.planche} »${ou === null ? '' : ` dans ${ou.nom}`}.`;
  if (trouvees.length > 1 || trouvees[0] === undefined) return `Plusieurs planches « ${args.planche} » : ${enumerer(trouvees.map((p) => nomPlanche(plan, p as Emplacement)))}. Dites aussi la zone.`;
  return planche(trouvees[0] as Emplacement);
}

function cultureDite(dit: string, plan: PlanLu): CultureDite | string {
  const especes = [...plan.especes].map(([id, nom]) => ({ id, nom }));
  // Les homonymes (« Tomate » de la ferme et de la bibliothèque commune) sont la même culture.
  const trouvees = designes(dit, especes, true);
  if (trouvees[0] !== undefined) {
    const ids = new Set(trouvees.map((e) => e.id));
    return { nom: trouvees[0].nom, correspond: (e) => e !== null && ids.has(e) };
  }
  const varietes = [...plan.varietes].map(([id, v]) => ({ id, nom: v.nom, complet: `${plan.especes.get(v.especeId) ?? ''} ${v.nom}` }));
  const parNom = designes(dit, varietes, true);
  const choisies = parNom.length > 0 ? parNom : varietes.filter((v) => cleNom(v.complet) === cleNom(dit));
  if (choisies[0] === undefined) return `Je ne connais pas la culture « ${dit} ».`;
  if (new Set(choisies.map((v) => cleNom(v.complet))).size > 1) return `« ${dit} » peut être ${enumerer([...new Set(choisies.map((v) => v.complet))], 'ou')} : dites laquelle.`;
  const ids = new Set(choisies.map((v) => v.id));
  const especesDeVariete = new Set([...ids].flatMap((v) => plan.varietes.get(v)?.especeId ?? []));
  return { nom: choisies[0].complet, correspond: (_, v) => v !== null && ids.has(v), especesDeVariete };
}

/** Les mots d'une question, en planches, culture et jours ; ou la réponse qui dit ce qui n'est pas compris. */
export function comprendre(outil: NomQuestion, args: ArgsOutil, plan: PlanLu, contexte: ContexteOutil): Demande | ReponseOutil {
  const aujourdhui = contexte.aujourdhui as DateCalendaire;
  const periode = periodeDite(args.quand, args.quand === undefined ? aujourdhui : (contexte.jourDicte ?? aujourdhui), outil === 'total_recolte' ? 'passe' : 'futur');
  if (periode === null) return incomprise(`Je n’ai pas compris la date « ${args.quand ?? ''} ».`, aujourdhui);
  // « Où sont mes tomates ? » se demande pour toute la ferme, même devant une planche.
  const ici = outil === 'total_recolte' || (outil === 'ce_qu_il_y_a' && args.culture !== undefined) ? null : (contexte.ici ?? null);
  const lieu = lieuDit(args, plan, ici);
  if (typeof lieu === 'string') return incomprise(lieu, periode.du);
  const culture = args.culture === undefined ? null : cultureDite(args.culture, plan);
  if (typeof culture === 'string') return incomprise(culture, periode.du);
  return { lieu, culture, periode, aujourdhui };
}

/** Mots d'un traitement ; trop large plutôt que trop étroit : au pire, la réponse doute. */
const MOTS_TRAITEMENT = /^(trait|pulver|bouilli|cuivr|cupr|soufr|sulf|phyto|fongi|insectic|herbic|acaric|desherbant|purin|savon|huile|spinosad|pyreth|neem|bacill|kaolin|glyphosate|produits?$)/;
export function parleDeTraitement(phrase: string, produits: readonly string[]): boolean {
  const noms = new Set(produits.flatMap(motsDe).filter((m) => m.length >= 4));
  return motsDe(phrase).some((m) => MOTS_TRAITEMENT.test(m) || noms.has(m));
}

// ── Mots ─────────────────────────────────────────────────────────────────────────────────────

/** « a, b et c » ; au-delà de `max`, « a, b et 4 autres ». */
export function enumerer(noms: readonly string[], mot = 'et', max = 6): string {
  const montres = noms.length > max ? [...noms.slice(0, max - 1), `${String(noms.length - max + 1)} autres`] : noms;
  return montres.length < 2 ? (montres[0] ?? '') : `${montres.slice(0, -1).join(', ')} ${mot} ${montres.at(-1) ?? ''}`;
}

/** « 15/06 », avec l'année si ce n'est pas celle d'aujourd'hui. */
export const jourCourt = (date: string, aujourdhui: string): string => (date.slice(0, 4) === aujourdhui.slice(0, 4) ? jourMois(date) : `${jourMois(date)}/${date.slice(0, 4)}`);

export function quandDit({ periode: { du, au }, aujourdhui }: Pick<Demande, 'periode' | 'aujourdhui'>): string {
  if (du !== au) return `du ${jourCourt(du, aujourdhui)} au ${jourCourt(au, aujourdhui)}`;
  return du === aujourdhui ? 'aujourd’hui' : `le ${jourCourt(du, aujourdhui)}`;
}

export const nombreFrancais = (n: number): string => String(n).replace('.', ',');
/** Espace insécable : un nombre ne se coupe pas de son unité. */
export const avecUnite = (n: number, unite: string): string => `${nombreFrancais(n)}\u00a0${unite}`;

/** Au plus `max` lignes ; le reste est compté, jamais caché. */
export const plafonner = (lignes: readonly string[], quoi: string, max = 12): readonly string[] => (lignes.length <= max ? lignes : [...lignes.slice(0, max), `Et ${String(lignes.length - max)} ${quoi} de plus.`]);
