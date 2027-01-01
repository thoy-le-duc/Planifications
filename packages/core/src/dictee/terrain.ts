/**
 * T143d — ce qu'une phrase dit d'une irrigation, d'un état de serre ou d'une observation, lu par le code sur le
 * téléphone : durées, vannes, équipements et leur état, nature. Pur ; ce qui se lit de deux façons rend null : demandé.
 */
import type { EquipementAbri, NatureObservation } from '../domaine/index.ts';
import { Lecture } from './explication.ts';
import { motsDe } from './noms.ts';
import { lireNombre, MOTS_A_LA_SUITE, nombresEnMots } from './nombres.ts';
import { planchesDansPhrase, plate, VANNES } from './quantites.ts';
import type { Gravite } from './types.ts';

export interface Etendue {
  readonly debut: number;
  readonly fin: number;
}

/** Masque ce qui est déjà lu, lettre pour lettre : « la 12 20 minutes » ne dit pas 1 220 minutes. */
export const masquer = (phrase: string, lus: readonly Etendue[]): string => lus.reduce((t, x) => t.slice(0, x.debut) + 'ø'.repeat(x.fin - x.debut) + t.slice(x.fin), phrase);

// ── Durées ───────────────────────────────────────────────────────────────────────────────────

export interface DureeDite extends Etendue {
  readonly texte: string;
  /** Entières ; null : hors de 1 min à 24 h, ou pas entières. */
  readonly minutes: number | null;
  /** « deux fois 20 minutes » : comptées dans `minutes`. */
  readonly fois?: number;
}

const N = String.raw`(?:\d{1,4}|${MOTS_A_LA_SUITE})`;
const MIN = '(?:minutes?|min|mn)';
const DUREE = new RegExp(
  String.raw`(?<![\p{L}\p{N}.,/])(?:(?<fois>\d|deux|trois|quatre) fois )?(?:(?<trois>trois quarts d'heure)|(?<quart>(?:un |1 )?quart d'heure)|(?<demie>(?:une? |1 )?demi[- ]?heure)|(?<h>${N}) ?(?:heures?|h)(?: et (?<plus>demie?|quart)| ?(?<m>\d{2}|${MOTS_A_LA_SUITE})(?: ?${MIN})?(?![ ]?(?:heures?|h|${MIN})(?!\p{L}))(?![\p{L}\p{N}]))?|(?<seules>${N}) ?${MIN})(?![\p{L}\p{N}])`,
  'gu',
);
/** « à 8 heures », « ce matin 8 h », « de 8 h à 10 h », « il y a 2 heures » : l'heure qu'il était, pas une durée. */
const HEURE_AVANT = /(?:^|[^\p{L}])(?:a|vers|des|depuis|jusqu'a|avant|apres|entre|matin|midi|soir|hier|il y a|dans)[ ,]*$/u;

export function dureesDites(phrase: string): readonly DureeDite[] {
  const dite = plate(phrase);
  return [...dite.matchAll(DUREE)].flatMap((m): readonly DureeDite[] => {
    const g = m.groups ?? {};
    const [debut, fin] = [m.index, m.index + m[0].length];
    if (g.h !== undefined && (HEURE_AVANT.test(dite.slice(0, debut)) || /^ ?(?:a|et|-) ?\d{1,2} ?h/.test(dite.slice(fin)))) return [];
    const heures = g.h === undefined ? null : lireNombre(g.h);
    const enPlus = g.plus !== undefined ? (g.plus === 'quart' ? 15 : 30) : g.m === undefined ? 0 : lireNombre(g.m);
    // « Vingt trente minutes » : une fourchette, pas une durée.
    const minutes =
      g.trois !== undefined ? 45 : g.quart !== undefined ? 15 : g.demie !== undefined ? 30 : g.seules !== undefined ? lireNombre(g.seules) : heures === null || enPlus === null ? null : heures * 60 + enPlus;
    const fois = g.fois === undefined ? 1 : (lireNombre(g.fois) ?? 1);
    const total = (minutes ?? 0) * fois;
    return [{ debut, fin, texte: phrase.slice(debut, fin), minutes: Number.isInteger(total) && total >= 1 && total <= 1440 ? total : null, ...(g.fois === undefined ? {} : { fois }) }];
  });
}

// ── Vannes ───────────────────────────────────────────────────────────────────────────────────

export interface VanneDite extends Etendue {
  readonly numero: number;
  /** « sauf la 12 ». */
  readonly exclue?: true;
}

/** Après « la 12 » : rien, un nombre, ou un mot qui n'en fait pas « les 2 serres ». */
const SUITE_NUE = /^(?:\s*$|\s*[,.;:!?]|\s*(?:\d|ø|et |puis |pendant |durant |chacune|(?:deux|trois|quatre) fois |ce |cet |cette |hier|avant|aujourd|pour |en |avec |de |du |sur |dans |a |au |cinq|dix|quinze|vingt|trente|quarante|une? (?:heure|demi|quart)|trois quarts|deux heures))/;

/** « vannes 12 et 13 », « V12 », et « la 12 » : chaque numéro dit. Les planches et les zones n'en sont pas. */
export function vannesDites(phrase: string, zones: readonly string[]): readonly VanneDite[] {
  const nommees = planchesDansPhrase(phrase, zones, VANNES).map(({ numero, debut, fin, exclue }): VanneDite => ({ numero, debut, fin, ...(exclue === true ? { exclue } : {}) }));
  const pris = [...nommees, ...planchesDansPhrase(phrase, zones)];
  const dite = plate(phrase);
  // « La vingt et un » : le nombre en entier (T183c).
  const enMots = nombresEnMots(dite);
  const nues = [...dite.matchAll(/(?<![\p{L}\p{N}])(?<sauf>sauf |pas )?(?:la|les) (?:(?<n>\d{1,3})(?![\p{L}\p{N}.,]\d|[\p{L}\p{N}]))?/gu)].flatMap((m): readonly VanneDite[] => {
    const debut = m.index;
    const mots = m.groups?.n === undefined ? enMots.find((x) => x.debut === debut + m[0].length) : undefined;
    const fin = mots?.fin ?? debut + m[0].length;
    const [numero, exclue] = [mots === undefined ? lireNombre(m.groups?.n ?? '') : mots.valeur, m.groups?.sauf !== undefined];
    if (numero === null || !SUITE_NUE.test(dite.slice(fin)) || pris.some((x) => debut < x.fin && fin > x.debut)) return [];
    // « les 12 et 13 » : la suite de la liste.
    const suite = m[0].includes('les ') ? /^(?:(?:, ?| et )\d{1,3}(?!\d| ?(?:minutes?|min|mn|heures?|h|m3|m³|litres?|l)(?!\p{L})))+/u.exec(dite.slice(fin)) : null;
    const autres = suite === null ? [] : (suite[0].match(/\d+/g) ?? []).map(Number);
    return [numero, ...autres].map((n) => ({ numero: n, debut, fin: fin + (suite?.[0].length ?? 0), ...(exclue ? { exclue: true as const } : {}) }));
  });
  return [...nommees, ...nues].sort((a, b) => a.debut - b.debut);
}

/** « fertirrigation », « avec la recette… » : pas de l'eau seule. */
export const engraisDansLEau = (phrase: string): boolean => /fertirrig|fertigation|recette|solution (?:mere|nutritive)|engrais/.test(plate(phrase));

// ── État d'un abri ───────────────────────────────────────────────────────────────────────────

export interface EquipementDit extends Etendue {
  /** Plusieurs : « les ouvrants » ne dit pas lesquels. */
  readonly equipements: readonly EquipementAbri[];
  /** Vrai : ouvert, allumé, posé ; null : pas dit, ou se lit de deux façons. */
  readonly actif: boolean | null;
  /** « à moitié », « de 30 cm » : gardé en note, l'état seul ne le dit pas. */
  readonly precision: string | null;
  /** Les mots de l'état et de sa précision. */
  readonly etats: readonly Etendue[];
}

const EQUIPEMENTS: readonly { readonly dite: string; readonly equipements: readonly EquipementAbri[] }[] = [
  { dite: "(?:ouvrants?|ouvertures?|aerations?) (?:lateraux|laterales?|lateral|(?:de |des |du |sur les )?cotes?)|les cotes(?! des | d')", equipements: ['ouvrants_lateraux'] },
  { dite: '(?:ouvrants?|ouvertures?|aerations?) (?:de |du |en |au )?(?:faitages?|toit|haut)|(?:le )?faitages?', equipements: ['ouvrants_faitage'] },
  { dite: 'ouvrants?|aerations?', equipements: ['ouvrants_lateraux', 'ouvrants_faitage'] },
  { dite: 'portes?', equipements: ['portes'] },
  { dite: 'chauffages?', equipements: ['chauffage'] },
  { dite: "voiles?(?: d'ombrage| thermiques?| de forcage| d'hivernage)?", equipements: ['voile'] },
];
type Famille = 'ouvrant' | 'chauffage' | 'voile';
const familleDe = (e: EquipementAbri): Famille => (e === 'chauffage' || e === 'voile' ? e : 'ouvrant');
const ETATS: readonly { readonly dite: string; readonly familles: readonly Famille[]; readonly actif: boolean }[] = [
  { dite: 'ouvert(?:e|s|es)?|ouvrir|entrouvert(?:e|s|es)?', familles: ['ouvrant'], actif: true },
  { dite: '(?:re)?ferm(?:e|es|ee|ees|er)', familles: ['ouvrant'], actif: false },
  { dite: 'allum(?:e|es|ee|ees|er)|(?:re)?mis en (?:route|marche)|demarre|(?:re)?lance|en marche|en route', familles: ['chauffage'], actif: true },
  { dite: 'eteint|eteindre|coupe|arrete', familles: ['chauffage'], actif: false },
  { dite: '(?:re)?mis|remis', familles: ['chauffage', 'voile'], actif: true },
  { dite: 'pos(?:e|es|ee|er)|deploye|deroule|installe', familles: ['voile'], actif: true },
  { dite: 'retire|enleve|ote|enroule|replie', familles: ['voile'], actif: false },
];
const PRECISION = String.raw`a moitie|a demi|au (?:tiers|quart)|aux (?:deux|trois|2|3) (?:tiers|quarts?)|un peu|legerement|en grand|completement|a fond|a peine|entrouvert(?:e|s|es)?|(?:de |a |sur )?\d+(?:[.,]\d+)? ?(?:%|degres?|°c?|cm|centimetres?)`;
const seul = (dite: string): RegExp => new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${dite})(?![\p{L}\p{N}])`, 'gu');
const trouver = (dite: string, phrase: string): readonly Etendue[] => [...phrase.matchAll(seul(dite))].map((m) => ({ debut: m.index, fin: m.index + m[0].length }));

/** « ouvert les ouvrants latéraux et fermé les portes » : chaque équipement dit, avec l'état de sa partie de phrase. */
export function equipementsDits(phrase: string): readonly EquipementDit[] {
  const dite = plate(phrase);
  const { clauses } = new Lecture(phrase);
  const pris: Etendue[] = [];
  const mentions = EQUIPEMENTS.flatMap(({ dite: d, equipements }) =>
    trouver(d, dite).flatMap((x) => {
      if (pris.some((p) => x.debut < p.fin && x.fin > p.debut)) return [];
      pris.push(x);
      return [{ ...x, equipements }];
    }),
  ).sort((a, b) => a.debut - b.debut);
  // « entrouvert » n'est pas « ouvert ».
  const etats = ETATS.flatMap((e) => trouver(e.dite, dite).map((x) => ({ ...x, ...e }))).filter((e, i, tous) => !tous.some((o, k) => k !== i && o.debut <= e.debut && o.fin >= e.fin && o.fin - o.debut > e.fin - e.debut));
  const precisions = trouver(PRECISION, dite);
  const clauseDe = (x: Etendue): number => clauses.findLastIndex((c) => c.debut <= x.debut);
  /** L'état d'une partie de phrase pour cette famille : un seul, sinon rien. `ailleurs` : la partie a un état, mais pas pour elle. */
  const etatDans = (clause: number, famille: Famille): { readonly actif: boolean | null; readonly etats: readonly Etendue[] } | 'ailleurs' | null => {
    const la = etats.filter((e) => clauseDe(e) === clause);
    const siens = la.filter((e) => e.familles.includes(famille));
    if (siens.length === 0) return la.length === 0 ? null : 'ailleurs';
    const valeurs = new Set(siens.map((e) => e.actif));
    return { actif: valeurs.size === 1 ? (siens[0]?.actif ?? null) : null, etats: siens };
  };
  return mentions.map((m): EquipementDit => {
    const famille = familleDe(m.equipements[0] ?? 'portes');
    const ici = clauseDe(m);
    let trouve = etatDans(ici, famille);
    // « fermé les portes et les ouvrants » : l'état d'avant ; « les portes, fermées » : celui d'après.
    for (let c = ici - 1; trouve === null && c >= 0; c--) trouve = etatDans(c, famille);
    for (let c = ici + 1; trouve === null && c < clauses.length; c++) trouve = etatDans(c, famille);
    const lu = trouve === null || trouve === 'ailleurs' ? { actif: null, etats: [] } : trouve;
    const precises = precisions.filter((p) => clauseDe(p) === ici);
    // « Le chauffage à 0 » : allumé à zéro, ou coupé ? Demandé.
    const nul = famille === 'chauffage' && clauses[ici] !== undefined && /(?<![\p{L}\p{N}.,])(?:0|zero)(?![\p{L}\p{N}.,]\d|[\p{L}\p{N}])/u.test(dite.slice(clauses[ici].debut, clauses[ici].fin));
    return { debut: m.debut, fin: m.fin, equipements: m.equipements, actif: nul ? null : lu.actif, precision: precises.length === 0 ? null : precises.map((p) => phrase.slice(p.debut, p.fin)).join(', '), etats: [...lu.etats, ...precises] };
  });
}

// ── Observation ──────────────────────────────────────────────────────────────────────────────

/** Débuts de mots, sans accent. « Mouche » et « rouille » suffisent à classer ; ce qui n'y est pas se demande. */
const NATURES: Readonly<Record<Exclude<NatureObservation, 'autre'>, RegExp>> = {
  ravageur:
    /^(?:puceron|thrips|altise|doryphore|limace|limacon|escargot|acarien|araignees?|aleurode|mouche|mineuse|chenille|noctuelle|punaise|taupin|taupe|campagnol|mulot|rat|souris|cochenille|tuta|drosophile|pyrale|carpocapse|teigne|pieride|charancon|criocere|nematode|cicadelle|psylle|otiorhynque|lapin|lievre|chevreuil|sanglier|pigeon|corbeau|corneille|oiseau|ver|larve|insecte|ravageur|courtiliere|fourmi)s?$/,
  maladie:
    /^(?:mildiou|oidium|botrytis|rouille|fusariose|fusarium|alternaria|alternariose|sclerotinia|sclerotiniose|pourriture|pourri|pourris|pourries|virus|virose|mosaique|chancre|bacteriose|moniliose|tavelure|anthracnose|cladosporiose|verticilliose|pythium|phytophthora|septoriose|cercosporiose|maladie|champignon|moisissure|moisi|fonte|corky|feu)s?$/,
  stade: /^(?:fleur|floraison|fleuri|fleurir|fleurit|fleurissent|fleuris|fleurie|fleuries|nouaison|noue|nouees?|levee?s?|germe|germes|germination|maturite|mur|murs|mure|mures|montaison|montee?s?|debourrement|bourgeon|bouton|veraison|cotyledon|epiaison|stade|recoltables?|recoltable)s?$/,
};

export function naturesDites(phrase: string): ReadonlySet<NatureObservation> {
  const mots = motsDe(phrase);
  return new Set((['ravageur', 'maladie', 'stade'] as const).filter((n) => mots.some((m) => NATURES[n].test(m))));
}

const GRAVITES: readonly { readonly gravite: Gravite; readonly motif: RegExp }[] = [
  { gravite: 'faible', motif: /(?<!\p{L})(?:un peu|quelques|leger|legers|legere|legeres|legerement|debuts? de|debuts? d(?=')|tres peu|peu de|faibles?)(?!\p{L})/u },
  { gravite: 'moyenne', motif: /(?<!\p{L})(?:moyens?|moyennes?|moyennement|pas mal de)(?!\p{L})/u },
  { gravite: 'forte', motif: /(?<!\p{L})(?:beaucoup|enormement|enormes?|plein de|pleins de|pleines? de|envahie?s?|infestee?s?|infeste|fortes?|grosses? attaques?|partout)(?!\p{L})/u },
];

/** « beaucoup de », « quelques » ; « pas beaucoup », ou deux avis : null. */
export function graviteDite(phrase: string): Gravite | null {
  const dite = plate(phrase);
  const dites = GRAVITES.filter((g) => g.motif.test(dite));
  return dites.length === 1 && !/(?<!\p{L})pas (?:beaucoup|enormement|trop|forte?)/u.test(dite) ? (dites[0]?.gravite ?? null) : null;
}

/** Ce qui se compte sans se peser (« 3 brouettes ») : gardé tel que dit, hors du bilan. */
export function contenantsDits(phrase: string): readonly (Etendue & { readonly valeur: number; readonly unite: string })[] {
  const motif = new RegExp(String.raw`(?<![\p{L}\p{N}.,/])(?<n>\d+(?:[.,]\d+)?|${MOTS_A_LA_SUITE}) (?<u>brouettes?|sacs?|seaux|seau|bennes?|remorques?|big[ -]bags?|epandeurs?|caisses?|bidons?|arrosoirs?)(?![\p{L}\p{N}])`, 'gu');
  return [...plate(phrase).matchAll(motif)].flatMap((m) => {
    const valeur = lireNombre(m.groups?.n ?? '');
    return valeur === null ? [] : [{ debut: m.index, fin: m.index + m[0].length, valeur, unite: phrase.slice(m.index + m[0].length - (m.groups?.u ?? '').length, m.index + m[0].length).toLowerCase() }];
  });
}
