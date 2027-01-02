/**
 * T143b — un traitement dicté, dans CETTE base : la culture en place, le produit parmi les fiches de la ferme, la
 * dose, la surface, le délai avant récolte, et ce qui manque. Pur. Les règles sont celles du formulaire
 * (../aujourdhui/traitement/regles.ts, donnees.ts) : rien n'est recopié, le registre est le même.
 *
 * Jamais deviné : un produit approchant se choisit, une dose sans unité se demande, une quantité dite pour
 * plusieurs cultures attend « au total » ou « pour chaque culture ».
 */
import { avertissementDose, dateRecolteAutorisee, enVigueurDesTraitements, interdictionRecolte, jourMois, repartirQuantite, surfaceEmplacements, type DateCalendaire, type TraitementLu } from '@planif/core';
import { apparier, associerDoses, cleNom, contenantsDits, dateDeLaPhrase, dateDictee, datesDites, dosesSansUnite, dureesDites, entendu, equipementsDits, estSaisie, estSurface, Lecture, lemme, lieuxParProduit, memeQuantite, motsDe, naturesDites, nomsNonRepris, numeroPlanche, partiesDites, partiesProduit, partoutDit, planchesDansPhrase, plate, proches, quantitesDites, racinesTravail, rangsComptes, rapprocherNom, recoltesDites, uniteDite, vannesDites, zoneEntendue, zonesEntendues, type ActionProposee, type DateDePhrase, type Geste, type Mention, type ProblemeDictee, type QuantiteDite } from '@planif/core/dictee';
import type { UsageEphy } from '@planif/core/ephy';
import type { CultureEnPlace, ProduitUtilisable, SaisieDuTraitement } from '../aujourdhui/traitement/donnees.ts';
import { lireNombreSansDoute, phraseAmbigue } from '../aujourdhui/traitement/nombres.ts';
import { darPropose, enFrancais, ephyInconnu, libelleProduit, lireJours, sansSurface, unitePorteeParSurface, usageAChoisir, usagesCultures, type EtatCatalogue } from '../aujourdhui/traitement/regles.ts';
import type { TraitementsDar } from '../aujourdhui/dar.ts';
import type { Alerte, Choix, Ligne, ProblemeLigne } from './analyse.ts';
import type { DonneesDictee } from './lecture.ts';
import { cocherArrachages, estArrachage, gesteDe, preparerArrachages, tempsArrachage } from './arrachage.ts';
import { lieuRecolte } from './recolte.ts';
import { cocherPlantations, entendrePlantations } from './plantation-phrase.ts';
import { cocherChoisies, cocherRecoltes, entendreToutes } from './recolte-phrase.ts';
import { ajouterTerrain, ecartsTerrain, lieuxTerrain, preparerTerrain, produitApport, travailNonPrevu, TRAVAUX_CONNUS } from './terrain.ts';

/** « Au total » ou « pour chaque culture », par quantité partagée. */
export type Repartition = 'total' | 'chacune';
export type Repartitions = ReadonlyMap<string, Repartition>;

/**
 * Ce que l'utilisateur a tapé ou choisi sur la ligne ; null : ce qui est dit, ou proposé. Commun au traitement et aux
 * saisies de terrain (T143d, ./terrain.ts) : la phrase se relit de la même façon.
 */
export interface SuiviLigne {
  /** Même produit, même dose, même jour dits : une seule quantité, peut-être, pour plusieurs lignes. */
  readonly lot: string;
  readonly produitId: string | null;
  readonly dose: string | null;
  readonly unite: string | null;
  readonly surface: string | null;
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
  /** T143d : ce qui vient d'être dit juste avant, proposé d'un bouton. Jamais écrit sans ce tap. */
  readonly proposes: readonly Proposee[];
}

/** « Tomate en E1 ? Oui », « Contre les pucerons ? Oui ». */
export type Proposee =
  | { readonly sorte: 'lieu'; readonly libelle: string; readonly especeId: string | null; readonly varieteId: string | null; readonly emplacementIds: readonly string[] }
  | { readonly sorte: 'motif'; readonly libelle: string; readonly motif: string };

export interface TraitementLigne extends SuiviLigne {
  readonly cible: string | null;
  readonly operateur: string | null;
  readonly dar: string | null;
  readonly usage: number | null;
}

/** Ce qui se relit de la phrase pour cette ligne ; null : un geste d'avant T143b. */
export const suiviDe = (l: Ligne): SuiviLigne | null => l.traitement ?? l.terrain;
export function suivre(l: Ligne, change: Partial<SuiviLigne>): Pick<Ligne, 'traitement' | 'terrain'> {
  return { traitement: l.traitement === null ? null : { ...l.traitement, ...change }, terrain: l.terrain === null ? null : { ...l.terrain, ...change } };
}

/** Une quantité totale dite pour plusieurs lignes. */
export interface Partage {
  readonly lot: string;
  /** « 2 kg de bouillie bordelaise ». */
  readonly quantite: string;
  readonly nombre: number;
  readonly choix: Repartition | null;
  /** T143d : un apport, sur plusieurs endroits. */
  readonly apport?: true;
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

export function suiviNeuf(a: ActionProposee): SuiviLigne {
  const lot = JSON.stringify([...(a.type === 'traiter' ? [] : [a.type]), cleNom(a.mots?.produit ?? ''), a.mots?.dose ?? null, uniteDite(a.mots?.doseUnite ?? '') ?? (a.type === 'traiter' ? null : (a.mots?.doseUnite ?? null)), a.date]);
  return { lot, produitId: null, dose: null, unite: null, surface: null, horsCulture: [], aussi: [], doseDuMelange: null, nonEntendus: [], phraseDit: null, surfaceDite: null, produitDit: null, cultureAConfirmer: false, numeros: null, zoneChoisie: null, zonesPossibles: [], deductions: [], proposes: [] };
}
export const traitementDe = (a: ActionProposee): TraitementLigne | null => (a.type === 'traiter' ? { ...suiviNeuf(a), cible: null, operateur: null, dar: null, usage: null } : null);

/** Un produit de plus sur les mêmes planches : sa dose est à indiquer. */
function avecProduit(l: Ligne, produit: string, cle: number, choisi: string | null, doseDuMelange: string | null): Ligne {
  const t = suiviDe(l);
  if (t === null || l.action.mots === undefined) return l;
  const action: ActionProposee = { ...l.action, mots: { ...l.action.mots, produit, dose: null } };
  const neuve: Ligne = { ...l, cle, action, traitement: l.traitement === null ? null : { ...l.traitement, dar: null, usage: null } };
  return { ...neuve, ...suivre(neuve, { ...suiviNeuf(action), produitId: choisi, unite: t.unite, surface: t.surface, horsCulture: t.horsCulture, aussi: t.aussi, surfaceDite: t.surfaceDite, cultureAConfirmer: t.cultureAConfirmer, deductions: t.deductions, doseDuMelange }) };
}

const PROBLEMES_DATE: ReadonlySet<ProblemeDictee> = new Set<ProblemeDictee>(['date_ambigue', 'date_passee', 'date_future', 'date_incomprise', 'date_discordante']);

/** Les gestes d'une phrase : à chacun sa partie, ses mots et son jour. */
export const presentsDe = (actions: readonly ActionProposee[]): ReadonlySet<Geste> => new Set(actions.map(gesteDe));

/**
 * La phrase à lire pour ces lignes : le verbe d'un geste qu'aucune ne porte n'est pas vide de sens. Un produit, une
 * vanne, un équipement nommés sans verbe (« mis 2 tonnes de compost ») disent aussi de quel geste on parle.
 */
export function lectureDe(phrase: string, actions: readonly ActionProposee[]): Lecture {
  const presents = presentsDe(actions);
  const lecture = new Lecture(phrase, presents);
  for (const a of actions) if (gesteDe(a) === 'fait' && a.tache !== null) lecture.tache(a.tache);
  if (presents.size < 2 && !presents.has('irriguer') && !presents.has('observer')) return lecture;
  const mots = new Lecture(phrase);
  for (const a of actions) {
    const nom = a.type === 'irriguer' ? a.mots?.recette : a.mots?.produit;
    const ou = nom == null ? null : mots.meilleure(nom, proches);
    if (ou !== null) lecture.ancrer(a.type, ou);
  }
  if (presents.has('abri')) for (const e of equipementsDits(phrase)) lecture.ancrer('abri', e.debut, true);
  if (presents.has('irriguer')) for (const m of plate(phrase).matchAll(/(?<!\p{L})(?:vannes?|electrovannes?|secteurs?|v\d+)(?!\p{L})/gu)) lecture.ancrer('irriguer', m.index, true);
  // « 20 minutes sur la 12 » : une vanne et une durée, sans verbe.
  if (presents.has('irriguer')) {
    const durees = dureesDites(phrase);
    for (const v of vannesDites(phrase, [])) if (lecture.clauses.some((c) => v.debut >= c.debut && v.debut < c.fin && durees.some((x) => x.debut >= c.debut && x.debut < c.fin))) lecture.ancrer('irriguer', v.debut);
  }
  if (presents.has('observer')) {
    // « Traité au Success 4, thrips » : le ravageur visé, pas une observation.
    const vues = [...plate(phrase).matchAll(/\p{L}+/gu)].filter((m) => naturesDites(m[0]).size > 0 && lecture.gesteA(m.index, false) !== 'traiter');
    for (const m of vues) lecture.ancrer('observer', m.index);
  }
  return lecture;
}

/** Ce qu'un geste lit : sa partie, seule (`propre`) et avec l'en-tête de la phrase (`partie`). Jamais celle d'un autre geste. */
export interface PartieGeste {
  readonly partie: string;
  readonly propre: string;
}
const partieDuGeste = (lecture: Lecture, geste: Geste, presents: ReadonlySet<Geste>): PartieGeste => ({ partie: lecture.partieDe(geste, presents), propre: lecture.partieDe(geste, presents, false) });

/**
 * « Traité les fraises il y a 3 jours…, et traité les tomates… » : le même verbe redit, et un seul des deux a son jour.
 * Un jour en tête vaut pour toute sa phrase, pas après le point. Ce jour ; null : aucun doute.
 */
function partageDeJour(phrase: string, texte: string, geste: Geste, jourDicte: DateCalendaire, lecture: Lecture): DateDePhrase | null {
  const verbes = geste === 'fait' ? lecture.travauxDits(TRAVAUX_CONNUS) : lecture.verbesDits(new Set([geste]));
  const debuts = lecture.debutsDe(verbes.filter((v) => texte.startsWith(phrase.slice(v.debut, v.debut + v.texte.length), v.debut)).map((v) => v.debut));
  if (debuts.length < 2) return null;
  const enTete = dateDeLaPhrase(phrase.slice(0, lecture.finEnTete()), jourDicte);
  const jours = debuts.map((x, i) => {
    const sien = dateDeLaPhrase(texte.slice(i === 0 ? 0 : x, debuts[i + 1] ?? texte.length), jourDicte);
    return sien.quand === null && enTete.quand !== null && x < lecture.finDePhrase() ? enTete : sien;
  });
  const dit = jours.find((j) => j.quand !== null);
  return dit === undefined || dit.date === jourDicte || jours.every((j) => j.quand !== null && j.date === dit.date) ? null : dit;
}

/** Le jour d'un geste : dit dans sa partie, ou en tête de phrase. Aucun, et un autre jour est dit ailleurs : demandé. Sinon aujourd'hui. */
function jourDuGeste(phrase: string, { partie, propre }: PartieGeste, jourDicte: DateCalendaire, geste: Geste, lecture: Lecture): DateDePhrase {
  const sien = dateDeLaPhrase(propre, jourDicte);
  const demander = (dit: DateDePhrase): DateDePhrase => ({ ...sien, quand: dit.quand, probleme: 'date_ambigue', possibles: [...new Set([jourDicte, dit.date, ...dit.possibles])].filter((x) => x <= jourDicte) });
  const partage = dateDeLaPhrase(partie, jourDicte).quand === null ? null : partageDeJour(phrase, propre, geste, jourDicte, lecture);
  if (partage !== null) return demander(partage);
  if (lecture.jourDouteux(geste)) return demander(dateDeLaPhrase(phrase, jourDicte));
  if (sien.quand !== null || propre === phrase) return sien;
  const enTete = dateDeLaPhrase(partie, jourDicte);
  if (enTete.quand !== null) return enTete;
  const ailleurs = dateDeLaPhrase(phrase, jourDicte);
  return ailleurs.quand === null || [ailleurs.date, ...ailleurs.possibles].every((x) => x >= jourDicte) ? sien : demander(ailleurs);
}

/** Le jour de chaque geste, lu dans la phrase par le code (`jourDicte` : le jour où elle a été dite). « Il faut traiter » n'est pas fait. */
export function dater(actions: readonly ActionProposee[], phrase: string, jourDicte: string): readonly ActionProposee[] {
  const lecture = lectureDe(phrase, actions);
  const presents = presentsDe(actions);
  const jour = jourDicte as DateCalendaire;
  const datees = deuxJours(lecture, presents, jour, joursDeChacune(phrase, lecture, presents, jour, actions, actions.map((a): ActionProposee => {
    if (a.type === 'observer') return daterUne(a, jourObserve(phrase, lecture, presents, jour));
    const geste = gesteDe(a);
    const parts = partieDuGeste(lecture, geste, presents);
    const lu = jourDuGeste(phrase, parts, jour, geste, lecture);
    return estSaisie(a.type) ? daterUne(a, lu) : daterAuPlan(geste === 'arracher' ? tempsArrachage(a, parts.partie, jour) : a, datesDites(parts.propre).length > 0 ? parts.propre : parts.partie, phrase, lu, jour);
  })));
  return datees.map((a, i) => ((a.type !== 'recolter' && a.type !== 'planter' && a.type !== 'semer') || actions[i] === undefined || actions[i].date === a.date ? a : { ...a, jourRendu: actions[i].date }));
}

/** « Lundi ou lundi prochain » : deux jours dits pour le même geste ; lequel, cela se demande. */
function deuxJours(lecture: Lecture, presents: ReadonlySet<Geste>, jour: DateCalendaire, actions: readonly ActionProposee[]): readonly ActionProposee[] {
  return actions.map((a) => {
    const partie = lecture.partieDe(gesteDe(a), presents);
    const dits = datesDites(partie);
    const i = dits.findIndex((x, n) => /^[ ,]*ou(?: bien)? *$/.test(plate(partie).slice(x.fin, dits[n + 1]?.debut ?? 0)));
    if (i < 0) return a;
    const dejaFait = a.type !== 'planter' && a.type !== 'semer';
    const possibles = [...new Set(dits.slice(i, i + 2).flatMap((x) => dateDictee({ quand: partie.slice(x.debut, x.fin), decalageJours: null, temps: a.temps ?? null, dejaFait }, jour).possibles))];
    return possibles.length < 2 ? a : { ...a, problemes: [...a.problemes.filter((p) => !PROBLEMES_DATE.has(p)), 'date_ambigue'], datesPossibles: possibles };
  });
}

/** « 3 kilos de fraises hier et 2 kilos de tomates ce matin » : à chaque récolte le jour qui la touche, pas celui de l'autre. */
function joursDeChacune(phrase: string, lecture: Lecture, presents: ReadonlySet<Geste>, jour: DateCalendaire, rendues: readonly ActionProposee[], actions: readonly ActionProposee[]): readonly ActionProposee[] {
  return actions.map((a, n) => {
    const memes = actions.filter((x) => gesteDe(x) === gesteDe(a));
    if (estSaisie(a.type) || memes.length < 2 || a.plantation !== undefined || a.annee !== undefined) return a;
    const partie = lecture.partieDe(gesteDe(a), presents);
    const dits = datesDites(partie).map((x) => ({ debut: x.debut, date: dateDictee({ quand: partie.slice(x.debut, x.fin), decalageJours: null, temps: a.temps ?? null, dejaFait: a.type !== 'planter' && a.type !== 'semer' }, jour) }));
    if (new Set(dits.map((x) => x.date.date)).size < 2) return a;
    const ou = memes.map((x) => new Lecture(partie).meilleure(x.dit.variete ?? x.dit.espece ?? '', proches));
    // Sans nom à toucher (« les 2 de gauche hier, le reste aujourd'hui ») : dans l'ordre où c'est dit.
    const nommees = ou.every((x) => x !== null) && new Set(ou).size === ou.length;
    const i = memes.indexOf(a);
    // « Hier 20 kilos d'asperges et ce matin 25 » : deux quantités, chacune touche son jour.
    const dites = a.type === 'recolter' ? recoltesDites(partie) : [];
    const quantites = memes.map((x) => dites.filter((q) => q.valeur === x.quantite));
    const ouQuantite = quantites.map((q) => q[0]?.debut ?? 0);
    if (a.type === 'recolter' && quantites.every((q) => q.length === 1) && new Set(ouQuantite).size === memes.length) {
      const sien = dits[apparier(ouQuantite, dits.map((x) => x.debut))[i] ?? -1]?.date;
      // L'assistant et la phrase disent le même jour : rien à demander.
      if (sien?.probleme === null && rendues[n]?.date === sien.date) return { ...a, date: sien.date, problemes: a.problemes.filter((p) => !PROBLEMES_DATE.has(p)) };
    }
    const rang = nommees ? apparier(ou, dits.map((x) => x.debut))[i] : memes.length === dits.length ? i : null;
    const sien = rang == null ? undefined : dits[rang]?.date;
    if (sien === undefined || sien.date === a.date || sien.probleme !== null) return a;
    return { ...a, date: sien.date, problemes: [...a.problemes.filter((p) => !PROBLEMES_DATE.has(p)), 'date_ambigue'], datesPossibles: [...new Set([sien.date, a.date])] };
  });
}

/**
 * Récolte, plantation, semis, travail prévu : le jour rendu par le modèle n'est gardé que si ses mots sont dits pour CE
 * geste. Sinon il se relit dans la phrase ; aucun jour dit, et le modèle en donne un autre qu'aujourd'hui : demandé.
 */
/* `partie` : là où ce geste dit son jour ; l'en-tête (« hier coupé le chauffage, et… ») seulement s'il n'en dit pas. */
function daterAuPlan(a: ActionProposee, partie: string, phrase: string, lu: DateDePhrase, jour: DateCalendaire): ActionProposee {
  // Deux mots, aucun geste, aucun nombre : rien à relire.
  if (motsDe(phrase).length < 3 && !/\d/.test(phrase) && new Lecture(phrase).nombreDeGestes() === 0) return a;
  const quand = a.dit.quand ?? null;
  // « Avant-hier » dit, « hier » rendu : le mot est là, le jour non.
  const mots = motsDe(quand ?? '');
  const autour = datesDites(partie).map((x) => partie.slice(x.debut, x.fin)).filter((t) => mots.length > 0 && mots.length < motsDe(t).length && mots.every((m) => motsDe(t).includes(m)));
  const dementi = autour.length > 0 && autour.every((t) => dateDictee({ quand: t, decalageJours: null, temps: a.temps ?? null, dejaFait: a.type !== 'planter' && a.type !== 'semer' }, jour).date !== a.date);
  if (quand !== null && !dementi && entendu(quand, partie).entier) return a;
  const annee = a.annee ?? (a.plantation === undefined || a.date.slice(0, 4) === jour.slice(0, 4) ? null : Number(a.date.slice(0, 4)));
  if (annee !== null && anneeEntendue(annee, phrase)) return a;
  const { plantation, ...sans } = a;
  const avec = (date: string, probleme: ProblemeDictee | null, possibles: readonly string[]): ActionProposee => {
    const reste = Object.fromEntries(Object.entries(sans).filter(([k]) => k !== 'annee' && k !== 'datesPossibles')) as unknown as ActionProposee;
    return { ...reste, date, dit: { ...a.dit, quand: lu.quand }, problemes: [...a.problemes.filter((p) => !PROBLEMES_DATE.has(p)), ...(probleme === null ? [] : [probleme])], ...(probleme === null ? {} : { datesPossibles: possibles }), ...(plantation === undefined ? {} : { plantation: { ...plantation, precisionDate: 'jour', datePlantation: date } }) };
  };
  if (lu.quand === null) {
    // Rien de dit, rien de rendu : le serveur a déjà jugé (aujourd'hui, ou « à venir, mais quand ? »).
    if (quand === null && annee === null && a.date === jour) return a;
    // Prévu, pas fait, ou des plants sans verbe (« 200 plants en T2 », T144) : le jour se montre et se dit « pas dit ».
    const aVenir = a.temps === 'futur' && a.date > jour;
    const plantsSansVerbe = a.plants !== undefined && new Lecture(phrase).verbesDits(new Set(['planter', 'semer'])).length === 0;
    if (plantation === undefined && (a.type === 'planter' || a.type === 'semer') && (aVenir || plantsSansVerbe)) return { ...a, jourPasDit: true };
    return plantation === undefined ? avec(jour, 'date_ambigue', [...new Set([jour, a.date])]) : avec(jour, 'date_incomprise', []);
  }
  if (lu.probleme === 'date_ambigue' && lu.possibles.length > 1) return avec(jour, 'date_ambigue', lu.possibles);
  const d = dateDictee({ quand: lu.quand, decalageJours: null, temps: a.temps ?? null, dejaFait: a.type !== 'planter' && a.type !== 'semer' }, jour);
  return a.date === d.date && !a.problemes.some((p) => PROBLEMES_DATE.has(p)) && d.probleme === null ? a : avec(d.date, d.probleme, d.possibles);
}
/** « En 2019 », « en 19 », « deux mille dix-neuf ». */
const anneeEntendue = (annee: number, phrase: string): boolean => /(?<!\p{L})deux mille(?!\p{L})/u.test(plate(phrase)) || new RegExp(`(?<!\\d)(?:20)?${String(annee).slice(2)}(?!\\d)`).test(phrase) || phrase.includes(String(annee));

/** « Vu des pucerons, il faudra traiter » : ce qui est à faire est dans la note, la vue est faite. */
function jourObserve(phrase: string, lecture: Lecture, presents: ReadonlySet<Geste>, jour: DateCalendaire): DateDePhrase {
  const parts = partieDuGeste(lecture, 'observer', presents);
  const { partie } = parts;
  const lu = jourDuGeste(phrase, parts, jour, 'observer', lecture);
  if (lu.probleme === 'date_ambigue') return { ...lu, pasFait: false, incertain: false };
  const vues = lecture.clauses.map((c) => partie.slice(c.debut, c.fin)).filter((t) => !dateDeLaPhrase(t, jour).pasFait);
  if (!vues.some((t) => naturesDites(t).size > 0 || /(?<!\p{L})(?:vue?s?|observ|constat|remarqu|reper|il y a)/u.test(plate(t)))) return lu;
  const fait = dateDeLaPhrase(vues.join(' '), jour);
  return { ...(fait.quand === null ? { ...fait, date: lu.pasFait ? jour : lu.date, quand: lu.pasFait ? null : lu.quand, probleme: lu.pasFait ? null : lu.probleme, possibles: lu.pasFait ? [] : lu.possibles } : fait), pasFait: false, incertain: false };
}

function daterUne(a: ActionProposee, lu: DateDePhrase): ActionProposee {
  // L'année et les dates du modèle ne servent plus.
  const reste = Object.fromEntries(Object.entries(a).filter(([k]) => k !== 'annee' && k !== 'datesPossibles')) as unknown as ActionProposee;
  return {
    ...reste,
    date: lu.date,
    temps: lu.pasFait || a.temps === 'futur' ? 'futur' : lu.incertain ? null : 'passe',
    dit: { ...a.dit, quand: lu.quand },
    problemes: [...a.problemes.filter((p) => !PROBLEMES_DATE.has(p)), ...(lu.probleme === null ? [] : [lu.probleme])],
    ...(lu.possibles.length === 0 ? {} : { datesPossibles: lu.possibles }),
  };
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
  const complete = seule !== undefined && portent.length === 1 && cleNom(seule) === cleNom(dit) && dits.some((m) => m.length > 3) && mots(dit).every((m) => dits.includes(m) || (m.length > 1 && !/\d/.test(m)));
  return complete ? { nom: dit, dit: e.texte } : { nom: e.texte, dit: null };
}

/**
 * Une valeur de l'assistant n'est préremplie que si elle se retrouve dans la phrase. Sinon le champ est vide, à
 * remplir, comme si elle n'avait pas été rendue : dose, unité, surface, produit, cible, opérateur.
 */
function entendre(d: DonneesDictee, phrase: string, l: Ligne): Ligne {
  const { mots } = l.action;
  if (suiviDe(l) === null || mots === undefined) return l;
  const { actifs, archives } = fichesDe(d, l);
  const noms = [...actifs.map((p) => p.nom), ...(mots.produit === null ? [] : [mots.produit])];
  const quantites = quantitesDuGeste(l, phrase, noms);
  const doses = quantites.filter((q) => !estSurface(q) && q.dans !== true);

  const unite = uniteDite(mots.doseUnite ?? '');
  const { dose } = mots;
  const entiere = dose !== null && unite !== null && doses.some((q) => memeQuantite({ valeur: dose, unite }, q));
  // Le nombre est dit, l'unité non (« dose 2 »), ou elle ne se lit pas (« 20 grammes pour 10 litres »).
  const nombreSeul = dose !== null && !entiere && (dosesSansUnite(phrase, noms).some((x) => x.valeur === dose) || doses.some((q) => q.valeur === dose && (unite === null || q.unite.includes(' '))));
  const uniteSeule = dose === null && unite !== null && doses.some((q) => q.unite === unite);
  const uniteDitee = unite === null && mots.doseUnite !== null && entendu(mots.doseUnite, phrase).entier;

  const surface = mots.surface !== null && quantites.some((q) => estSurface(q) && memeQuantite({ valeur: mots.surface ?? 0, unite: 'm²' }, q)) && l.traitement !== null ? mots.surface : null;
  const fiches = [...actifs.map((p) => p.nom), ...archives];
  const produitsLus = mots.produit === null ? [] : partiesProduit(mots.produit, actifs).flatMap((x) => produitEntendu(x, phrase, fiches) ?? []);
  const dits = (v: string | null): string | null => {
    if (v === null) return null;
    const e = entendu(v, phrase);
    return e.entier ? v : e.texte === '' ? null : e.texte;
  };
  const lus = {
    ...mots,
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
  const t = suiviNeuf(action);
  const autre = (dose !== null && lus.dose === null) || (mots.doseUnite !== null && lus.doseUnite === null) ? [...new Set(doses.map((q) => `« ${q.texte} »`))].join(', ') : '';
  return { ...l, action, ...suivre(l, { ...t, nonEntendus, phraseDit: autre === '' ? null : autre, produitDit: produitsLus.length === 1 ? (produitsLus[0]?.dit ?? null) : null }) };
}

/** Les fiches où chercher le produit : celles du registre phyto, ou les fertilisants (T143d). */
export function fichesDe(d: DonneesDictee, l: Ligne): { readonly actifs: readonly { readonly id: string; readonly nom: string }[]; readonly archives: readonly string[] } {
  return l.action.type === 'fertiliser' ? { actifs: d.terrain?.fertilisants ?? [], archives: d.terrain?.fertilisantsArchives ?? [] } : { actifs: (d.phyto?.produits ?? []).map((p) => ({ id: p.id, nom: p.nomCommercial })), archives: d.phyto?.archives ?? [] };
}

/** Les quantités dites ; un apport se compte aussi en brouettes ou en sacs (T143d). */
export function quantitesDuGeste(l: Ligne, phrase: string, noms: readonly string[]): readonly QuantiteDite[] {
  const dites = quantitesDites(phrase, noms);
  return l.action.type === 'fertiliser' ? [...dites, ...contenantsDits(phrase).filter((c) => !dites.some((q) => q.debut < c.fin && q.fin > c.debut)).map((c) => ({ ...c, texte: phrase.slice(c.debut, c.fin) }))].sort((a, b) => a.debut - b.debut) : dites;
}

/** « Success 4 2 L/ha et bouillie 3 kg/ha » : chaque dose au produit (ou à la culture) qu'elle touche ; au doute, demandée. */
function associer(phrase: string, lignes: readonly Ligne[], noms: readonly string[]): readonly Ligne[] {
  const traitees = lignes.filter((l) => suiviDe(l) !== null);
  const [premiere] = traitees;
  if (premiere === undefined) return lignes;
  const produits = [...new Set(traitees.map((l) => l.action.mots?.produit ?? ''))];
  const doses = quantitesDuGeste(premiere, phrase, noms).filter((q) => !estSurface(q) && q.dans !== true);
  const nues = dosesSansUnite(phrase, noms).filter((x) => !doses.some((q) => q.valeur === x.valeur));
  // « Dose max 3, j'ai mis 2 » : un seul produit, une seule culture, deux doses ; on ne sait pas laquelle.
  const cultures = new Set(traitees.map((l) => l.action.dit.espece ?? l.especeId ?? l.action.dit.zone));
  if (produits.length === 1 && cultures.size === 1 && new Set(doses.map((q) => `${String(q.valeur)} ${q.unite}`)).size + nues.length > 1) {
    const dites = [...doses.map((q) => q.texte), ...nues.map((x) => phrase.slice(x.debut, x.fin))].map((x) => `« ${x} »`).join(', ');
    return lignes.map((l) => (l.action.mots === undefined ? l : { ...l, action: { ...l.action, mots: { ...l.action.mots, dose: null } }, ...suivre(l, { deductions: [...(suiviDe(l)?.deductions ?? []), `Plusieurs doses dites : ${dites}. Indiquez la bonne.`] }) }));
  }
  if (traitees.length < 2 || doses.length === 0 || (produits.length === 1 && new Set(doses.map((q) => `${String(q.valeur)} ${q.unite}`)).size < 2)) return lignes;
  const ancre = (l: Ligne): string => (produits.length > 1 ? (suiviDe(l)?.produitDit ?? l.action.mots?.produit) : (l.action.dit.espece ?? l.action.dit.variete ?? l.action.dit.zone)) ?? '';
  const ancres = [...new Set(traitees.map(ancre))];
  const siennes = associerDoses(phrase, ancres, noms);
  return lignes.map((l) => {
    const { mots } = l.action;
    const t = suiviDe(l);
    if (t === null || mots?.dose == null) return l;
    const q = siennes[ancres.indexOf(ancre(l))] ?? null;
    const unite = uniteDite(mots.doseUnite ?? '');
    if (q !== null && unite !== null && memeQuantite({ valeur: mots.dose, unite }, q)) return l;
    const lue = q?.valeur != null && uniteDite(q.unite) !== null ? q : null;
    const action: ActionProposee = { ...l.action, mots: { ...mots, dose: lue?.valeur ?? null, doseUnite: lue?.unite ?? null } };
    const dites = [...new Set(doses.map((x) => `« ${x.texte} »`))].join(', ');
    return { ...l, action, ...suivre(l, { lot: suiviNeuf(action).lot, deductions: [...t.deductions, lue === null ? `La phrase dit ${dites} : laquelle pour ${ancre(l)} ? Indiquez-la.` : `Dose lue dans la phrase à côté de ${ancre(l)} : ${lue.texte}.`] }) };
  });
}

/** « Success 4… thrips, et la bouillie… botrytis » : à chaque produit le motif qu'il touche ; au doute, demandé. */
function apparierCibles(phrase: string, lignes: readonly Ligne[]): readonly Ligne[] {
  const ou = (nom: string): number | null => new Lecture(phrase).meilleure(nom, proches);
  const produits = [...new Set(lignes.map((l) => suiviDe(l)?.produitDit ?? l.action.mots?.produit ?? ''))].flatMap((nom) => {
    const debut = nom === '' ? null : ou(nom);
    return debut === null ? [] : [{ nom, debut }];
  });
  const cibles = [...new Set(lignes.flatMap((l) => l.action.mots?.cible ?? []))].flatMap((nom) => {
    const debut = ou(nom);
    return debut === null ? [] : [{ nom, debut }];
  });
  if (produits.length < 2 || cibles.length === 0) return lignes;
  const paires = apparier(produits.map((p) => p.debut), cibles.map((x) => x.debut));
  return lignes.map((l) => {
    const { mots } = l.action;
    if (l.traitement === null || mots?.cible == null) return l;
    const i = paires[produits.findIndex((p) => p.nom === (l.traitement?.produitDit ?? mots.produit ?? ''))];
    if (i != null && cibles[i]?.nom === mots.cible) return l;
    return { ...l, action: { ...l.action, mots: { ...mots, cible: null } }, ...suivre(l, { deductions: [...l.traitement.deductions, `Motif dit : ${cibles.map((x) => `« ${x.nom} »`).join(', ')}. Indiquez celui de ce produit.`] }) };
  });
}

/** Problèmes du lieu ou de la culture qui tombent quand l'assistant les a inventés. */
const DU_LIEU: ReadonlySet<ProblemeDictee> = new Set<ProblemeDictee>(['zone_inconnue', 'zone_manquante', 'planche_inconnue', 'planche_ambigue', 'rangs_sans_planche', 'emplacement_manquant', 'rangs_est_ouest', 'planches_non_placees', 'trop_peu_de_planches', 'cote_ambigu', 'groupes_chevauches']);

/** Zone et planches gardées si elles sont dites (ou données par « Dicter ici ») ; la culture jamais dite est à confirmer. */
function situer(d: DonneesDictee, lieu: PhraseLieu, l: Ligne, ici: string | null): Ligne {
  const t = suiviDe(l);
  if (t === null) return l;
  const planches = d.plantables.planches;
  const nomsZones = [...d.bib.zones.values()];
  const { dit, groupe } = l.action;
  const phrase = lieu.planches;
  const nomme = (x: string | null | undefined): boolean => x != null && x !== '' && entendu(x, lieu.cultures).texte !== '';

  // La culture : dite sous le nom rendu, ou sous celui de la ferme.
  const nomEspece = d.bib.especes.find((e) => e.id === l.especeId)?.nom;
  const nomVariete = d.bib.varietes.find((v) => v.id === l.varieteId)?.nom;
  const varieteDite = nomme(nomVariete) || (l.varieteId === null && nomme(dit.variete));
  const cultureDite = varieteDite || nomme(nomEspece) || nomme(dit.espece);
  const cultureRendue = l.especeId !== null || dit.espece !== null || dit.variete !== null;
  const inventee = cultureRendue && !cultureDite;

  // Le lieu. « Dicter ici » : la planche ou la zone ouverte, si l'assistant n'en a pas trouvé une autre dans la phrase.
  const zoneRendue = dit.zone;
  const precises = zonesEntendues(lieu.zones, nomsZones);
  // « Tunnel 2 » dit, « Tunnel » rendu : ce n'est pas cette zone-là.
  const zoneDite = zoneRendue !== null && zoneEntendue(zoneRendue, lieu.zones, nomsZones) && !(nomsZones.includes(zoneRendue) && !precises.includes(zoneRendue));
  const dites = planchesDansPhrase(phrase, nomsZones).filter((p) => p.exclue !== true);
  const parId = new Map(planches.map((p) => [p.id, p]));
  const icis = ici === null ? [] : planches.filter((p) => p.id === ici || p.zoneId === ici);
  const mots = new Set(motsDe(phrase));
  const groupeDit = groupe === undefined ? false : groupe.planches.sorte === 'cote' ? mots.has(groupe.planches.cote) && (mots.has(String(groupe.planches.nombre)) || entendu(`${String(groupe.planches.nombre)} x`, phrase).texte !== '') : ['reste', 'restant', 'restants', 'restantes', 'autres'].some((m) => mots.has(m));
  const plancheDite = (id: string): boolean => {
    const p = parId.get(id);
    if (p === undefined) return false;
    return groupeDit || dites.some((x) => x.numero === numeroPlanche(p.code) && (x.zone === null || avecParentes(d, p.zoneId).some((z) => d.bib.zones.get(z) === x.zone))) || nomsNonRepris(phrase, [], [p.code]).length > 0;
  };
  const lieuRendu = l.emplacementIds.length > 0 || zoneRendue !== null || l.action.planchesNommees === true || groupe !== undefined;
  const gardees = l.emplacementIds.filter(plancheDite);
  const planchesDites = l.action.planchesNommees === true && gardees.length > 0;
  const zoneIds = zoneDite ? new Set([...d.bib.zones].filter(([, nom]) => cleNom(nom) === cleNom(zoneRendue) || zoneEntendue(nom, zoneRendue, nomsZones)).map(([id]) => id)) : new Set<string>();
  const deLaZone = planches.filter((p) => zoneIds.has(p.zoneId)).map((p) => p.id);
  const numeros = numerosPour(d, phrase, cultureDite ? l : { ...l, especeId: null });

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
  // T143d : la culture n'est écrite que pour un traitement ou une observation ; ailleurs, pas dite, elle ne sert à rien.
  const oubliee = inventee && (ids.length > 0 || cherches !== null || (l.traitement === null && l.action.type !== 'observer'));
  return {
    ...l,
    especeId: oubliee ? null : l.especeId,
    varieteId: oubliee || (!varieteDite && !inventee) ? null : l.varieteId,
    emplacementIds: ids,
    aCorriger: sansRien || (oubliee && ids.length === 0 && cherches === null) ? [...new Set([...aCorriger, l.traitement === null ? ('emplacement_manquant' as const) : ('culture_manquante' as const)])] : aCorriger,
    action: { ...l.action, emplacementIds: ids, dit: { ...dit, ...(oubliee ? { espece: null, variete: null } : {}), zone: zoneDite ? zoneRendue : null }, ...(planchesDites ? {} : { planchesNommees: undefined }) } as ActionProposee,
    ...suivre(l, { cultureAConfirmer: inventee && !oubliee && l.especeId !== null, numeros: cherches }),
  };
}

/**
 * Les planches dites qui valent pour cette ligne. « Les tomates, et les fraises planche 1 du tunnel 2 » : une planche dite
 * avec sa zone n'est que pour ce qui y pousse ; les tomates sont traitées partout.
 */
function numerosPour(d: DonneesDictee, phrase: string, l: Ligne): readonly number[] {
  const dites = planchesDansPhrase(phrase, [...d.bib.zones.values()]).filter((p) => p.exclue !== true);
  if (l.especeId === null) return [...new Set(dites.map((x) => x.numero))];
  const planches = new Map(d.plantables.planches.map((p) => [p.id, p.zoneId]));
  const siennes = new Set((culturesDuJour(d, l.date, l.date) ?? []).filter((c) => correspond(d, c, l)).flatMap((c) => c.emplacements).flatMap((e) => avecParentes(d, planches.get(e.id) ?? '')).flatMap((z) => d.bib.zones.get(z) ?? []));
  // « Les tomates…, et les fraises planche 1 » : sans zone, elle est à la culture nommée dans la même partie.
  const especes = [...new Set((culturesDuJour(d, l.date, l.date) ?? []).map((c) => c.espece))];
  const sienne = d.bib.especes.find((e) => e.id === l.especeId)?.nom ?? '';
  const { clauses } = new Lecture(phrase);
  const aUneAutre = (debut: number): boolean => {
    const c = clauses.findLast((x) => x.debut <= debut);
    const nommees = c === undefined ? [] : nomsNonRepris(phrase.slice(c.debut, c.fin), [], especes);
    return nommees.length > 0 && !nommees.some((nom) => cleNom(nom) === cleNom(sienne));
  };
  return [...new Set(dites.filter((x) => (x.zone === null ? !aUneAutre(x.debut) : siennes.has(x.zone))).map((x) => x.numero))];
}

/** « sauf la planche 2 » : retirée de ce qui est traité. */
function exclure(d: DonneesDictee, phrase: string, lignes: readonly Ligne[]): readonly Ligne[] {
  const exclues = planchesDansPhrase(phrase, [...d.bib.zones.values()]).filter((p) => p.exclue === true);
  if (exclues.length === 0) return lignes;
  return lignes.map((l) => {
    const t = suiviDe(l);
    if (t === null) return l;
    const otees = d.plantables.planches.filter((p) => l.emplacementIds.includes(p.id) && exclues.some((x) => x.numero === numeroPlanche(p.code) && (x.zone === null || zonesNommees(d, x.zone).some((z) => dansLaZone(d, p.zoneId, z)))));
    const ids = l.emplacementIds.filter((id) => !otees.some((p) => p.id === id));
    if (otees.length === 0 || ids.length === 0) return l;
    return { ...l, emplacementIds: ids, action: { ...l.action, emplacementIds: ids }, ...suivre(l, { deductions: [...t.deductions, `Sauf ${otees.map((p) => p.code).join(', ')}, comme vous l’avez dit.`] }) };
  });
}
const zonesNommees = (d: DonneesDictee, nom: string): readonly string[] => [...d.bib.zones].filter(([, n]) => n === nom).map(([id]) => id);

/** « planche 1 » dite et toute la zone rendue : un seul traitement, le code s'en tient aux planches dites. */
function restreindre(d: DonneesDictee, phrase: string, lignes: readonly Ligne[]): readonly Ligne[] {
  const traitees = lignes.filter((l) => suiviDe(l) !== null);
  const [seule] = traitees;
  if (seule === undefined || traitees.some((l) => l.emplacementIds.join() !== seule.emplacementIds.join()) || seule.action.planchesNommees === true) return lignes;
  const numeros = new Set(planchesDansPhrase(phrase, [...d.bib.zones.values()]).filter((p) => p.exclue !== true).map((p) => p.numero));
  const ids = d.plantables.planches.filter((p) => seule.emplacementIds.includes(p.id) && numeros.has(numeroPlanche(p.code) ?? -1)).map((p) => p.id);
  if (ids.length === 0 || ids.length === seule.emplacementIds.length) return lignes;
  return lignes.map((l) => ({ ...l, emplacementIds: ids, action: { ...l.action, emplacementIds: ids, planchesNommees: true }, ...suivre(l, { deductions: [...(suiviDe(l)?.deductions ?? []), `Planches lues dans la phrase : ${codesDe(d, ids).join(', ')}.`] }) }));
}

/** Où chercher les planches, la zone et la culture d'un geste : dans sa partie, sinon dans ce qui la précède. */
interface PhraseLieu {
  readonly planches: string;
  readonly zones: string;
  readonly cultures: string;
}
function phraseLieu(d: DonneesDictee, { partie, propre }: PartieGeste): PhraseLieu {
  if (partie === propre) return { planches: partie, zones: partie, cultures: partie };
  const nomsZones = [...d.bib.zones.values()];
  const cultures = [...d.bib.especes.map((e) => e.nom), ...d.bib.varietes.map((v) => v.nom)];
  const zone = nomsZones.some((z) => zoneEntendue(z, propre, nomsZones));
  const culture = nomsNonRepris(propre, [], cultures).length > 0;
  // « Fraises du tunnel 2, récolté…, traité les tomates » : le lieu d'en-tête est celui de sa culture.
  const autreCulture = culture && nomsNonRepris(partie, [], cultures).length > nomsNonRepris(propre, [], cultures).length;
  return {
    // « En E1 planche 1, désherbé, puis traité les tomates » : la planche d'en-tête vaut pour les deux.
    planches: planchesDansPhrase(propre, nomsZones).length > 0 || zone || autreCulture ? propre : partie,
    zones: zone || autreCulture ? propre : partie,
    cultures: culture ? propre : partie,
  };
}

/** Un travail que le plan ne prévoit pas : son jour aussi se lit dans la phrase. */
function travailDate(d: DonneesDictee, phrase: string, lecture: Lecture, parts: PartieGeste, l: Ligne, jourDicte: string): Ligne {
  const lue = travailNonPrevu(d, parts.partie, l);
  if (lue.terrain === null) return l;
  const action = daterUne(l.action, jourDuGeste(phrase, parts, jourDicte as DateCalendaire, 'fait', lecture));
  return { ...lue, action, date: action.date, aCorriger: action.problemes };
}

/** Les lignes d'une réponse, prêtes à montrer : chaque geste relit sa partie de la phrase ; l'ordre dit est gardé. */
export function preparerLignes(d: DonneesDictee, phrase: string, lignes: readonly Ligne[], aujourdhui: string, nouvelleCle: () => number, ici: string | null = null, jourDicte: string = aujourdhui): readonly Ligne[] {
  const actions = lignes.map((l) => l.action);
  const lecture = lectureDe(phrase, actions);
  const presents = presentsDe(actions);
  const contexteListe = { d, phrase, lecture, presents, aujourdhui, jourDicte, ici };
  const ecoutees = preparerArrachages(contexteListe, entendrePlantations(contexteListe, entendreToutes(contexteListe, lignes, nouvelleCle), nouvelleCle), nouvelleCle);
  // Une série s'arrache par son travail prévu, jamais comme un travail en plus.
  const suivies = ecoutees.map((l) => (gesteDe(l.action) === 'fait' ? travailDate(d, phrase, lecture, partieDuGeste(lecture, 'fait', presents), l, jourDicte) : l));
  const faites = new Set<Geste>();
  const pretes = suivies.flatMap((l): readonly Ligne[] => {
    const { type } = l.action;
    if (suiviDe(l) === null) return [l];
    if (faites.has(type)) return [];
    faites.add(type);
    const siennes = suivies.filter((x) => x.action.type === type && suiviDe(x) !== null);
    const parts = partieDuGeste(lecture, type, presents);
    const { partie, propre } = parts;
    const lieu = phraseLieu(d, parts);
    if (type === 'traiter') return preparerTraitements(d, partie, lieu, siennes, aujourdhui, nouvelleCle, ici);
    const contexte = { d, phrase, partie, propre, lecture, presents, aujourdhui, ici, nouvelleCle };
    // Un apport a un produit et une dose, relus comme ceux d'un traitement.
    return preparerTerrain(contexte, type === 'fertiliser' || type === 'irriguer' || type === 'observer' || type === 'fait' ? separerMelanges(d, nommerLieux(d, lieu, relire(d, partie, lieu, siennes, ici), aujourdhui).map((x) => placer(d, x, aujourdhui)), nouvelleCle) : siennes);
  });
  return proposer(d, phrase, lecture, presents, pretes);
}

const SANS_LIEU: ReadonlySet<ProblemeDictee> = new Set<ProblemeDictee>(['culture_manquante', 'emplacement_manquant', 'zone_manquante']);
const sansLieu = (l: Ligne): boolean => suiviDe(l)?.cultureAConfirmer === true || l.aCorriger.some((p) => SANS_LIEU.has(p)) || (l.traitement !== null ? l.especeId === null && l.emplacementIds.length === 0 && l.cible === null : l.emplacementIds.length === 0);

/**
 * « Taillé les tomates de E1, traité au Success 4 » : la culture vient d'être dite, pour le geste d'avant. Elle se propose
 * en un bouton, comme la zone d'une planche seule et le motif après une observation. Au doute (deux cultures avant), rien.
 */
function proposer(d: DonneesDictee, phrase: string, lecture: Lecture, presents: ReadonlySet<Geste>, lignes: readonly Ligne[]): readonly Ligne[] {
  const nomsZones = [...d.bib.zones.values()];
  const cultures = [...d.bib.especes.map((e) => e.nom), ...d.bib.varietes.map((v) => v.nom)];
  const ou = (l: Ligne): number => lecture.ou(l.action.type) ?? -1;
  return lignes.map((l) => {
    const t = suiviDe(l);
    if (t === null || l.action.type === 'irriguer' || l.action.type === 'abri') return l;
    const { propre } = partieDuGeste(lecture, l.action.type, presents);
    const avant = lignes.filter((x) => x.action.type !== l.action.type && ou(x) >= 0 && ou(x) < ou(l) && x.emplacementIds.length > 0 && !sansLieu(x));
    const dernier = Math.max(...avant.map(ou));
    const [juste, ...autres] = avant.filter((x) => ou(x) === dernier);
    const enTerre = juste?.cible == null ? undefined : culturesDuJour(d, juste.date, juste.date)?.find((c) => c.cibleId === juste.cible);
    const precedente = juste === undefined ? undefined : { ...juste, especeId: juste.especeId ?? enTerre?.especeId ?? null };
    const proposes: Proposee[] = [];
    if (precedente !== undefined && autres.length === 0 && sansLieu(l) && nomsNonRepris(propre, [], cultures).length === 0 && zonesEntendues(propre, nomsZones).length === 0) {
      const zones = zonesDe(d, precedente.emplacementIds);
      const numeros = new Set(planchesDansPhrase(propre, nomsZones).filter((p) => p.exclue !== true).map((p) => p.numero));
      const dites = d.plantables.planches.filter((p) => zones.includes(p.zoneId) && numeros.has(numeroPlanche(p.code) ?? -1));
      const ids = numeros.size === 0 ? precedente.emplacementIds : dites.length === numeros.size ? dites.map((p) => p.id) : [];
      const espece = d.bib.especes.find((e) => e.id === precedente.especeId);
      const nomZones = zones.flatMap((z) => d.bib.zones.get(z) ?? []).join(' et ');
      const codes = codesDe(d, ids).join(', ');
      // Une planche où cette culture n'est pas : l'endroit, sans parler d'elle.
      const enPlace = (culturesDuJour(d, l.date, l.date) ?? []).filter((c) => correspond(d, c, precedente)).flatMap((c) => c.emplacements.map((e) => e.id));
      const nue = espece === undefined || (numeros.size > 0 && !ids.every((id) => enPlace.includes(id)));
      if (ids.length > 0 && !(l.traitement !== null && nue)) proposes.push({ sorte: 'lieu', libelle: `${nue ? `${ids.length > 1 ? 'Planches' : 'Planche'} ${codes} de ${nomZones}` : `${espece.nom} en ${nomZones}${numeros.size > 0 || precedente.action.planchesNommees === true || precedente.action.type === 'recolter' ? `, ${codes}` : ''}`} ? Oui`, especeId: nue ? null : precedente.especeId, varieteId: nue ? null : precedente.varieteId, emplacementIds: ids });
    }
    if (l.traitement !== null && (l.action.mots?.cible ?? '') === '') {
      const vue = lecture.ou('observer');
      const observee = lignes.filter((x) => x.action.type === 'observer');
      const [observation] = observee;
      const meme = observation !== undefined && observee.every((x) => x.especeId === observation.especeId) && (l.especeId === null || l.especeId === observation.especeId || t.cultureAConfirmer);
      const texte = presents.has('observer') && vue !== null && vue < ou(l) && meme ? partieDuGeste(lecture, 'observer', presents).propre : '';
      const vus = [...new Set((texte.match(/\p{L}+/gu) ?? []).filter((m) => ['ravageur', 'maladie'].some((n) => naturesDites(m).has(n as 'ravageur'))))];
      const [motif] = vus;
      if (motif !== undefined && vus.length === 1) proposes.push({ sorte: 'motif', libelle: `Contre ${motifDit(phrase, motif)} ? Oui`, motif });
    }
    return proposes.length === 0 ? l : { ...l, ...suivre(l, { proposes }) };
  });
}
/** L'article de la phrase : « des pucerons » → les pucerons, « du mildiou » → le mildiou ; sans article, le mot seul. */
function motifDit(phrase: string, nom: string): string {
  const avant = plate(phrase.slice(0, phrase.indexOf(nom)));
  if (/(?<!\p{L})(?:d|de l|l)['’]$/u.test(avant)) return `l’${nom}`;
  const article = /(?<!\p{L})(?:de la|la) $/u.test(avant) ? 'la' : /(?<!\p{L})(?:des|les) $/u.test(avant) || (/(?<!\p{L})de $/u.test(avant) && nom.endsWith('s') && nom !== 'botrytis') ? 'les' : /(?<!\p{L})(?:du|le) $/u.test(avant) ? 'le' : null;
  return article === null ? `« ${nom} »` : `${article} ${nom}`;
}

/** Le bouton « Oui » : ce qui est proposé devient ce qui est dit pour cette ligne. */
export function accepter(d: DonneesDictee, lignes: readonly Ligne[], cle: number, p: Proposee, aujourdhui: string, nouvelleCle: () => number): readonly Ligne[] {
  return lignes.flatMap((l): readonly Ligne[] => {
    const t = suiviDe(l);
    if (l.cle !== cle || t === null) return [l];
    const proposes = t.proposes.filter((x) => x.sorte !== p.sorte);
    if (p.sorte === 'motif') return [l.traitement === null ? l : { ...l, traitement: { ...l.traitement, cible: p.motif, proposes } }];
    const suite: Ligne = {
      ...l,
      especeId: p.especeId,
      varieteId: p.varieteId,
      emplacementIds: p.emplacementIds,
      cible: l.traitement === null ? l.cible : null,
      aCorriger: l.aCorriger.filter((x) => !PROBLEMES_CULTURE_OU_LIEU.has(x)),
      ...suivre(l, { cultureAConfirmer: false, zonesPossibles: [], zoneChoisie: null, numeros: null, horsCulture: [], proposes }),
    };
    return l.traitement === null ? [placer(d, suite, aujourdhui)] : eclater(d, [suite], aujourdhui, nouvelleCle);
  });
}
/** Ce qui se propose encore : rien de ce qui est déjà rempli ou corrigé. */
export const proposesDe = (l: Ligne, problemes: readonly ProblemeLigne[]): readonly Proposee[] =>
  (suiviDe(l)?.proposes ?? []).filter((p) => problemes.some((x) => (p.sorte === 'motif' ? x === 'cible_manquante' : x === 'culture_a_confirmer' || x === 'culture_introuvable' || SANS_LIEU.has(x as ProblemeDictee))));

/** Ce qui est entendu : les valeurs, le lieu, puis chaque dose à ce qu'elle touche. */
function relire(d: DonneesDictee, partie: string, lieu: PhraseLieu, lignes: readonly Ligne[], ici: string | null): readonly Ligne[] {
  const noms = [...lignes.flatMap((l) => fichesDe(d, l).actifs.map((p) => p.nom)), ...lignes.flatMap((l) => l.action.mots?.produit ?? [])];
  return exclure(d, lieu.planches, restreindre(d, lieu.planches, associer(partie, lignes.map((l) => situer(d, lieu, entendre(d, partie, l), ici)), [...new Set(noms)])));
}

/** Une ligne par culture et par produit traités. */
function preparerTraitements(d: DonneesDictee, phrase: string, lieu: PhraseLieu, lignes: readonly Ligne[], aujourdhui: string, nouvelleCle: () => number, ici: string | null): readonly Ligne[] {
  const situes = apparierCibles(phrase, relire(d, phrase, lieu, lignes, ici));
  const entendues = situes.map((l) => (partoutDit(phrase) ? { ...l, ...suivre(l, { zoneChoisie: PARTOUT }) } : l));
  const perdue = quantitesDites(phrase).find((q) => estSurface(q) && !entendues.some((l) => l.action.mots?.surface != null && memeQuantite({ valeur: l.action.mots.surface, unite: 'm²' }, q)));
  // « 15 mètres de long », « la moitié » : pas toute la planche.
  const perte = perdue ?? partiesDites(phrase)[0];
  const avecSurface = perte === undefined ? entendues : entendues.map((l) => (l.action.mots?.surface != null ? l : { ...l, ...suivre(l, { surfaceDite: perte.texte }) }));
  return separerMelanges(d, eclater(d, nommerLieux(d, lieu, avecSurface, aujourdhui), aujourdhui, nouvelleCle), nouvelleCle);
}

/** La réponse « Partout » à « dans quelle zone ? ». */
export const PARTOUT = 'partout';

/** Ce que la phrase nomme de la ferme et qu'aucune ligne ne porte : la culture d'une ligne sans culture, la zone d'une ligne sans lieu. */
function nommerLieux(d: DonneesDictee, { zones: phrase, planches }: PhraseLieu, lignes: readonly Ligne[], aujourdhui: string): readonly Ligne[] {
  const traitees = lignes.filter((l) => suiviDe(l) !== null);
  const nomsZones = [...d.bib.zones.values()];
  const zonesDites = nomsNonRepris(phrase, traitees.flatMap((l) => [l.action.dit.zone ?? '', ...codesDe(d, l.emplacementIds), ...zonesDe(d, l.emplacementIds).map((z) => d.bib.zones.get(z) ?? '')]), nomsZones);
  const especesDe = (l: Ligne): readonly string[] => (l.especeId === null ? [] : [d.bib.especes.find((e) => e.id === l.especeId)?.nom ?? '']);
  const reprises = traitees.filter((l) => suiviDe(l)?.cultureAConfirmer !== true).flatMap(especesDe);
  return lignes.map((l) => {
    const t = suiviDe(l);
    if (t === null) return l;
    const enPlace = culturesDuJour(d, l.date, aujourdhui) ?? [];
    let suite: Ligne = l;
    if (l.especeId === null || t.cultureAConfirmer) {
      // « tomates de E1 » rendu sans culture, ou avec une autre : la seule culture dite et en place est celle-là.
      const [dite, ...autres] = nomsNonRepris(phrase, reprises, [...new Set(enPlace.map((c) => c.espece))]);
      const especeId = autres.length > 0 ? undefined : enPlace.find((c) => c.espece === dite)?.especeId;
      const siens = especeId === undefined || t.numeros === null ? t.numeros : numerosPour(d, planches, { ...l, especeId, varieteId: null });
      const surPlace = l.emplacementIds.length === 0 ? [] : enPlace.filter((c) => c.emplacements.some((e) => l.emplacementIds.includes(e.id)));
      // « E1 et les fraises », avec des fraises et autre chose en E1 : seulement elles, ou tout ? Demandé.
      if (l.traitement !== null && especeId !== undefined && surPlace.some((c) => c.espece === dite) && surPlace.some((c) => c.espece !== dite)) suite = { ...l, aCorriger: [...l.aCorriger, 'culture_manquante'] };
      else if (especeId !== undefined && (l.emplacementIds.length === 0 || (l.terrain !== null && surPlace.some((c) => c.espece === dite)))) suite = { ...l, especeId, varieteId: null, aCorriger: l.aCorriger.filter((p) => p !== 'culture_manquante' && p !== 'espece_inconnue' && p !== 'emplacement_manquant'), ...suivre(l, { cultureAConfirmer: false, numeros: siens === null || siens.length === 0 ? null : siens, deductions: [...t.deductions, `Culture lue dans la phrase : ${dite ?? ''}.`] }) };
    }
    const lue = suiviDe(suite);
    if (suite.emplacementIds.length > 0 || zonesDites.length === 0 || lue === null) return suite;
    // Une zone est dite et n'a pas été rendue : celle-là, si elle est seule ; sinon elle se demande.
    const ids = [...d.bib.zones].filter(([, nom]) => zonesDites.includes(nom)).map(([id]) => id);
    const [seule] = ids;
    return ids.length === 1 && seule !== undefined ? { ...suite, ...suivre(suite, { zoneChoisie: seule, deductions: [...lue.deductions, `Zone lue dans la phrase : ${zonesDites[0] ?? ''}.`] }) } : { ...suite, aCorriger: [...suite.aCorriger, 'zone_manquante' as const], ...suivre(suite, { zonesPossibles: ids }) };
  });
}

export const zonesDe = (d: DonneesDictee, ids: readonly string[]): readonly string[] => [...new Set(d.plantables.planches.filter((p) => ids.includes(p.id)).map((p) => p.zoneId))];

/** « Dans quelle zone ? » : la réponse, et les lignes qui en viennent. */
export function choisirZone(d: DonneesDictee, lignes: readonly Ligne[], cle: number, zoneId: string, aujourdhui: string, nouvelleCle: () => number): readonly Ligne[] {
  return eclater(d, lignes.map((l) => (l.cle !== cle || suiviDe(l) === null ? l : placer(d, { ...l, aCorriger: l.aCorriger.filter((p) => p !== 'zone_manquante' && (l.traitement !== null || p !== 'emplacement_manquant')), ...suivre(l, { zoneChoisie: zoneId, zonesPossibles: [] }) }, aujourdhui))), aujourdhui, nouvelleCle);
}

/** « Success 4 et bouillie bordelaise » : une ligne par produit ; une seule dose dite n'est donnée à aucun. */
function separerMelanges(d: DonneesDictee, lignes: readonly Ligne[], nouvelleCle: () => number): readonly Ligne[] {
  return lignes.flatMap((l) => {
    const { mots } = l.action;
    const produits = fichesDe(d, l).actifs;
    const parties = suiviDe(l) === null || mots?.produit == null ? [] : partiesProduit(mots.produit, produits);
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

/** Les jours dont les cultures en place sont à lire pour ces lignes ; [] : aucune saisie. */
export function joursTraites(actions: readonly { readonly type: string; readonly date: string }[], aujourdhui: string): readonly string[] {
  return [...new Set(actions.filter((a) => a.type === 'fait' || estSaisie(a.type as ActionProposee['type'])).map((a) => jourLu(a.date, aujourdhui)))];
}

export const culturesDuJour = (d: DonneesDictee, date: string, aujourdhui: string): readonly CultureEnPlace[] | undefined => d.phyto?.cultures.get(jourLu(date, aujourdhui));

export function correspond(d: DonneesDictee, c: Pick<CultureEnPlace, 'especeId' | 'espece' | 'varieteId'>, l: Ligne): boolean {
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
    const { toutes, possibles } = chercherCultures(d, l, t, aujourdhui);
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

/** Où pousse la culture de la ligne, là où elle est dite. `possibles` : aucun lieu dit, les zones entre lesquelles choisir (une seule se déduit). */
function chercherCultures(d: DonneesDictee, l: Ligne, t: SuiviLigne, aujourdhui: string): { readonly toutes: readonly { readonly c: CultureEnPlace; readonly ids: readonly string[] }[]; readonly possibles: readonly string[] } {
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
  return { toutes, possibles: dites.size > 0 || t.zoneChoisie !== null ? [] : zonesDe(d, toutes.flatMap((x) => x.ids)) };
}

/**
 * T143d — les planches d'un apport, d'une observation ou d'un travail : celles de la culture dite, là où elle pousse ;
 * sans culture, celles qui sont dites. Une seule ligne, même pour deux séries de la même culture.
 */
export function placer(d: DonneesDictee, l: Ligne, aujourdhui: string): Ligne {
  const t = l.terrain;
  if (t === null) return l;
  if (l.especeId === null) {
    if (l.emplacementIds.length > 0 || t.zoneChoisie === null) return l;
    const { zoneChoisie } = t;
    const ids = d.bib.planches.filter((p) => p.proposee && (zoneChoisie === PARTOUT || dansLaZone(d, p.zoneId, zoneChoisie)) && (t.numeros === null || t.numeros.includes(numeroPlanche(p.code) ?? -1))).map((p) => p.id);
    return ids.length === 0 ? l : { ...l, emplacementIds: ids, aCorriger: l.aCorriger.filter((p) => p !== 'emplacement_manquant') };
  }
  const { toutes, possibles } = chercherCultures(d, l, t, aujourdhui);
  if (possibles.length > 1) return { ...l, aCorriger: [...new Set([...l.aCorriger.filter((p) => p !== 'emplacement_manquant'), 'zone_manquante' as const])], ...suivre(l, { zonesPossibles: possibles }) };
  const ids = [...new Set(toutes.flatMap((x) => x.ids))];
  if (ids.length === 0) return l;
  const [seule] = possibles;
  const hors = l.action.planchesNommees === true ? codesDe(d, l.emplacementIds.filter((id) => !ids.includes(id))) : [];
  return {
    ...l,
    emplacementIds: d.plantables.planches.filter((p) => ids.includes(p.id)).map((p) => p.id),
    aCorriger: l.aCorriger.filter((p) => p !== 'emplacement_manquant'),
    ...suivre(l, { horsCulture: hors, deductions: seule === undefined ? t.deductions : [...t.deductions, `Lieu pas dit : ${d.bib.zones.get(seule) ?? ''}, le seul où cette culture est en place.`] }),
  };
}

/** La planche est dans cette zone, ou dans une zone qu'elle contient. */
export function dansLaZone(d: DonneesDictee, zoneId: string | undefined, cherchee: string): boolean {
  const zones = d.bib.hierarchie.zones;
  const vues = new Set<string>();
  for (let id: string | null = zoneId ?? null; id !== null && !vues.has(id); id = zones.find((z) => z.id === id)?.zoneParenteId ?? null) {
    if (id === cherchee) return true;
    vues.add(id);
  }
  return false;
}

export const codesDe = (d: DonneesDictee, ids: readonly string[]): readonly string[] => d.plantables.planches.filter((p) => ids.includes(p.id)).map((p) => p.code);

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
export const uniteDe = (l: Ligne): string => suiviDe(l)?.unite ?? (l.action.type === 'fertiliser' && uniteDite(l.action.mots?.doseUnite ?? '') === null ? (l.action.mots?.doseUnite ?? '') : null) ?? uniteDite(l.action.mots?.doseUnite ?? '') ?? '';
/** Écrite court quand elle se lit (« kilos hectare » tapé → « kg/ha »). */
export const uniteNotee = (u: string): string => uniteDite(u) ?? u.trim();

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

/** La surface des planches d'un apport (T143d) ; null : l'une n'a pas de largeur. */
export function surfaceDesPlanches(d: DonneesDictee, l: Ligne): number | null {
  const planches = l.emplacementIds.map((id) => d.terrain?.surfaces.get(id) ?? { longueurM: 0, largeurM: null });
  const s = planches.some((p) => p.largeurM === null || p.largeurM <= 0 || p.longueurM <= 0) ? 0 : surfaceEmplacements(planches);
  return s > 0 ? s : null;
}

/** La dose de chaque ligne : tapée, dite, ou sa part de la quantité totale selon sa surface (« au total »). */
export function dosesDe(ctx: ContexteTraitement, lignes: readonly Ligne[]): ReadonlyMap<Ligne, DoseLue> {
  const doses = new Map<Ligne, DoseLue>();
  for (const l of lignes) {
    const t = suiviDe(l);
    if (t === null) continue;
    const dite = l.action.mots?.dose ?? null;
    const unite = uniteNotee(uniteDe(l));
    const texte = t.dose ?? (dite === null ? '' : enFrancais(dite));
    const duLot = lignes.filter((x) => suiviDe(x)?.lot === t.lot);
    const memes = duLot.filter((x) => uniteNotee(uniteDe(x)) === unite);
    if (dite === null || unite === '' || unitePorteeParSurface(unite) || duLot.length < 2 || memes.every((x) => suiviDe(x)?.dose != null)) {
      doses.set(l, { texte, partage: null, aChoisir: false, message: null });
      continue;
    }
    const choix = ctx.repartitions?.get(t.lot) ?? null;
    const partage: Partage = { lot: t.lot, quantite: `${enFrancais(dite)} ${unite}${l.action.mots?.produit == null ? '' : ` de ${l.action.mots.produit}`}`, nombre: duLot.length, choix, ...(l.terrain === null ? {} : { apport: true as const }) };
    if (t.dose !== null || choix === 'chacune') doses.set(l, { texte, partage, aChoisir: false, message: null });
    else if (choix === null) doses.set(l, { texte: '', partage, aChoisir: true, message: null });
    else {
      // Ce qui est tapé à la main sur une ligne se retire du total ; le reste se répartit.
      const aPartager = memes.filter((x) => suiviDe(x)?.dose == null);
      const tapees = memes.reduce((n, x) => n + (suiviDe(x)?.dose == null ? 0 : (lireNombreSansDoute(suiviDe(x)?.dose ?? '').valeur ?? 0)), 0);
      const reste = Number((dite - tapees).toFixed(9));
      const parts = repartirQuantite(reste, aPartager.map((x) => (x.terrain === null ? lireNombreSansDoute(surfaceDe(ctx, x, lignes)).valeur : surfaceDesPlanches(ctx.d, x)) ?? 0));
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
  // T176 : la culture dite est finie depuis plus d'un an : pas proposée, et c'est dit.
  if (problemes.includes('culture_introuvable') && l.especeId !== null) {
    const ancienne = d.phyto?.anciennes.get(jourLu(l.date, aujourdhui))?.find((f) => correspond(d, f, l));
    if (ancienne !== undefined) messages.push(`${ancienne.espece} : culture finie depuis plus d’un an, pas proposée. Notez son arrachage dans Planches.`);
  }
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
  const doseLue = lireNombreSansDoute(lue.texte);
  const dose = doseLue.valeur;
  if (doseLue.ambigu !== null) messages.push(phraseAmbigue(lue.texte, doseLue.ambigu));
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
  const surfaceLue = lireNombreSansDoute(texteSurface);
  const surface = surfaceLue.valeur;
  if (surfaceLue.ambigu !== null) messages.push(phraseAmbigue(texteSurface, surfaceLue.ambigu));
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
  /** Le jour où la phrase a été dite ; défaut : `aujourdhui`. */
  readonly jourDicte?: string;
  /** « Dicter ici » : le mot « ici » a un sens. */
  readonly ici?: boolean;
}

/** L'eau de la bouillie (« dans 300 litres d'eau ») : comprise, mais le registre n'a pas de champ pour elle. */
export const pasNote = (phrase: string, arrivee: readonly Ligne[]): readonly string[] => (arrivee.some((l) => l.traitement !== null || l.action.type === 'fertiliser') ? quantitesDites(phrase).filter((q) => q.dans === true).map((q) => q.texte) : []);

/** Un écart entre la phrase et les lignes : « Valider » attend qu'il soit corrigé, ou relu (un tap pour tous). */
export interface Ecart {
  readonly cle: string;
  readonly texte: string;
  /** Ce qui est reconnu et oublié s'ajoute d'un tap. */
  readonly ajouts: readonly (Ajout & { readonly libelle: string })[];
}

/** `geste` (T143d) : la ligne de terrain à compléter ; absent, un traitement. */
export type Ajout = ({ readonly sorte: 'produit' | 'zone' | 'planche' } | { readonly sorte: 'vanne'; readonly minutes: number | null } | { readonly sorte: 'culture'; readonly varieteId: string | null }) & { readonly id: string; readonly geste?: Geste };

/**
 * Ce qui est dit et oublié, ajouté : un produit sur chaque culture du premier traitement ; une culture, une zone ou une
 * planche avec chaque produit dit, préremplie de ce qui vaut pour toutes les lignes. Deux doses dites : la sienne se demande.
 */
export function ajouterOubli(d: DonneesDictee, phrase: string, lignes: readonly Ligne[], ajout: Ajout, aujourdhui: string, nouvelleCle: () => number): readonly Ligne[] {
  if (ajout.geste !== undefined || ajout.sorte === 'vanne') return ajouterTerrain(lignes, ajout, ajout.geste ?? 'irriguer', nouvelleCle(), (l) => placer(d, l, aujourdhui));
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

/** La zone et celles qui la contiennent : « E1, dans la serre à légumes ». */
function avecParentes(d: DonneesDictee, id: string): readonly string[] {
  const zones = d.bib.hierarchie.zones;
  const ids: string[] = [];
  for (let z = zones.find((x) => x.id === id); z !== undefined && !ids.includes(z.id); z = zones.find((x) => x.id === z.zoneParenteId)) ids.push(z.id);
  return ids.length === 0 ? [id] : ids;
}

const GESTES: readonly Geste[] = ['traiter', 'irriguer', 'fertiliser', 'observer', 'recolter', 'planter', 'semer', 'arracher'];

/** Des produits de traitement que tout le monde nomme, même sans fiche dans la ferme. */
const PRODUITS_COURANTS = /(?<!\p{L})(?:savon noir|soufre|cuivre|bouillie|bicarbonate|pyrethres?|(?:huile de )?neem|bacillus|insecticides?|fongicides?|acaricides?)(?!\p{L})/gu;

/**
 * Ce qu'un texte dit d'un geste qu'aucune ligne ne porte : un verbe, un produit de la ferme, une dose, une vanne, un
 * équipement. Dans une récolte ou une plantation seules, et dans une observation, qui garde pourtant tout son texte.
 */
export function gestesTus(d: DonneesDictee, texte: string, lignes: readonly Ligne[], aujourdhui: string): readonly Ecart[] {
  const presents = presentsDe(lignes.map((l) => l.action));
  const brute = new Lecture(texte);
  const ecarts: Ecart[] = [];
  const dit = (cle: string, quoi: string): void => {
    ecarts.push({ cle, texte: `« ${quoi} » : dit, et dans aucune ligne.`, ajouts: [] });
  };
  /** « Il faudra traiter » n'est pas fait : rien à noter. */
  const aFaire = (debut: number): boolean => {
    const c = brute.clauses.findLast((x) => x.debut <= debut);
    return c !== undefined && dateDeLaPhrase(texte.slice(c.debut, c.fin), aujourdhui as DateCalendaire).pasFait;
  };
  /** « Planté des radis après le compost » : un repère dans le temps, pas un apport à noter. */
  const repere = (debut: number): boolean => /(?<!\p{L})(?:apres|avant) (?:avoir (?:mis|passe|epandu|apporte) (?:du |de la |de l'|des ))?(?:le |la |l'|les )?(?<!(?:apres|avant) )$/u.test(plate(texte).slice(0, debut));
  const toujours = new Set<Geste>(['traiter', 'irriguer', 'fertiliser', 'arracher']);
  for (const v of brute.verbesDits(new Set(GESTES.filter((g) => !presents.has(g))))) if ((v.principal || toujours.has(v.geste)) && !aFaire(v.debut)) dit(`geste:${String(v.debut)}`, v.texte);
  // « Taillé et palissé », et le palissage seul rendu : la taille est tue.
  const travaux = lignes.flatMap((l) => (l.action.type === 'fait' ? racinesTravail(l.action.tache ?? '') : []));
  for (const v of brute.travauxDits(TRAVAUX_CONNUS)) if (!aFaire(v.debut) && !travaux.some((r) => plate(v.texte).startsWith(r))) dit(`geste:${String(v.debut)}`, v.texte);

  const phyto = (d.phyto?.produits ?? []).map((p) => p.nomCommercial);
  const engrais = (d.terrain?.fertilisants ?? []).map((p) => p.nom);
  const repris = lignes.flatMap((l) => [l.action.mots?.produit, l.action.mots?.recette].flatMap((x) => motsDe(x ?? '')).map(lemme));
  const cultures = new Set([...d.bib.especes, ...d.bib.varietes].flatMap((x) => motsDe(x.nom).map(lemme)));
  const mots = motsDe(texte).map(lemme);
  // Le premier mot d'une fiche (« bouillie », « compost ») suffit, s'il n'est ni une culture ni déjà sur une ligne.
  for (const tete of new Set([...phyto, ...engrais].flatMap((nom) => motsDe(nom).map(lemme).slice(0, 1)))) if (tete.length > 3 && mots.includes(tete) && !repris.includes(tete) && !cultures.has(tete)) {
    const ou = [...texte.matchAll(/[\p{L}\p{N}]+/gu)].filter((m) => lemme(motsDe(m[0])[0] ?? '') === tete);
    if (ou.length === 0 || ou.some((m) => !repere(m.index))) dit(`produit:${tete}`, ou[0]?.[0] ?? tete);
  }

  // « Un coup de savon noir », sans fiche ni ligne : un traitement tu, jamais une simple note.
  const dite = plate(texte);
  for (const m of dite.matchAll(PRODUITS_COURANTS)) {
    const siens = motsDe(m[0]).map(lemme);
    if (!presents.has('traiter') && !siens.some((x) => repris.includes(x)) && !ecarts.some((e) => siens.some((x) => e.cle === `produit:${x}`)) && !aFaire(m.index)) dit(`produit:${m[0]}`, texte.slice(m.index, m.index + m[0].length));
  }
  // « …, beaucoup de botrytis » après une récolte : une observation tue. « Vers midi » n'en est pas une.
  if (!presents.has('observer') && !presents.has('traiter')) for (const m of dite.matchAll(/\p{L}+/gu)) if (!/^(?:vers|feu)$/.test(m[0]) && !cultures.has(lemme(m[0])) && ['ravageur', 'maladie'].some((n) => naturesDites(m[0]).has(n as 'ravageur')) && !aFaire(m.index)) dit(`vu:${String(m.index)}`, texte.slice(m.index, m.index + m[0].length));

  const doses = lignes.flatMap((l) => [[l.action.mots?.dose, l.action.mots?.doseUnite], [l.action.quantite, l.action.unite]] as const);
  for (const q of quantitesDites(texte, [...phyto, ...engrais])) {
    // « 20 % des feuilles », « 500 m² » : pas une quantité à noter.
    if (estSurface(q) || q.unite === '%' || q.valeur === null || aFaire(q.debut)) continue;
    if (!doses.some(([valeur, unite]) => valeur != null && (memeQuantite({ valeur, unite: uniteDite(unite ?? '') ?? unite ?? '' }, q) || (valeur === q.valeur && unite == null)))) dit(`dose:${String(q.debut)}`, q.texte);
  }
  if (!presents.has('irriguer')) {
    const durees = dureesDites(texte);
    for (const v of vannesDites(texte, [...d.bib.zones.values()])) {
      const nommee = /^(?:vanne|electrovanne|secteur|v(?:\d| ))/.test(plate(texte.slice(v.debut, v.fin)));
      if ((nommee || durees.length > 0) && durees.length + Number(!presents.has('observer')) > 0 && !aFaire(v.debut)) dit(`vanne:${String(v.debut)}:${String(v.numero)}`, texte.slice(v.debut, v.fin));
    }
  }
  if (!presents.has('abri') && !presents.has('observer')) for (const e of equipementsDits(texte)) if (e.actif !== null && !aFaire(e.debut)) dit(`equipement:${String(e.debut)}`, texte.slice(e.debut, e.fin));
  return ecarts;
}
const oublies = (d: DonneesDictee, phrase: string, { arrivee, questions, aujourdhui }: ContexteRelecture): readonly Ecart[] => (arrivee.length === 0 || questions.length > 0 ? [] : gestesTus(d, phrase, arrivee, aujourdhui));

/** « 3 kilos de fraises et 5 kilos de tomates » : à chaque récolte la quantité que la phrase met à côté. */
function recoltesCroisees(d: DonneesDictee, phrase: string, lignes: readonly Ligne[]): readonly Ecart[] {
  const recoltes = lignes.filter((l) => l.action.type === 'recolter' && l.recolte?.comprise !== true && l.quantite !== null && l.quantite === l.action.quantite);
  if (recoltes.length < 2) return [];
  const lecture = new Lecture(phrase);
  const noms = recoltes.map((l) => {
    const nom = l.action.dit.variete ?? l.action.dit.espece ?? d.bib.especes.find((e) => e.id === l.especeId)?.nom ?? '';
    return nom === '' ? null : lecture.meilleure(nom);
  });
  const quantites = [
    ...quantitesDites(phrase).filter((q) => !estSurface(q) && q.valeur !== null).map((q) => ({ debut: q.debut, valeur: uniteDite(q.unite) === 'g' ? (q.valeur ?? 0) / 1000 : (q.valeur ?? 0) })),
    ...[...plate(phrase).matchAll(/(?<![\p{L}\p{N}.,])(\d+) (?:bottes?|barquettes?|pieces?)(?!\p{L})/gu)].map((m) => ({ debut: m.index, valeur: Number(m[1]) })),
  ].sort((a, b) => a.debut - b.debut);
  if (noms.some((x) => x === null) || new Set(noms).size < noms.length) return [];
  const paires = apparier(noms.map((x) => x ?? 0), quantites.map((q) => q.debut));
  return recoltes.flatMap((l, i): readonly Ecart[] => {
    const q = paires[i] == null ? undefined : quantites[paires[i]];
    return q === undefined || Math.abs(q.valeur - (l.quantite ?? 0)) < 1e-9 ? [] : [{ cle: `croisee:${String(l.cle)}`, texte: `La phrase dit ${enFrancais(q.valeur)} pour ${l.action.dit.variete ?? l.action.dit.espece ?? 'cette récolte'}, la ligne ${enFrancais(l.quantite ?? 0)}. Corrigez-la.`, ajouts: [] }];
  });
}

/**
 * Une récolte ou une plantation, dans une phrase à plusieurs gestes : ce que le modèle lui donne doit être dit dans SA
 * partie, ou en tête. Une ligne corrigée à la main n'est plus jugée.
 */
function lignesMelees(d: DonneesDictee, phrase: string, lignes: readonly Ligne[], { arrivee }: ContexteRelecture): readonly Ecart[] {
  const actions = [...arrivee, ...lignes].map((l) => l.action);
  const lecture = lectureDe(phrase, actions);
  if (lecture.nombreDeGestes() < 2) return [];
  const presents = presentsDe(actions);
  const nomsZones = [...d.bib.zones.values()];
  const ecarts: Ecart[] = [];
  for (const l of lignes) {
    // Un arrachage est déjà prouvé, ou demandé (./arrachage.ts) ; une récolte comprise aussi (./recolte-phrase.ts), et une mise en place (./plantation-phrase.ts).
    if (suiviDe(l) !== null || estArrachage(l) || l.recolte?.comprise === true || l.miseEnPlace !== undefined) continue;
    const parts = partieDuGeste(lecture, l.action.type, presents);
    if (parts.propre === phrase) continue;
    const lieu = phraseLieu(d, parts);
    const ailleurs = (quoi: string, texte: string): void => {
      ecarts.push({ cle: `melee:${String(l.cle)}:${quoi}`, texte: `${texte} : dit pour un autre geste, pas pour celui de cette ligne. Corrigez-la.`, ajouts: [] });
    };
    if (l.emplacementIds.join() === l.action.emplacementIds.join()) {
      const planches = d.plantables.planches.filter((p) => l.emplacementIds.includes(p.id));
      const zonesLigne = new Set(planches.flatMap((p) => avecParentes(d, p.zoneId)).map((z) => d.bib.zones.get(z)));
      // « … planche 1 du tunnel 2 et 5 kilos de tomates en E1 » : la planche est celle de l'autre récolte.
      const siennes = new Set(planchesDansPhrase(lieu.planches, nomsZones).filter((p) => p.exclue !== true && (p.zone === null || zonesLigne.has(p.zone))).map((p) => p.numero));
      const dites = new Set(planchesDansPhrase(phrase, nomsZones).map((p) => p.numero));
      const zoneEntiere = d.plantables.planches.filter((p) => planches.some((x) => x.zoneId === p.zoneId)).length === planches.length;
      const autres = planches.filter((p) => {
        const n = numeroPlanche(p.code) ?? -1;
        return siennes.size > 0 ? !siennes.has(n) : !zoneEntiere && dites.has(n);
      });
      if (autres.length > 0 && l.action.groupe === undefined && l.action.plantation === undefined) ailleurs('planches', autres.map((p) => p.code).join(', '));
      const { zone } = l.action.dit;
      // « Semé des radis en E1 planche 3 puis planté des tomates planche 4 » : une seule zone dite, avant ; elle vaut encore.
      const deLaPhrase = zonesEntendues(phrase, nomsZones);
      const encore = (l.action.type === 'planter' || l.action.type === 'semer') && deLaPhrase.length === 1 && deLaPhrase[0] === zone && zonesEntendues(phrase.slice(0, lecture.debutsDe(lecture.verbesDits(new Set([l.action.type])).map((v) => v.debut)).at(-1) ?? 0), nomsZones).length > 0;
      if (zone !== null && !encore && zoneEntendue(zone, phrase, nomsZones) && !zoneEntendue(zone, lieu.zones, nomsZones)) ailleurs('zone', zone);
    }
    const nom = d.bib.especes.find((e) => e.id === l.especeId)?.nom;
    if (nom !== undefined && l.especeId === l.action.especeId && entendu(nom, phrase).entier && !entendu(nom, lieu.cultures).entier && !entendu(l.action.dit.variete ?? nom, lieu.cultures).entier) ailleurs('culture', nom);
    const { quantite, unite } = l.action;
    if (quantite !== null && l.quantite === quantite) {
      const porte = (t: string): boolean => quantitesDites(t).some((q) => memeQuantite({ valeur: quantite, unite: unite ?? 'kg' }, q) || q.valeur === quantite) || new RegExp(`(?<![\\d.,])${String(quantite).replace('.', '[.,]')}(?![\\d.,]\\d|\\d)`).test(t);
      if (porte(phrase) && !porte(parts.partie)) ailleurs('quantite', enFrancais(quantite));
      // « 3 kilos » rendu sans unité : l'unité habituelle de la culture n'est peut-être pas le kilo.
      const pesee = quantitesDites(parts.partie).find((q) => q.valeur === quantite);
      if (l.unite === null && pesee !== undefined) ecarts.push({ cle: `melee:${String(l.cle)}:unite`, texte: `« ${pesee.texte} » : l’unité n’a pas été reprise. Corrigez la ligne.`, ajouts: [] });
    }
  }
  return ecarts;
}

/**
 * Relit la phrase, sur le téléphone, mot à mot : chacun est utilisé par une ligne, ou vide de sens. Ce qui reste est
 * montré et bloque. Seulement quand la phrase contient une saisie (traitement, T143b ; terrain, T143d), la récolte
 * d'une pérenne (T182) ou un arrachage (T183).
 */
export function ecartsDe(d: DonneesDictee, phrase: string, lignes: readonly Ligne[], montres: readonly (TraitementMontre | undefined)[], contexte: ContexteRelecture): readonly Ecart[] {
  const traitees = lignes.flatMap((l, i) => (suiviDe(l) === null ? [] : [{ l, montre: l.traitement === null ? { produitId: produitApport(d, l)?.id ?? '' } : montres[i] }]));
  /** T182 : les récoltes de pérennes, et où elles se notent. */
  const recoltes = new Map([...lignes, ...contexte.arrivee].flatMap((l) => {
    const lieu = lieuRecolte(d, l, contexte.aujourdhui);
    return lieu === null ? [] : [[l, lieu] as const];
  }));
  const perennes = lignes.filter((l) => recoltes.has(l));
  if (traitees.length === 0 && perennes.length === 0 && ![...lignes, ...contexte.arrivee].some(estArrachage)) return [...recoltesCroisees(d, phrase, lignes), ...lignesMelees(d, phrase, lignes, contexte), ...oublies(d, phrase, contexte)];
  const { arrivee, questions, aujourdhui } = contexte;
  const toutes = [...arrivee, ...lignes];
  const nomProduit = (l: Ligne, id: string | undefined): string | undefined => fichesDe(d, l).actifs.find((p) => p.id === id)?.nom;
  const nomsZones = [...d.bib.zones.values()];
  const lecture = lectureDe(phrase, toutes.map((l) => l.action));
  const presents = presentsDe(toutes.map((l) => l.action));
  const mentions: (Mention & { readonly geste: Geste | null })[] = [];
  const mention = (sorte: Mention['sorte'], cle: string, ou: readonly number[]): void => {
    for (const debut of ou) if (!mentions.some((m) => m.debut === debut && m.cle === cle)) mentions.push({ sorte, cle, debut, geste: lecture.gesteA(debut) });
  };

  // Les gestes : le verbe d'une ligne est dit, et chaque mot appartient au geste qui le précède.
  for (const l of toutes) {
    if (l.action.tache !== null && !estArrachage(l)) lecture.tache(l.action.tache);
    // « Ouvert… et fermé » : l'état se lit avec son équipement (./terrain.ts), pas partout.
    if (l.action.type !== 'abri') lecture.verbes(gesteDe(l.action));
    if (l.action.type === 'fait' && l.terrain !== null) lecture.motsSeuls(['fini', 'finie', 'finies', 'termine', 'terminee', 'terminees']);
    if (l.terrain?.lu.maniere != null) lecture.motsSeuls(['main']);
  }
  // « Arrosé 2 heures », « taillé pendant 2 heures » : une durée, pas l'heure qu'il était.
  const arrosees = toutes.some((l) => l.terrain !== null) ? dureesDites(phrase) : [];
  const duGeste = (l: Ligne) => (debut: number): boolean => {
    const geste: Geste | null = lecture.gesteA(debut);
    return geste === null || geste === gesteDe(l.action);
  };

  // Le jour.
  const jour = dateDeLaPhrase(phrase, aujourdhui as DateCalendaire);
  for (const { debut, fin } of [...jour.dits, ...jour.pasFaitDits]) if (!arrosees.some((x) => x.debut < fin && x.fin > debut)) lecture.etendue(debut, fin);

  // Le produit : une seule fois par ligne, là où il est le mieux dit. « La bouillie et le Success 4 » en demande deux.
  for (const { l, montre } of [...traitees, ...arrivee.filter((x) => suiviDe(x) !== null).map((l) => ({ l, montre: undefined }))]) {
    const fiche = nomProduit(l, montre?.produitId);
    for (const nom of new Set([l.action.mots?.produit, suiviDe(l)?.produitDit, fiche])) {
      if (nom == null) continue;
      // Le nom entier se répète sans dire autre chose ; un seul mot (« bouillie ») ne vaut qu'une fois.
      const entier = nom === fiche || motsDe(nom).length > 1 ? lecture.nom(nom) : [];
      const ou = entier.length > 0 ? entier : [lecture.meilleure(nom, proches)].flatMap((x) => x ?? []);
      if (montre !== undefined && montre.produitId !== '') mention('produit', montre.produitId, ou);
    }
  }

  // Quantités et surfaces, unité comprise.
  const noms = [...toutes.flatMap((l) => fichesDe(d, l).actifs.map((p) => p.nom)), ...toutes.flatMap((l) => l.action.mots?.produit ?? [])];
  const doses = toutes.flatMap((l) => {
    const { mots, quantite, unite } = l.action;
    const tapee = suiviDe(l)?.dose ?? null;
    const dose = tapee === null ? (mots?.dose ?? null) : lireNombreSansDoute(tapee).valeur;
    const melange = quantitesDites(suiviDe(l)?.doseDuMelange ?? '').flatMap((q) => (q.valeur === null ? [] : [{ valeur: q.valeur, unite: q.unite }]));
    // T182 : une quantité tapée est celle de la phrase, si elle s'y trouve.
    const corrigee = recoltes.has(l) && l.quantite !== null ? [{ valeur: l.quantite, unite: l.unite ?? '?' }] : [];
    return [...corrigee, ...(dose === null ? [] : [{ valeur: dose, unite: uniteNotee(uniteDe(l)) }]), ...melange, ...(quantite === null ? [] : [{ valeur: quantite, unite: unite ?? (l.action.type === 'recolter' ? '?' : '') }])];
  });
  const surfaces = toutes.flatMap((l) => (l.traitement?.surface == null ? (l.action.mots?.surface ?? []) : (lireNombreSansDoute(l.traitement.surface).valeur ?? [])));
  const contenants = toutes.some((l) => l.action.type === 'fertiliser') ? contenantsDits(phrase) : [];
  for (const c of contenants) if (doses.some((x) => x.valeur === c.valeur && cleNom(x.unite) === cleNom(c.unite))) lecture.etendue(c.debut, c.fin);
  for (const q of quantitesDites(phrase, noms)) {
    const reprise = estSurface(q)
      ? surfaces.some((s) => memeQuantite({ valeur: s, unite: 'm²' }, q))
      : doses.some((x) => memeQuantite(x, q) || (x.valeur === q.valeur && (q.unite.includes(' ') || x.unite === '')));
    const bouillie = q.dans === true && toutes.some((l) => l.traitement !== null || l.action.type === 'fertiliser');
    if (reprise || bouillie) lecture.etendue(q.debut, q.fin);
    if (bouillie) lecture.motsSeuls(['eau']);
  }
  for (const l of recoltes.keys()) {
    for (const q of recoltesDites(phrase)) if ([l.quantite, l.action.quantite].some((n) => n !== null && q.valeur !== null && Math.abs(q.valeur - n) < 1e-6) && (q.unite === null || [l.unite, l.action.unite].includes(q.unite))) lecture.etendue(q.debut, q.fin);
  }
  for (const x of dosesSansUnite(phrase, noms)) if (doses.some((y) => y.valeur === x.valeur)) lecture.etendue(x.debut, x.fin);
  // Une partie de la surface traitée : elle est déjà demandée sur la ligne.
  for (const x of partiesDites(phrase)) if (lignes.some((l) => l.traitement !== null) && [null, 'traiter'].includes(lecture.gesteA(x.debut))) lecture.etendue(x.debut, x.fin);

  // Motif et opérateur.
  for (const l of toutes) {
    for (const texte of [l.traitement?.cible, l.action.mots?.cible, l.traitement?.operateur, l.action.mots?.operateur, suiviDe(l) === null ? l.action.mots?.produit : null]) {
      if (texte != null && lecture.nom(texte).length === 0) lecture.meilleure(texte, proches);
    }
    if (suiviDe(l) === null) autreGeste(lecture, l);
  }

  // Culture et lieu, dans la partie de phrase de leur geste.
  const lieuxSup = new Map(toutes.flatMap((l) => (l.terrain === null ? [] : [[l, lieuxTerrain(d, l)] as const])));
  const idsDe = (l: Ligne): readonly string[] => recoltes.get(l)?.nommees ?? lieuxSup.get(l)?.emplacementIds ?? l.emplacementIds;
  const enPlace = joursTraites(toutes.map((l) => ({ type: l.action.type, date: l.date })), aujourdhui).flatMap((j) => d.phyto?.cultures.get(j) ?? []);
  const nomVariete = (id: string | null | undefined): string | undefined => d.bib.varietes.find((v) => v.id === id)?.nom;
  const cultureDe = (l: Ligne): readonly string[] => {
    // Une vanne arrose des cultures : dites, elles sont comprises.
    const c = enPlace.find((x) => x.cibleId === l.cible);
    if (l.action.type === 'irriguer') return enPlace.filter((x) => x.emplacements.some((e) => idsDe(l).includes(e.id))).flatMap((x) => [x.espece, nomVariete(x.varieteId)]).flatMap((x) => (x === undefined ? [] : [x]));
    return [l.action.dit.espece, l.action.dit.variete, d.bib.especes.find((e) => e.id === l.especeId)?.nom, nomVariete(l.varieteId), c?.espece, nomVariete(c?.varieteId)].flatMap((x) => (x == null || x === '' ? [] : [x]));
  };
  const zonesLignes = (l: Ligne): readonly string[] => [...new Set([...(l.action.dit.zone === null || l.action.type === 'irriguer' ? [] : [l.action.dit.zone]), ...[...zonesDe(d, recoltes.get(l)?.toutes ?? idsDe(l)), ...(lieuxSup.get(l)?.zoneIds ?? [])].flatMap((z) => avecParentes(d, z)).flatMap((z) => d.bib.zones.get(z) ?? [])])];
  for (const l of toutes) {
    for (const nom of cultureDe(l)) mention('lieu', `culture:${cleNom(nom)}`, lecture.nom(nom, duGeste(l)));
    for (const nom of zonesLignes(l)) {
      const ou = lecture.nom(nom, duGeste(l));
      mention('lieu', `zone:${nom}`, ou);
      if (ou.length === 0 && zoneEntendue(nom, phrase, nomsZones)) lecture.meilleure(nom);
      // « … de la serre E ce matin, … de la serre E ce soir » : redite, elle ne dit rien de plus.
      const siens = new Set(motsDe(nom).map(lemme));
      for (const c of lecture.clauses) if (zonesEntendues(phrase.slice(c.debut, c.fin), nomsZones).includes(nom)) for (const m of lecture.mots) if (m.debut >= c.debut && m.fin <= c.fin && siens.has(lemme(m.mot)) && duGeste(l)(m.debut)) lecture.etendue(m.debut, m.fin);
    }
    for (const code of codesDe(d, idsDe(l))) lecture.nom(code);
    // « Sur les 2 gouttières », et il y en a deux : toutes.
    const siennes = recoltes.get(l);
    if (siennes?.partout === true) for (const x of rangsComptes(phrase)) if (x.valeur === siennes.toutes.length) lecture.etendue(x.debut, x.fin);
    // « Dans le champ d'asperges », « tous les rangs d'asperges ».
    if (recoltes.has(l)) lecture.motsSeuls(['zone', 'champ', 'parcelle', ...(l.action.groupe === undefined ? [] : ['premiers', 'premieres', 'derniers', 'dernieres'])]);
    if (recoltes.get(l)?.partout === true && /(?<!\p{L})(?:tous|toutes)(?!\p{L})/iu.test(phrase)) lecture.motsSeuls(['partout', 'toutes', 'tous', 'toute', 'tout', 'rang', 'planche', 'gouttiere']);
    if (suiviDe(l)?.zoneChoisie === PARTOUT) lecture.motsSeuls(['partout', 'toutes', 'tous', 'toute']);
    const { groupe } = l.action;
    if (groupe?.planches.sorte === 'cote') lecture.motsSeuls([groupe.planches.cote, String(groupe.planches.nombre), 'cote', 'planche', 'rang']);
    if (groupe?.planches.sorte === 'reste') lecture.motsSeuls(['reste', 'restant', 'restante', 'autre', 'planche', 'rang']);
  }
  if (contexte.ici === true) lecture.motsSeuls(['ici']);
  for (const q of questions) lecture.nom(q);

  const ecarts = new Map<string, Ecart>();
  const ajouter = (cle: string, texte: string, ajouts: Ecart['ajouts'] = []): void => {
    if (!ecarts.has(cle)) ecarts.set(cle, { cle, texte, ajouts });
  };

  /** Ce qui s'ajoute dépend du geste dont parle la phrase à cet endroit : une serre se ferme, elle ne porte pas de planche. */
  const pour = (ajouts: Ecart['ajouts'], debut: number): Ecart['ajouts'] => {
    const geste = lecture.gesteA(debut) ?? traitees[0]?.l.action.type ?? 'traiter';
    if (geste === 'traiter') return lignes.some((l) => l.traitement !== null) ? ajouts : [];
    const permis = geste === 'abri' ? ['zone'] : geste === 'fertiliser' || geste === 'observer' || geste === 'fait' ? ['zone', 'planche', 'culture'] : [];
    return lignes.some((l) => l.action.type === geste && l.terrain !== null) ? ajouts.filter((a) => permis.includes(a.sorte)).map((a) => ({ ...a, geste })) : [];
  };

  const recolteDite = recoltesDites(phrase).find((x) => x.unite !== null);
  cocherArrachages({ d, lecture, presents }, toutes, recolteDite !== undefined);
  cocherRecoltes(lecture, presents, toutes);
  cocherPlantations(lecture, presents, phrase, toutes);
  cocherChoisies(lecture, phrase, lignes);
  // Une quantité récoltée, et rien n'est dit arraché.
  if (recolteDite !== undefined && lignes.some(estArrachage) && lecture.verbesDits(new Set(['arracher'])).length === 0) ajouter('arrachage', `« ${recolteDite.texte} » : la phrase dit une récolte, pas un arrachage. Retirez la ligne et redites-la.`);
  for (const e of [...recoltesCroisees(d, phrase, lignes), ...lignesMelees(d, phrase, lignes, contexte)]) ajouter(e.cle, e.texte, e.ajouts);

  // Les planches nommées : une planche oubliée est une planche sans délai.
  const codesDes = (ids: readonly string[]) => d.plantables.planches.filter((p) => ids.includes(p.id));
  // Une planche dite dans une zone rendue entière, où la culture n'est pas, n'est reprise par rien.
  const rendues = (l: Ligne): readonly string[] => (recoltes.has(l) ? (l.action.planchesNommees === true ? l.action.emplacementIds : []) : suiviDe(l) === null || l.action.planchesNommees === true ? l.action.emplacementIds : []);
  const reprises = codesDes(toutes.flatMap((l) => [...rendues(l), ...idsDe(l)]));
  const cochees = codesDes([...traitees.flatMap(({ l }) => l.emplacementIds), ...perennes.flatMap((l) => recoltes.get(l)?.toutes ?? [])]);
  /** Une planche dite avec un geste est sur une ligne de ce geste : « compost planche 1, traité planche 2 » ne s'échange pas. */
  const reprisesDe = (geste: Geste | null) => (presents.size < 2 || geste === null || !toutes.some((l) => gesteDe(l.action) === geste) ? reprises : codesDes(toutes.filter((l) => gesteDe(l.action) === geste).flatMap((l) => [...rendues(l), ...idsDe(l)])));
  const dites = planchesDansPhrase(phrase, nomsZones);
  const exclues = dites.filter((p) => p.exclue === true);
  const estLa = (p: (typeof cochees)[number], numero: number, zone: string | null): boolean => numeroPlanche(p.code) === numero && (zone === null || avecParentes(d, p.zoneId).some((z) => d.bib.zones.get(z) === zone));
  /** « Tomates planche 1 en E1 et 8 kilos d'asperges rang 3 » : la zone d'une autre récolte n'est pas celle du rang. */
  const pourUneRecolte = (numero: number, debut: number): boolean =>
    perennes.some((l) => planchesDansPhrase(l.recolte?.texte ?? '', nomsZones).some((x) => x.debut === debut && x.numero === numero && codesDes(idsDe(l)).some((p) => estLa(p, numero, x.zone))));
  for (const { numero, zone, exclue, debut, fin } of dites) {
    lecture.etendue(debut, fin);
    if (exclue !== true) mention('lieu', `planche:${String(numero)}`, [debut]);
    // Celles d'un arrachage sont prouvées, ou se touchent (./arrachage.ts).
    if (lecture.gesteA(debut) === 'arracher' && lignes.some(estArrachage)) continue;
    if (lecture.gesteA(debut) === 'recolter' && lignes.some((l) => l.recolte?.comprise === true)) continue;
    if (['planter', 'semer'].includes(lecture.gesteA(debut) ?? '') && lignes.some((l) => l.miseEnPlace !== undefined)) continue;
    const ou = `Planche ${String(numero)}${zone === null ? '' : ` de ${zone}`}`;
    if (exclue === true) {
      if (cochees.some((p) => estLa(p, numero, zone))) ajouter(`sauf:${zone ?? ''}:${String(numero)}`, `${ou} : dite « sauf », mais comptée. Décochez-la avec « Corriger ».`);
    } else if (!reprisesDe(lecture.gesteA(debut)).some((p) => estLa(p, numero, zone)) && !pourUneRecolte(numero, debut) && !exclues.some((x) => x.numero === numero)) {
      // Sans zone dite, celle des lignes ; plusieurs planches possibles : elle s'ajoute avec « Corriger ».
      const zonesCochees = new Set(cochees.map((p) => p.zoneId));
      const candidates = d.plantables.planches.filter((p) => estLa(p, numero, zone) && (zone !== null || zonesCochees.has(p.zoneId)));
      const [seule] = candidates;
      ajouter(`planche:${zone ?? ''}:${String(numero)}`, `${ou} : dite, et dans aucune ligne.`, candidates.length === 1 && seule !== undefined ? pour([{ sorte: 'planche', id: seule.id, libelle: seule.code }], debut) : []);
    }
  }

  // « Planche 1 au Success 4 et planche 2 à la bouillie » : chaque produit avec ce qu'il touche.
  for (const { l, montre } of traitees) {
    const voisins = lieuxParProduit(mentions.filter((m) => presents.size < 2 || m.geste === l.action.type)).get(montre?.produitId ?? '');
    if (voisins === undefined) continue;
    const siens = [...cultureDe(l).map((x) => `culture:${cleNom(x)}`), ...zonesLignes(l).map((x) => `zone:${x}`), ...codesDes(l.emplacementIds).map((p) => `planche:${String(numeroPlanche(p.code))}`)];
    for (const sorte of ['culture:', 'zone:', 'planche:']) {
      const permis = voisins.filter((v) => v.startsWith(sorte));
      const en_trop = siens.filter((x) => x.startsWith(sorte) && mentions.some((m) => m.cle === x) && !permis.includes(x));
      // « Fraises planche 1 à la bouillie, tomates de E1 au Success 4 » : la planche 1 n'est pas dite pour les tomates.
      const planchesDAutrui = sorte === 'planche:' && l.action.planchesNommees === true && voisins.length > 0;
      if ((permis.length === 0 && !planchesDAutrui) || en_trop.length === 0 || (sorte !== 'planche:' && siens.some((x) => permis.includes(x)))) continue;
      const nom = nomProduit(l, montre?.produitId) ?? '';
      const lieu = permis.map((x) => x.replace(':', ' ').replace(/^(?:zone|culture) /, '')).join(', ');
      ajouter(`paire:${String(l.cle)}:${sorte}`, `${nom} : la phrase le dit pour ${lieu === '' ? 'd’autres planches' : lieu}, la ligne pour ${en_trop.map((x) => x.replace(':', ' ').replace(/^(?:zone|culture) /, '')).join(', ')}. Corrigez la ligne.`);
    }
  }

  for (const e of ecartsTerrain({ d, phrase, lecture, presents, lignes, toutes })) ajouter(e.cle, e.texte, e.ajouts);
  // Un geste dit et oublié à côté d'un arrachage ou d'une récolte de série : comme dans une phrase sans saisie.
  if (toutes.some((l) => estArrachage(l) || (l.recolte?.relue === true && l.recolte.annonce !== undefined) || l.miseEnPlace?.relue === true)) for (const e of oublies(d, phrase, contexte)) ajouter(e.cle, e.texte, e.ajouts);

  const retenus = new Set(traitees.map(({ montre }) => montre?.produitId));
  for (const { texte, debut } of lecture.reste()) ajouter(`mot:${String(debut)}:${texte}`, `Pas compris : « ${texte} ».`, pour(ajoutsPour(d, texte, enPlace, retenus), debut));
  return [...ecarts.values()];
}

/** Ce qu'une ligne d'un autre geste explique : sa quantité, son compte de plants, le lieu du semis. */
function autreGeste(lecture: Lecture, l: Ligne): void {
  const { quantite, unite, plants, semis } = l.action;
  const formes = { kg: [], botte: ['botte'], piece: ['piece'], barquette: ['barquette'] } as const;
  if (quantite !== null && unite !== null && unite !== 'kg') lecture.motsSeuls([String(quantite), ...formes[unite]]);
  if (plants !== undefined) lecture.motsSeuls([String(plants), 'plant']);
  if (semis != null) lecture.motsSeuls(['place', 'direct', 'pepiniere', 'motte', 'plaque', 'godet', 'pleine', 'terre']);
}

/** Dans un morceau inexpliqué, ce que la ferme reconnaît : produit, culture ou zone, à ajouter d'un tap. */
function ajoutsPour(d: DonneesDictee, texte: string, enPlace: readonly CultureEnPlace[], retenus: ReadonlySet<string | undefined>): Ecart['ajouts'] {
  const mots = motsDe(texte).map(lemme);
  const produits = (d.phyto?.produits ?? []).flatMap((p): Ecart['ajouts'] => {
    const siens = motsDe(p.nomCommercial).map(lemme);
    const dits = siens.filter((m) => m.length > 3 && mots.includes(m));
    return !retenus.has(p.id) && dits.length > 0 && (dits.length > 1 || dits[0] === siens[0]) ? [{ sorte: 'produit', id: p.id, libelle: libelleProduit(p, d.phyto?.produits ?? []) }] : [];
  });
  const nomsZones = [...d.bib.zones.values()];
  const zones = [...d.bib.zones].flatMap(([id, nom]): Ecart['ajouts'] => (zoneEntendue(nom, texte, nomsZones) ? [{ sorte: 'zone', id, libelle: nom }] : []));
  // Entre homonymes de la ferme et de la bibliothèque : l'espèce en place.
  const varietes = new Set(enPlace.flatMap((c) => c.varieteId ?? []));
  const cultures = [...new Set(nomsNonRepris(texte, [], [...d.bib.especes.map((e) => e.nom), ...d.bib.varietes.filter((v) => varietes.has(v.id)).map((v) => v.nom)]))].flatMap((nom): Ecart['ajouts'] => {
    const v = d.bib.varietes.find((x) => x.nom === nom && varietes.has(x.id));
    const especeId = v?.especeId ?? enPlace.find((c) => cleNom(c.espece) === cleNom(nom))?.especeId ?? d.bib.especes.find((e) => e.nom === nom)?.id;
    return especeId === undefined ? [] : [{ sorte: 'culture', id: especeId, varieteId: v?.id ?? null, libelle: nom }];
  });
  return [...produits, ...zones, ...cultures];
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
