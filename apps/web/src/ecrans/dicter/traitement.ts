/**
 * T143b — un traitement dicté, dans CETTE base : la culture en place, le produit parmi les fiches de la ferme, la
 * dose, la surface, le délai avant récolte, et ce qui manque. Pur. Les règles sont celles du formulaire
 * (../aujourdhui/traitement/regles.ts, donnees.ts) : rien n'est recopié, le registre est le même.
 *
 * Jamais deviné : un produit approchant se choisit, une dose sans unité se demande, une quantité dite pour
 * plusieurs cultures attend « au total » ou « pour chaque culture ».
 */
import { avertissementDose, dateRecolteAutorisee, enVigueurDesTraitements, interdictionRecolte, jourMois, repartirQuantite, surfaceEmplacements, type DateCalendaire, type TraitementLu } from '@planif/core';
import { associerDoses, cleNom, dosesSansUnite, entendu, estGenerique, estSurface, memeQuantite, motsDe, nomsNonRepris, numeroPlanche, partiesProduit, partoutDit, planchesDansPhrase, produitsNonRepris, quantitesDites, quantitesNonReprises, rapprocherNom, uniteDite, zoneEntendue, type ActionProposee, type ProblemeDictee } from '@planif/core/dictee';
import type { UsageEphy } from '@planif/core/ephy';
import type { CultureEnPlace, ProduitUtilisable, SaisieDuTraitement } from '../aujourdhui/traitement/donnees.ts';
import { darPropose, enFrancais, ephyInconnu, libelleProduit, lireJours, lireNombre, sansSurface, unitePorteeParSurface, usageAChoisir, usagesCultures, type EtatCatalogue } from '../aujourdhui/traitement/regles.ts';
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
  /** La dose dite pour un mélange (« 2 kg/ha ») : on ne sait pas de quel produit. */
  readonly doseDuMelange: string | null;
  /** Ce que l'assistant a rendu et qui ne se retrouve pas dans la phrase : vidé, à remplir. */
  readonly nonEntendus: readonly string[];
  /** Ce que la phrase dit à la place (« 2 kg 500 »). */
  readonly phraseDit: string | null;
  /** Une surface est dite, et aucune ligne ne la porte : elle ne se remplace pas par celle des planches. */
  readonly surfaceDite: string | null;
  /** Les mots du produit entendus, quand l'assistant a complété le nom (« decis » pour « Decis Protech »). */
  readonly produitDit: string | null;
  /** Culture rendue par l'assistant et jamais dite : proposée, à confirmer. */
  readonly cultureAConfirmer: boolean;
  /** Numéros des planches dites, quand la zone ne l'est pas : elles se cherchent là où pousse la culture. */
  readonly numeros: readonly number[] | null;
  /** Aucun lieu dit : choisi ensuite (une zone, ou 'partout'). */
  readonly zoneChoisie: string | null;
  /** Les zones entre lesquelles choisir ; [] : rien à demander. */
  readonly zonesPossibles: readonly string[];
  /** Ce que le code a déduit du lieu ou de la dose, à dire. */
  readonly deductions: readonly string[];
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
  /** Culture jamais dite, à confirmer : son nom. */
  readonly aConfirmer: string | null;
  /** « Dans quelle zone ? » : les réponses ; [] : rien à demander. */
  readonly zones: readonly Choix[];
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
  return { lot, produitId: null, dose: null, unite: null, surface: null, cible: null, operateur: null, dar: null, usage: null, horsCulture: [], aussi: [], doseDuMelange: null, nonEntendus: [], phraseDit: null, surfaceDite: null, produitDit: null, cultureAConfirmer: false, numeros: null, zoneChoisie: null, zonesPossibles: [], deductions: [] };
}

/** Un produit de plus sur les mêmes planches : sa dose est à indiquer. */
function avecProduit(l: Ligne, produit: string, cle: number, choisi: string | null, doseDuMelange: string | null): Ligne {
  if (l.traitement === null || l.action.mots === undefined) return l;
  const action: ActionProposee = { ...l.action, mots: { ...l.action.mots, produit, dose: null } };
  const t = traitementDe(action);
  return t === null ? l : { ...l, cle, action, traitement: { ...t, produitId: choisi, unite: l.traitement.unite, surface: l.traitement.surface, cible: l.traitement.cible, operateur: l.traitement.operateur, horsCulture: l.traitement.horsCulture, aussi: l.traitement.aussi, surfaceDite: l.traitement.surfaceDite, cultureAConfirmer: l.traitement.cultureAConfirmer, deductions: l.traitement.deductions, doseDuMelange } };
}

// ── N'est gardé que ce qui est entendu ───────────────────────────────────────────────────────

/** Le nom de produit tel que dit. Un nom que l'assistant complète n'est gardé que si le reste dit ne désigne qu'une fiche, celle-là. */
function produitEntendu(dit: string, phrase: string, noms: readonly string[]): { readonly nom: string; readonly dit: string | null } | null {
  const e = entendu(dit, phrase);
  if (e.entier) return { nom: dit, dit: null };
  if (e.texte === '') return null;
  const mots = (t: string): readonly string[] => motsDe(t);
  const dits = mots(e.texte);
  // Les fiches archivées comptent : « decis » peut parler de l'ancienne.
  const portent = noms.filter((n) => dits.every((m) => mots(n).includes(m)));
  const [seule] = portent;
  const complete = seule !== undefined && portent.length === 1 && cleNom(seule) === cleNom(dit) && dits.some((m) => m.length > 3 && !estGenerique(m)) && mots(dit).every((m) => dits.includes(m) || (m.length > 1 && !/\d/.test(m)));
  return complete ? { nom: dit, dit: e.texte } : { nom: e.texte, dit: null };
}

/**
 * Une valeur de l'assistant n'est préremplie que si elle se retrouve dans la phrase. Sinon le champ est vide, à
 * remplir, comme si elle n'avait pas été rendue : dose, unité, surface, produit, cible, opérateur.
 */
function entendre(d: DonneesDictee, phrase: string, l: Ligne): Ligne {
  const { mots } = l.action;
  if (l.traitement === null || mots === undefined) return l;
  const produits = d.phyto?.produits ?? [];
  const noms = [...produits.map((p) => p.nomCommercial), ...(mots.produit === null ? [] : [mots.produit])];
  const quantites = quantitesDites(phrase, noms);
  const doses = quantites.filter((q) => !estSurface(q) && q.dans !== true);

  const unite = uniteDite(mots.doseUnite ?? '');
  const { dose } = mots;
  const entiere = dose !== null && unite !== null && doses.some((q) => memeQuantite({ valeur: dose, unite }, q));
  // Le nombre est dit, l'unité non (« dose 2 »), ou elle ne se lit pas (« 20 grammes pour 10 litres »).
  const nombreSeul = dose !== null && !entiere && (dosesSansUnite(phrase, noms).includes(dose) || doses.some((q) => q.valeur === dose && (unite === null || q.unite.includes(' '))));
  const uniteSeule = dose === null && unite !== null && doses.some((q) => q.unite === unite);
  const uniteDitee = unite === null && mots.doseUnite !== null && entendu(mots.doseUnite, phrase).entier;

  const surface = mots.surface !== null && quantites.some((q) => estSurface(q) && memeQuantite({ valeur: mots.surface ?? 0, unite: 'm²' }, q)) ? mots.surface : null;
  const fiches = [...produits.map((p) => p.nomCommercial), ...(d.phyto?.archives ?? [])];
  const produitsLus = mots.produit === null ? [] : partiesProduit(mots.produit, produits.map((p) => ({ id: p.id, nom: p.nomCommercial }))).flatMap((x) => produitEntendu(x, phrase, fiches) ?? []);
  const dits = (v: string | null): string | null => {
    if (v === null) return null;
    const e = entendu(v, phrase);
    return e.entier ? v : e.texte === '' ? null : e.texte;
  };
  const lus = {
    produit: produitsLus.map((p) => p.nom).join(' et ') || null,
    dose: entiere || nombreSeul ? dose : null,
    doseUnite: entiere || uniteSeule || uniteDitee ? mots.doseUnite : null,
    surface,
    cible: dits(mots.cible),
    operateur: mots.operateur !== null && entendu(mots.operateur, phrase).entier ? mots.operateur : null,
  };
  const nonEntendus = [
    ...(mots.produit !== null && lus.produit === null ? ['produit'] : []),
    ...(dose !== null && lus.dose === null ? ['dose'] : []),
    ...(mots.doseUnite !== null && lus.doseUnite === null ? ['unité'] : []),
    ...(mots.surface !== null && surface === null ? ['surface'] : []),
    ...(mots.cible !== null && lus.cible === null ? ['cible'] : []),
    ...(mots.operateur !== null && lus.operateur === null ? ['opérateur'] : []),
  ];
  const action: ActionProposee = { ...l.action, mots: lus };
  const t = traitementDe(action);
  const autre = (dose !== null && lus.dose === null) || (mots.doseUnite !== null && lus.doseUnite === null) ? [...new Set(doses.map((q) => `« ${q.texte} »`))].join(', ') : '';
  return t === null ? l : { ...l, action, traitement: { ...t, nonEntendus, phraseDit: autre === '' ? null : autre, produitDit: produitsLus.length === 1 ? (produitsLus[0]?.dit ?? null) : null } };
}

/** « Success 4 2 L/ha et bouillie 3 kg/ha » : chaque dose au produit (ou à la culture) qu'elle touche ; au doute, demandée. */
function associer(phrase: string, lignes: readonly Ligne[], noms: readonly string[]): readonly Ligne[] {
  const traitees = lignes.filter((l) => l.traitement !== null);
  const produits = [...new Set(traitees.map((l) => l.action.mots?.produit ?? ''))];
  const doses = quantitesDites(phrase, noms).filter((q) => !estSurface(q) && q.dans !== true);
  if (traitees.length < 2 || doses.length === 0 || (produits.length === 1 && new Set(doses.map((q) => `${String(q.valeur)} ${q.unite}`)).size < 2)) return lignes;
  const ancre = (l: Ligne): string => (produits.length > 1 ? (l.traitement?.produitDit ?? l.action.mots?.produit) : (l.action.dit.espece ?? l.action.dit.variete ?? l.action.dit.zone)) ?? '';
  const ancres = [...new Set(traitees.map(ancre))];
  const siennes = associerDoses(phrase, ancres, noms);
  return lignes.map((l) => {
    const { mots } = l.action;
    if (l.traitement === null || mots?.dose == null) return l;
    const q = siennes[ancres.indexOf(ancre(l))] ?? null;
    const unite = uniteDite(mots.doseUnite ?? '');
    if (q !== null && unite !== null && memeQuantite({ valeur: mots.dose, unite }, q)) return l;
    const lue = q?.valeur != null && uniteDite(q.unite) !== null ? q : null;
    const action: ActionProposee = { ...l.action, mots: { ...mots, dose: lue?.valeur ?? null, doseUnite: lue?.unite ?? null } };
    const dites = [...new Set(doses.map((x) => `« ${x.texte} »`))].join(', ');
    return { ...l, action, traitement: { ...l.traitement, lot: traitementDe(action)?.lot ?? l.traitement.lot, deductions: [...l.traitement.deductions, lue === null ? `La phrase dit ${dites} : laquelle pour ${ancre(l)} ? Indiquez-la.` : `Dose lue dans la phrase à côté de ${ancre(l)} : ${lue.texte}.`] } };
  });
}

/** Problèmes du lieu ou de la culture qui tombent quand l'assistant les a inventés. */
const DU_LIEU: ReadonlySet<ProblemeDictee> = new Set<ProblemeDictee>(['zone_inconnue', 'zone_manquante', 'planche_inconnue', 'planche_ambigue', 'rangs_sans_planche', 'emplacement_manquant', 'rangs_est_ouest', 'planches_non_placees', 'trop_peu_de_planches', 'cote_ambigu', 'groupes_chevauches']);

/** Zone et planches gardées si elles sont dites (ou données par « Dicter ici ») ; la culture jamais dite est à confirmer. */
function situer(d: DonneesDictee, phrase: string, l: Ligne, ici: string | null): Ligne {
  const t = l.traitement;
  if (t === null) return l;
  const planches = d.plantables.planches;
  const nomsZones = [...d.bib.zones.values()];
  const { dit, groupe } = l.action;
  const nomme = (x: string | null | undefined): boolean => x != null && x !== '' && entendu(x, phrase).texte !== '';

  // La culture : dite sous le nom rendu, ou sous celui de la ferme.
  const nomEspece = d.bib.especes.find((e) => e.id === l.especeId)?.nom;
  const nomVariete = d.bib.varietes.find((v) => v.id === l.varieteId)?.nom;
  const varieteDite = nomme(nomVariete) || (l.varieteId === null && nomme(dit.variete));
  const cultureDite = varieteDite || nomme(nomEspece) || nomme(dit.espece);
  const cultureRendue = l.especeId !== null || dit.espece !== null || dit.variete !== null;
  const inventee = cultureRendue && !cultureDite;

  // Le lieu. « Dicter ici » : la planche ou la zone ouverte, si l'assistant n'en a pas trouvé une autre dans la phrase.
  const zoneRendue = dit.zone;
  const zoneDite = zoneRendue !== null && zoneEntendue(zoneRendue, phrase, nomsZones);
  const dites = planchesDansPhrase(phrase, nomsZones).filter((p) => p.exclue !== true);
  const parId = new Map(planches.map((p) => [p.id, p]));
  const icis = ici === null ? [] : planches.filter((p) => p.id === ici || p.zoneId === ici);
  const mots = new Set(motsDe(phrase));
  const groupeDit = groupe === undefined ? false : groupe.planches.sorte === 'cote' ? mots.has(groupe.planches.cote) && (mots.has(String(groupe.planches.nombre)) || entendu(`${String(groupe.planches.nombre)} x`, phrase).texte !== '') : ['reste', 'restant', 'restants', 'restantes', 'autres'].some((m) => mots.has(m));
  const plancheDite = (id: string): boolean => {
    const p = parId.get(id);
    if (p === undefined) return false;
    return groupeDit || dites.some((x) => x.numero === numeroPlanche(p.code)) || nomsNonRepris(phrase, [], [p.code]).length > 0;
  };
  const lieuRendu = l.emplacementIds.length > 0 || zoneRendue !== null || l.action.planchesNommees === true || groupe !== undefined;
  const gardees = l.emplacementIds.filter(plancheDite);
  const planchesDites = l.action.planchesNommees === true && gardees.length > 0;
  const zoneIds = zoneDite ? new Set([...d.bib.zones].filter(([, nom]) => cleNom(nom) === cleNom(zoneRendue) || zoneEntendue(nom, zoneRendue, nomsZones)).map(([id]) => id)) : new Set<string>();
  const deLaZone = planches.filter((p) => zoneIds.has(p.zoneId)).map((p) => p.id);
  const numeros = [...new Set(dites.map((x) => x.numero))];

  let ids: readonly string[];
  let cherches: readonly number[] | null = null;
  if (planchesDites && (zoneDite || zoneRendue === null)) ids = gardees;
  else if (zoneDite) ids = l.emplacementIds.length > 0 && l.action.planchesNommees !== true ? l.emplacementIds : deLaZone;
  else if (icis.length > 0) ids = icis.map((p) => p.id);
  else {
    ids = l.emplacementIds.filter((id) => nomsNonRepris(phrase, [], [parId.get(id)?.code ?? '']).length > 0);
    cherches = ids.length === 0 && numeros.length > 0 ? numeros : null;
  }
  const lieuInvente = lieuRendu && !zoneDite && !planchesDites && icis.length === 0;
  const aCorriger = l.aCorriger.filter((p) => !(lieuInvente && DU_LIEU.has(p)) && !(inventee && (p === 'espece_inconnue' || p === 'variete_inconnue')));
  const sansRien = (!cultureRendue || (inventee && l.especeId === null)) && ids.length === 0 && cherches === null;
  // Un lieu dit : ce qui y pousse se lit dans la ferme, la culture inventée n'y sert à rien.
  const oubliee = inventee && (ids.length > 0 || cherches !== null);
  return {
    ...l,
    especeId: oubliee ? null : l.especeId,
    varieteId: oubliee || (!varieteDite && !inventee) ? null : l.varieteId,
    emplacementIds: ids,
    aCorriger: sansRien && !aCorriger.includes('culture_manquante') ? [...aCorriger, 'culture_manquante'] : aCorriger,
    action: { ...l.action, emplacementIds: ids, dit: { ...dit, ...(oubliee ? { espece: null, variete: null } : {}), zone: zoneDite ? zoneRendue : null }, ...(planchesDites ? {} : { planchesNommees: undefined }) } as ActionProposee,
    traitement: { ...t, cultureAConfirmer: inventee && !oubliee && l.especeId !== null, numeros: cherches },
  };
}

/** « sauf la planche 2 » : retirée de ce qui est traité. */
function exclure(d: DonneesDictee, phrase: string, lignes: readonly Ligne[]): readonly Ligne[] {
  const exclues = planchesDansPhrase(phrase, [...d.bib.zones.values()]).filter((p) => p.exclue === true);
  if (exclues.length === 0) return lignes;
  return lignes.map((l) => {
    if (l.traitement === null) return l;
    const otees = d.plantables.planches.filter((p) => l.emplacementIds.includes(p.id) && exclues.some((x) => x.numero === numeroPlanche(p.code) && (x.zone === null || zonesNommees(d, x.zone).some((z) => dansLaZone(d, p.zoneId, z)))));
    const ids = l.emplacementIds.filter((id) => !otees.some((p) => p.id === id));
    if (otees.length === 0 || ids.length === 0) return l;
    return { ...l, emplacementIds: ids, action: { ...l.action, emplacementIds: ids }, traitement: { ...l.traitement, deductions: [...l.traitement.deductions, `Sauf ${otees.map((p) => p.code).join(', ')}, comme vous l’avez dit.`] } };
  });
}
const zonesNommees = (d: DonneesDictee, nom: string): readonly string[] => [...d.bib.zones].filter(([, n]) => n === nom).map(([id]) => id);

/** « planche 1 » dite et toute la zone rendue : un seul traitement, le code s'en tient aux planches dites. */
function restreindre(d: DonneesDictee, phrase: string, lignes: readonly Ligne[]): readonly Ligne[] {
  const traitees = lignes.filter((l) => l.traitement !== null);
  const [seule] = traitees;
  if (seule === undefined || traitees.some((l) => l.emplacementIds.join() !== seule.emplacementIds.join()) || seule.action.planchesNommees === true) return lignes;
  const numeros = new Set(planchesDansPhrase(phrase, [...d.bib.zones.values()]).filter((p) => p.exclue !== true).map((p) => p.numero));
  const ids = d.plantables.planches.filter((p) => seule.emplacementIds.includes(p.id) && numeros.has(numeroPlanche(p.code) ?? -1)).map((p) => p.id);
  if (ids.length === 0 || ids.length === seule.emplacementIds.length) return lignes;
  return lignes.map((l) => (l.traitement === null ? l : { ...l, emplacementIds: ids, action: { ...l.action, emplacementIds: ids, planchesNommees: true }, traitement: { ...l.traitement, deductions: [...l.traitement.deductions, `Planches lues dans la phrase : ${codesDe(d, ids).join(', ')}.`] } }));
}

/** Les lignes d'une réponse, prêtes à montrer : ce qui est entendu, puis une ligne par culture et par produit. */
export function preparerLignes(d: DonneesDictee, phrase: string, lignes: readonly Ligne[], aujourdhui: string, nouvelleCle: () => number, ici: string | null = null): readonly Ligne[] {
  const noms = [...(d.phyto?.produits ?? []).map((p) => p.nomCommercial), ...lignes.flatMap((l) => l.action.mots?.produit ?? [])];
  const situees = exclure(d, phrase, restreindre(d, phrase, associer(phrase, lignes.map((l) => situer(d, phrase, entendre(d, phrase, l), ici)), noms)));
  const entendues = situees.map((l) => (l.traitement !== null && partoutDit(phrase) ? { ...l, traitement: { ...l.traitement, zoneChoisie: PARTOUT } } : l));
  const perdue = quantitesDites(phrase).find((q) => estSurface(q) && !entendues.some((l) => l.action.mots?.surface != null && memeQuantite({ valeur: l.action.mots.surface, unite: 'm²' }, q)));
  const avecSurface = perdue === undefined ? entendues : entendues.map((l) => (l.traitement === null || l.action.mots?.surface != null ? l : { ...l, traitement: { ...l.traitement, surfaceDite: perdue.texte } }));
  return separerMelanges(d, eclater(d, nommerLieux(d, phrase, avecSurface, aujourdhui), aujourdhui, nouvelleCle), nouvelleCle);
}

/** La réponse « Partout » à « dans quelle zone ? ». */
export const PARTOUT = 'partout';

/** Ce que la phrase nomme de la ferme et qu'aucune ligne ne porte : la culture d'une ligne sans culture, la zone d'une ligne sans lieu. */
function nommerLieux(d: DonneesDictee, phrase: string, lignes: readonly Ligne[], aujourdhui: string): readonly Ligne[] {
  const traitees = lignes.filter((l) => l.traitement !== null);
  const nomsZones = [...d.bib.zones.values()];
  const zonesDites = nomsNonRepris(phrase, traitees.flatMap((l) => [l.action.dit.zone ?? '', ...codesDe(d, l.emplacementIds), ...zonesDe(d, l.emplacementIds).map((z) => d.bib.zones.get(z) ?? '')]), nomsZones);
  const especesDe = (l: Ligne): readonly string[] => (l.especeId === null ? [] : [d.bib.especes.find((e) => e.id === l.especeId)?.nom ?? '']);
  const reprises = traitees.filter((l) => l.traitement?.cultureAConfirmer !== true).flatMap(especesDe);
  return lignes.map((l) => {
    const { traitement: t } = l;
    if (t === null) return l;
    const enPlace = culturesDuJour(d, l.date, aujourdhui) ?? [];
    let suite: Ligne = l;
    if (l.especeId === null || t.cultureAConfirmer) {
      // « tomates de E1 » rendu sans culture, ou avec une autre : la seule culture dite et en place est celle-là.
      const [dite, ...autres] = nomsNonRepris(phrase, reprises, [...new Set(enPlace.map((c) => c.espece))]);
      const especeId = autres.length > 0 ? undefined : enPlace.find((c) => c.espece === dite)?.especeId;
      const surPlace = l.emplacementIds.length === 0 ? [] : enPlace.filter((c) => c.emplacements.some((e) => l.emplacementIds.includes(e.id)));
      // « E1 et les fraises », avec des fraises et autre chose en E1 : seulement elles, ou tout ? Demandé.
      if (especeId !== undefined && surPlace.some((c) => c.espece === dite) && surPlace.some((c) => c.espece !== dite)) suite = { ...l, aCorriger: [...l.aCorriger, 'culture_manquante'] };
      else if (especeId !== undefined && l.emplacementIds.length === 0) suite = { ...l, especeId, varieteId: null, aCorriger: l.aCorriger.filter((p) => p !== 'culture_manquante' && p !== 'espece_inconnue'), traitement: { ...t, cultureAConfirmer: false, deductions: [...t.deductions, `Culture lue dans la phrase : ${dite ?? ''}.`] } };
    }
    if (suite.emplacementIds.length > 0 || zonesDites.length === 0 || suite.traitement === null) return suite;
    // Une zone est dite et n'a pas été rendue : celle-là, si elle est seule ; sinon elle se demande.
    const ids = [...d.bib.zones].filter(([, nom]) => zonesDites.includes(nom)).map(([id]) => id);
    const [seule] = ids;
    return ids.length === 1 && seule !== undefined ? { ...suite, traitement: { ...suite.traitement, zoneChoisie: seule, deductions: [...suite.traitement.deductions, `Zone lue dans la phrase : ${zonesDites[0] ?? ''}.`] } } : { ...suite, aCorriger: [...suite.aCorriger, 'zone_manquante' as const], traitement: { ...suite.traitement, zonesPossibles: ids } };
  });
}

const zonesDe = (d: DonneesDictee, ids: readonly string[]): readonly string[] => [...new Set(d.plantables.planches.filter((p) => ids.includes(p.id)).map((p) => p.zoneId))];

/** « Dans quelle zone ? » : la réponse, et les lignes qui en viennent. */
export function choisirZone(d: DonneesDictee, lignes: readonly Ligne[], cle: number, zoneId: string, aujourdhui: string, nouvelleCle: () => number): readonly Ligne[] {
  return eclater(d, lignes.map((l) => (l.cle === cle && l.traitement !== null ? { ...l, aCorriger: l.aCorriger.filter((p) => p !== 'zone_manquante'), traitement: { ...l.traitement, zoneChoisie: zoneId, zonesPossibles: [] } } : l)), aujourdhui, nouvelleCle);
}

/** « Success 4 et bouillie bordelaise » : une ligne par produit ; une seule dose dite n'est donnée à aucun. */
function separerMelanges(d: DonneesDictee, lignes: readonly Ligne[], nouvelleCle: () => number): readonly Ligne[] {
  const produits = (d.phyto?.produits ?? []).map((p) => ({ id: p.id, nom: p.nomCommercial }));
  return lignes.flatMap((l) => {
    const { mots } = l.action;
    const parties = l.traitement === null || mots?.produit == null ? [] : partiesProduit(mots.produit, produits);
    if (parties.length < 2) return [l];
    const dite = mots?.dose == null ? null : `${enFrancais(mots.dose)} ${uniteDite(mots.doseUnite ?? '') ?? mots.doseUnite ?? ''}`.trim();
    return parties.map((p, i) => avecProduit(l, p, i === 0 ? l.cle : nouvelleCle(), null, dite));
  });
}

/** Le produit oublié, sur chaque culture du premier traitement. */
function ajouterProduit(d: DonneesDictee, lignes: readonly Ligne[], produitId: string, nouvelleCle: () => number): readonly Ligne[] {
  const nom = d.phyto?.produits.find((p) => p.id === produitId)?.nomCommercial;
  const lot = lignes.find((l) => l.traitement !== null)?.traitement?.lot;
  if (nom === undefined || lot === undefined) return lignes;
  return [...lignes, ...lignes.filter((l) => l.traitement?.lot === lot).map((l) => avecProduit(l, nom, nouvelleCle(), produitId, null))];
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
    const zone = t.zoneChoisie === PARTOUT ? null : t.zoneChoisie;
    const zonesPlanches = new Map(d.plantables.planches.map((p) => [p.id, p]));
    const toutes = (culturesDuJour(d, l.date, aujourdhui) ?? []).flatMap((c) => {
      if (!correspond(d, c, l)) return [];
      const ids = c.emplacements
        .map((e) => e.id)
        .filter((id) => (dites.size === 0 ? (zone === null || dansLaZone(d, zonesPlanches.get(id)?.zoneId, zone)) && (t.numeros === null || t.numeros.includes(numeroPlanche(zonesPlanches.get(id)?.code ?? '') ?? -1)) : dites.has(id)));
      return ids.length === 0 && (dites.size > 0 || zone !== null || t.numeros !== null) ? [] : [{ c, ids }];
    });
    // Aucun lieu dit : un seul possible se déduit ; plusieurs, il se demande.
    const possibles = dites.size > 0 || t.zoneChoisie !== null ? [] : zonesDe(d, toutes.flatMap((x) => x.ids));
    if (possibles.length > 1) return [{ ...l, aCorriger: [...l.aCorriger, 'zone_manquante'], traitement: { ...t, zonesPossibles: possibles } }];
    const [seuleZone] = possibles;
    const deductions = seuleZone === undefined ? t.deductions : [...t.deductions, `Lieu pas dit : ${d.bib.zones.get(seuleZone) ?? ''}, le seul où cette culture est en place.`];
    // « Les fraises », sans lieu : celles suivies au plan ; une vieille plantation sans campagne est signalée, à ajouter.
    const suivies = dites.size === 0 ? toutes.filter((x) => x.c.cible !== null) : toutes;
    const trouvees = suivies.length > 0 ? suivies : toutes;
    const aussi = toutes.filter((x) => !trouvees.includes(x)).map((x) => libelleCultureEnPlace(x.c));
    if (trouvees.length === 0) return [l];
    const couvertes = new Set(trouvees.flatMap((x) => x.ids));
    const horsCulture = l.action.planchesNommees === true ? codesDe(d, l.emplacementIds.filter((id) => !couvertes.has(id))) : [];
    return trouvees.map(({ c, ids }, i) => ({ ...l, cle: i === 0 ? l.cle : nouvelleCle(), cible: c.cibleId, emplacementIds: ids, traitement: { ...t, horsCulture: i === 0 ? horsCulture : [], aussi: i === 0 ? aussi : [], deductions } }));
  });
}

/** La planche est dans cette zone, ou dans une zone qu'elle contient. */
function dansLaZone(d: DonneesDictee, zoneId: string | undefined, cherchee: string): boolean {
  const zones = d.bib.hierarchie.zones;
  const vues = new Set<string>();
  for (let id: string | null = zoneId ?? null; id !== null && !vues.has(id); id = zones.find((z) => z.id === id)?.zoneParenteId ?? null) {
    if (id === cherchee) return true;
    vues.add(id);
  }
  return false;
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
    traitement: { ...l.traitement, surface: null, dar: null, usage: null, horsCulture: [], aussi: [], cultureAConfirmer: false, zonesPossibles: [], deductions: [] },
  };
}

/** Une ligne de plus pour le même traitement, dont la culture est à choisir. */
export const autreCulture = (l: Ligne, cle: number): Ligne => ({
  ...l,
  cle,
  cible: null,
  emplacementIds: [],
  aCorriger: [...l.aCorriger.filter((p) => !PROBLEMES_CULTURE_OU_LIEU.has(p)), 'culture_manquante'],
  traitement: l.traitement === null ? null : { ...l.traitement, dose: null, surface: null, dar: null, usage: null, horsCulture: [], aussi: [], cultureAConfirmer: false, zonesPossibles: [], deductions: [] },
});

// ── Dose et surface, vues ensemble ───────────────────────────────────────────────────────────

/** Tapée ou dite ; une unité qui ne se lit pas avec certitude est vide : demandée. */
const uniteDe = (l: Ligne): string => l.traitement?.unite ?? uniteDite(l.action.mots?.doseUnite ?? '') ?? '';
/** Écrite court quand elle se lit (« kilos hectare » tapé → « kg/ha »). */
const uniteNotee = (u: string): string => uniteDite(u) ?? u.trim();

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
  if (dite === 'partagee' || (dite === null && l.traitement?.surfaceDite != null)) return '';
  // Une planche sans largeur : la surface calculée serait trop petite, elle est demandée.
  if (dite === null && sansSurface(emplacementsDe(ctx, l)).length > 0) return '';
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
    const unite = uniteNotee(uniteDe(l));
    const texte = t.dose ?? (dite === null ? '' : enFrancais(dite));
    const duLot = lignes.filter((x) => x.traitement?.lot === t.lot);
    const memes = duLot.filter((x) => uniteNotee(uniteDe(x)) === unite);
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

function produitDe(produits: readonly ProduitUtilisable[], archives: readonly string[], l: Ligne): { readonly produit: ProduitUtilisable | null; readonly proches: readonly string[]; readonly probleme: ProblemeLigne | null } {
  const choisi = produits.find((p) => p.id === l.traitement?.produitId);
  const dit = l.action.mots?.produit ?? null;
  const r = dit === null ? null : rapprocherNom(dit, produits.map((p) => ({ id: p.id, nom: p.nomCommercial })));
  const proches = r?.sorte === 'choix' ? r.ids : r?.sorte === 'unique' ? [r.id] : [];
  if (choisi !== undefined) return { produit: choisi, proches, probleme: null };
  // Choix effacé à la main, ou fiche archivée depuis : il se refait.
  if (l.traitement?.produitId != null) return { produit: null, proches, probleme: 'produit_a_choisir' };
  if (r === null) return { produit: null, proches, probleme: 'produit_manquant' };
  if (r.sorte === 'aucun') return { produit: null, proches, probleme: 'produit_inconnu' };
  const unique = r.sorte === 'unique' ? produits.find((p) => p.id === r.id) : undefined;
  // Un nom dit en partie, et une fiche archivée qui y répond aussi : on ne sait pas laquelle.
  const partiel = unique !== undefined && dit !== null && cleNom(dit) !== cleNom(unique.nomCommercial);
  const seul = partiel && rapprocherNom(dit, archives.map((nom, i) => ({ id: String(i), nom }))).sorte !== 'aucun' && archives.some((nom) => motsDe(dit).every((m) => motsDe(nom).includes(m))) ? undefined : unique;
  return seul === undefined ? { produit: null, proches, probleme: 'produit_a_choisir' } : { produit: seul, proches, probleme: null };
}

const libelleCultureEnPlace = (c: CultureEnPlace): string => `${c.nom}${c.emplacements.length === 0 ? '' : ` (${c.emplacements.map((e) => e.code).join(', ')})`}`;

export interface AnalyseTraitement {
  readonly titre: string;
  readonly codes: readonly string[];
  readonly problemes: readonly ProblemeLigne[];
  readonly alertes: readonly Alerte[];
  readonly messages: readonly string[];
  readonly traitement: TraitementMontre;
  readonly saisie: SaisieDuTraitement | null;
  /** Le délai de cette ligne, dès qu'il est connu : une récolte ou un autre produit de la phrase en dépend. */
  readonly delai: DelaiDicte | null;
}

export type DelaiDicte = Pick<SaisieDuTraitement, 'culture' | 'emplacementIds' | 'produit' | 'date'>;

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
  const { produit, proches, probleme } = produitDe(produits, d.phyto?.archives ?? [], l);
  if (probleme !== null) problemes.push(probleme);
  // Un produit à choisir d'abord : ce qui n'a pas été entendu avec lui se demande ensuite. Les champs sont déjà vides, la ligne bloquée.
  const deductions = t?.deductions ?? [];
  messages.push(...deductions);
  if (t?.produitDit != null && t.produitId === null && produit !== null) messages.push(`« ${t.produitDit} » compris : ${produit.nomCommercial}.`);
  if (t?.cultureAConfirmer === true && probleme !== 'produit_a_choisir' && probleme !== 'produit_inconnu') problemes.push('culture_a_confirmer');
  const ensuite = probleme === 'produit_a_choisir' || probleme === 'produit_inconnu' ? (t?.nonEntendus ?? []) : [];
  const manque = (p: ProblemeLigne, champ: string): void => {
    if (!ensuite.includes(champ)) problemes.push(p);
  };
  if ((t?.nonEntendus ?? []).length > 0) messages.push(`Pas entendu dans la phrase, à remplir : ${(t?.nonEntendus ?? []).join(', ')}.${t?.phraseDit == null ? '' : ` La phrase dit ${t.phraseDit}.`}`);
  if (t?.surfaceDite != null && t.surface === null) messages.push(`La phrase dit « ${t.surfaceDite} » : indiquez la surface traitée.`);

  const lue = doses.get(l) ?? { texte: '', partage: null, aChoisir: false, message: null };
  const unite = uniteDe(l);
  const dose = lireNombre(lue.texte);
  if (lue.message !== null) messages.push(lue.message);
  if (lue.aChoisir) problemes.push('repartition_a_choisir');
  else if (dose === null || dose <= 0) manque('dose_manquante', 'dose');
  if (unite.trim() === '') {
    manque('unite_manquante', 'unité');
    if (t?.unite == null && mots?.doseUnite != null) messages.push(`Unité dite : « ${mots.doseUnite} ». Pas reconnue à coup sûr : indiquez-la.`);
  }
  if (t?.doseDuMelange != null && t.dose === null) messages.push(`Dose dite pour le mélange : ${t.doseDuMelange}. Pour quel produit ? Indiquez la dose de chacun.`);
  if (produit !== null && t?.produitId == null && mots?.produit != null && cleNom(mots.produit) !== cleNom(produit.nomCommercial)) messages.push(`« ${mots.produit} » compris : ${produit.nomCommercial}.`);
  if (dose !== null && produit !== null) {
    const trop = avertissementDose({ valeur: dose, unite: uniteNotee(unite) }, produit.doseMaximale);
    if (trop !== null) messages.push(trop);
  }

  const texteSurface = surfaceDe(ctx, l, lignes);
  const surface = lireNombre(texteSurface);
  const dite = surfaceDite(l, lignes);
  if (culture !== null && (surface === null || surface <= 0)) manque('surface_manquante', 'surface');
  if (dite === 'partagee' && t?.surface === null) messages.push(`Vous avez dit ${enFrancais(mots?.surface ?? 0)} m² pour plusieurs cultures : indiquez la surface de chacune.`);
  const planches = surfaceEmplacements(emplacements);
  const inconnues = sansSurface(emplacements);
  if (inconnues.length > 0 && dite === null && t?.surfaceDite == null && t?.surface === null) messages.push(`Surface incomplète : largeur inconnue pour ${inconnues.join(', ')} ; le reste fait ${enFrancais(planches)} m². Indiquez la surface traitée.`);
  if (typeof dite === 'number' && t?.surface === null && planches > 0 && inconnues.length === 0 && planches !== dite) messages.push(`Surface dite : ${enFrancais(dite)} m² ; ses planches font ${enFrancais(planches)} m².`);

  const cible = t?.cible ?? mots?.cible ?? '';
  if (cible.trim() === '') manque('cible_manquante', 'cible');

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
      produits: ordonnes.map((p) => ({ cle: p.id, libelle: libelleProduit(p, produits) })),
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
      aConfirmer: t?.cultureAConfirmer === true && culture !== null ? libelleCultureEnPlace(culture) : null,
      zones: (t?.zonesPossibles ?? []).length === 0 ? [] : [...(t?.zonesPossibles ?? []).map((z) => ({ cle: z, libelle: d.bib.zones.get(z) ?? '' })), { cle: PARTOUT, libelle: 'Partout' }],
      recolteAutoriseeLe: autorisee,
    },
    delai: produit === null || culture === null || jours === null ? null : { culture: culture.cible, emplacementIds: emplacements.map((e) => e.id), produit: { ...produit, delaiAvantRecolteJours: jours }, date: l.date },
    saisie:
      produit === null || culture === null || jours === null || dose === null || surface === null
        ? null
        : { culture: culture.cible, emplacementIds: emplacements.map((e) => e.id), produit: { ...produit, delaiAvantRecolteJours: jours }, date: l.date, dose: { valeur: dose, unite: uniteNotee(unite) }, surfaceTraiteeM2: surface, cible, operateur },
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
export function avecTraitementsDictes(lus: TraitementsDar, saisies: readonly DelaiDicte[]): TraitementsDar {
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

/** Ce dont la relecture a besoin en plus des lignes : celles d'arrivée, les mots des questions, le jour. */
export interface ContexteRelecture {
  readonly arrivee: readonly Ligne[];
  readonly questions: readonly string[];
  readonly aujourdhui: string;
}

/** Cultures et zones dites que ni les lignes (d'arrivée ou corrigées) ni les questions ne reprennent. */
function nomsOublies(d: DonneesDictee, phrase: string, lignes: readonly Ligne[], { arrivee, questions, aujourdhui }: ContexteRelecture): readonly { readonly nom: string; readonly ajout: Ajout }[] {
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
  const lesVarietes = d.bib.varietes.filter((v) => varietes.has(v.id));
  const lesZones = [...d.bib.zones.values()];
  const connus = [...repris, ...questions];
  const dits = nomsNonRepris(phrase, connus, [...d.bib.especes.map((e) => e.nom), ...lesZones, ...lesVarietes.map((v) => v.nom)]);
  // « La serre à légumes » pour « Serre à légumes E » : la seule zone que ces mots désignent.
  const reprisesParNom = new Set(connus.map(cleNom));
  const enPartie = lesZones.filter((z) => !dits.includes(z) && !reprisesParNom.has(cleNom(z)) && zoneEntendue(z, phrase, lesZones));
  return [...dits, ...enPartie].flatMap((nom): readonly { readonly nom: string; readonly ajout: Ajout }[] => {
    const zone = [...d.bib.zones].find(([, n]) => n === nom)?.[0];
    if (zone !== undefined) return [{ nom, ajout: { sorte: 'zone', id: zone } }];
    const v = lesVarietes.find((x) => x.nom === nom);
    // Entre homonymes de la ferme et de la bibliothèque : l'espèce en place.
    const especeId = v?.especeId ?? enPlace.find((c) => cleNom(c.espece) === cleNom(nom))?.especeId ?? d.bib.especes.find((e) => e.nom === nom)?.id;
    return especeId === undefined ? [] : [{ nom, ajout: { sorte: 'culture', id: especeId, varieteId: v?.id ?? null } }];
  });
}

/** Les quantités dites qu'aucune ligne d'arrivée ne reprend, et un délai avant récolte dit : signalés, sans bloquer. */
export function nonRepris(d: DonneesDictee, phrase: string, arrivee: readonly Ligne[]): readonly string[] {
  if (!arrivee.some((l) => l.traitement !== null)) return [];
  const reprises = arrivee.flatMap((l) => {
    const { mots, quantite, unite } = l.action;
    const melange = quantitesDites(l.traitement?.doseDuMelange ?? '').flatMap((q) => (q.valeur === null ? [] : [{ valeur: q.valeur, unite: q.unite }]));
    return [
      ...(mots?.dose == null ? melange : [{ valeur: mots.dose, unite: uniteDite(mots.doseUnite ?? '') }]),
      ...(mots?.surface == null ? [] : [{ valeur: mots.surface, unite: 'm²' }]),
      ...(quantite === null ? [] : [{ valeur: quantite, unite: unite === 'kg' ? 'kg' : null }]),
    ];
  });
  return quantitesNonReprises(phrase, reprises, [...(d.phyto?.produits ?? []).map((p) => p.nomCommercial), ...arrivee.flatMap((l) => l.action.mots?.produit ?? [])]);
}

// ── Ce que la phrase dit autrement que les lignes ────────────────────────────────────────────

/** Un écart entre la phrase et les lignes : « Valider » attend qu'il soit corrigé, ou vérifié d'un tap. */
export interface Ecart {
  readonly cle: string;
  readonly texte: string;
  /** Ce qui est dit et oublié s'ajoute d'un tap. */
  readonly ajout?: Ajout & { readonly libelle: string };
  /** Culture, zone ou planche : l'autre réponse est « Ce n'est pas traité ». */
  readonly lieuOuCulture?: true;
}

export type Ajout = { readonly sorte: 'produit' | 'zone' | 'planche'; readonly id: string } | { readonly sorte: 'culture'; readonly id: string; readonly varieteId: string | null };

/**
 * Ce qui est dit et oublié, ajouté : un produit sur chaque culture du premier traitement ; une culture, une zone ou une
 * planche avec chaque produit dit, préremplie de ce qui vaut pour toutes les lignes. Deux doses dites : la sienne se demande.
 */
export function ajouterOubli(d: DonneesDictee, phrase: string, lignes: readonly Ligne[], ajout: Ajout, aujourdhui: string, nouvelleCle: () => number): readonly Ligne[] {
  if (ajout.sorte === 'produit') return ajouterProduit(d, lignes, ajout.id, nouvelleCle);
  const traitees = lignes.filter((l) => l.traitement !== null);
  if (ajout.sorte === 'planche') {
    // La culture d'une ligne y pousse aussi : la planche la rejoint.
    const siennes = traitees.filter((l) => culturesDuJour(d, l.date, aujourdhui)?.find((c) => c.cibleId === l.cible)?.emplacements.some((e) => e.id === ajout.id) === true);
    if (siennes.length > 0) return lignes.map((l) => (siennes.includes(l) && l.traitement !== null ? { ...l, emplacementIds: [...l.emplacementIds, ajout.id], traitement: { ...l.traitement, surface: null } } : l));
  }
  const noms = [...(d.phyto?.produits ?? []).map((p) => p.nomCommercial), ...traitees.flatMap((l) => l.action.mots?.produit ?? [])];
  const doses = new Set(quantitesDites(phrase, noms).filter((q) => !estSurface(q) && q.dans !== true).map((q) => `${String(q.valeur)} ${q.unite}`));
  const modeles = [...new Map(traitees.map((l) => [l.traitement?.produitId ?? l.action.mots?.produit ?? '', l])).values()];
  const ajoutees = modeles.flatMap((m): readonly Ligne[] => {
    if (m.traitement === null) return [];
    const zone = ajout.sorte === 'zone' ? ajout.id : null;
    const enPlace = culturesDuJour(d, m.date, aujourdhui) ?? [];
    // « Tomates de E1 et du Tunnel 2 » : la même culture si elle y est, sinon ce qui y pousse.
    const memeLa = zone !== null && enPlace.some((c) => correspond(d, c, m) && zonesDe(d, c.emplacements.map((e) => e.id)).some((z) => dansLaZone(d, z, zone)));
    const especeId = ajout.sorte === 'culture' ? ajout.id : memeLa ? m.especeId : null;
    const varieteId = ajout.sorte === 'culture' ? ajout.varieteId : memeLa ? m.varieteId : null;
    const ids = ajout.sorte === 'planche' ? [ajout.id] : [];
    // Plusieurs doses pour plusieurs produits : celle du produit ; pour un seul produit, on ne sait pas laquelle.
    const doseSure = doses.size < 2 || modeles.length > 1;
    const { mots } = m.action;
    return [{
      ...m,
      cle: nouvelleCle(),
      cible: null,
      especeId,
      varieteId,
      emplacementIds: ids,
      aCorriger: m.aCorriger.filter((p) => !PROBLEMES_CULTURE_OU_LIEU.has(p)),
      action: { ...m.action, especeId, varieteId, emplacementIds: ids, dit: { espece: null, variete: null, zone: zone === null ? null : (d.bib.zones.get(zone) ?? null), ...(m.action.dit.quand === undefined ? {} : { quand: m.action.dit.quand }) }, ...(mots === undefined ? {} : { mots: doseSure ? mots : { ...mots, dose: null } }) },
      traitement: { ...m.traitement, dose: null, surface: null, dar: null, usage: null, horsCulture: [], aussi: [], numeros: null, zoneChoisie: zone ?? (partoutDit(phrase) ? PARTOUT : null), zonesPossibles: [], cultureAConfirmer: false, deductions: [] },
    }];
  });
  return [...lignes, ...eclater(d, ajoutees, aujourdhui, nouvelleCle)];
}

/** Relit la phrase, sur le téléphone : produits de la ferme et planches qu'une ligne devrait porter, ou pas. */
export function ecartsDe(d: DonneesDictee, phrase: string, lignes: readonly Ligne[], montres: readonly (TraitementMontre | undefined)[], contexte: ContexteRelecture): readonly Ecart[] {
  const traitees = lignes.filter((l) => l.traitement !== null);
  if (traitees.length === 0) return [];
  const ecarts = new Map<string, Ecart>();
  const ajouter = (cle: string, texte: string, plus: Pick<Ecart, 'ajout' | 'lieuOuCulture'> = {}): void => {
    if (!ecarts.has(cle)) ecarts.set(cle, { cle, texte, ...plus });
  };
  // Un produit encore à choisir bloque déjà la ligne ; une fois tous choisis, ceux qui restent dans la phrase se disent.
  const retenus = lignes.flatMap((l, i) => (l.traitement === null ? [] : [montres[i]?.produitId ?? '']));
  const produits = (d.phyto?.produits ?? []).map((p) => ({ id: p.id, nom: p.nomCommercial }));
  if (retenus.every((id) => id !== '')) {
    for (const id of produitsNonRepris(phrase, produits, retenus, traitees.flatMap((l) => l.action.mots?.cible ?? []))) {
      const p = d.phyto?.produits.find((x) => x.id === id);
      if (p === undefined) continue;
      const libelle = libelleProduit(p, d.phyto?.produits ?? []);
      ajouter(`produit:${id}`, `Produit dit, et dans aucune ligne : ${libelle}. Son délai avant récolte ne compte pas.`, { ajout: { sorte: 'produit', id, libelle } });
    }
  }

  // Une culture, une zone ou une planche oubliée reste sans délai avant récolte.
  for (const { nom, ajout } of nomsOublies(d, phrase, lignes, contexte)) ajouter(`nom:${nom}`, `${nom} : dit, et dans aucune ligne.`, { ajout: { ...ajout, libelle: nom }, lieuOuCulture: true });
  const zones = d.bib.hierarchie.zones;
  const dansZone = (zoneId: string, nom: string): boolean => {
    const vues = new Set<string>();
    for (let z = zones.find((x) => x.id === zoneId); z !== undefined && !vues.has(z.id); z = zones.find((x) => x.id === z.zoneParenteId)) {
      vues.add(z.id);
      if (d.bib.zones.get(z.id) === nom) return true;
    }
    return d.bib.zones.get(zoneId) === nom;
  };
  const codesDes = (ids: readonly string[]) => d.plantables.planches.filter((p) => ids.includes(p.id));
  const reprises = codesDes([...contexte.arrivee, ...lignes].flatMap((l) => [...l.action.emplacementIds, ...l.emplacementIds]));
  const cochees = codesDes(traitees.flatMap((l) => l.emplacementIds));
  const dites = planchesDansPhrase(phrase, [...d.bib.zones.values()]);
  const exclues = dites.filter((p) => p.exclue === true);
  for (const { numero, zone, exclue } of dites) {
    const ici = (p: (typeof cochees)[number]): boolean => numeroPlanche(p.code) === numero && (zone === null || dansZone(p.zoneId, zone));
    const ou = `Planche ${String(numero)}${zone === null ? '' : ` de ${zone}`}`;
    if (exclue === true) {
      if (cochees.some(ici)) ajouter(`sauf:${zone ?? ''}:${String(numero)}`, `${ou} : dite « sauf », mais comptée. Décochez-la avec « Corriger » si elle n’est pas traitée.`);
    } else if (!reprises.some(ici) && !exclues.some((x) => x.numero === numero)) {
      // Sans zone dite, celle des lignes ; plusieurs planches possibles : elle s'ajoute avec « Corriger ».
      const zonesLignes = new Set(cochees.map((p) => p.zoneId));
      const candidates = d.plantables.planches.filter((p) => ici(p) && (zone !== null || zonesLignes.has(p.zoneId)));
      const [seule] = candidates;
      const ajout = candidates.length === 1 && seule !== undefined ? { ajout: { sorte: 'planche' as const, id: seule.id, libelle: seule.code } } : {};
      ajouter(`planche:${zone ?? ''}:${String(numero)}`, `${ou} : dite, et dans aucune ligne.${candidates.length === 1 ? '' : ' Ajoutez-la avec « Corriger » si elle est traitée.'}`, { ...ajout, lieuOuCulture: true });
    }
  }
  return [...ecarts.values()];
}

// ── Récolte permise ──────────────────────────────────────────────────────────────────────────

/** Le premier jour permis sur ces planches, tous traitements comptés (registre et phrase) : le délai le plus long. */
export function recoltePermise(connus: TraitementsDar, delai: DelaiDicte): { readonly le: string; readonly produit: string | null } {
  const { culture } = delai;
  const cultureId = culture?.sorte === 'serie' ? culture.serieId : culture?.sorte === 'campagne' ? culture.campagneId : null;
  let le: string = dateRecolteAutorisee(delai.date as DateCalendaire, delai.produit.delaiAvantRecolteJours);
  let produit: string | null = null;
  for (;;) {
    const i = interdictionRecolte(connus.traitements, delai.emplacementIds, le, cultureId);
    if (i === null || i.recolteAutoriseeLe <= le) return { le, produit };
    le = i.recolteAutoriseeLe;
    produit = connus.noms.get(i.produitPhytoId) ?? null;
  }
}
