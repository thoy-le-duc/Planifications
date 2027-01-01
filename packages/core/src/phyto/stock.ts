/**
 * Stock de produits de traitement (T195) : le reste de chaque produit, et les règles d'une ligne
 * `mouvement_produit_phyto`. Pur. Contrat : ./test/contrat-stock.ts.
 *
 * Le stock est la somme des mouvements, moins ce que les traitements EN VIGUEUR ont pris : la
 * consommation se calcule, elle ne s'écrit pas. Annulé, corrigé ou redaté, un traitement fait suivre le
 * stock de lui-même, et deux téléphones qui ont les mêmes lignes ont le même reste. En entiers :
 * microlitres ou microgrammes.
 */
import type { DateCalendaire } from '../dates/index.ts';
import type { Id, Quantite } from '../domaine/index.ts';
import { instantNormalise } from '../saisies/formats.ts';
import { absent, colonnesConnues, date, echec, erreur, id, INSTANT_MAX, INSTANT_MIN, lu, sansException, valeurParmi, type Lu, type Objet, type ResultatLigne } from '../saisies/lignes.ts';
import { texteInterdit } from '../saisies/travaux.ts';
import { calculerAVerser } from './bouillie.ts';
import { enVigueurDesTraitements, traitementsDeLaFerme, type LigneLocaleRegistre } from './index.ts';

export const UNITES_STOCK_PHYTO = ['L', 'kg'] as const;
export type UniteStockPhyto = (typeof UNITES_STOCK_PHYTO)[number];

export const MOTIFS_MOUVEMENT_PHYTO = ['achat', 'perte', 'inventaire', 'annulation'] as const;
export type MotifMouvementPhyto = (typeof MOTIFS_MOUVEMENT_PHYTO)[number];

export interface MouvementPhytoLu {
  readonly id: string;
  readonly produitPhytoId: string;
  readonly date: string;
  /** En `unite` : achat > 0, perte < 0, inventaire = quantité comptée (≥ 0), annulation = 0. */
  readonly quantite: number;
  readonly unite: UniteStockPhyto;
  readonly motif: MotifMouvementPhyto;
  /** Instant de saisie sur le téléphone. */
  readonly creeLe: string;
  /** Mouvement désigné : si et seulement si motif = 'annulation'. */
  readonly mouvementAnnuleId: string | null;
}

/** Un événement de traitement, tel qu'écrit au journal (chaînes de correction comprises). */
export interface TraitementStock {
  readonly id: string;
  readonly horodatage: string;
  readonly date: string;
  readonly remplaceSorte: 'correction' | 'annulation' | null;
  readonly remplaceEvenementId: string | null;
  readonly produitPhytoId: string;
  readonly dose: Quantite;
  /** 0 : inconnue. */
  readonly surfaceTraiteeM2: number;
}

/** Place dans l'ordre du calcul : la date, puis l'instant de saisie, puis l'identifiant. */
export interface RangStock {
  readonly date: string;
  readonly instant: number;
  readonly id: string;
}

export interface StockProduit {
  readonly produitPhytoId: string;
  readonly unite: UniteStockPhyto;
  /** µL ou µg ; négatif permis. */
  readonly reste: number;
  /** D'où part le calcul : le dernier inventaire, sinon le premier mouvement. Un traitement d'avant ne compte pas. */
  readonly base: RangStock;
  /** Ids des traitements en vigueur, postérieurs à la base, non décomptés. */
  readonly nonComptes: readonly string[];
  /** Ids des mouvements dans l'autre unité. */
  readonly mouvementsNonComptes: readonly string[];
}

// ── Calcul ───────────────────────────────────────────────────────────────────────────────────

/** Un instant illisible passe avant tous les autres. « 2027-03-10 08:30:00.000000Z » (PowerSync) est lu comme avec un T. */
function instantDe(texte: string): number {
  const t = Date.parse(texte.replace(' ', 'T'));
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
}

function comparer(a: RangStock, b: RangStock): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.instant !== b.instant) return a.instant < b.instant ? -1 : 1;
  return a.id === b.id ? 0 : a.id < b.id ? -1 : 1;
}

/** Litres ou kilos (six décimales au plus) → µL ou µg, sans erreur de virgule flottante. */
const enMicro = (quantite: number, unite: UniteStockPhyto): number => Math.round(quantite * 1_000_000) * (unite === 'L' ? 1 : 1_000);

/** Pourquoi la quantité d'un traitement ne se calcule pas ; 'grandeur' : des kilos contre un stock en litres, ou l'inverse. */
export type RaisonNonCompte = 'unite' | 'dose' | 'surface' | 'volume' | 'grandeur';

/** Ce qu'un traitement prend au stock, en µL ou µg ; sinon pourquoi on ne sait pas. */
export function consommationPhyto(t: Pick<TraitementStock, 'dose' | 'surfaceTraiteeM2'>, unite: UniteStockPhyto): number | RaisonNonCompte {
  const r = calculerAVerser({ dose: t.dose, surfacesM2: [t.surfaceTraiteeM2], volumeLHa: null, cuveL: null });
  if (r.sorte !== 'calcul') return r.sorte;
  return (r.grandeur === 'volume') === (unite === 'L') ? r.produit : 'grandeur';
}

interface Mouvement {
  readonly m: MouvementPhytoLu;
  readonly rang: RangStock;
}

/** Instant de la saisie d'ORIGINE : une correction garde celui du traitement qu'elle corrige. */
function origineDe(t: TraitementStock, parId: ReadonlyMap<string, TraitementStock>): TraitementStock {
  const vus = new Set<TraitementStock>();
  let courant = t;
  while (courant.remplaceEvenementId !== null && !vus.has(courant)) {
    vus.add(courant);
    const parent = parId.get(courant.remplaceEvenementId.toLowerCase());
    if (parent === undefined) break;
    courant = parent;
  }
  return courant;
}

/** Une ligne par produit qui a au moins un mouvement non annulé. */
export function calculerStockPhyto({ mouvements, traitements }: { readonly mouvements: readonly MouvementPhytoLu[]; readonly traitements: readonly TraitementStock[] }): readonly StockProduit[] {
  const cibles = new Map(mouvements.map((m) => [m.id.toLowerCase(), m]));
  const annules = new Set<MouvementPhytoLu>();
  for (const m of mouvements) {
    if (m.motif !== 'annulation' || m.mouvementAnnuleId === null) continue;
    const cible = cibles.get(m.mouvementAnnuleId.toLowerCase());
    if (cible !== undefined && cible.motif !== 'annulation' && cible.produitPhytoId.toLowerCase() === m.produitPhytoId.toLowerCase()) annules.add(cible);
  }

  const parProduit = new Map<string, Mouvement[]>();
  for (const m of cibles.values()) {
    if (m.motif === 'annulation' || annules.has(m)) continue;
    const produit = m.produitPhytoId.toLowerCase();
    const rang: RangStock = { date: m.date, instant: instantDe(m.creeLe), id: m.id.toLowerCase() };
    const siens = parProduit.get(produit);
    if (siens === undefined) parProduit.set(produit, [{ m, rang }]);
    else siens.push({ m, rang });
  }

  const stocks = new Map<string, { readonly unite: UniteStockPhyto; readonly base: RangStock; reste: number; readonly nonComptes: string[]; readonly mouvementsNonComptes: readonly string[] }>();
  for (const [produit, liste] of parProduit) {
    const tries = liste.sort((a, b) => comparer(a.rang, b.rang));
    const premier = tries[0];
    if (premier === undefined) continue;
    const { unite } = premier.m;
    const comptes = tries.filter((x) => x.m.unite === unite);
    const depart = comptes.reduce((garde, x, i) => (x.m.motif === 'inventaire' ? i : garde), 0);
    let reste = 0;
    for (const x of comptes.slice(depart)) reste += enMicro(x.m.quantite, unite);
    stocks.set(produit, {
      unite,
      base: comptes[depart]?.rang ?? premier.rang,
      reste,
      nonComptes: [],
      mouvementsNonComptes: tries.filter((x) => x.m.unite !== unite).map((x) => x.m.id),
    });
  }
  if (stocks.size === 0) return [];

  const parId = new Map(traitements.map((t) => [t.id.toLowerCase(), t]));
  for (const t of enVigueurDesTraitements(traitements)) {
    const s = stocks.get(t.produitPhytoId.toLowerCase());
    // La date suffit le plus souvent : sur des années de traitements, peu sont à lire plus loin.
    if (s === undefined || t.date < s.base.date) continue;
    const origine = origineDe(t, parId);
    if (comparer({ date: t.date, instant: instantDe(origine.horodatage), id: origine.id.toLowerCase() }, s.base) <= 0) continue;
    const pris = consommationPhyto(t, s.unite);
    if (typeof pris === 'number') s.reste -= pris;
    else s.nonComptes.push(t.id);
  }
  return [...stocks].map(([produitPhytoId, s]) => ({ produitPhytoId, ...s }));
}

/** Un traitement fait ce jour-là et saisi maintenant est-il déjà compris dans la base du calcul (le dernier inventaire) ? */
export function dejaDansLeStock(s: StockProduit, jour: string, maintenant: number): boolean {
  // Le même jour, l'heure de la saisie départage ; au même instant, le traitement vient après.
  return jour < s.base.date || (jour === s.base.date && maintenant < s.base.instant);
}

/** Les traitements de la ferme (lignes `evenement` de la base locale), pour `calculerStockPhyto`. */
export function traitementsPourStock(evenements: readonly LigneLocaleRegistre[], fermeId: string): TraitementStock[] {
  return traitementsDeLaFerme(evenements, fermeId).map((t) => ({
    id: t.id,
    horodatage: t.horodatage,
    date: t.date,
    remplaceSorte: t.remplaceSorte,
    remplaceEvenementId: t.remplaceEvenementId,
    produitPhytoId: t.produitPhytoId,
    dose: { valeur: t.dose, unite: t.uniteDose },
    surfaceTraiteeM2: t.surfaceTraiteeM2,
  }));
}

/** « 4,52 L », « 0 L », « −0,48 L », toujours dans l'unité du stock, sans arrondi. */
export function formaterStockPhyto(micro: number, unite: UniteStockPhyto): string {
  const chiffres = unite === 'L' ? 6 : 9;
  const texte = String(Math.abs(micro)).padStart(chiffres + 1, '0');
  const entier = texte.slice(0, -chiffres);
  const decimales = texte.slice(-chiffres).replace(/0+$/, '');
  return `${micro < 0 ? '−' : ''}${entier}${decimales === '' ? '' : `,${decimales}`} ${unite}`;
}

// ── Ligne mouvement_produit_phyto ────────────────────────────────────────────────────────────

export const LIMITES_MOUVEMENT_PHYTO = { quantite: 1_000_000, decimales: 6, lotCaracteres: 100, noteCaracteres: 500 } as const;

/** Mouvement écrit par un téléphone, validé ; `creeLe` : l'instant du téléphone, tel quel. */
export interface MouvementPhytoEcrit {
  readonly id: Id<'MouvementProduitPhyto'>;
  readonly fermeId: Id<'Ferme'>;
  readonly produitPhytoId: Id<'ProduitPhyto'>;
  readonly date: DateCalendaire;
  readonly quantite: number;
  readonly unite: UniteStockPhyto;
  readonly motif: MotifMouvementPhyto;
  readonly mouvementAnnuleId: Id<'MouvementProduitPhyto'> | null;
  readonly numeroLot: string | null;
  readonly note: string | null;
  readonly creeLe: string;
}

const COLONNES_MOUVEMENT: ReadonlySet<string> = /* @__PURE__ */ new Set(['id', 'ferme_id', 'produit_phyto_id', 'date', 'quantite', 'unite', 'motif', 'mouvement_annule_id', 'numero_lot', 'note', 'cree_le']);

/** Six décimales au plus, sur l'écriture la plus courte du nombre (« 1e-7 » en a sept). */
function tropDeDecimales(q: number): boolean {
  const [mantisse = '', exposant = '0'] = String(q).split('e');
  return (mantisse.split('.')[1]?.length ?? 0) - Number(exposant) > LIMITES_MOUVEMENT_PHYTO.decimales;
}

function quantiteDe(v: unknown, motif: MotifMouvementPhyto): Lu<number> {
  const refus = (message: string) => echec<number>(erreur('champ_invalide', 'quantite', message));
  if (absent(v)) return echec(erreur('champ_manquant', 'quantite', 'quantité manquante'));
  if (typeof v !== 'number' || !Number.isFinite(v)) return refus('quantité : un nombre attendu');
  if (Math.abs(v) >= LIMITES_MOUVEMENT_PHYTO.quantite) return echec(erreur('plafond_depasse', 'quantite', 'quantité trop grande (moins de 1 000 000 attendu)'));
  if (tropDeDecimales(v)) return refus('quantité : six chiffres après la virgule au plus');
  if (motif === 'achat' && v <= 0) return refus('achat : une quantité au-dessus de zéro attendue');
  if (motif === 'perte' && v >= 0) return refus('perte : une quantité négative attendue');
  if (motif === 'inventaire' && v < 0) return refus('quantité comptée : zéro ou plus attendu');
  if (motif === 'annulation' && v !== 0) return refus('annulation : quantité nulle attendue');
  return lu(v === 0 ? 0 : v);
}

function texteFacultatif(v: unknown, champ: string, libelle: string, max: number): Lu<string | null> {
  if (absent(v)) return lu(null);
  if (typeof v !== 'string') return echec(erreur('champ_invalide', champ, `${libelle} : texte attendu`));
  const t = v.trim();
  if (t.length > max) return echec(erreur('trop_long', champ, `${libelle} : ${String(max)} caractères au plus`));
  if (texteInterdit(t)) return echec(erreur('champ_invalide', champ, `${libelle} : caractère invalide`));
  return lu(t === '' ? null : t);
}

function creeLeDe(v: unknown): Lu<string> {
  if (absent(v)) return echec(erreur('champ_manquant', 'cree_le', 'heure de la saisie manquante'));
  const iso = instantNormalise(v);
  if (iso === null || typeof v !== 'string') return echec(erreur('champ_invalide', 'cree_le', 'heure de la saisie illisible'));
  const t = Date.parse(iso);
  return t < INSTANT_MIN || t > INSTANT_MAX ? echec(erreur('hors_bornes', 'cree_le', 'heure de la saisie hors de 2000 … 2100')) : lu(v);
}

function lireMouvement(l: Objet): Lu<MouvementPhytoEcrit> {
  const inconnue = colonnesConnues(l, COLONNES_MOUVEMENT);
  if (inconnue !== null) return echec(inconnue);
  const identifiant = id(l.id, 'id', 'identifiant du mouvement');
  if (!identifiant.ok) return identifiant;
  const ferme = id(l.ferme_id, 'ferme_id', 'ferme');
  if (!ferme.ok) return ferme;
  const produit = id(l.produit_phyto_id, 'produit_phyto_id', 'produit');
  if (!produit.ok) return produit;
  const jour = date(l.date, 'date', 'date');
  if (!jour.ok) return jour;
  const unite = valeurParmi(l.unite, UNITES_STOCK_PHYTO, 'unite', 'unité');
  if (!unite.ok) return unite;
  const motif = valeurParmi(l.motif, MOTIFS_MOUVEMENT_PHYTO, 'motif', 'motif');
  if (!motif.ok) return motif;
  const quantite = quantiteDe(l.quantite, motif.valeur);
  if (!quantite.ok) return quantite;
  let annule: string | null = null;
  if (motif.valeur === 'annulation') {
    const cible = id(l.mouvement_annule_id, 'mouvement_annule_id', 'mouvement annulé');
    if (!cible.ok) return cible;
    if (cible.valeur === identifiant.valeur) return echec(erreur('incoherent', 'mouvement_annule_id', 'une annulation ne s’annule pas elle-même'));
    annule = cible.valeur;
  } else if (!absent(l.mouvement_annule_id)) return echec(erreur('incoherent', 'mouvement_annule_id', 'seule une annulation désigne un autre mouvement'));
  const lot = texteFacultatif(l.numero_lot, 'numero_lot', 'numéro de lot', LIMITES_MOUVEMENT_PHYTO.lotCaracteres);
  if (!lot.ok) return lot;
  const note = texteFacultatif(l.note, 'note', 'note', LIMITES_MOUVEMENT_PHYTO.noteCaracteres);
  if (!note.ok) return note;
  const creeLe = creeLeDe(l.cree_le);
  if (!creeLe.ok) return creeLe;
  return lu({
    id: identifiant.valeur as Id<'MouvementProduitPhyto'>,
    fermeId: ferme.valeur as Id<'Ferme'>,
    produitPhytoId: produit.valeur as Id<'ProduitPhyto'>,
    date: jour.valeur,
    quantite: quantite.valeur,
    unite: unite.valeur,
    motif: motif.valeur,
    mouvementAnnuleId: annule as Id<'MouvementProduitPhyto'> | null,
    numeroLot: lot.valeur,
    note: note.valeur,
    creeLe: creeLe.valeur,
  });
}

/** Valide une ligne `mouvement_produit_phyto` (format PowerSync, avec son `id`), ou rend la première règle violée. */
export function validerMouvementProduitPhyto(entree: unknown): ResultatLigne<MouvementPhytoEcrit> {
  return sansException(entree, lireMouvement);
}
