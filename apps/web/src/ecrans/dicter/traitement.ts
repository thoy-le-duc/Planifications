/**
 * T143b — un traitement dicté, dans CETTE base : la culture en place, le produit parmi les fiches de la ferme, la
 * dose, la surface, le délai avant récolte, et ce qui manque. Pur. Les règles sont celles du formulaire
 * (../aujourdhui/traitement/regles.ts, donnees.ts) : rien n'est recopié, le registre est le même.
 *
 * Jamais deviné : un produit approchant se choisit, une dose sans unité se demande, une quantité dite pour
 * plusieurs cultures attend « au total » ou « pour chaque culture ».
 */
import { avertissementDose, dateRecolteAutorisee, enVigueurDesTraitements, jourMois, repartirQuantite, surfaceEmplacements, type DateCalendaire, type TraitementLu } from '@planif/core';
import { cleNom, nomsNonRepris, quantitesNonReprises, rapprocherNom, uniteDite, type ActionProposee, type ProblemeDictee } from '@planif/core/dictee';
import type { UsageEphy } from '@planif/core/ephy';
import type { CultureEnPlace, ProduitUtilisable, SaisieDuTraitement } from '../aujourdhui/traitement/donnees.ts';
import { darPropose, enFrancais, ephyInconnu, lireJours, lireNombre, unitePorteeParSurface, usageAChoisir, usagesCultures, type EtatCatalogue } from '../aujourdhui/traitement/regles.ts';
import type { TraitementsDar } from '../aujourdhui/dar.ts';
import type { Alerte, Choix, Ligne, ProblemeLigne } from './analyse.ts';
import type { DonneesDictee } from './lecture.ts';

/** « Au total » ou « pour chaque culture », par quantité partagée. */
export type Repartition = 'total' | 'chacune';
export type Repartitions = ReadonlyMap<string, Repartition>;

/** Ce que l'utilisateur a tapé ou choisi sur la ligne ; null : ce qui est dit, ou proposé. */
export interface TraitementLigne {
  /** Même produit, même dose, même jour dits : une seule quantité, peut-être, pour plusieurs lignes. */
  readonly lot: string;
  readonly produitId: string | null;
  readonly dose: string | null;
  readonly unite: string | null;
  readonly surface: string | null;
  readonly cible: string | null;
  readonly operateur: string | null;
  readonly dar: string | null;
  readonly usage: number | null;
  /** Codes des planches dites où aucune culture dite n'est en place. */
  readonly horsCulture: readonly string[];
  /** Plantations pérennes de la culture dite, sans campagne : pas ajoutées d'office à côté d'une série, mais dites. */
  readonly aussi: readonly string[];
}

/** Une quantité totale dite pour plusieurs lignes. */
export interface Partage {
  readonly lot: string;
  /** « 2 kg de bouillie bordelaise ». */
  readonly quantite: string;
  readonly nombre: number;
  readonly choix: Repartition | null;
}

/** Ce que la ligne montre et laisse corriger. */
export interface TraitementMontre {
  readonly culture: { readonly cibleId: string; readonly emplacements: readonly Choix[] } | null;
  readonly cultures: readonly Choix[];
  readonly produitId: string;
  /** Les produits proches de ce qui est dit d'abord. */
  readonly produits: readonly Choix[];
  readonly dose: string;
  readonly unite: string;
  readonly surface: string;
  readonly cible: string;
  readonly operateur: string;
  readonly dar: string;
  readonly usages: readonly UsageEphy[];
  /** Le produit a un N° AMM : e-phy est à lire. */
  readonly ephy: 'inutile' | EtatCatalogue['sorte'];
  readonly partage: Partage | null;
  /** Une autre culture est peut-être traitée : le bouton pour l'ajouter est montré. */
  readonly autreEnPlace: boolean;
  /** 'AAAA-MM-JJ' ; null tant que le délai manque. */
  readonly recolteAutoriseeLe: string | null;
}

export interface ContexteTraitement {
  readonly d: DonneesDictee;
  readonly aujourdhui: string;
  readonly ephy?: EtatCatalogue;
  readonly repartitions?: Repartitions;
}

const EN_CHARGEMENT: EtatCatalogue = { sorte: 'chargement' };
const PROBLEMES_CULTURE_OU_LIEU: ReadonlySet<ProblemeDictee> = new Set<ProblemeDictee>([
  'espece_inconnue', 'variete_inconnue', 'culture_manquante', 'zone_inconnue', 'zone_manquante', 'planche_inconnue', 'planche_ambigue', 'rangs_sans_planche', 'emplacement_manquant',
  'rangs_est_ouest', 'planches_non_placees', 'trop_peu_de_planches', 'cote_ambigu', 'groupes_chevauches', 'rien_a_arracher',
]);

export function traitementDe(a: ActionProposee): TraitementLigne | null {
  if (a.type !== 'traiter') return null;
  const lot = JSON.stringify([cleNom(a.mots?.produit ?? ''), a.mots?.dose ?? null, uniteDite(a.mots?.doseUnite ?? ''), a.date]);
  return { lot, produitId: null, dose: null, unite: null, surface: null, cible: null, operateur: null, dar: null, usage: null, horsCulture: [], aussi: [] };
}

/** Le jour dont on lit les cultures : celui du traitement ; un jour à venir est refusé, aujourd'hui suffit. */
const jourLu = (date: string, aujourdhui: string): string => (date > aujourdhui ? aujourdhui : date);

/** Les jours dont les cultures en place sont à lire pour ces lignes ; [] : aucun traitement. */
export function joursTraites(actions: readonly { readonly type: string; readonly date: string }[], aujourdhui: string): readonly string[] {
  return [...new Set(actions.filter((a) => a.type === 'traiter').map((a) => jourLu(a.date, aujourdhui)))];
}

const culturesDuJour = (d: DonneesDictee, date: string, aujourdhui: string): readonly CultureEnPlace[] | undefined => d.phyto?.cultures.get(jourLu(date, aujourdhui));

function correspond(d: DonneesDictee, c: CultureEnPlace, l: Ligne): boolean {
  if (l.especeId === null) return true;
  const nom = d.bib.especes.find((e) => e.id === l.especeId)?.nom ?? '';
  const memeEspece = c.especeId === l.especeId || (nom !== '' && cleNom(nom) === cleNom(c.espece));
  return memeEspece && (l.varieteId === null || c.varieteId === null || c.varieteId === l.varieteId);
}

/**
 * Une ligne par culture en place : « sur E1 » avec des tomates et des fraises en fait deux. Une ligne dont la
 * culture ou le lieu reste à corriger, ou où rien ne pousse, reste telle quelle, bloquée. La première garde sa clé.
 */
export function eclater(d: DonneesDictee, lignes: readonly Ligne[], aujourdhui: string, nouvelleCle: () => number): readonly Ligne[] {
  return lignes.flatMap((l): readonly Ligne[] => {
    const { traitement: t } = l;
    if (t === null || l.cible !== null || l.aCorriger.some((p) => PROBLEMES_CULTURE_OU_LIEU.has(p))) return [l];
    const dites = new Set(l.emplacementIds);
    const toutes = (culturesDuJour(d, l.date, aujourdhui) ?? []).flatMap((c) => {
      if (!correspond(d, c, l)) return [];
      const ids = c.emplacements.map((e) => e.id).filter((id) => dites.size === 0 || dites.has(id));
      return dites.size > 0 && ids.length === 0 ? [] : [{ c, ids }];
    });
    // « Les fraises », sans lieu : celles suivies au plan ; une vieille plantation sans campagne est signalée, à ajouter.
    const suivies = dites.size === 0 ? toutes.filter((x) => x.c.cible !== null) : toutes;
    const trouvees = suivies.length > 0 ? suivies : toutes;
    const aussi = toutes.filter((x) => !trouvees.includes(x)).map((x) => libelleCultureEnPlace(x.c));
    if (trouvees.length === 0) return [l];
    const couvertes = new Set(trouvees.flatMap((x) => x.ids));
    const horsCulture = l.action.planchesNommees === true ? codesDe(d, l.emplacementIds.filter((id) => !couvertes.has(id))) : [];
    return trouvees.map(({ c, ids }, i) => ({ ...l, cle: i === 0 ? l.cle : nouvelleCle(), cible: c.cibleId, emplacementIds: ids, traitement: { ...t, horsCulture: i === 0 ? horsCulture : [], aussi: i === 0 ? aussi : [] } }));
  });
}

const codesDe = (d: DonneesDictee, ids: readonly string[]): readonly string[] => d.plantables.planches.filter((p) => ids.includes(p.id)).map((p) => p.code);

/** La culture choisie dans la liste : ses planches dites, ou toutes ; la surface et le délai se recalculent. */
export function choisirCulture(d: DonneesDictee, l: Ligne, cibleId: string, aujourdhui: string): Partial<Ligne> {
  const c = culturesDuJour(d, l.date, aujourdhui)?.find((x) => x.cibleId === cibleId);
  if (c === undefined || l.traitement === null) return {};
  const siennes = c.emplacements.map((e) => e.id);
  const dites = siennes.filter((id) => l.action.emplacementIds.includes(id));
  return {
    cible: cibleId,
    emplacementIds: dites.length > 0 ? dites : siennes,
    aCorriger: l.aCorriger.filter((p) => !PROBLEMES_CULTURE_OU_LIEU.has(p)),
    traitement: { ...l.traitement, surface: null, dar: null, usage: null, horsCulture: [], aussi: [] },
  };
}

/** Une ligne de plus pour le même traitement, dont la culture est à choisir. */
export const autreCulture = (l: Ligne, cle: number): Ligne => ({
  ...l,
  cle,
  cible: null,
  emplacementIds: [],
  aCorriger: [...l.aCorriger.filter((p) => !PROBLEMES_CULTURE_OU_LIEU.has(p)), 'culture_manquante'],
  traitement: l.traitement === null ? null : { ...l.traitement, dose: null, surface: null, dar: null, usage: null, horsCulture: [], aussi: [] },
});

// ── Dose et surface, vues ensemble ───────────────────────────────────────────────────────────

const uniteDe = (l: Ligne): string => l.traitement?.unite ?? uniteDite(l.action.mots?.doseUnite ?? '');

/** La surface dite, si elle ne vaut que pour cette ligne : « sur 200 m² » pour deux cultures ne dit la surface d'aucune. */
function surfaceDite(l: Ligne, lignes: readonly Ligne[]): number | 'partagee' | null {
  const s = l.action.mots?.surface ?? null;
  return s !== null && lignes.some((x) => x !== l && x.traitement?.lot === l.traitement?.lot && x.action.mots?.surface === s) ? 'partagee' : s;
}

function emplacementsDe(ctx: ContexteTraitement, l: Ligne): CultureEnPlace['emplacements'] {
  const c = culturesDuJour(ctx.d, l.date, ctx.aujourdhui)?.find((x) => x.cibleId === l.cible);
  return c?.emplacements.filter((e) => l.emplacementIds.includes(e.id)) ?? [];
}

function surfaceDe(ctx: ContexteTraitement, l: Ligne, lignes: readonly Ligne[]): string {
  const tapee = l.traitement?.surface ?? null;
  if (tapee !== null) return tapee;
  const dite = surfaceDite(l, lignes);
  if (dite === 'partagee') return '';
  const s = dite ?? surfaceEmplacements(emplacementsDe(ctx, l));
  return s > 0 ? enFrancais(s) : '';
}

export interface DoseLue {
  readonly texte: string;
  readonly partage: Partage | null;
  readonly aChoisir: boolean;
  /** La quantité totale ne peut pas être répartie, et pourquoi. */
  readonly message: string | null;
}

/** La dose de chaque ligne : tapée, dite, ou sa part de la quantité totale selon sa surface (« au total »). */
export function dosesDe(ctx: ContexteTraitement, lignes: readonly Ligne[]): ReadonlyMap<Ligne, DoseLue> {
  const doses = new Map<Ligne, DoseLue>();
  for (const l of lignes) {
    const { traitement: t } = l;
    if (t === null) continue;
    const dite = l.action.mots?.dose ?? null;
    const unite = uniteDe(l).trim();
    const texte = t.dose ?? (dite === null ? '' : enFrancais(dite));
    const duLot = lignes.filter((x) => x.traitement?.lot === t.lot);
    const memes = duLot.filter((x) => uniteDe(x).trim() === unite);
    if (dite === null || unite === '' || unitePorteeParSurface(unite) || duLot.length < 2 || memes.every((x) => x.traitement?.dose != null)) {
      doses.set(l, { texte, partage: null, aChoisir: false, message: null });
      continue;
    }
    const choix = ctx.repartitions?.get(t.lot) ?? null;
    const partage: Partage = { lot: t.lot, quantite: `${enFrancais(dite)} ${unite}${l.action.mots?.produit == null ? '' : ` de ${l.action.mots.produit}`}`, nombre: duLot.length, choix };
    if (t.dose !== null || choix === 'chacune') doses.set(l, { texte, partage, aChoisir: false, message: null });
    else if (choix === null) doses.set(l, { texte: '', partage, aChoisir: true, message: null });
    else {
      // Ce qui est tapé à la main sur une ligne se retire du total ; le reste se répartit.
      const aPartager = memes.filter((x) => x.traitement?.dose == null);
      const tapees = memes.reduce((n, x) => n + (x.traitement?.dose == null ? 0 : (lireNombre(x.traitement.dose) ?? 0)), 0);
      const reste = Number((dite - tapees).toFixed(9));
      const parts = repartirQuantite(reste, aPartager.map((x) => lireNombre(surfaceDe(ctx, x, lignes)) ?? 0));
      const part = parts?.[aPartager.indexOf(l)];
      const message = part !== undefined ? null : reste <= 0 ? `Les doses tapées dépassent les ${enFrancais(dite)} ${unite} dits : corrigez-les.` : 'Le total se répartit selon la surface : indiquez celle de chaque culture.';
      doses.set(l, { texte: part === undefined ? '' : enFrancais(part), partage, aChoisir: false, message });
    }
  }
  return doses;
}

// ── Une ligne ────────────────────────────────────────────────────────────────────────────────

function produitDe(produits: readonly ProduitUtilisable[], l: Ligne): { readonly produit: ProduitUtilisable | null; readonly proches: readonly string[]; readonly probleme: ProblemeLigne | null } {
  const choisi = produits.find((p) => p.id === l.traitement?.produitId);
  const dit = l.action.mots?.produit ?? null;
  const r = dit === null ? null : rapprocherNom(dit, produits.map((p) => ({ id: p.id, nom: p.nomCommercial })));
  const proches = r?.sorte === 'choix' ? r.ids : r?.sorte === 'unique' ? [r.id] : [];
  if (choisi !== undefined) return { produit: choisi, proches, probleme: null };
  // Choix effacé à la main, ou fiche archivée depuis : il se refait.
  if (l.traitement?.produitId != null) return { produit: null, proches, probleme: 'produit_a_choisir' };
  if (r === null) return { produit: null, proches, probleme: 'produit_manquant' };
  if (r.sorte === 'aucun') return { produit: null, proches, probleme: 'produit_inconnu' };
  const seul = r.sorte === 'unique' ? produits.find((p) => p.id === r.id) : undefined;
  return seul === undefined ? { produit: null, proches, probleme: 'produit_a_choisir' } : { produit: seul, proches, probleme: null };
}

const libelleCultureEnPlace = (c: CultureEnPlace): string => `${c.nom}${c.emplacements.length === 0 ? '' : ` (${c.emplacements.map((e) => e.code).join(', ')})`}`;
const libelleProduit = (p: ProduitUtilisable): string => `${p.nomCommercial}${p.bio ? ' · bio' : ''}`;

export interface AnalyseTraitement {
  readonly titre: string;
  readonly codes: readonly string[];
  readonly problemes: readonly ProblemeLigne[];
  readonly alertes: readonly Alerte[];
  readonly messages: readonly string[];
  readonly traitement: TraitementMontre;
  readonly saisie: SaisieDuTraitement | null;
}

/** Ce que le plan prévoit de récolter pendant le délai, ou le doute quand le délai manque. */
function surLaRecolte(c: CultureEnPlace, date: string, autorisee: string | null): { readonly message: string; readonly bloquee: boolean } | null {
  if (c.recolte === null || c.recolte.au < date) return null;
  const { du } = c.recolte;
  const prevue = du < date ? 'Récolte en cours au plan' : `Récolte prévue dès le ${jourMois(du)}`;
  if (autorisee === null) return { message: `${prevue} : sans le délai avant récolte, impossible de dire si elle reste permise.`, bloquee: false };
  return autorisee > (du < date ? date : du) ? { message: `${prevue} : interdite jusqu’au ${jourMois(autorisee)}.`, bloquee: true } : null;
}

export function analyserTraitement(ctx: ContexteTraitement, l: Ligne, lignes: readonly Ligne[], doses: ReadonlyMap<Ligne, DoseLue>): AnalyseTraitement {
  const { d, aujourdhui, ephy = EN_CHARGEMENT } = ctx;
  const t = l.traitement;
  const mots = l.action.mots;
  const cultures = culturesDuJour(d, l.date, aujourdhui);
  const culture = cultures?.find((c) => c.cibleId === l.cible) ?? null;
  const problemes: ProblemeLigne[] = [...l.aCorriger];
  const messages: string[] = [];
  const alertes: Alerte[] = [];

  if (cultures === undefined) problemes.push('cultures_en_lecture');
  else if (culture === null && !l.aCorriger.some((p) => PROBLEMES_CULTURE_OU_LIEU.has(p))) problemes.push('culture_introuvable');
  const emplacements = emplacementsDe(ctx, l);
  // Un traitement sans planche interdirait la récolte de toute la culture (T69).
  if (culture !== null && culture.emplacements.length > 0 && emplacements.length === 0) problemes.push('emplacement_manquant');
  if ((t?.horsCulture ?? []).length > 0) messages.push(`Rien de cette culture sur ${(t?.horsCulture ?? []).join(', ')} ce jour-là : pas compté.`);

  const aussi = (t?.aussi ?? []).filter((nom) => !lignes.some((x) => x !== l && x.cible !== null && cultures?.some((c) => c.cibleId === x.cible && libelleCultureEnPlace(c) === nom) === true));
  if (aussi.length > 0) messages.push(`Aussi en place, pas compté : ${aussi.join(', ')}. Ajoutez-la si elle a été traitée.`);

  const produits = d.phyto?.produits ?? [];
  const { produit, proches, probleme } = produitDe(produits, l);
  if (probleme !== null) problemes.push(probleme);

  const lue = doses.get(l) ?? { texte: '', partage: null, aChoisir: false, message: null };
  const unite = uniteDe(l);
  const dose = lireNombre(lue.texte);
  if (lue.message !== null) messages.push(lue.message);
  if (lue.aChoisir) problemes.push('repartition_a_choisir');
  else if (dose === null || dose <= 0) problemes.push('dose_manquante');
  if (unite.trim() === '') problemes.push('unite_manquante');
  if (dose !== null && produit !== null) {
    const trop = avertissementDose({ valeur: dose, unite }, produit.doseMaximale);
    if (trop !== null) messages.push(trop);
  }

  const texteSurface = surfaceDe(ctx, l, lignes);
  const surface = lireNombre(texteSurface);
  const dite = surfaceDite(l, lignes);
  if (culture !== null && (surface === null || surface <= 0)) problemes.push('surface_manquante');
  if (dite === 'partagee' && t?.surface === null) messages.push(`Vous avez dit ${enFrancais(mots?.surface ?? 0)} m² pour plusieurs cultures : indiquez la surface de chacune.`);
  const planches = surfaceEmplacements(emplacements);
  if (typeof dite === 'number' && t?.surface === null && planches > 0 && planches !== dite) messages.push(`Surface dite : ${enFrancais(dite)} m² ; ses planches font ${enFrancais(planches)} m².`);

  const cible = t?.cible ?? mots?.cible ?? '';
  if (cible.trim() === '') problemes.push('cible_manquante');

  // Délai avant récolte : e-phy pour CETTE culture, ou la fiche ; un doute se dit toujours.
  const catalogue = ephy.sorte === 'lu' ? ephy.catalogue : null;
  const parCulture = culture === null ? null : usagesCultures(catalogue, produit, [culture]);
  const usages = culture === null ? null : (parCulture?.get(culture.cibleId) ?? null);
  const inconnu = ephyInconnu(produit, ephy);
  const propose = culture === null ? '' : darPropose(produit, inconnu, usages);
  const dar = t?.dar ?? propose;
  const jours = lireJours(dar);
  const autorisee = produit === null || culture === null || jours === null ? null : dateRecolteAutorisee(l.date as DateCalendaire, jours);
  if (produit !== null && culture !== null) {
    if (jours === null) problemes.push('dar_manquant');
    if (inconnu) messages.push(ephy.sorte === 'echec' ? 'e-phy indisponible sur ce téléphone : vérifiez le délai avant récolte de cette culture, puis saisissez-le.' : 'Chargement d’e-phy… le délai avant récolte sera proposé dès qu’il est lu.');
    else if (usages === null) {
      if (t?.dar == null) messages.push(produit.numeroAmm === '' ? 'Délai avant récolte repris de votre fiche : sans N° AMM, e-phy ne peut pas le confirmer.' : 'N° AMM inconnu d’e-phy : délai avant récolte repris de votre fiche, à vérifier pour cette culture.');
    } else if (!usages.homologue) messages.push(`Produit non homologué sur cette culture dans e-phy (${culture.espece}) : vérifiez. Le délai avant récolte est à saisir.`);
    else if (usages.dar !== null && jours !== null && jours !== usages.dar) messages.push(`Délai saisi gardé : e-phy propose ${String(usages.dar)} j pour cette culture.`);
    const recolte = surLaRecolte(culture, l.date, autorisee);
    if (recolte !== null) messages.push(recolte.message);
    if (recolte?.bloquee === true) alertes.push('recolte_bloquee');
    if (autorisee !== null) messages.push(jours === 0 ? 'Aucun délai avant récolte (0 jour).' : `Récolte permise à partir du ${jourMois(autorisee)}.`);
    if (dejaNote(d.traitements, culture.cible === null ? null : culture.cibleId, produit.id, l)) {
      alertes.push('deja_fait');
      messages.push('Déjà noté ce jour-là, même produit et mêmes planches : valider en ajouterait un deuxième.');
    }
  }
  const { quantite } = l.action;
  if (quantite !== null) messages.push(`Quantité dite (${enFrancais(quantite)}${l.action.unite === null ? '' : ` ${l.action.unite}`}) : elle ne se note pas avec un traitement, seule la dose compte.`);

  const proche = new Set(proches);
  const parId = new Map(produits.map((p) => [p.id, p]));
  const ordonnes = [...proches.flatMap((id) => parId.get(id) ?? []), ...produits.filter((p) => !proche.has(p.id))];
  const choixCultures = [...(cultures ?? [])].sort((a, b) => Number(correspond(d, b, l)) - Number(correspond(d, a, l)));
  const operateur = t?.operateur ?? mots?.operateur ?? '';
  const nomDit = d.bib.especes.find((e) => e.id === l.especeId)?.nom ?? l.action.dit.variete ?? l.action.dit.espece;
  return {
    titre: `${culture?.nom ?? nomDit ?? 'Culture à choisir'}${produit === null ? '' : ` : ${produit.nomCommercial}`}`,
    codes: emplacements.map((e) => e.code),
    problemes,
    alertes,
    messages,
    traitement: {
      culture: culture === null ? null : { cibleId: culture.cibleId, emplacements: culture.emplacements.map((e) => ({ cle: e.id, libelle: e.code })) },
      cultures: choixCultures.map((c) => ({ cle: c.cibleId, libelle: libelleCultureEnPlace(c) })),
      produitId: produit?.id ?? '',
      produits: ordonnes.map((p) => ({ cle: p.id, libelle: libelleProduit(p) })),
      dose: lue.texte,
      unite,
      surface: texteSurface,
      cible,
      operateur,
      dar,
      usages: usageAChoisir(usages) ? (usages?.candidats ?? []) : [],
      ephy: produit === null || produit.numeroAmm === '' ? 'inutile' : ephy.sorte,
      partage: lue.partage,
      autreEnPlace: aussi.length > 0,
      recolteAutoriseeLe: autorisee,
    },
    saisie:
      produit === null || culture === null || jours === null || dose === null || surface === null
        ? null
        : { culture: culture.cible, emplacementIds: emplacements.map((e) => e.id), produit: { ...produit, delaiAvantRecolteJours: jours }, date: l.date, dose: { valeur: dose, unite: unite.trim() }, surfaceTraiteeM2: surface, cible, operateur },
  };
}

/** Le même traitement est-il déjà au registre : même culture, même jour, même produit, une planche au moins en commun ? */
function dejaNote({ traitements }: TraitementsDar, cibleId: string | null, produitId: string, l: Ligne): boolean {
  const vus = new Set(l.emplacementIds.map((e) => e.toLowerCase()));
  return enVigueurDesTraitements(traitements.filter((x) => x.date <= l.date || x.remplaceSorte !== null)).some(
    (x) => x.date === l.date && (x.cultureId ?? null) === cibleId && x.produitPhytoId === produitId.toLowerCase() && (vus.size === 0 || x.emplacementIds.length === 0 || x.emplacementIds.some((e) => vus.has(e.toLowerCase()))),
  );
}

/** Les traitements de la dictée, comme déjà au registre : une récolte de la même phrase voit leur délai. */
export function avecTraitementsDictes(lus: TraitementsDar, saisies: readonly SaisieDuTraitement[]): TraitementsDar {
  if (saisies.length === 0) return lus;
  const ajoutes = saisies.map((s, i): TraitementLu => {
    const { culture } = s;
    return {
      id: `dicte-${String(i)}`,
      date: s.date,
      horodatage: `${s.date}T00:00:00Z`,
      emplacementIds: s.emplacementIds,
      remplaceSorte: null,
      remplaceEvenementId: null,
      produitPhytoId: s.produit.id.toLowerCase(),
      recolteAutoriseeLe: dateRecolteAutorisee(s.date as DateCalendaire, s.produit.delaiAvantRecolteJours),
      cultureId: culture?.sorte === 'serie' ? culture.serieId : culture?.sorte === 'campagne' ? culture.campagneId : null,
    };
  });
  return { traitements: [...lus.traitements, ...ajoutes], noms: new Map([...lus.noms, ...saisies.map((s) => [s.produit.id.toLowerCase(), s.produit.nomCommercial] as const)]) };
}

// ── Ce qui est dit et n'est nulle part ───────────────────────────────────────────────────────

/** Tout ce que les lignes d'arrivée et les questions reprennent de la phrase ; les corrections s'y ajoutent. */
export function nonRepris(d: DonneesDictee, phrase: string, arrivee: readonly Ligne[], lignes: readonly Ligne[], questions: readonly string[], aujourdhui: string): readonly string[] {
  if (!arrivee.some((l) => l.traitement !== null)) return [];
  const toutes = [...arrivee, ...lignes];
  const zones = d.bib.hierarchie.zones;
  /** La zone d'une planche et celles qui la contiennent : « E1, dans la serre à légumes ». */
  const avecParentes = (id: string): readonly string[] => {
    const ids: string[] = [];
    for (let z = zones.find((x) => x.id === id); z !== undefined && !ids.includes(z.id); z = zones.find((x) => x.id === z.zoneParenteId)) ids.push(z.id);
    return ids.length === 0 ? [id] : ids;
  };
  const enPlace = joursTraites(toutes.map((l) => ({ type: l.action.type, date: l.date })), aujourdhui).flatMap((j) => d.phyto?.cultures.get(j) ?? []);
  const repris = toutes.flatMap((l) => {
    const { dit, mots, tache } = l.action;
    const c = enPlace.find((x) => x.cibleId === l.cible);
    const variete = (id: string | null | undefined) => d.bib.varietes.find((v) => v.id === id)?.nom;
    return [
      dit.espece, dit.variete, dit.zone, tache, mots?.produit, mots?.cible, mots?.operateur,
      d.bib.especes.find((e) => e.id === l.especeId)?.nom, variete(l.varieteId), c?.espece, variete(c?.varieteId),
      ...d.plantables.planches.filter((p) => l.emplacementIds.includes(p.id)).flatMap((p) => avecParentes(p.zoneId).map((z) => d.bib.zones.get(z))),
    ].flatMap((x) => (x == null || x === '' ? [] : [x]));
  });
  const varietes = new Set(enPlace.flatMap((c) => c.varieteId ?? []));
  const noms = [...d.bib.especes.map((e) => e.nom), ...d.bib.zones.values(), ...d.bib.varietes.filter((v) => varietes.has(v.id)).map((v) => v.nom)];
  const nombres = arrivee.flatMap(({ action: { mots, quantite } }) => [mots?.dose, mots?.surface, quantite]).flatMap((n) => n ?? []);
  return [...nomsNonRepris(phrase, [...repris, ...questions], noms), ...quantitesNonReprises(phrase, nombres)];
}
