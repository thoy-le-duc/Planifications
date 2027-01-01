/**
 * Traitements phyto (T52) : délai avant récolte (DAR), dose maximale, produits de la ferme et
 * registre. Pur : ni base, ni réseau, ni horloge ; ne lève jamais (sauf `dateRecolteAutorisee`
 * sur un DAR qui n'est pas un entier, que `validerProduitPhyto` refuse avant). Contrat :
 * ./test/contrat.ts.
 *
 * Le DAR est FIGÉ dans l'événement (`detail.recolteAutoriseeLe`, calculé par `detailTraitement`
 * au moment de la saisie) : l'interdiction de récolte et le registre se lisent dans les
 * traitements en vigueur, jamais dans le produit, que la ferme peut modifier ensuite.
 */
import { doseDepasse } from './bouillie.ts';
import { ajouterJours, estDateValide, type DateCalendaire } from '../dates/index.ts';
import type { DetailTraitement, Id, Instant, Quantite } from '../domaine/index.ts';
import { texteInterdit } from '../saisies/travaux.ts';
import { absent, colonnesConnues, echec, erreur, estObjet, extrait, id, json, lu, sansException, supprimeLe, type Lu, type Objet, type ResultatLigne } from '../saisies/lignes.ts';

// ── DAR ──────────────────────────────────────────────────────────────────────────────────────

/** DAR maximal accepté pour un produit (un an) : au-delà, une faute de frappe. */
export const DAR_MAX_JOURS = 365;

/** Premier jour où la récolte est permise : le jour du traitement + le DAR. */
export function dateRecolteAutorisee(date: DateCalendaire, delaiAvantRecolteJours: number): DateCalendaire {
  return ajouterJours(date, delaiAvantRecolteJours);
}

/** Produit tel que la saisie d'un traitement le lit. */
export interface ProduitPourTraitement {
  readonly id: string;
  readonly nomCommercial: string;
  readonly delaiAvantRecolteJours: number;
  readonly doseMaximale: Quantite | null;
}

export interface SaisieTraitement {
  readonly dose: Quantite;
  readonly surfaceTraiteeM2: number;
  readonly cible: string;
  /** Facultatif : '' quand personne n'est nommé. */
  readonly operateur: string | null;
}

/** Le détail d'un traitement fait le `date` avec `produit`, DAR figé. */
export function detailTraitement(produit: ProduitPourTraitement, saisie: SaisieTraitement, date: DateCalendaire): DetailTraitement {
  return {
    produitPhytoId: produit.id as Id<'ProduitPhyto'>,
    dose: { valeur: saisie.dose.valeur, unite: saisie.dose.unite.trim() },
    surfaceTraiteeM2: saisie.surfaceTraiteeM2,
    cible: saisie.cible.trim(),
    operateur: (saisie.operateur ?? '').trim(),
    recolteAutoriseeLe: dateRecolteAutorisee(date, produit.delaiAvantRecolteJours),
  };
}

// ── Lot : un même produit sur plusieurs cultures (T78) ───────────────────────────────────────

/** Une culture du lot : son id (série ou campagne), sa surface traitée, SON délai avant récolte. */
export interface CultureDuLot {
  readonly cultureId: string;
  readonly surfaceTraiteeM2: number;
  /** null : pas de DAR (non homologué ou absent d'E-Phy, Q47) ; le lot est refusé, rien n'est deviné. */
  readonly delaiAvantRecolteJours: number | null;
}

/** Ce qui est commun à toutes les cultures du lot. */
export interface CommunDuLot {
  readonly dose: Quantite;
  readonly cible: string;
  readonly operateur: string | null;
}

export interface DetailDuLot {
  readonly cultureId: string;
  readonly detail: DetailTraitement;
}

export type CodeErreurLot = 'lot_vide' | 'dar_manquant' | 'dar_invalide' | 'culture_en_double';

export type ResultatLotTraitement =
  | { readonly ok: true; readonly valeur: readonly DetailDuLot[] }
  | { readonly ok: false; readonly erreur: { readonly code: CodeErreurLot; readonly champ: string | null; readonly message: string } };

const refusLot = (code: CodeErreurLot, champ: string | null, message: string): ResultatLotTraitement => ({ ok: false, erreur: { code, champ, message } });

/**
 * Le détail de chaque culture d'un traitement fait le `date` avec `produit` sur plusieurs cultures
 * (T78) : un détail par culture, dans l'ordre, construit comme `detailTraitement` avec le DAR de
 * CETTE culture (jamais celui de la fiche ni d'une autre culture). Tout ou rien : lot vide, DAR
 * manquant ou invalide, culture en double → refus nommant la première culture fautive.
 * `date` : 'AAAA-MM-JJ' (jour du traitement, déjà validé par l'écran ou le serveur).
 */
export function detailsLotTraitement(produit: Omit<ProduitPourTraitement, 'delaiAvantRecolteJours'>, commun: CommunDuLot, date: string, cultures: readonly CultureDuLot[]): ResultatLotTraitement {
  if (cultures.length === 0) return refusLot('lot_vide', null, 'aucune culture cochée');
  const vues = new Set<string>();
  for (const c of cultures) {
    const cle = c.cultureId.toLowerCase();
    if (vues.has(cle)) return refusLot('culture_en_double', c.cultureId, 'la même culture est cochée deux fois');
    vues.add(cle);
    const dar = c.delaiAvantRecolteJours;
    if (dar === null) return refusLot('dar_manquant', c.cultureId, 'délai avant récolte manquant pour une culture');
    if (!Number.isSafeInteger(dar) || dar < 0 || dar > DAR_MAX_JOURS) {
      return refusLot('dar_invalide', c.cultureId, `délai avant récolte : jours entiers, de 0 à ${String(DAR_MAX_JOURS)}`);
    }
  }
  return {
    ok: true,
    valeur: cultures.map((c) => ({
      cultureId: c.cultureId,
      detail: detailTraitement(
        { id: produit.id, nomCommercial: produit.nomCommercial, doseMaximale: produit.doseMaximale, delaiAvantRecolteJours: c.delaiAvantRecolteJours ?? 0 },
        { dose: commun.dose, surfaceTraiteeM2: c.surfaceTraiteeM2, cible: commun.cible, operateur: commun.operateur },
        date as DateCalendaire,
      ),
    })),
  };
}

// ── Dose maximale ────────────────────────────────────────────────────────────────────────────

/** « 2,5 » : virgule décimale, sans zéros inutiles. */
function nombre(n: number): string {
  return String(n).replace('.', ',');
}

const memeUnite = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** La même unité se compare telle quelle, même inconnue ; sinon après conversion sûre (null : incomparables). */
const compare = (dose: Quantite, max: Quantite, volumeLHa: number | null): boolean | null => (memeUnite(dose.unite, max.unite) ? dose.valeur > max.valeur : doseDepasse(dose, max, volumeLHa));

/**
 * Dose face aux usages e-phy possibles d'UNE culture (T196, règle 4) ; `doses` : celle de l'usage choisi,
 * ou de tous les usages possibles. « Au-dessus » seulement si elle dépasse chacun d'eux ; si elle n'en
 * dépasse qu'une partie (ou qu'un autre ne se compare pas) : « vérifiez l'usage ». Jamais un refus.
 */
export function avertissementUsage(culture: string, dose: Quantite, doses: readonly (Quantite | null)[], volumeLHa: number | null): string | null {
  const dites = doses.map((d) => (d === null ? null : { d, depassee: compare(dose, d, volumeLHa) }));
  const depassees = dites.flatMap((x) => (x?.depassee === true ? [x.d] : []));
  const [premiere, ...autres] = depassees;
  if (premiere === undefined) return null;
  const ecrit = (q: Quantite): string => `${nombre(q.valeur)} ${q.unite.trim()}`;
  const toutes = depassees.length === doses.length;
  // La plus haute si toutes sont dépassées, sinon la plus basse des dépassées.
  const repere = autres.reduce((r, d) => (compare(toutes ? d : r, toutes ? r : d, volumeLHa) === true ? d : r), premiere);
  return toutes
    ? `${culture} : ${ecrit(dose)}, au-dessus de la dose maximale de l’usage e-phy (${ecrit(repere)}). Vérifiez avant de traiter.`
    : `${culture} : ${ecrit(dose)} dépasse la dose d’un des usages e-phy possibles (${ecrit(repere)}) : vérifiez l’usage.`;
}

/**
 * Dose au-dessus de la dose maximale déclarée (même unité, ou convertible sans doute possible, T196) :
 * un avertissement avec les deux chiffres ; sinon null. Jamais un refus.
 */
export function avertissementDose(dose: Quantite, doseMaximale: Quantite | null, volumeLHa: number | null = null): string | null {
  if (doseMaximale === null) return null;
  if (compare(dose, doseMaximale, volumeLHa) !== true) return null;
  return `Dose au-dessus de la dose maximale déclarée pour ce produit (${nombre(doseMaximale.valeur)} ${doseMaximale.unite.trim()}) : vous indiquez ${nombre(dose.valeur)} ${dose.unite.trim()}. Vérifiez avant de traiter.`;
}

export { calculerAVerser, formaterQuantite, type AVerser, type Cuve, type Cuves, type DemandeAVerser, type Grandeur } from './bouillie.ts';
export { repartirQuantite } from './repartition.ts';

// ── Surface ──────────────────────────────────────────────────────────────────────────────────

/** Somme des longueur × largeur (m²), au centième ; un emplacement sans largeur ne compte pas. */
export function surfaceEmplacements(emplacements: readonly { readonly longueurM: number; readonly largeurM: number | null }[]): number {
  // En dix-millièmes de m² entiers, puis arrondi au centième : pas de 0,04000000000000001.
  let total = 0;
  for (const e of emplacements) {
    if (e.largeurM === null || !Number.isFinite(e.largeurM) || !Number.isFinite(e.longueurM)) continue;
    total += Math.round(e.longueurM * e.largeurM * 10_000);
  }
  return Math.round(total / 100) / 100;
}

// ── Traitements en vigueur, interdiction de récolte ──────────────────────────────────────────

/** Événement de type traitement, tel que lu de la base locale. */
export interface TraitementLu {
  readonly id: string;
  readonly date: string;
  readonly horodatage: string;
  readonly emplacementIds: readonly string[];
  readonly remplaceSorte: 'correction' | 'annulation' | null;
  readonly remplaceEvenementId: string | null;
  readonly produitPhytoId: string;
  readonly recolteAutoriseeLe: string;
  /** Série ou campagne du traitement ; absente ou null sans culture. */
  readonly cultureId?: string | null;
}

/** Ce que la résolution des chaînes lit d'un événement. */
interface Maillon {
  readonly id: string;
  readonly horodatage: string;
  readonly remplaceSorte: 'correction' | 'annulation' | null;
  readonly remplaceEvenementId: string | null;
}

const instant = (h: string): number => {
  const t = Date.parse(h);
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
};

/** a est-il plus récent que b (horodatage, puis id) ? */
const plusRecent = (a: Maillon, b: Maillon): boolean => {
  const ta = instant(a.horodatage);
  const tb = instant(b.horodatage);
  return ta !== tb ? ta > tb : a.id > b.id;
};

/**
 * Événements en vigueur (même règle que la vue evenements_en_vigueur, T10g) : chaque chaîne
 * (l'origine, ses corrections, leurs annulations) qui contient une annulation n'a plus rien en
 * vigueur ; sinon la correction la plus récente (horodatage, puis id), à défaut l'origine. Un
 * parent absent de la liste : son id sert de clé de chaîne. Un cycle (données corrompues) n'a
 * rien en vigueur.
 */
export function enVigueurDesTraitements<E extends Maillon>(evenements: readonly E[]): E[] {
  const parId = new Map(evenements.map((e) => [e.id.toLowerCase(), e]));
  const origines = new Map<string, string | null>();
  const origineDe = (e: E): string | null => {
    const chemin: string[] = [];
    const vus = new Set<string>();
    let courant: E = e;
    let origine: string | null | undefined;
    for (;;) {
      const cle = courant.id.toLowerCase();
      origine = origines.get(cle);
      if (origine !== undefined) break;
      chemin.push(cle);
      vus.add(cle);
      const parentId = courant.remplaceEvenementId?.toLowerCase() ?? null;
      const parent = parentId === null ? undefined : parId.get(parentId);
      if (parent === undefined) {
        origine = parentId ?? cle;
        break;
      }
      if (vus.has(parent.id.toLowerCase())) {
        origine = null;
        break;
      }
      courant = parent;
    }
    for (const c of chemin) origines.set(c, origine);
    return origine;
  };
  const chaines = new Map<string, { annulee: boolean; correction: E | null; origine: E | null }>();
  for (const e of evenements) {
    const o = origineDe(e);
    if (o === null) continue;
    const c = chaines.get(o) ?? { annulee: false, correction: null, origine: null };
    if (e.remplaceSorte === 'annulation') c.annulee = true;
    else if (e.remplaceSorte === 'correction') {
      if (c.correction === null || plusRecent(e, c.correction)) c.correction = e;
    } else c.origine = e;
    chaines.set(o, c);
  }
  const resultat: E[] = [];
  for (const c of chaines.values()) {
    if (c.annulee) continue;
    const e = c.correction ?? c.origine;
    if (e !== null) resultat.push(e);
  }
  return resultat;
}

export interface InterdictionRecolte {
  readonly evenementId: string;
  readonly produitPhytoId: string;
  /** Date du traitement. */
  readonly dateTraitement: string;
  /** Premier jour où la récolte est permise. */
  readonly recolteAutoriseeLe: string;
  /**
   * T69 : les emplacements interdits quand l'interdiction est partielle (récolte de la culture
   * sans emplacement, ou dont une partie seulement des emplacements est sous délai) ; absent
   * quand toute la récolte est interdite.
   */
  readonly planches?: readonly string[];
}

/**
 * Traitement en vigueur qui interdit la récolte le `date`, du jour du traitement compris à
 * recolteAutoriseeLe exclue ; s'il y en a plusieurs, celui dont la date autorisée est la plus
 * tardive. null si la récolte est permise. Une seule règle pour Aujourd'hui, la 3D et le
 * registre (T69, Q46 : « on peut récolter les autres ») :
 *   - un traitement qui désigne des emplacements n'interdit que ceux-là : une récolte sur
 *     d'autres emplacements de la même culture est permise ; une récolte de sa culture
 *     (`cultureId`) sans emplacement est interdite, et `planches` nomme les emplacements traités ;
 *   - un traitement sans emplacement (kiwis, campagne sans occupation) interdit toute sa culture
 *     (série ou campagne `cultureId`).
 */
export function interdictionRecolte(traitements: readonly TraitementLu[], emplacementIds: readonly string[], date: string, cultureId: string | null = null): InterdictionRecolte | null {
  const culture = cultureId?.toLowerCase() ?? null;
  if ((emplacementIds.length === 0 && culture === null) || traitements.length === 0) return null;
  const vises = new Set(emplacementIds.map((e) => e.toLowerCase()));
  /** Emplacements interdits (casse ignorée) et, pour une récolte sans emplacement, tels qu'écrits. */
  const interdits = new Set<string>();
  const traites: string[] = [];
  let toute = false;
  let meilleur: TraitementLu | null = null;
  for (const t of enVigueurDesTraitements(traitements)) {
    if (!(t.date <= date && date < t.recolteAutoriseeLe)) continue;
    const memeCulture = culture !== null && typeof t.cultureId === 'string' && t.cultureId.toLowerCase() === culture;
    let touche = false;
    if (t.emplacementIds.length === 0) {
      touche = memeCulture;
      if (touche) toute = true;
    } else
      for (const e of t.emplacementIds) {
        const cle = e.toLowerCase();
        if (vises.size === 0 ? !memeCulture : !vises.has(cle)) continue;
        touche = true;
        if (!interdits.has(cle) && vises.size === 0) traites.push(e);
        interdits.add(cle);
      }
    if (!touche) continue;
    if (meilleur === null || t.recolteAutoriseeLe > meilleur.recolteAutoriseeLe || (t.recolteAutoriseeLe === meilleur.recolteAutoriseeLe && t.id > meilleur.id)) meilleur = t;
  }
  if (meilleur === null) return null;
  const i: InterdictionRecolte = { evenementId: meilleur.id, produitPhytoId: meilleur.produitPhytoId, dateTraitement: meilleur.date, recolteAutoriseeLe: meilleur.recolteAutoriseeLe };
  if (toute || interdits.size === vises.size) return i;
  if (vises.size === 0) return { ...i, planches: traites };
  // Dans l'ordre de la récolte, sans doublon.
  const planches: string[] = [];
  for (const e of emplacementIds) {
    if (!interdits.delete(e.toLowerCase())) continue;
    planches.push(e);
  }
  return { ...i, planches };
}

/** 'AAAA-MM-JJ' → 'JJ/MM'. */
export function jourMois(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

/**
 * « Récolte interdite jusqu’au 13/05 (Bouillie bordelaise, traité le 10/05) » ; avec les codes des
 * planches interdites (T69, interdiction partielle) : « Récolte interdite sur P3, P4 jusqu’au… ».
 */
export function texteInterdiction(interdiction: InterdictionRecolte, nomProduit: string, codes: readonly string[] = []): string {
  return `Récolte interdite ${codes.length > 0 ? `sur ${codes.join(', ')} ` : ''}jusqu’au ${jourMois(interdiction.recolteAutoriseeLe)} (${nomProduit}, traité le ${jourMois(interdiction.dateTraitement)})`;
}

// ── Produit phyto de la ferme ────────────────────────────────────────────────────────────────

/** Produit phyto écrit par un téléphone, validé. */
export interface ProduitPhytoEcrit {
  readonly id: Id<'ProduitPhyto'>;
  readonly fermeId: Id<'Ferme'>;
  readonly nomCommercial: string;
  readonly numeroAmm: string;
  readonly substanceActive: string;
  readonly delaiAvantRecolteJours: number;
  readonly utilisableEnBio: boolean;
  readonly doseMaximale: Quantite | null;
  readonly supprimeLe: Instant | null;
}

export const LIMITES_PRODUIT_PHYTO = {
  nomCaracteres: 200,
  ammCaracteres: 40,
  substanceCaracteres: 200,
  uniteCaracteres: 20,
  /** Comme traitement.dose.valeur (PLAFONDS_SAISIES). */
  doseMaximale: 100_000,
} as const;

const COLONNES_PRODUIT: ReadonlySet<string> = /* @__PURE__ */ new Set([
  'id',
  'ferme_id',
  'nom_commercial',
  'numero_amm',
  'substance_active',
  'delai_avant_recolte_jours',
  'utilisable_en_bio',
  'dose_maximale',
  'cree_le',
  'modifie_le',
  'supprime_le',
]);


function texte(v: unknown, champ: string, libelle: string, o: { readonly max: number; readonly nonVide: boolean }): Lu<string> {
  if (absent(v)) return o.nonVide ? echec(erreur('champ_manquant', champ, `${libelle} manquant`)) : lu('');
  if (typeof v !== 'string') return echec(erreur('champ_invalide', champ, `${libelle} : texte attendu`));
  const t = v.trim();
  if (o.nonVide && t === '') return echec(erreur('champ_manquant', champ, `${libelle} manquant`));
  if (t.length > o.max) return echec(erreur('trop_long', champ, `${libelle} : ${String(o.max)} caractères au plus`));
  if (texteInterdit(t)) return echec(erreur('champ_invalide', champ, `${libelle} : caractère invalide`));
  return lu(t);
}

function dar(v: unknown): Lu<number> {
  const champ = 'delai_avant_recolte_jours';
  if (absent(v)) return echec(erreur('champ_manquant', champ, 'délai avant récolte manquant'));
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) {
    return echec(erreur('champ_invalide', champ, 'délai avant récolte : nombre entier de jours, positif ou nul, attendu'));
  }
  if (v > DAR_MAX_JOURS) return echec(erreur('hors_bornes', champ, `délai avant récolte : ${String(DAR_MAX_JOURS)} jours au plus`));
  return lu(v);
}

function bio(v: unknown): Lu<boolean> {
  if (v === 0 || v === false) return lu(false);
  if (v === 1 || v === true) return lu(true);
  if (absent(v)) return echec(erreur('champ_manquant', 'utilisable_en_bio', 'utilisable en bio : oui ou non attendu'));
  return echec(erreur('champ_invalide', 'utilisable_en_bio', 'utilisable en bio : 0 ou 1 attendu'));
}

function doseMaximale(v: unknown): Lu<Quantite | null> {
  const champ = 'dose_maximale';
  if (absent(v)) return lu(null);
  const lue = json(v, champ, 'dose maximale');
  if (!lue.ok) return lue;
  const d = lue.valeur;
  if (d === null) return lu(null);
  if (!estObjet(d)) return echec(erreur('champ_invalide', champ, 'dose maximale : valeur et unité attendues'));
  const cle = Object.keys(d).find((c) => c !== 'valeur' && c !== 'unite');
  if (cle !== undefined) return echec(erreur('cle_inconnue', `${champ}.${extrait(cle)}`, `clé inconnue dans la dose maximale : ${extrait(cle)}`));
  const valeur = d.valeur;
  if (typeof valeur !== 'number' || !Number.isFinite(valeur) || valeur <= 0) {
    return echec(erreur('champ_invalide', `${champ}.valeur`, 'dose maximale : nombre positif attendu'));
  }
  if (valeur > LIMITES_PRODUIT_PHYTO.doseMaximale) {
    return echec(erreur('plafond_depasse', `${champ}.valeur`, `dose maximale au-delà du plafond (${String(LIMITES_PRODUIT_PHYTO.doseMaximale)} au plus)`));
  }
  const unite = texte(d.unite, `${champ}.unite`, 'unité de la dose maximale', { max: LIMITES_PRODUIT_PHYTO.uniteCaracteres, nonVide: true });
  if (!unite.ok) return unite;
  return lu({ valeur, unite: unite.valeur });
}

function lireProduit(l: Objet): Lu<ProduitPhytoEcrit> {
  const inconnue = colonnesConnues(l, COLONNES_PRODUIT);
  if (inconnue !== null) return echec(inconnue);
  const identifiant = id(l.id, 'id', 'identifiant du produit');
  if (!identifiant.ok) return identifiant;
  // ferme_id nul = la bibliothèque commune : le téléphone n'y écrit jamais.
  const ferme = id(l.ferme_id, 'ferme_id', 'ferme');
  if (!ferme.ok) return ferme;
  const nom = texte(l.nom_commercial, 'nom_commercial', 'nom commercial', { max: LIMITES_PRODUIT_PHYTO.nomCaracteres, nonVide: true });
  if (!nom.ok) return nom;
  const amm = texte(l.numero_amm, 'numero_amm', 'numéro AMM', { max: LIMITES_PRODUIT_PHYTO.ammCaracteres, nonVide: false });
  if (!amm.ok) return amm;
  const substance = texte(l.substance_active, 'substance_active', 'substance active', { max: LIMITES_PRODUIT_PHYTO.substanceCaracteres, nonVide: false });
  if (!substance.ok) return substance;
  const delai = dar(l.delai_avant_recolte_jours);
  if (!delai.ok) return delai;
  const b = bio(l.utilisable_en_bio);
  if (!b.ok) return b;
  const dose = doseMaximale(l.dose_maximale);
  if (!dose.ok) return dose;
  const suppression = supprimeLe(l.supprime_le);
  if (!suppression.ok) return suppression;
  return lu({
    id: identifiant.valeur as Id<'ProduitPhyto'>,
    fermeId: ferme.valeur as Id<'Ferme'>,
    nomCommercial: nom.valeur,
    numeroAmm: amm.valeur,
    substanceActive: substance.valeur,
    delaiAvantRecolteJours: delai.valeur,
    utilisableEnBio: b.valeur,
    doseMaximale: dose.valeur,
    supprimeLe: suppression.valeur,
  });
}

/**
 * Valide une ligne `produit_phyto` (format PowerSync, avec son `id` ; `dose_maximale` en texte
 * JSON ou en objet ; `utilisable_en_bio` en 0 / 1 ou booléen) et la rend validée, ou renvoie la
 * première règle violée.
 */
export function validerProduitPhyto(entree: unknown): ResultatLigne<ProduitPhytoEcrit> {
  return sansException(entree, lireProduit);
}

// ── Registre ─────────────────────────────────────────────────────────────────────────────────

export type ValeurRegistre = string | number | null;
export type LigneLocaleRegistre = Readonly<Record<string, ValeurRegistre>>;

/** Une ligne du registre phyto : un traitement en vigueur. */
export interface LigneRegistre {
  readonly evenementId: string;
  readonly date: string;
  /** Nom commercial du produit (même archivé). */
  readonly produit: string;
  readonly amm: string;
  readonly substanceActive: string;
  readonly bio: boolean;
  readonly dose: number;
  readonly uniteDose: string;
  readonly surfaceTraiteeM2: number;
  /** Codes des emplacements, triés, séparés par « , ». */
  readonly emplacements: string;
  /** « Espèce » ou « Espèce Variété » ; '' sans culture. */
  readonly culture: string;
  readonly cible: string;
  readonly operateur: string;
  readonly recolteAutoriseeLe: string;
}

/** Colonnes de registre-phyto.csv, en français, dans l'ordre. */
export const COLONNES_REGISTRE_PHYTO = [
  'date',
  'produit',
  'amm',
  'substance_active',
  'bio',
  'dose',
  'unite_dose',
  'surface_traitee_m2',
  'emplacements',
  'culture',
  'cible',
  'operateur',
  'recolte_autorisee_le',
] as const;

/** Tables lues par le registre. */
export const TABLES_REGISTRE_PHYTO = ['evenement', 'produit_phyto', 'emplacement', 'serie', 'campagne', 'plantation', 'occupation', 'espece', 'variete'] as const;

const chaine = (v: ValeurRegistre | undefined): string => (typeof v === 'string' ? v : '');
const chaineOuNul = (v: ValeurRegistre | undefined): string | null => (typeof v === 'string' && v !== '' ? v.toLowerCase() : null);

function lireJson(v: ValeurRegistre | undefined): unknown {
  if (typeof v !== 'string') return null;
  try {
    return JSON.parse(v) as unknown;
  } catch {
    return null;
  }
}

/** Traitement lu d'une ligne locale, avec son détail complet ; null si illisible. */
interface TraitementRegistre extends TraitementLu {
  readonly serieId: string | null;
  readonly campagneId: string | null;
  readonly dose: number;
  readonly uniteDose: string;
  readonly surfaceTraiteeM2: number;
  readonly cible: string;
  readonly operateur: string;
}

/** Une ligne `evenement` de type traitement, lue sans confiance (format de la base locale). */
export function traitementDeLigne(l: LigneLocaleRegistre): TraitementRegistre | null {
  if (l.type !== 'traitement' || typeof l.id !== 'string') return null;
  const d = lireJson(l.detail);
  if (!estObjet(d)) return null;
  const dose = estObjet(d.dose) ? d.dose : {};
  const date = chaine(l.date);
  const autorisee = typeof d.recolteAutoriseeLe === 'string' ? d.recolteAutoriseeLe : '';
  if (!estDateValide(date) || !estDateValide(autorisee) || typeof d.produitPhytoId !== 'string') return null;
  const emplacements = lireJson(l.emplacement_ids);
  const sorte = l.remplace_sorte === 'correction' || l.remplace_sorte === 'annulation' ? l.remplace_sorte : null;
  return {
    id: l.id,
    date,
    horodatage: chaine(l.horodatage),
    emplacementIds: Array.isArray(emplacements) ? emplacements.filter((e): e is string => typeof e === 'string') : [],
    remplaceSorte: sorte,
    remplaceEvenementId: chaineOuNul(l.remplace_evenement_id),
    produitPhytoId: d.produitPhytoId.toLowerCase(),
    recolteAutoriseeLe: autorisee,
    serieId: chaineOuNul(l.serie_id),
    campagneId: chaineOuNul(l.campagne_id),
    dose: typeof dose.valeur === 'number' ? dose.valeur : 0,
    uniteDose: typeof dose.unite === 'string' ? dose.unite : '',
    surfaceTraiteeM2: typeof d.surfaceTraiteeM2 === 'number' ? d.surfaceTraiteeM2 : 0,
    cible: typeof d.cible === 'string' ? d.cible : '',
    operateur: typeof d.operateur === 'string' ? d.operateur : '',
  };
}

type Tables = Readonly<Record<string, readonly LigneLocaleRegistre[] | undefined>>;

/**
 * Lignes parcourues entre deux arrêts (`yield`) des générateurs du registre : l'export (T63) rend
 * la main au fil à ces arrêts ; `lignesRegistrePhyto` les déroule d'une traite. Plus petit que le
 * paquet de l'export (1 024) : lire le détail JSON d'un traitement coûte ≈ 4 µs sous Node, et
 * 1 024 traitements d'affilée (3 à 5 ms) s'ajoutaient à une tranche de 8 ms presque pleine.
 */
const PAQUET_REGISTRE = 256;

/** Déroule un générateur d'une traite. */
function deroule<T>(g: Generator<void, T, undefined>): T {
  for (;;) {
    const r = g.next();
    if (r.done === true) return r.value;
  }
}

/** Lignes d'une table, de la ferme (et de la bibliothèque si `bibliotheque`), par id en minuscules. */
function* parId(tables: Tables, nom: string, fermeId: string, bibliotheque: boolean): Generator<void, Map<string, LigneLocaleRegistre>, undefined> {
  const m = new Map<string, LigneLocaleRegistre>();
  const lignes = tables[nom] ?? [];
  for (let i = 0; i < lignes.length; i++) {
    if (i % PAQUET_REGISTRE === PAQUET_REGISTRE - 1) yield;
    const l = lignes[i];
    if (l === undefined || typeof l.id !== 'string') continue;
    const f = l.ferme_id;
    if (f === fermeId || (bibliotheque && (f === null || f === undefined))) m.set(l.id.toLowerCase(), l);
  }
  return m;
}

/** Traitements de la ferme lus des lignes locales, par paquets (la lecture du détail JSON coûte). */
function* traitementsParPaquets(evenements: readonly LigneLocaleRegistre[], fermeId: string): Generator<void, TraitementRegistre[], undefined> {
  const r: TraitementRegistre[] = [];
  let i = 0;
  for (const l of evenements) {
    if (i++ % PAQUET_REGISTRE === PAQUET_REGISTRE - 1) yield;
    if (l.ferme_id !== fermeId || l.type !== 'traitement') continue;
    const t = traitementDeLigne(l);
    if (t !== null) r.push(t);
  }
  return r;
}

/** Traitements de la ferme lus des lignes locales (avant la résolution des chaînes). */
export function traitementsDeLaFerme(evenements: readonly LigneLocaleRegistre[], fermeId: string): TraitementRegistre[] {
  return deroule(traitementsParPaquets(evenements, fermeId));
}

/**
 * Le registre phyto de la ferme : une ligne par traitement EN VIGUEUR (sans les annulés ni les
 * remplacés), dans l'ordre (date, horodatage, id). Les autres fermes sont ignorées.
 */
export function lignesRegistrePhyto(tables: Tables, fermeId: string): LigneRegistre[] {
  return deroule(lignesRegistrePhytoParPaquets(tables, fermeId));
}

/**
 * `lignesRegistrePhyto` par paquets (T63) : le générateur s'arrête toutes les `PAQUET_REGISTRE`
 * lignes lues ou écrites, pour que l'export rende la main au fil entre deux paquets. D'une traite,
 * le registre de la ferme de T07 faisait la plus longue tâche de `construireArchive`.
 */
export function* lignesRegistrePhytoParPaquets(tables: Tables, fermeId: string): Generator<void, LigneRegistre[], undefined> {
  const traitements = enVigueurDesTraitements(yield* traitementsParPaquets(tables.evenement ?? [], fermeId));
  if (traitements.length === 0) return [];
  const produits = yield* parId(tables, 'produit_phyto', fermeId, true);
  const emplacements = yield* parId(tables, 'emplacement', fermeId, false);
  const series = yield* parId(tables, 'serie', fermeId, false);
  const campagnes = yield* parId(tables, 'campagne', fermeId, false);
  const plantations = yield* parId(tables, 'plantation', fermeId, false);
  const especes = yield* parId(tables, 'espece', fermeId, true);
  const varietes = yield* parId(tables, 'variete', fermeId, true);
  /** T143b : planche → plantations pérennes qui y sont ou y ont été ; pour un traitement sans série ni campagne. */
  const plantees = new Map<string, LigneLocaleRegistre[]>();
  if (traitements.some((t) => t.serieId === null && t.campagneId === null)) {
    for (const o of (yield* parId(tables, 'occupation', fermeId, false)).values()) {
      const planche = chaineOuNul(o.emplacement_id);
      if (planche !== null && chaineOuNul(o.plantation_id) !== null && chaineOuNul(o.supprime_le) === null) plantees.set(planche, [...(plantees.get(planche) ?? []), o]);
    }
  }
  const nomCulture = (especeId: ValeurRegistre | undefined, varieteId: ValeurRegistre | undefined): string => {
    const espece = chaine(especes.get(chaine(especeId).toLowerCase())?.nom);
    const variete = typeof varieteId === 'string' ? chaine(varietes.get(varieteId.toLowerCase())?.nom) : '';
    return [espece, variete].filter((x) => x !== '').join(' ');
  };
  const culture = (t: TraitementRegistre): string => {
    if (t.serieId !== null) {
      const s = series.get(t.serieId);
      return s === undefined ? '' : nomCulture(s.espece_id, s.variete_id);
    }
    if (t.campagneId !== null) {
      const c = campagnes.get(t.campagneId);
      const p = c === undefined ? undefined : plantations.get(chaine(c.plantation_id).toLowerCase());
      return p === undefined ? '' : nomCulture(p.espece_id, p.variete_id);
    }
    const noms = t.emplacementIds.flatMap((e) => plantees.get(e.toLowerCase()) ?? []).flatMap((o) => {
      const du = chaine(o.reel_du) || chaine(o.prevu_du);
      const au = chaine(o.reel_au) || chaine(o.prevu_au);
      const p = du <= t.date && (au === '' || au >= t.date) ? plantations.get(chaine(o.plantation_id).toLowerCase()) : undefined;
      return p === undefined ? [] : [nomCulture(p.espece_id, p.variete_id)];
    });
    return [...new Set(noms)].join(', ');
  };
  const tries = [...traitements].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.horodatage !== b.horodatage ? (a.horodatage < b.horodatage ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const lignes: LigneRegistre[] = [];
  for (let i = 0; i < tries.length; i++) {
    if (i % PAQUET_REGISTRE === PAQUET_REGISTRE - 1) yield;
    const t = tries[i];
    if (t === undefined) continue;
    const p = produits.get(t.produitPhytoId);
    const codes = t.emplacementIds
      .map((e) => chaine(emplacements.get(e.toLowerCase())?.code))
      .filter((c) => c !== '')
      .sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
    lignes.push({
      evenementId: t.id,
      date: t.date,
      produit: chaine(p?.nom_commercial),
      amm: chaine(p?.numero_amm),
      substanceActive: chaine(p?.substance_active),
      bio: p?.utilisable_en_bio === 1,
      dose: t.dose,
      uniteDose: t.uniteDose,
      surfaceTraiteeM2: t.surfaceTraiteeM2,
      emplacements: codes.join(', '),
      culture: culture(t),
      cible: t.cible,
      operateur: t.operateur,
      recolteAutoriseeLe: t.recolteAutoriseeLe,
    });
  }
  return lignes;
}

/** Une ligne du registre au format des CSV de l'export (bio en 0 / 1). */
export function ligneCsvRegistre(l: LigneRegistre): Readonly<Record<(typeof COLONNES_REGISTRE_PHYTO)[number], ValeurRegistre>> {
  return {
    date: l.date,
    produit: l.produit,
    amm: l.amm,
    substance_active: l.substanceActive,
    bio: l.bio ? 1 : 0,
    dose: l.dose,
    unite_dose: l.uniteDose,
    // 0 enregistré : surface inconnue, case vide comme à l’écran (T188, T192).
    surface_traitee_m2: l.surfaceTraiteeM2 > 0 ? l.surfaceTraiteeM2 : null,
    emplacements: l.emplacements,
    culture: l.culture,
    cible: l.cible,
    operateur: l.operateur,
    recolte_autorisee_le: l.recolteAutoriseeLe,
  };
}
