/**
 * Calculs du formulaire d'une série (T12). Fonctions pures : ni React, ni porte, ni objet Date.
 * Contrat : ./test/contrat.ts.
 *
 * Dates (T02, calculerDatesSerie), besoins (T05, besoinsSerie), conflits (T03, detecterConflits)
 * et alertes de rotation (T04, alertesRotation) viennent de @planif/core : ce fichier ne fait que
 * préparer leurs entrées (conversion au bord) et mettre leurs sorties en mots.
 */
import {
  ajouterJours,
  alertesRotation,
  besoinsSerie,
  calculerDatesSerie,
  detecterConflits,
  ECRITURES_MAX_PAR_LOT,
  lundiDeSemaine,
  nombreSemainesIso,
  semaineIso,
  type AlerteRotation,
  type Assolement,
  type DateCalendaire,
  type DatesSerie,
  type DelaisRetour,
  type Emplacement,
  type HierarchieParcellaire,
  type HistoriqueRotation,
  type Id,
  type ItineraireBesoins,
  type Occupation,
  type ParametresItineraire,
  type SorteConflit,
  type SorteEmplacement,
  type TypeAncreSerie,
  verifierDensiteSurEmplacement,
} from '@planif/core';
import { avecDensiteNotee, lirePlantsNotes } from '@planif/core/remplissage';
import { metresEnCause, NOMS_CONFLITS } from '../plan/calculs.ts';
import { encoreSur } from './encore.ts';
import { calculerRemplissage, lirePlants, type DensiteSaisie, type RemplissageCalcule } from './remplissage.ts';

// ── Bibliothèque lue (./donnees.ts) ──────────────────────────────────────────────────────────

export interface EspeceLue {
  readonly id: string;
  readonly nom: string;
  readonly familleId: string;
  readonly delais: DelaisRetour | null;
  /** T142 : se plante pour des années. */
  readonly perenne?: boolean;
}

export interface VarieteLue {
  readonly id: string;
  readonly especeId: string;
  readonly nom: string;
  /** Poids de mille graines en grammes, null si inconnu. */
  readonly pmgG: number | null;
  /** Taux de germination en %, null si inconnu. */
  readonly germination: number | null;
}

export interface FamilleLue {
  readonly id: string;
  readonly nom: string;
  readonly minimalAns: number;
  readonly conseilleAns: number;
}

export interface ItineraireLu {
  readonly id: string;
  readonly especeId: string;
  readonly varieteId: string | null;
  readonly nom: string;
  /** T168 : de la bibliothèque commune (ferme_id nul) : son rendement n'est qu'un ordre de grandeur. */
  readonly commun?: boolean;
  /** L'instantané tel qu'il est rangé (texte JSON) : la série le recopie sans y toucher. */
  readonly parametresTexte: string;
}

/** Planche ou gouttière (T51) qu'une série peut occuper, ou rang (T142) d'une plantation pérenne. */
export interface PlancheLue {
  readonly id: string;
  readonly code: string;
  /** 'planche' ou 'gouttiere' (T51) ; les rangs ne sont pas proposés. */
  readonly sorte: SorteEmplacement;
  /** T51 : pains (sacs, pots) d'une gouttière ; null pour une planche. */
  readonly nombrePains: number | null;
  readonly zoneId: string;
  readonly nomZone: string;
  readonly longueurM: number;
  /** Proposée dans « Ajouter une planche » ou « Ajouter une gouttière » (active, non supprimée). */
  readonly proposee: boolean;
  readonly emplacement: Emplacement;
}

export interface OccupationLue {
  readonly occupation: Occupation;
  readonly serieId: string | null;
  /** « Batavia Grenobloise », « Fraise »… */
  readonly libelle: string;
}

export interface SaisonLue {
  readonly id: string;
  readonly nom: string;
  readonly debut: string;
  readonly fin: string;
}

export interface Bibliotheque {
  readonly especes: readonly EspeceLue[];
  readonly varietes: readonly VarieteLue[];
  readonly familles: ReadonlyMap<string, FamilleLue>;
  readonly itineraires: readonly ItineraireLu[];
  /** Toutes les planches et gouttières de la ferme (non supprimées), triées par code. */
  readonly planches: readonly PlancheLue[];
  /** T142 : les rangs, triés par code ; seules les plantations pérennes s'y mettent. */
  readonly rangs?: readonly PlancheLue[];
  readonly zones: ReadonlyMap<string, string>;
  readonly saisons: readonly SaisonLue[];
  /** Occupations non supprimées, par emplacement. */
  readonly occupationsPar: ReadonlyMap<string, readonly OccupationLue[]>;
  readonly historique: HistoriqueRotation;
  readonly hierarchie: HierarchieParcellaire;
}

// ── Outils ───────────────────────────────────────────────────────────────────────────────────

const COLLATEUR = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });

export const comparerNoms = (a: string, b: string): number => COLLATEUR.compare(a, b);

/** Sans accents ni casse : « Mâche » → 'mache'. */
export function normaliser(texte: string): string {
  return texte
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

const deux = (n: number) => String(n).padStart(2, '0');

const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/** '2027-03-08' → '8 mars'. */
export function dateCourte(date: string): string {
  const [, m, j] = date.split('-');
  return `${String(Number(j))} ${MOIS_COURTS[Number(m) - 1] ?? ''}`;
}

/** Semaine ISO d'une date, au format d'un <input type="week"> : '2027-W14'. */
export function semaineDe(date: string): string {
  const s = semaineIso(date as DateCalendaire);
  return `${String(s.annee)}-W${deux(s.semaine)}`;
}

/** 'AAAA-Www' → lundi de cette semaine, ou null si la valeur n'est pas une semaine qui existe. */
export function lundiDe(semaine: string): DateCalendaire | null {
  const m = /^(\d{4})-W(\d{2})$/.exec(semaine);
  if (m === null) return null;
  const annee = Number(m[1]);
  const numero = Number(m[2]);
  if (annee < 2000 || annee > 2100 || numero < 1 || numero > nombreSemainesIso(annee)) return null;
  return lundiDeSemaine(annee, numero);
}

/** Années que le sélecteur de semaine propose (comme `lundiDe`). */
export const ANNEE_MIN = 2000;
export const ANNEE_MAX = 2100;

/** La semaine `ecart` semaines plus loin (passage d'année ISO compris), ou null hors des années proposées. */
export function semaineDecalee(semaine: string, ecart: number): string | null {
  const lundi = lundiDe(semaine);
  if (lundi === null) return null;
  const s = semaineIso(ajouterJours(lundi, ecart * 7));
  return s.annee < ANNEE_MIN || s.annee > ANNEE_MAX ? null : `${String(s.annee)}-W${deux(s.semaine)}`;
}

/** Les semaines ISO d'une année (52 ou 53), avec leur lundi. */
export function semainesDeLAnnee(annee: number): { readonly semaine: string; readonly numero: number; readonly lundi: DateCalendaire }[] {
  return Array.from({ length: nombreSemainesIso(annee) }, (_, i) => ({
    semaine: `${String(annee)}-W${deux(i + 1)}`,
    numero: i + 1,
    lundi: lundiDeSemaine(annee, i + 1),
  }));
}

/** Libellé d'une semaine 'AAAA-Www' : « S22 », « 31 mai 2027 » (lundi, mois court, année du lundi). */
export function libelleSemaine(semaine: string): { readonly numero: string; readonly lundi: string } | null {
  const lundi = lundiDe(semaine);
  if (lundi === null) return null;
  return { numero: `S${semaine.slice(6)}`, lundi: `${dateCourte(lundi)} ${lundi.slice(0, 4)}` };
}

/** Numéro de semaine ISO de 'AAAA-Www', ou null. */
function numeroSemaine(semaine: string): number | null {
  const m = /^\d{4}-W(\d{2})$/.exec(semaine);
  return m === null ? null : Number(m[1]);
}

/** « S10 · 8 mars ». */
export function libelleDate(date: string): string {
  return `S${deux(semaineIso(date as DateCalendaire).semaine)} · ${dateCourte(date)}`;
}

const NOMBRE = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
export const nombreLisible = (n: number): string => NOMBRE.format(n);

/** Saisie d'une longueur (« 12,5 ») → mètres, ou null si ce n'est pas un nombre. */
export function lireLongueur(saisie: string): number | null {
  const t = saisie.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Somme de longueurs en mètres, au centimètre près (pas de 0,30000000000000004). */
export function sommeLongueurs(longueurs: readonly number[]): number {
  return longueurs.reduce((s, l) => s + Math.round(l * 100), 0) / 100;
}

/** T51 : saisie d'un nombre de pains (« 30 ») → entier ≥ 0, ou null si ce n'en est pas un. */
export function lirePains(saisie: string): number | null {
  const t = saisie.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) ? n : null;
}

/** Objet JSON lu depuis un texte, ou null. */
export function objetJson(texte: string | null): Readonly<Record<string, unknown>> | null {
  if (texte === null) return null;
  try {
    const v = JSON.parse(texte) as unknown;
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// ── Culture ──────────────────────────────────────────────────────────────────────────────────

export interface ChoixCulture {
  readonly especeId: string;
  readonly varieteId: string | null;
  readonly nomEspece: string;
  readonly nomVariete: string | null;
}

export const libelleCulture = (c: Pick<ChoixCulture, 'nomEspece' | 'nomVariete'>): string =>
  c.nomVariete === null ? c.nomEspece : `${c.nomEspece} ${c.nomVariete}`;

/** Toutes les cultures de la bibliothèque : chaque espèce seule, puis avec chacune de ses variétés. */
export function culturesDe(bib: Bibliotheque): ChoixCulture[] {
  const r: ChoixCulture[] = [];
  const especes = [...bib.especes].sort((a, b) => comparerNoms(a.nom, b.nom));
  for (const e of especes) {
    r.push({ especeId: e.id, varieteId: null, nomEspece: e.nom, nomVariete: null });
    const varietes = bib.varietes.filter((v) => v.especeId === e.id).sort((a, b) => comparerNoms(a.nom, b.nom));
    for (const v of varietes) r.push({ especeId: e.id, varieteId: v.id, nomEspece: e.nom, nomVariete: v.nom });
  }
  return r;
}

const mots = (texte: string): string[] => normaliser(texte).split(/[^\p{L}\p{N}]+/u).filter((m) => m !== '');

/** Chaque mot tapé commence un mot de « espèce variété », sans accents ni casse. */
export function chercherCultures(cultures: readonly ChoixCulture[], recherche: string): ChoixCulture[] {
  const tapes = mots(recherche);
  if (tapes.length === 0) return [];
  return cultures.filter((c) => {
    const siens = mots(libelleCulture(c));
    return tapes.every((t) => siens.some((m) => m.startsWith(t)));
  });
}

// ── Itinéraire ───────────────────────────────────────────────────────────────────────────────

/** Itinéraires de la culture : ceux de la variété d'abord, puis ceux de l'espèce, par nom. */
export function itinerairesDe(bib: Bibliotheque, culture: Pick<ChoixCulture, 'especeId' | 'varieteId'>): ItineraireLu[] {
  return bib.itineraires
    .filter((i) => i.especeId === culture.especeId && (i.varieteId === null || i.varieteId === culture.varieteId))
    .sort((a, b) => (a.varieteId === null ? 1 : 0) - (b.varieteId === null ? 1 : 0) || (a.commun === true ? 1 : 0) - (b.commun === true ? 1 : 0) || comparerNoms(a.nom, b.nom) || (a.id < b.id ? -1 : 1));
}

/** La semaine `numero` est-elle dans la période d'usage (qui peut chevaucher l'an) ? */
function dansPeriode(parametres: Readonly<Record<string, unknown>> | null, numero: number): boolean {
  const p = parametres?.periodeUsage;
  if (typeof p !== 'object' || p === null) return false;
  const { semaineDebut: d, semaineFin: f } = p as Record<string, unknown>;
  if (typeof d !== 'number' || typeof f !== 'number') return false;
  return d <= f ? d <= numero && numero <= f : numero >= d || numero <= f;
}

/**
 * Itinéraire proposé au choix de la culture : le premier dont la période d'usage contient la
 * semaine visée ; à défaut, le premier.
 */
export function itinerairePropose(itineraires: readonly ItineraireLu[], semaine: string): ItineraireLu | null {
  const numero = numeroSemaine(semaine);
  const dedans = numero === null ? undefined : itineraires.find((i) => dansPeriode(objetJson(i.parametresTexte), numero));
  return dedans ?? itineraires[0] ?? null;
}

/** Mode de culture d'un instantané, ou null s'il est illisible. */
export function modeDe(parametres: Readonly<Record<string, unknown>> | null): ParametresItineraire['mode'] | null {
  const m = parametres?.mode;
  return m === 'semis_direct' || m === 'plant_maison' || m === 'plant_achete' ? m : null;
}

/** T51 : l'instantané se compte-t-il en contenants (trous par pain, sur des gouttières) ? */
export function enContenants(parametres: Readonly<Record<string, unknown>> | null): boolean {
  const d = parametres?.densite;
  return typeof d === 'object' && d !== null && (d as Readonly<Record<string, unknown>>).facon === 'contenants';
}

/** Ancre proposée au choix de la culture : la plantation, sauf en semis direct. */
export const ancreParDefaut = (mode: ParametresItineraire['mode'] | null): TypeAncreSerie => (mode === 'semis_direct' ? 'semis' : 'plantation');

/** Étape de T02 qui porte l'ancre. */
export function etapeDeLAncre(ancre: TypeAncreSerie, mode: ParametresItineraire['mode'] | null): keyof DatesSerie {
  if (ancre === 'debut_recolte') return 'debutRecolte';
  if (ancre === 'semis' && mode === 'plant_maison') return 'semisPepiniere';
  return 'miseEnPlace';
}

// ── Calcul complet ───────────────────────────────────────────────────────────────────────────

export interface EmplacementSaisi {
  readonly id: string;
  /** Texte du champ : mètres sur une planche ; sur une gouttière (T51), nombre de pains occupés. */
  readonly longueur: string;
  /** T144 : où la culture commence sur la planche (m) ; null ou absent : pas noté. */
  readonly positionM?: number | null;
}

/** T144 : ce qui s'enregistre sur un emplacement : mètres ou pains, et la position si elle tient. */
export interface PlaceCalculee {
  readonly id: string;
  readonly quantite: number;
  readonly positionM: number | null;
}

export interface Saisie {
  readonly culture: ChoixCulture | null;
  readonly itineraireId: string | null;
  /** Instantané recopié (texte JSON de l'itinéraire, ou celui de la série en modification). */
  readonly parametresTexte: string | null;
  readonly ancre: TypeAncreSerie;
  /** 'AAAA-Www'. */
  readonly semaine: string;
  /**
   * Ancre d'origine d'une série modifiée qui n'est pas un lundi (import) : gardée telle quelle
   * tant que la semaine et l'ancre ne sont pas touchées (T12b, N1). Sinon null : le lundi de `semaine`.
   */
  readonly ancreGardee: DateCalendaire | null;
  readonly emplacements: readonly EmplacementSaisi[];
  /** T144 : « j'ai 300 plants » : répartis sur `emplacements`, dans leur ordre. Vide : les longueurs saisies. */
  readonly plants?: string;
  /** T144 : ce que l'itinéraire ne dit pas (rangs, écartement), pour compter les plants. */
  readonly densite?: DensiteSaisie;
}

export interface ContexteCalcul {
  readonly bib: Bibliotheque;
  /** T144 : ce qui sera pris par ailleurs (lignes précédentes d'une dictée), par emplacement. */
  readonly enPlus?: ReadonlyMap<string, readonly OccupationLue[]>;
  /** Occupations de la série modifiée : ni en conflit avec elle-même, ni dans sa rotation. */
  readonly exclure: ReadonlySet<string>;
}

export interface BesoinAffiche {
  readonly cle: string;
  readonly valeur: number;
  readonly texte: string;
}

export interface ConflitAffiche {
  readonly sorte: SorteConflit;
  readonly emplacementId: string;
  readonly texte: string;
}

/** T157 : une planche choisie où une culture finie est peut-être encore ; un avertissement, pas un conflit. */
export interface EncoreAffiche {
  readonly emplacementId: string;
  readonly texte: string;
}

export interface AlerteAffichee {
  readonly niveau: 'rouge' | 'orange';
  readonly emplacementId: string;
  readonly code: string;
  readonly nomFamille: string;
  readonly annee: number;
  readonly lieu: string;
  readonly alerte: AlerteRotation;
}

export interface Calcul {
  readonly ancreDate: DateCalendaire | null;
  readonly dates: DatesSerie | null;
  /** Mètres de planche en tout (planches seulement). */
  readonly longueurTotale: number;
  /** T51 : pains occupés en tout (gouttières seulement). */
  readonly painsTotal: number;
  /** T51 : en contenants, plants (ou poquets) calculés par le cœur, que la série porte ; sinon null. */
  readonly nombrePlants: number | null;
  readonly besoins: readonly BesoinAffiche[];
  readonly conflits: readonly ConflitAffiche[];
  readonly alertes: readonly AlerteAffichee[];
  readonly aVerifier: readonly EncoreAffiche[];
  /** Saison qui contient la mise en place, ou null. */
  readonly saisonId: string | null;
  /** Ce qui manque pour enregistrer, ou null si tout est là. */
  readonly manque: string | null;
  /** T144 : ce qui s'écrit, un par morceau de planche. */
  readonly places: readonly PlaceCalculee[];
  /** T144 : l'aperçu, quand un nombre de plants est donné ; sinon null. */
  readonly remplissage: RemplissageCalcule | null;
}

const LIBELLES_BESOINS: Readonly<Record<string, (n: string) => string>> = {
  mottesEnPlace: (n) => `${n} mottes en place`,
  plants: (n) => `${n} plants`,
  poquets: (n) => `${n} poquets`,
  plantsACommander: (n) => `${n} plants à acheter`,
  mottesAPlanter: (n) => `${n} mottes à planter`,
  mottesASemer: (n) => `${n} mottes à semer`,
  graines: (n) => `${n} graines`,
  plaques: (n) => `${n} plaques`,
};

/** Les besoins qui contiennent la marge de sécurité : « marge comprise » le dit (T120). */
const AVEC_MARGE: ReadonlySet<string> = new Set(['graines', 'poidsDg', 'plantsACommander', 'mottesAPlanter', 'mottesASemer']);

function texteBesoin(cle: string, valeur: number, alveoles: number | null): string {
  if (cle === 'poidsDg') return `≈ ${nombreLisible(valeur / 10)} g de semences`;
  if (cle === 'plaques' && alveoles !== null) return `${nombreLisible(valeur)} plaques de ${String(alveoles)}`;
  const f = LIBELLES_BESOINS[cle];
  return f === undefined ? `${nombreLisible(valeur)} ${cle}` : f(nombreLisible(valeur));
}

const nombreOuNul = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Entrée de T05 depuis l'instantané et la variété (conversion au bord : mg, cm, %). */
export function entreeBesoins(p: Readonly<Record<string, unknown>>, variete: VarieteLue | undefined): ItineraireBesoins | null {
  const germination = variete?.germination ?? 100;
  const pmgMg = variete?.pmgG === null || variete?.pmgG === undefined ? null : Math.round(variete.pmgG * 1000);
  // T144 : la densité tapée pour compter les plants complète celle de l'itinéraire.
  const q = avecDensiteNotee(p) as unknown as ParametresItineraire;
  switch (q.mode) {
    case 'plant_maison':
      return {
        mode: 'plant_maison',
        densite: q.densite,
        grainesParMotte: q.grainesParMotte,
        plantsParMotte: q.plantsParMotte,
        germination,
        pertePepiniere: q.pertePepiniere,
        alveolesParPlaque: q.alveolesParPlaque,
        margeSecurite: q.margeSecurite,
        pmgMg,
      };
    case 'plant_achete':
      return { mode: 'plant_achete', densite: q.densite, margeSecurite: q.margeSecurite };
    case 'semis_direct': {
      const d = q.densite;
      if (d.facon === 'ecartement') {
        return { mode: 'semis_direct', facon: 'ecartement', densite: d, grainesParPoquet: q.grainesParPoquet ?? 1, germination, margeSecurite: q.margeSecurite, pmgMg };
      }
      if (d.facon === 'metre_lineaire') return { mode: 'semis_direct', facon: 'metre_lineaire', densite: d, margeSecurite: q.margeSecurite, pmgMg };
      if (d.facon === 'contenants') return { mode: 'semis_direct', facon: 'contenants', densite: d, germination, margeSecurite: q.margeSecurite, pmgMg };
      return {
        mode: 'semis_direct',
        facon: 'volee',
        densite: { facon: 'volee', largeurSemeeCm: d.largeurSemeeCm, doseMgParM2: Math.round(d.doseGParM2 * 1000) },
        margeSecurite: q.margeSecurite,
      };
    }
    default:
      return null;
  }
}

/** Besoins de T05 ; `etendue` : centimètres de planche, ou (T51, en contenants) nombre de pains. La fiche de la 3D (T119) les montre par ici aussi. */
export function besoins(p: Readonly<Record<string, unknown>>, variete: VarieteLue | undefined, etendue: number): BesoinAffiche[] {
  const entree = entreeBesoins(p, variete);
  if (entree === null || etendue <= 0) return [];
  let r: Readonly<Record<string, unknown>>;
  try {
    r = besoinsSerie(entree, etendue) as unknown as Readonly<Record<string, unknown>>;
  } catch {
    r = {};
  }
  // T144 : semis à la volée, au mètre : les plants dits, que la densité de l'itinéraire ne donne pas.
  const notes = lirePlantsNotes(p);
  if (notes?.nombre != null && notes.nombre > notes.sansPlace && !CLES_PLANTS.some((c) => typeof r[c] === 'number')) r = { ...r, plants: notes.nombre - notes.sansPlace };
  const alveoles = nombreOuNul(p.alveolesParPlaque);
  const liste: BesoinAffiche[] = [];
  for (const [cle, v] of Object.entries(r)) {
    if (cle === 'mode' || cle === 'facon' || typeof v !== 'number') continue;
    const marge = (nombreOuNul(p.margeSecurite) ?? 0) > 0 && AVEC_MARGE.has(cle) ? ' (marge comprise)' : '';
    liste.push({ cle, valeur: v, texte: `${texteBesoin(cle, v, alveoles)}${marge}` });
  }
  return liste;
}

function dates(p: Readonly<Record<string, unknown>>, ancre: TypeAncreSerie, date: DateCalendaire): DatesSerie | null {
  const mode = modeDe(p);
  if (mode === null || (ancre === 'semis' && mode === 'plant_achete')) return null;
  try {
    return calculerDatesSerie(p as unknown as ParametresItineraire, { type: ancre, date });
  } catch {
    return null;
  }
}

/**
 * Occupation proposée sur une planche (`quantite` en mètres) ou une gouttière (T51 : `quantite`
 * en pains), telle que T03 la compare aux autres.
 */
function occupationProposee(planche: PlancheLue, quantite: number, d: DatesSerie, positionM: number | null, rang: number): Occupation {
  return {
    id: `proposee-${String(rang)}-${planche.id}` as Id<'Occupation'>,
    fermeId: planche.emplacement.fermeId,
    supprimeLe: null,
    emplacementId: planche.emplacement.id,
    occupant: { sorte: 'serie', serieId: 'proposee' as Id<'Serie'> },
    place: planche.sorte === 'gouttiere' ? { unite: 'places', nombrePlaces: quantite } : { unite: 'longueur', longueurM: quantite },
    positionM,
    prevuDu: d.miseEnPlace,
    prevuAu: d.finRecolte,
    reel: null,
  };
}

/** Tout ce qui occupe une planche, hors la série modifiée ; les lignes précédentes d'une dictée comprises. */
const occupantsDe = (ctx: ContexteCalcul, id: string): readonly OccupationLue[] => {
  const siennes = ctx.bib.occupationsPar.get(id) ?? [];
  const autres = ctx.exclure.size === 0 ? siennes : siennes.filter((o) => !ctx.exclure.has(o.occupation.id));
  const plus = ctx.enPlus?.get(id);
  return plus === undefined ? autres : [...autres, ...plus];
};

/** `memeSerie` : les autres morceaux de la série sur cette planche (T144). */
function conflitsSur(ctx: ContexteCalcul, planche: PlancheLue, proposee: Occupation, memeSerie: readonly Occupation[]): ConflitAffiche[] {
  const autres = (ctx.bib.occupationsPar.get(planche.id) ?? []).filter((o) => !ctx.exclure.has(o.occupation.id));
  const toutes = [...autres.map((o) => o.occupation), ...memeSerie, proposee];
  const trouves = detecterConflits(planche.emplacement, toutes);
  const libelles = new Map(autres.map((o) => [o.occupation.id as string, o.libelle]));
  return trouves
    .filter((c) => c.occupations.includes(proposee.id))
    .map((c) => {
      const cultures = c.occupations.filter((id) => id !== proposee.id).map((id) => libelles.get(id) ?? 'Culture');
      const avec = cultures.length === 0 ? '' : ` : ${[...new Set(cultures)].join(', ')}`;
      const metres = metresEnCause(c, planche.emplacement, toutes);
      return { sorte: c.sorte, emplacementId: planche.id, texte: `${NOMS_CONFLITS[c.sorte]} sur ${planche.code}${avec}${metres === '' ? '' : ` (${metres})`}` };
    });
}

/** Les alertes ne dépendent ni du nombre de plants ni des longueurs : gardées le temps de cette lecture (T144, 240 planches). */
const alertesGardees = new WeakMap<Bibliotheque, Map<string, readonly AlerteAffichee[]>>();
function alertesSur(ctx: ContexteCalcul, culture: ChoixCulture, planche: PlancheLue, annee: number): readonly AlerteAffichee[] {
  if (ctx.exclure.size > 0) return chercherAlertes(ctx, culture, planche, annee);
  const gardees = alertesGardees.get(ctx.bib) ?? new Map<string, readonly AlerteAffichee[]>();
  alertesGardees.set(ctx.bib, gardees);
  const cle = `${culture.especeId}/${planche.id}/${String(annee)}`;
  const deja = gardees.get(cle) ?? chercherAlertes(ctx, culture, planche, annee);
  gardees.set(cle, deja);
  return deja;
}

function chercherAlertes(ctx: ContexteCalcul, culture: ChoixCulture, planche: PlancheLue, annee: number): AlerteAffichee[] {
  const espece = ctx.bib.especes.find((e) => e.id === culture.especeId);
  if (espece === undefined) return [];
  const famille = ctx.bib.familles.get(espece.familleId);
  const prevue = {
    espece: { id: espece.id as Id<'Espece'>, familleId: espece.familleId as Id<'Famille'>, delaisRetour: espece.delais },
    famille:
      famille === undefined
        ? null
        : { id: famille.id as Id<'Famille'>, delaiRetourMinimalAns: famille.minimalAns, delaiRetourConseilleAns: famille.conseilleAns },
  };
  const emplacement = ctx.bib.hierarchie.emplacements.find((e) => e.id === planche.id) ?? {
    id: planche.id as Id<'Emplacement'>,
    zoneId: planche.zoneId as Id<'Zone'>,
    remplace: [],
    sorte: planche.emplacement.sorte,
  };
  let trouvees: readonly AlerteRotation[];
  try {
    trouvees = alertesRotation(prevue, emplacement, annee, ctx.bib.historique, ctx.bib.hierarchie, ctx.exclure as ReadonlySet<Id<'Occupation'>>);
  } catch {
    return [];
  }
  return trouvees.flatMap((a) => {
    const premiere = a.lignes[0];
    if (premiere === undefined) return [];
    const lieu =
      premiere.lieu.sorte === 'zone'
        ? (ctx.bib.zones.get(premiere.lieu.zoneId) ?? 'une zone')
        : (ctx.bib.planches.find((p) => p.id === (premiere.lieu.sorte === 'emplacement' ? premiere.lieu.emplacementId : ''))?.code ?? 'un emplacement');
    return [
      {
        niveau: a.niveau,
        emplacementId: planche.id,
        code: planche.code,
        nomFamille: ctx.bib.familles.get(premiere.culture.familleId)?.nom ?? famille?.nom ?? 'Même famille',
        annee: premiere.annee,
        lieu,
        alerte: a,
      },
    ];
  });
}

/** Clés des besoins de T05 qui comptent les plants (ou poquets) en place, par ordre de préférence. */
const CLES_PLANTS = ['plants', 'poquets', 'mottesEnPlace'];

/** T51 : la façon de compter de l'itinéraire convient-elle aux emplacements choisis ? Ce qui ne va pas, sinon null. */
function sorteRefusee(parametres: Readonly<Record<string, unknown>>, contenants: boolean, sortes: readonly SorteEmplacement[]): string | null {
  for (const sorte of sortes) {
    if (contenants) {
      const e = verifierDensiteSurEmplacement(parametres as unknown as ParametresItineraire, sorte);
      if (e !== null) return `${e.message.charAt(0).toUpperCase()}${e.message.slice(1)}.`;
    } else if (sorte === 'gouttiere') {
      return 'Une gouttière se compte en trous par pain : choisis un itinéraire en contenants, ou une planche.';
    }
  }
  return null;
}

/** Tout ce que le formulaire affiche, recalculé à chaque changement de champ. */
export function calculer(ctx: ContexteCalcul, s: Saisie): Calcul {
  const parametres = objetJson(s.parametresTexte);
  const ancreDate = s.ancreGardee ?? lundiDe(s.semaine);
  const d = parametres === null || ancreDate === null ? null : dates(parametres, s.ancre, ancreDate);
  const contenants = enContenants(parametres);
  const parId = planchesParId(ctx.bib);
  const plants = lirePlants(s.plants);
  const choisies = plants === null ? [] : [...new Set(s.emplacements.map((e) => e.id))].flatMap((id) => parId.get(id) ?? []);
  const remplissage = plants === null || Number.isNaN(plants) || d === null || choisies.length === 0 ? null : calculerRemplissage(plants, s.densite ?? {}, parametres, choisies, (id) => occupantsDe(ctx, id), d);
  const saisis: readonly EmplacementSaisi[] = remplissage === null ? s.emplacements : remplissage.places.map((p) => ({ id: p.id, longueur: String(p.quantite), positionM: p.positionM }));
  const choisis = saisis.map((e) => ({ e, planche: parId.get(e.id) }));
  // Mètres sur une planche ; pains (entiers) sur une gouttière (T51).
  const quantites = choisis.map(({ e, planche }) => (planche?.sorte === 'gouttiere' ? lirePains(e.longueur) : lireLongueur(e.longueur)));
  const valides = quantites.every((q): q is number => q !== null && q > 0 && q <= 10_000);
  const positives = (sorte: SorteEmplacement) => choisis.flatMap(({ planche }, i) => {
    const q = quantites[i];
    return (planche?.sorte ?? 'planche') === sorte && q !== null && q !== undefined && q > 0 ? [q] : [];
  });
  const longueurTotale = sommeLongueurs(positives('planche'));
  const painsTotal = positives('gouttiere').reduce((t, n) => t + n, 0);
  const variete = s.culture?.varieteId == null ? undefined : ctx.bib.varietes.find((v) => v.id === s.culture?.varieteId);

  const conflits: ConflitAffiche[] = [];
  const alertes: AlerteAffichee[] = [];
  const aVerifier: EncoreAffiche[] = [];
  const positions = choisis.map(({ e }) => e.positionM ?? null);
  if (d !== null) {
    const annee = Number(d.miseEnPlace.slice(0, 4));
    const proposees = choisis.map(({ planche }, i): Occupation | null => {
      const q = quantites[i];
      if (planche === undefined || q == null || q <= 0) return null;
      // Une position qui ne tient plus dans la planche (longueur changée) n'est plus notée.
      if (positions[i] != null && Math.round((positions[i] ?? 0) * 100) + Math.round(q * 100) > Math.round(planche.longueurM * 100)) positions[i] = null;
      return occupationProposee(planche, q, d, positions[i] ?? null, i);
    });
    const vues = new Set<string>();
    choisis.forEach(({ planche }, i) => {
      if (planche === undefined) return;
      const proposee = proposees[i];
      // Remplie, une planche n'a pas de conflit : seule la place libre est prise.
      if (proposee != null && remplissage === null) {
        const memeSerie = proposees.filter((o): o is Occupation => o !== null && o !== proposee && o.emplacementId === proposee.emplacementId);
        const siens = conflitsSur(ctx, planche, proposee, memeSerie);
        // Nouvelle place déjà prise : le conflit se dit, la position ne s'écrit pas : jamais un tronçon posé sur un autre.
        if (ctx.exclure.size === 0 && siens.some((c) => c.sorte === 'chevauchement')) positions[i] = null;
        conflits.push(...siens.filter((c) => !conflits.some((x) => x.texte === c.texte)));
      }
      if (!vues.has(planche.id)) {
        const texte = encoreSur(planche.code, occupantsDe(ctx, planche.id), { du: d.miseEnPlace, au: d.finRecolte }, d.miseEnPlace);
        if (texte !== null) aVerifier.push({ emplacementId: planche.id, texte });
      }
      if (s.culture !== null && !vues.has(planche.id)) alertes.push(...alertesSur(ctx, s.culture, planche, annee));
      vues.add(planche.id);
    });
  }

  const listeBesoins =
    parametres === null || s.culture === null ? [] : besoins(parametres, variete, contenants ? painsTotal : Math.round(longueurTotale * 100));
  const calcules = contenants ? (CLES_PLANTS.map((c) => listeBesoins.find((b) => b.cle === c)).find((b) => b !== undefined)?.valeur ?? null) : null;
  // T144 : le nombre dit, pas celui de pains pleins.
  const nombrePlants = contenants && remplissage !== null && remplissage.plants > 0 ? remplissage.plants : calcules;
  const sortes = choisis.flatMap(({ planche }) => (planche === undefined ? [] : [planche.sorte]));
  const refusee = parametres === null ? null : sorteRefusee(parametres, contenants, sortes);
  const lieu = contenants ? 'gouttière' : 'planche';
  const saison = d === null ? undefined : ctx.bib.saisons.find((x) => x.debut <= d.miseEnPlace && d.miseEnPlace <= x.fin);
  const manque =
    s.culture === null
      ? 'Choisis une culture.'
      : s.itineraireId === null || parametres === null
        ? 'Choisis un itinéraire.'
        : ancreDate === null
          ? 'Choisis une semaine.'
          : d === null
            ? 'Cet itinéraire ne permet pas cette ancre.'
            : s.emplacements.length === 0
              ? `Ajoute une ${lieu}.`
              : (refusee ??
                manqueDesPlants(plants, remplissage) ??
                (!valides
                  ? contenants
                    ? 'Donne un nombre de pains entier à chaque gouttière.'
                    : 'Donne une longueur à chaque planche.'
                  : contenants && (nombrePlants === null || nombrePlants <= 0)
                    ? 'Le nombre de plants ne se calcule pas : vérifie les trous par pain de l’itinéraire.'
                    : null));
  return {
    ancreDate,
    dates: d,
    longueurTotale,
    painsTotal,
    nombrePlants,
    besoins: listeBesoins,
    conflits,
    alertes,
    aVerifier,
    saisonId: saison?.id ?? null,
    manque,
    places: choisis.map(({ e }, i) => ({ id: e.id, quantite: quantites[i] ?? 0, positionM: positions[i] ?? null })),
    remplissage,
  };
}

/** T144 : ce qui empêche d'enregistrer un remplissage. */
function manqueDesPlants(plants: number | null, r: RemplissageCalcule | null): string | null {
  if (plants === null) return null;
  if (Number.isNaN(plants) || r === null) return 'Donne un nombre de plants entier, 1 000 000 au plus.';
  if (r.manque.length > 0) return r.manque.includes('ecartement') ? 'Donne l’écartement pour compter les plants.' : r.manque.includes('rangs') ? 'Donne le nombre de rangs pour compter les plants.' : 'Donne les plants par pain pour compter.';
  if (r.places.length === 0) return 'Aucun plant ne rentre sur ces planches à ces dates.';
  // La série et ses places partent en un seul envoi.
  return r.places.length >= ECRITURES_MAX_PAR_LOT ? `Trop de planches pour une seule série : ${String(ECRITURES_MAX_PAR_LOT - 1)} au plus. Fais-en deux.` : null;
}

const index = new WeakMap<Bibliotheque, ReadonlyMap<string, PlancheLue>>();
export function planchesParId(bib: Bibliotheque): ReadonlyMap<string, PlancheLue> {
  const fait = index.get(bib) ?? new Map(bib.planches.map((p) => [p.id, p]));
  index.set(bib, fait);
  return fait;
}

/** Assolement local → Assolement de T01 (null si illisible). */
export function versAssolement(l: Readonly<Record<string, string | number | null>>): Assolement | null {
  const zone = typeof l.zone_id === 'string' ? l.zone_id : null;
  const emplacement = typeof l.emplacement_id === 'string' ? l.emplacement_id : null;
  const nature = l.nature;
  if (nature !== 'prevu' && nature !== 'passe_saisi' && nature !== 'passe_importe') return null;
  const cible = zone !== null ? { sorte: 'zone' as const, zoneId: zone as Id<'Zone'> } : emplacement !== null ? { sorte: 'emplacement' as const, emplacementId: emplacement as Id<'Emplacement'> } : null;
  if (cible === null || typeof l.famille_id !== 'string') return null;
  return {
    id: String(l.id) as Id<'Assolement'>,
    fermeId: String(l.ferme_id) as Id<'Ferme'>,
    supprimeLe: null,
    saisonId: String(l.saison_id) as Id<'Saison'>,
    cible,
    familleId: l.famille_id as Id<'Famille'>,
    especeId: typeof l.espece_id === 'string' ? (l.espece_id as Id<'Espece'>) : null,
    nature,
  } as Assolement;
}
