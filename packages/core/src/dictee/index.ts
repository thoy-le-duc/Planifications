/**
 * T105 — « Jarvis » : vérifie ce que le modèle a compris d'une phrase dictée. Le modèle ne donne que
 * des mots ; ce code seul en tire des identifiants de la ferme et une date. Rien n'est deviné : ce qui
 * manque ou se lit de deux façons est signalé (`problemes`), l'écran le fait corriger. Pur.
 * Contrat : ./test/contrat.ts.
 */
import { designes, motsDe } from './noms.ts';
import { dateAvecAnnee, datePlantee, groupeDit, nombreDiscordant, porte, repartirActions } from './plantations.ts';
import { lireReponse } from './schema.ts';
import type { ActionModele, ActionProposee, ContexteDictee, FermeDictee, MotsDits, ProblemeDictee, ResultatProposition, TypeAction } from './types.ts';

export { cleNom, designes, motsDe } from './noms.ts';
export { dateDictee, lundiApres } from './dates.ts';
export { apparier, associerDoses, lieuxParProduit, partoutDit, type Mention, zoneEntendue, zonesEntendues } from './ecoute.ts';
export { comprendreArrachage, enTeteSimple, type NomsArrachage, type ObjetArrache, type PhraseArrachage } from './arrachage-grammaire.ts';
export { comprendreRecolte, enTeteRecolte, estQualifiee, nomDeSalade, peutEtreSalade, qualificatifsLibres, SALADES, type NomsRecolte, type ObjetRecolte, type PhraseRecolte } from './recolte-grammaire.ts';
export { comprendrePlantation, enTetePlantation, type NomsPlantation, type ObjetPlante, type PhrasePlantation } from './plantation-grammaire.ts';
export { dateDeLaPhrase, datesDites, type DateDePhrase } from './date-phrase.ts';
export { MOT_NOMBRE } from './nombres.ts';
export { gesteDuTravail, Lecture, lemme, racinesTravail, type Clause, type Geste, type Morceau, type NomDit } from './explication.ts';
export { ditMotAMot, entendu, nomsNonRepris, partiesProduit, proches, rapprocherNom, type Rapprochement } from './rapprochement.ts';
export { dosesSansUnite, estSurface, partiesDites, memeQuantite, nombreDeRangsDit, planchesDansPhrase, plate, quantitesDites, rangsComptes, recoltesDites, uniteDite, type PlancheDansPhrase, type QuantiteDite, type RecolteDite } from './quantites.ts';
export * from './terrain.ts';
export { PROBLEMES_CHOIX, porte, repartir, sorteGroupe, type CultureArrachee, type SorteGroupe } from './plantations.ts';
export * from './types.ts';

type Emplacement = FermeDictee['emplacements'][number];

/** Numéro d'une planche : les derniers chiffres de son code (« T2-P01 » → 1). */
export function numeroPlanche(code: string): number | null {
  const m = /(\d+)\D*$/.exec(code);
  return m === null ? null : Number(m[1]);
}

const parNumero = (a: Emplacement, b: Emplacement): number =>
  (numeroPlanche(a.code) ?? Infinity) - (numeroPlanche(b.code) ?? Infinity) || a.code.localeCompare(b.code, 'fr', { numeric: true }) || (a.id < b.id ? -1 : 1);

/** Planches que « P3 », « 3 » ou « planche 3 » désignent parmi `parmi` : le code exact d'abord. */
export function planchesDites(dit: string, parmi: readonly Emplacement[]): readonly Emplacement[] {
  const cle = motsDe(dit).join('');
  const exactes = parmi.filter((e) => motsDe(e.code).join('') === cle);
  if (exactes.length > 0) return exactes;
  const n = /^(?:planche|p)?0*(\d+)$/.exec(cle);
  return n === null ? [] : parmi.filter((e) => numeroPlanche(e.code) === Number(n[1]));
}

/** T143b, T143d : les gestes dont les mots se relisent sur le téléphone. */
const SAISIES: ReadonlySet<TypeAction> = new Set<TypeAction>(['traiter', 'irriguer', 'fertiliser', 'abri', 'observer']);
export const estSaisie = (type: TypeAction): boolean => SAISIES.has(type);

interface Culture {
  readonly especeId: string | null;
  readonly varieteId: string | null;
  readonly problemes: readonly ProblemeDictee[];
}

const dit = (v: string | null | undefined): string | null => (v == null || v.trim() === '' ? null : v.trim());

/**
 * Entre homonymes (« Tomate » de la ferme et de la bibliothèque commune) : celle qui a un itinéraire,
 * sinon la première de la liste (la ferme d'abord). Des noms différents ne se départagent pas.
 */
function homonyme(ids: readonly string[], ferme: FermeDictee): string | null {
  const noms = new Set(ids.map((id) => motsDe(ferme.especes.find((e) => e.id === id)?.nom ?? id).join(' ')));
  return noms.size > 1 ? null : (ids.find((id) => ferme.itineraires.some((i) => i.especeId === id)) ?? ids[0] ?? null);
}

/** La variété désignée et son espèce, ou null si elle est inconnue ou existe dans plusieurs espèces. */
function varieteDe(varietes: FermeDictee['varietes'], ferme: FermeDictee): Culture | null {
  const especeId = homonyme(varietes.map((v) => v.especeId), ferme);
  const v = varietes.find((x) => x.especeId === especeId);
  return v === undefined ? null : { especeId: v.especeId, varieteId: v.id, problemes: [] };
}

function culture(a: ActionModele, ferme: FermeDictee): Culture {
  const espece = dit(a.espece);
  const variete = dit(a.variete);
  if (espece === null && variete === null) return { especeId: null, varieteId: null, problemes: a.type === 'fait' || estSaisie(a.type) ? [] : ['culture_manquante'] };
  if (espece !== null) {
    const especes = designes(espece, ferme.especes);
    const e = homonyme(especes.map((x) => x.id), ferme);
    if (e !== null) {
      if (variete === null) return { especeId: e, varieteId: null, problemes: [] };
      const v = varieteDe(designes(variete, ferme.varietes.filter((x) => especes.some((y) => y.id === x.especeId))), ferme);
      return v ?? { especeId: e, varieteId: null, problemes: ['variete_inconnue'] };
    }
    // Variété rangée comme une espèce (« cœur de pigeon ») : acceptée si elle est seule à porter ce nom.
    const seule = variete === null ? varieteDe(designes(espece, ferme.varietes), ferme) : null;
    return seule ?? { especeId: null, varieteId: null, problemes: ['espece_inconnue'] };
  }
  const v = designes(variete ?? '', ferme.varietes);
  return varieteDe(v, ferme) ?? { especeId: null, varieteId: null, problemes: [v.length === 0 ? 'variete_inconnue' : 'culture_manquante'] };
}

/** « Rang n » veut dire « planche n » seulement si tout itinéraire de la culture a un rang par planche. */
function unRangParPlanche(c: Culture, ferme: FermeDictee): boolean {
  const applicables = ferme.itineraires.filter((i) => i.especeId === c.especeId && (i.varieteId === null || i.varieteId === c.varieteId));
  return applicables.length > 0 && applicables.every((i) => i.rangsParPlanche === 1);
}

/** T143b : les mots d'une saisie, tels que dits. */
function motsDits(a: ActionModele): MotsDits {
  // « 2 kilos » rendu comme une quantité récoltée : c'est la dose dite.
  const enQuantite = (a.type === 'traiter' || a.type === 'fertiliser') && a.dose == null && a.quantite != null;
  return {
    produit: dit(a.produit),
    dose: enQuantite ? (a.quantite ?? null) : (a.dose ?? null),
    doseUnite: dit(a.doseUnite) ?? (enQuantite ? (a.unite ?? null) : null),
    surface: a.surface ?? null,
    cible: dit(a.cible),
    operateur: dit(a.operateur),
    vanne: dit(a.vanne),
    duree: a.duree ?? null,
    recette: dit(a.recette),
    volume: a.volume ?? null,
    equipement: a.equipement ?? null,
    actif: a.actif ?? null,
    nature: a.nature ?? null,
    gravite: a.gravite ?? null,
    note: dit(a.note),
  };
}

/** Un autre geste avec un produit ou une dose dits (« désherbé au vinaigre ») : gardés, pour que l'écran le dise. */
function motsEnPlus(a: ActionModele): { readonly mots?: MotsDits } {
  const mots = motsDits(a);
  return Object.values(mots).some((v) => v !== null) ? { mots } : {};
}

interface Lieu {
  readonly emplacements: readonly Emplacement[];
  readonly probleme: ProblemeDictee | null;
}

const lieu = (probleme: ProblemeDictee | null, emplacements: readonly Emplacement[] = []): Lieu => ({ emplacements, probleme });

function lieuDit(a: ActionModele, c: Culture, ferme: FermeDictee, ici: string | null, perenne = false): Lieu {
  const nomZone = dit(a.zone);
  const planches = (a.planches ?? []).filter((p) => p.trim() !== '');
  const rangs = a.rangs ?? [];
  const plancheIci = ferme.emplacements.find((e) => e.id === ici);

  let zoneId: string | null = null;
  if (nomZone !== null) {
    const zones = designes(nomZone, ferme.zones, true);
    // Deux zones du même nom : on ne choisit pas.
    if (zones.length !== 1) return lieu(zones.length === 0 ? 'zone_inconnue' : 'planche_ambigue');
    zoneId = zones[0]?.id ?? null;
  } else if (planches.length === 0 && rangs.length === 0) {
    if (plancheIci !== undefined) return lieu(null, [plancheIci]);
    if (ici === null) return lieu('emplacement_manquant');
    zoneId = ici;
  } else zoneId = plancheIci?.zoneId ?? ici;

  const deLaZone = ferme.emplacements.filter((e) => e.zoneId === zoneId);
  if (planches.length > 0) {
    const parmi = zoneId === null ? ferme.emplacements : deLaZone;
    const trouvees = planches.map((p) => planchesDites(p, parmi));
    if (trouvees.some((t) => t.length > 1)) return lieu('planche_ambigue');
    return lieu(trouvees.some((t) => t.length === 0) ? 'planche_inconnue' : null, trouvees.flat());
  }
  if (rangs.length > 0) {
    // T142 : une pérenne s'étend par rangs entiers, « rang 3 » est toujours l'emplacement 3.
    if (!perenne && !unRangParPlanche(c, ferme)) return lieu('rangs_sans_planche');
    if (zoneId === null) return lieu('zone_manquante');
    const trouvees = rangs.map((r) => deLaZone.filter((e) => numeroPlanche(e.code) === r));
    if (trouvees.some((t) => t.length > 1)) return lieu('planche_ambigue');
    return lieu(trouvees.some((t) => t.length === 0) ? 'planche_inconnue' : null, trouvees.flat());
  }
  return deLaZone.length === 0 ? lieu('emplacement_manquant') : lieu(null, deLaZone);
}

/** T142 — une espèce pérenne plantée. Ses planches se choisissent ensuite, avec celles de toute la phrase (`repartirActions`). */
function verifierPlantation(a: ActionModele, c: Culture, ferme: FermeDictee, contexte: ContexteDictee): { readonly action: ActionProposee; readonly aRepartir: boolean } {
  const groupe = groupeDit(a);
  // Le lieu seul quand le groupe dit déjà lesquelles : « Dicter ici » ne réduit pas « le reste » à une planche.
  const ici = groupe === null ? contexte.ici : (ferme.emplacements.find((e) => e.id === contexte.ici)?.zoneId ?? contexte.ici);
  const l = lieuDit({ ...a, ...(groupe === null ? {} : { planches: null, rangs: null }) }, c, ferme, ici, true);
  const d = datePlantee(a, contexte.aujourdhui);
  const zoneId = l.emplacements[0]?.zoneId ?? null;
  const enTout = zoneId === null ? 0 : ferme.emplacements.filter((e) => e.zoneId === zoneId).length;
  const ids = [...new Set([...l.emplacements].sort(parNumero).map((e) => e.id))];
  const problemes: ProblemeDictee[] = [...c.problemes];
  if (l.probleme !== null) problemes.push(l.probleme);
  else if (groupe === 'incomplet' || new Set(l.emplacements.map((e) => e.zoneId)).size > 1) problemes.push('planche_ambigue');
  const lieuSur = problemes.length === c.problemes.length;
  if (d.probleme !== null) problemes.push(d.probleme);
  const action: ActionProposee = {
    type: a.type,
    dit: { espece: dit(a.espece), variete: dit(a.variete), zone: dit(a.zone), quand: dit(a.quand) },
    especeId: c.especeId,
    varieteId: c.varieteId,
    emplacementIds: lieuSur || groupe === null ? ids : [],
    date: d.datePlantation,
    ...(d.probleme === null ? {} : { datesPossibles: d.possibles }),
    quantite: null,
    unite: null,
    tache: null,
    temps: 'passe',
    semis: null,
    problemes,
    ...(a.plants == null ? {} : { plants: a.plants }),
    ...nombreDiscordant(a, ids.length),
    ...(zoneId === null
      ? {}
      : {
          plantation: {
            precisionDate: d.precisionDate,
            datePlantation: d.datePlantation,
            zoneId,
            groupe: groupe !== null && groupe !== 'incomplet' ? groupe : groupe === null && ids.length === enTout && (a.rangs ?? []).length + (a.planches ?? []).length === 0 ? { sorte: 'zone' } : { sorte: 'liste', ids },
          },
        }),
  };
  return { action, aRepartir: lieuSur };
}

function verifierAction(a: ActionModele, c: Culture, ferme: FermeDictee, contexte: ContexteDictee, perenne = false): ActionProposee {
  // T142 : « les 3 à droite », « le reste » : la zone d'abord ; les planches se comptent sur toute la phrase (`repartirActions`).
  const groupe = groupeDit(a);
  const ici = groupe === null ? contexte.ici : (ferme.emplacements.find((e) => e.id === contexte.ici)?.zoneId ?? contexte.ici);
  const l = lieuDit(groupe === null ? a : { ...a, planches: null, rangs: null }, c, ferme, ici, perenne);
  const zoneId = l.emplacements[0]?.zoneId;
  // T144 : « j'ai 300 plants à mettre en E1 », sans aucun jour : les plants sont là, c'est pour aujourd'hui ; prévu, jamais noté fait.
  const plantsEnMain = a.plants != null && a.temps === 'futur' && a.decalageJours == null && a.annee == null && dit(a.quand) === null;
  const d = dateAvecAnnee(plantsEnMain ? { ...a, decalageJours: 0 } : a, contexte.aujourdhui, a.type === 'recolter' || a.type === 'fait' || estSaisie(a.type));
  const quantite = a.quantite ?? null;
  const problemes: ProblemeDictee[] = [...c.problemes];
  if (l.probleme !== null) problemes.push(l.probleme);
  else if (groupe === 'incomplet') problemes.push('planche_ambigue');
  if (a.type === 'recolter' && quantite === null) problemes.push('quantite_manquante');
  if (d.probleme !== null) problemes.push(d.probleme);
  return {
    type: a.type,
    dit: { espece: dit(a.espece), variete: dit(a.variete), zone: dit(a.zone), quand: dit(a.quand) },
    especeId: c.especeId,
    varieteId: c.varieteId,
    emplacementIds: groupe !== null ? [] : [...new Set([...l.emplacements].sort(parNumero).map((e) => e.id))],
    date: d.date,
    ...(d.probleme === null ? {} : { datesPossibles: d.possibles }),
    quantite,
    unite: a.unite ?? null,
    tache: dit(a.tache),
    temps: a.temps ?? null,
    semis: a.semis ?? null,
    problemes,
    ...nombreDiscordant(a, new Set(l.emplacements.map((e) => e.id)).size),
    ...(groupe === null || groupe === 'incomplet' || zoneId === undefined || l.probleme !== null ? {} : { groupe: { zoneId, planches: groupe } }),
    ...(d.annee === null ? {} : { annee: d.annee }),
    ...((a.type === 'planter' || a.type === 'semer') && a.plants != null ? { plants: a.plants } : {}),
    ...(estSaisie(a.type) ? {} : motsEnPlus(a)),
  };
}

/**
 * T182 — récolter une pérenne : ses rangs comptent comme ses planches. Une seule zone la porte : « rang 2 » et « les 3
 * de droite » y sont. Sans lieu dit, rien n'est choisi ici : le téléphone lit les cultures en place ce jour-là et demande
 * s'il y en a plusieurs. `sansRangs` : la ferme des séries, pour une planche qui n'en porte pas.
 */
function verifierRecolte(a: ActionModele, c: Culture, ferme: FermeDictee, sansRangs: FermeDictee, contexte: ContexteDictee): ActionProposee {
  const porteuses = ferme.emplacements.filter((e) => porte(e, c));
  const planches = (a.planches ?? []).some((p) => p.trim() !== '');
  const rangs = (a.rangs ?? []).length > 0;
  // « Les 2 gouttières de la serre 1 », et elle en a deux : toute la culture, là.
  const tout = groupeDit(a) === 'incomplet' && (a.cote ?? null) === null && !planches && !rangs && a.reste !== true;
  const siennesLa = tout ? verifierAction({ ...a, nombre: null }, c, { ...ferme, emplacements: porteuses }, contexte, true) : null;
  if (siennesLa !== null && siennesLa.problemes.length === 0 && siennesLa.emplacementIds.length === a.nombre) return siennesLa;
  // « Sur les 8 rangs », et la ferme en a huit : toute la culture ; le téléphone la cherche, et recompte.
  if (tout && dit(a.zone) === null && contexte.ici === null && porteuses.length === a.nombre) return verifierAction({ ...a, nombre: null }, c, ferme, contexte, true);
  const groupe = groupeDit(a) !== null;
  const zones = [...new Set(porteuses.map((e) => e.zoneId))];
  const ici = contexte.ici ?? (!planches && (rangs || groupe) && zones.length === 1 ? (zones[0] ?? null) : null);
  // Le rang d'une autre culture ne rend pas « planche 3 » ambiguë ; s'il n'y a que lui, l'écran dit qu'elle n'y est pas.
  const siennes = { ...ferme, emplacements: ferme.emplacements.filter((e) => e.rang !== true || porteuses.includes(e)) };
  const verifier = (f: FermeDictee): ActionProposee => verifierAction(a, c, f, { ...contexte, ici }, true);
  const premiere = !planches && !rangs ? verifier(ferme) : verifier(siennes);
  const action = premiere.problemes.includes('planche_inconnue') ? verifier(ferme) : premiere;
  // « Rang 1 » d'une série ne dit pas quelle planche.
  if (rangs && !planches && action.emplacementIds.some((id) => !ferme.emplacements.some((e) => e.id === id && (e.rang === true || porteuses.includes(e))))) return verifierAction(a, c, sansRangs, contexte);
  if (!planches && !rangs && !groupe) return action;
  return { ...action, problemes: action.problemes.map((p) => (p === 'emplacement_manquant' ? 'zone_manquante' : p)), planchesNommees: true };
}

const SANS_PLANCHE: ReadonlySet<TypeAction> = new Set<TypeAction>(['irriguer', 'abri']);
const DU_LIEU: ReadonlySet<ProblemeDictee> = new Set<ProblemeDictee>(['emplacement_manquant', 'planche_inconnue', 'planche_ambigue', 'rangs_sans_planche', 'zone_manquante']);

/**
 * T143b — un traitement phyto. Sans lieu dit, la culture suffit : l'écran trouve où elle est en place. Sans
 * culture dite, toutes celles du lieu. Produit, dose, unité et motif restent des mots : le téléphone les
 * rapproche de ses fiches, le délai avant récolte n'est jamais lu ici. T143d : de même pour un apport et une
 * observation ; une vanne ou un abri se cherchent sur le téléphone, sans planche.
 */
function verifierSaisie(a: ActionModele, c: Culture, ferme: FermeDictee, contexte: ContexteDictee): ActionProposee {
  const perenne = ferme.especes.find((e) => e.id === c.especeId)?.perenne === true;
  // Un jour déjà là, dit sans verbe (« soufre sur les fraises ce matin ») : c'est fait ; aucun jour, aucun verbe : à demander.
  const temps = a.temps ?? (a.decalageJours != null && a.decalageJours <= 0 ? 'passe' : null);
  const action = verifierAction({ ...a, temps }, c, ferme, contexte, perenne);
  const mots = motsDits(a);
  const nommees = (a.planches ?? []).some((p) => p.trim() !== '') || (a.rangs ?? []).length > 0 || groupeDit(a) !== null;
  // Une zone dite et vide reste un lieu à corriger : jamais « partout où pousse la culture ».
  const sansLieu = dit(a.zone) === null && !nommees && contexte.ici === null;
  const problemes = action.problemes.filter((p) => !(sansLieu && p === 'emplacement_manquant'));
  return {
    ...action,
    // La quantité lue comme dose ne se dit pas deux fois.
    ...(a.dose == null ? { quantite: a.plants ?? null, unite: null } : {}),
    problemes: SANS_PLANCHE.has(a.type)
      ? problemes.filter((p) => !DU_LIEU.has(p) && !(p === 'zone_inconnue' && a.type === 'irriguer'))
      : a.type !== 'traiter' && sansLieu && c.especeId === null && c.problemes.length === 0 ? ['emplacement_manquant', ...problemes]
      : a.type === 'traiter' && sansLieu && c.especeId === null && c.problemes.length === 0 ? ['culture_manquante', ...problemes] : problemes,
    mots,
    ...(nommees ? { planchesNommees: true } : {}),
  };
}

/**
 * T154 — arracher une plantation pérenne. « Les 7 de gauche » se compte parmi les planches qui portent la
 * culture, dans la zone dite ou la seule qui en a ; sans précision, toutes. Les groupes se comptent ensuite,
 * sur toute la phrase (`repartirActions`). Une plantation ne s'arrache que fait : une date à venir bloque.
 */
function verifierArrachage(a: ActionModele, c: Culture, ferme: FermeDictee, contexte: ContexteDictee): { readonly action: ActionProposee; readonly aRepartir: boolean } {
  const nommees = (a.planches ?? []).some((p) => p.trim() !== '') || (a.rangs ?? []).length > 0;
  const groupe = groupeDit(a);
  const porteuses = ferme.emplacements.filter((e) => porte(e, c));
  const zones = [...new Set(porteuses.map((e) => e.zoneId))];
  const plancheIci = ferme.emplacements.find((e) => e.id === contexte.ici);
  const ici = groupe !== null ? (plancheIci?.zoneId ?? contexte.ici) : contexte.ici;
  // Une seule zone porte la culture : c'est elle ; plusieurs, et des planches sans code : la question est posée.
  const lieuParDefaut = ici ?? (zones.length === 1 ? (zones[0] ?? null) : null);
  const l =
    dit(a.zone) === null && lieuParDefaut === null && (a.planches ?? []).length === 0
      ? lieu(zones.length === 0 ? 'rien_a_arracher' : 'zone_manquante')
      : lieuDit(groupe === null ? a : { ...a, planches: null, rangs: null }, c, ferme, lieuParDefaut, true);
  const quantite = a.quantite ?? a.plants ?? null;
  const problemes: ProblemeDictee[] = [...c.problemes];
  const trouvees = l.emplacements.filter((e) => porteuses.includes(e));
  // Une seule planche (« Dicter ici ») ou des planches nommées : elles ; sinon un groupe, recompté si la culture change.
  const liste = nommees || (groupe === null && dit(a.zone) === null && plancheIci !== undefined);
  if (l.probleme !== null) problemes.push(l.probleme);
  // « 200 plants » sans dire où : ce n'est pas toute la plantation.
  else if (groupe === 'incomplet' || (groupe === null && !liste && quantite !== null)) problemes.push('planche_ambigue');
  else if (trouvees.length === 0 || (liste && trouvees.length < l.emplacements.length)) problemes.push('rien_a_arracher');
  const lieuSur = problemes.length === c.problemes.length;
  const d = dateAvecAnnee(a, contexte.aujourdhui, true);
  if (d.probleme !== null) problemes.push(d.probleme);
  const zoneId = l.emplacements[0]?.zoneId;
  const ids = liste ? [...new Set([...trouvees].sort(parNumero).map((e) => e.id))] : [];
  const sansCulture = liste && l.probleme === null ? l.emplacements.filter((e) => !trouvees.includes(e)).map((e) => e.id) : [];
  const action: ActionProposee = {
    type: 'arracher',
    dit: { espece: dit(a.espece), variete: dit(a.variete), zone: dit(a.zone), quand: dit(a.quand) },
    especeId: c.especeId,
    varieteId: c.varieteId,
    emplacementIds: ids,
    date: d.date,
    ...(d.probleme === null ? {} : { datesPossibles: d.possibles }),
    quantite,
    unite: a.unite ?? null,
    tache: null,
    temps: a.temps ?? null,
    semis: null,
    problemes,
    ...nombreDiscordant(a, new Set(l.emplacements.map((e) => e.id)).size),
    ...(sansCulture.length === 0 ? {} : { planchesEnCause: sansCulture }),
    ...(liste || groupe === 'incomplet' || zoneId === undefined || l.probleme !== null ? {} : { groupe: { zoneId, planches: groupe ?? { sorte: 'zone' } } }),
    ...(d.annee === null ? {} : { annee: d.annee }),
  };
  return { action, aRepartir: lieuSur };
}

/**
 * T154 : un téléphone d'avant plante sur le type 'arracher'. Il reçoit un travail « arrachage » sans culture ni
 * planche, avec des problèmes qu'il connaît : la ligne se lit, et ne se valide pas telle quelle.
 */
export function sansArrachage(actions: readonly ActionProposee[]): readonly ActionProposee[] {
  return actions.map((a) => (a.type !== 'arracher' ? a : enTravailBloque(a, 'arrachage')));
}

const enTravailBloque = (a: ActionProposee, tache: string): ActionProposee => ({
  type: 'fait', dit: a.dit, especeId: null, varieteId: null, emplacementIds: [], date: a.date, quantite: null, unite: null, tache, temps: a.temps ?? null, semis: null, problemes: ['culture_manquante', 'emplacement_manquant'],
});

/** Les nouveaux gestes de T143b et T143d, et le travail dont un téléphone d'avant lit le nom. */
const TACHES_SAISIES: Readonly<Partial<Record<ActionProposee['type'], string>>> = { traiter: 'traitement', irriguer: 'irrigation', fertiliser: 'apport', abri: 'état de serre', observer: 'observation' };

/**
 * T143b : comme `sansArrachage`, pour un téléphone qui n'annonce pas 'saisies' (un traitement) ou 'terrain' (T143d :
 * le téléphone de T143b ne connaît que le traitement) : une ligne lisible et bloquée, jamais retirée.
 */
export function sansSaisies(actions: readonly ActionProposee[], gestes: ReadonlySet<string> = new Set()): readonly ActionProposee[] {
  return actions.map((a) => {
    const tache = TACHES_SAISIES[a.type];
    return tache === undefined || gestes.has(a.type === 'traiter' ? 'saisies' : 'terrain') ? a : enTravailBloque(a, tache);
  });
}

/** `brut` : le JSON du modèle, déjà analysé. Hors schéma : rejeté en entier. */
export function verifierProposition(brut: unknown, ferme: FermeDictee, contexte: ContexteDictee): ResultatProposition {
  const lue = lireReponse(brut);
  if (lue === null) return { ok: false, erreur: 'hors_schema' };
  // Les rangs ne servent qu'aux pérennes, plantées, traitées, récoltées ou arrachées (et à une espèce pas comprise, qui en est peut-être une) : pour le reste, les planches et les gouttières.
  const sansRangs = { ...ferme, emplacements: ferme.emplacements.filter((e) => e.rang !== true) };
  const ignorees = new Set<ActionProposee>();
  const proposees = lue.actions.map((a) => {
    const c = culture(a, ferme);
    if (a.type === 'arracher') {
      const { action, aRepartir } = verifierArrachage(a, c, ferme, contexte);
      if (!aRepartir) ignorees.add(action);
      return action;
    }
    // Une pérenne se traite aussi sur ses rangs.
    if (estSaisie(a.type)) return verifierSaisie(a, c, c.especeId === null || ferme.especes.find((e) => e.id === c.especeId)?.perenne === true ? ferme : sansRangs, contexte);
    if (a.type === 'recolter' && ferme.especes.find((e) => e.id === c.especeId)?.perenne === true) return verifierRecolte(a, c, ferme, sansRangs, contexte);
    if (a.type !== 'planter' || ferme.especes.find((e) => e.id === c.especeId)?.perenne !== true) {
      const action = verifierAction(a, c, a.type === 'planter' && c.especeId === null ? ferme : sansRangs, contexte);
      return a.type === 'recolter' && ((a.planches ?? []).some((p) => p.trim() !== '') || (a.rangs ?? []).length > 0) ? { ...action, planchesNommees: true as const } : action;
    }
    const { action, aRepartir } = verifierPlantation(a, c, ferme, contexte);
    if (!aRepartir) ignorees.add(action);
    return action;
  });
  const numeros = lue.actions.map((a) => (a.type !== 'recolter' ? [] : [...(a.planches ?? []).map((p) => p.trim()).filter((p) => p !== ''), ...(a.rangs ?? []).map(String)]));
  const actions = repartirActions(proposees, ferme, ignorees).map((a, i) => ((numeros[i] ?? []).length === 0 ? a : { ...a, numerosRendus: numeros[i] ?? [] }));
  return { ok: true, actions, ...(lue.questions.length === 0 ? {} : { questions: lue.questions }), ...(lue.incompris ? { incompris: true } : {}) };
}
