/**
 * T143b — relire dans la phrase, sur le téléphone, ce que le modèle a pu mal rendre : unités, quantités avec leur
 * suite (« 2 kg 500 », « 2 kilos et demi »), planches nommées. Pur. Ce qui n'est pas certain rend null : demandé.
 */
import { nombre } from './dates.ts';
import { motsDe } from './noms.ts';
import type { UniteDictee } from './types.ts';

export interface QuantiteDite {
  /** Les mots de la phrase. */
  readonly texte: string;
  /** null : un nombre dont la suite se lit de deux façons (« 2 kilos 50 »). */
  readonly valeur: number | null;
  readonly unite: string;
  /** « dans 300 litres » : l'eau de la bouillie, pas une dose. */
  readonly dans?: true;
  /** Où la phrase la dit. */
  readonly debut: number;
  readonly fin: number;
}

/** La phrase sans accents ni majuscules, lettre pour lettre : les positions restent celles de l'original. */
export const plate = (t: string): string => Array.from(t, (c) => (c === '’' ? "'" : c === '\u00a0' || c === '\u202f' ? ' ' : c.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().padEnd(c.length, ' ').slice(0, c.length))).join('');

/** Mesures : écriture retenue, façons de la dire, et sa valeur dans l'unité de base de sa grandeur. */
const MESURES: readonly { readonly nom: string; readonly dite: string; readonly grandeur: 'masse' | 'volume' | 'surface' | 'part'; readonly base: number }[] = [
  { nom: 'kg', dite: 'kilogrammes?|kilos?|kg', grandeur: 'masse', base: 1000 },
  { nom: 't', dite: "tonnes?|t(?!')", grandeur: 'masse', base: 1_000_000 },
  { nom: 'g', dite: 'grammes?|g', grandeur: 'masse', base: 1 },
  { nom: 'mL', dite: 'millilitres?|ml', grandeur: 'volume', base: 1 },
  { nom: 'cL', dite: 'centilitres?|cl', grandeur: 'volume', base: 10 },
  { nom: 'hL', dite: 'hectolitres?|hectos?|hl', grandeur: 'volume', base: 100_000 },
  { nom: 'L', dite: "litres?|l(?!')", grandeur: 'volume', base: 1000 },
  { nom: 'm³', dite: 'metres? cubes?|m3|m³', grandeur: 'volume', base: 1_000_000 },
  { nom: 'ha', dite: 'hectares?|ha', grandeur: 'surface', base: 10_000 },
  { nom: 'are', dite: 'ares?', grandeur: 'surface', base: 100 },
  { nom: 'm²', dite: 'metres? carres?|m2|m²', grandeur: 'surface', base: 1 },
  { nom: '%', dite: '%|pour ?cents?', grandeur: 'part', base: 1 },
];
const FIN = String.raw`(?![\p{L}\p{N}])`;
const TOUTES = MESURES.map((m) => m.dite).join('|');
const mesure = (dite: string) => MESURES.find((m) => new RegExp(`^(?:${m.dite})$`, 'u').test(dite));

/** « par litre », « à l'hectare », « /hL » ; sans mot de liaison, seulement ce qui ne prête pas à confusion (« kilos hectare »). */
const PAR = String.raw`(?: ?\/ ?| (?:par|a l'|a la |au|a) ?)(?<par>${TOUTES}|[\p{L}]+)${FIN}|[ ](?<accole>hectares?|ha|hectolitres?|hectos?|hl|litres?)${FIN}`;

/** L'unité dite, écrite court : « grammes par litre » → « g/L ». null dès qu'un mot n'est pas compris : elle est demandée. */
export function uniteDite(dit: string): string | null {
  const m = new RegExp(`^(?<num>${TOUTES})${FIN}(?:${PAR})?$`, 'u').exec(plate(dit).trim().replace(/\s+/g, ' '));
  const num = mesure(m?.groups?.num ?? '');
  const den = m?.groups?.par ?? m?.groups?.accole;
  if (num === undefined || num.grandeur === 'surface') return null;
  if (den === undefined) return num.nom;
  const par = mesure(den);
  return par === undefined || num.grandeur === 'part' || par.grandeur === 'masse' || par.grandeur === 'part' ? null : `${num.nom}/${par.nom}`;
}

const MOTS_NOMBRES: Readonly<Record<string, number>> = { onze: 11, douze: 12, treize: 13, quatorze: 14, seize: 16, trente: 30, quarante: 40, cinquante: 50, soixante: 60 };
export const MOT_NOMBRE = `(?:zero|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|quinze|vingt|cents?|mille|${Object.keys(MOTS_NOMBRES).join('|')})`;

/** « 1 200 », « 2,5 », « deux cents », « un demi ». */
export function lireNombre(t: string): number {
  // « zéro virgule deux », « deux virgule vingt-cinq », « zéro virgule zéro cinq ».
  const [entiere, decimales] = t.split(/ virgule | point /);
  if (entiere !== undefined && decimales !== undefined) {
    const zeros = /^(?:(?:zero|0) )*/.exec(decimales)?.[0].trim().split(' ').filter((m) => m !== '').length ?? 0;
    const suite = decimales.replace(/^(?:(?:zero|0) )*/, '');
    return Number(`${String(lireNombre(entiere))}.${'0'.repeat(zeros)}${/^\d+$/.test(suite) ? suite : String(lireNombre(suite))}`);
  }
  if (/^(?:une? )?demie?$/.test(t)) return 0.5;
  if (/^\d/.test(t)) return Number(t.replace(/ /g, '').replace(',', '.'));
  let total = 0;
  let courant = 0;
  for (const mot of t.split(/[ -]/)) {
    if (mot === 'mille') {
      total += (courant || 1) * 1000;
      courant = 0;
    } else if (/^cents?$/.test(mot)) courant = (courant || 1) * 100;
    else if (mot === 'vingt' && courant === 4) courant = 80;
    else courant += MOTS_NOMBRES[mot] ?? nombre(mot) ?? 0;
  }
  return total + courant;
}

const SIMPLE = String.raw`(?:\d+|${MOT_NOMBRE}(?:[ -]${MOT_NOMBRE})*)`;
export const NOMBRE = String.raw`(?:${SIMPLE} (?:virgule|point) ${SIMPLE}|une?[ -]demie?|demie?|\d{1,3}(?: \d{3})+|\d+(?:[.,]\d+)?|${MOT_NOMBRE}(?:[ -]${MOT_NOMBRE})*)`;
/** Ce qui se compte : « 2 kilos 5 planches », « 2 kilos 8 heures ». Le nombre qui précède n'est pas la suite de la quantité. */
const COMPTE = String.raw`(?:planches?|rangs?|gouttieres?|passages?|fois|pieds?|plants?|tunnels?|serres?|cultures?|parcelles?|pulverisateurs?|buses?|cuves?|sacs?|sachets?|bidons?|doses?|personnes?|ouvriers?|metres?|jours?|semaines?|mois|heures?|h|minutes?|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)${FIN}`;
/** Ce qui peut suivre « 2 kilos 5 » sans rien changer au nombre ; tout autre mot : on ne sait pas. */
const SUITE_SURE = String.raw`(?: *$| *[,.;:!?/]| (?:de|du|d'|des|par|a|a l'|au|aux|sur|en|dans|et|puis|contre|pour|avec|le|la|les|l'|ce|cet|cette|hier|avant|apres|vers|matin|midi|soir|aujourd'hui|tout|hectares?|ha|litres?|hectos?|hl)${FIN}| [dl]'| aujourd')`;
const QUANTITE = new RegExp(
  String.raw`(?<![\p{L}\p{N}.,/])(?<n>${NOMBRE})[ -]?(?<u>${TOUTES})${FIN}(?:(?<demi> et demie?)${FIN}| (?<suite>\d{1,3})(?: ?(?<petite>grammes?|g|millilitres?|ml)${FIN})?(?! ?(?:${TOUTES}|${COMPTE})${FIN})(?![\d.,]*\d))?(?:${PAR})?(?<pour> (?:pour|par|aux) (?:${NOMBRE}) ?(?:${TOUTES})${FIN})?`,
  'dgu',
);
const SURE = new RegExp(`^${SUITE_SURE}`, 'u');

/** Les noms de produits masqués, lettre pour lettre : « Success 4 200 grammes » n'est pas « 4 200 grammes ». */
function sansNoms(phrase: string, noms: readonly string[]): string {
  let reste = phrase;
  for (const nom of noms.filter((n) => /\d/.test(n)).sort((a, b) => b.length - a.length)) {
    const mots = plate(nom).trim().split(/[^\p{L}\p{N}]+/u).filter((m) => m !== '');
    if (mots.length > 0) reste = reste.replace(new RegExp(String.raw`(?<![\p{L}\p{N}])${mots.join('[^\\p{L}\\p{N}]*')}(?![\p{L}\p{N}])`, 'gu'), (m) => '·'.repeat(m.length));
  }
  return reste;
}

/** Toutes les quantités de la phrase, dans l'ordre. `noms` : les produits, dont les chiffres ne sont pas des quantités. */
export function quantitesDites(phrase: string, noms: readonly string[] = []): readonly QuantiteDite[] {
  const dite = sansNoms(plate(phrase), noms);
  return [...dite.matchAll(QUANTITE)].flatMap((m): readonly QuantiteDite[] => {
    const g = m.groups ?? {};
    const num = mesure(g.u ?? '');
    if (num === undefined) return [];
    const entier = lireNombre(g.n ?? '');
    const suite = suiteDe(g, num.nom, SURE.test(dite.slice(m.indices?.groups?.suite?.[1] ?? 0)));
    // « planche 2 200 grammes » : 2 200, ou la planche 2 ? On ne sait pas.
    const douteux = /^\d{1,3} \d/.test(g.n ?? '') && /(?:^|[^\p{L}])(?:planches?|rangs?)(?: |,|et|a|\d)*$/u.test(dite.slice(0, m.index));
    const den = g.par ?? g.accole;
    // « 2 kilos à E1 » : « à » ne dit pas un « par » ; un mot inconnu n'en est un qu'après « / » ou « par ».
    const parConnu = den === undefined ? undefined : mesure(den);
    const parDit = den !== undefined && g.pour === undefined && (parConnu !== undefined || new RegExp(String.raw`(?:/ ?|par )${den}$`, 'u').test(m[0]));
    const debut = m.index;
    const fin = debut + (parDit || den === undefined || g.pour !== undefined ? m[0].length : m[0].length - den.length);
    return [{
      debut,
      fin,
      texte: phrase.slice(debut, fin).trim(),
      valeur: suite === null || douteux ? null : Number((entier + suite).toFixed(9)),
      // « 20 grammes pour 10 litres » : ni 20 g, ni 20 g/L ; l'unité est demandée.
      unite: g.pour !== undefined ? `${num.nom}${g.pour}` : parDit ? `${num.nom}/${parConnu?.nom ?? den}` : num.nom,
      ...(/(?:^| )dans (?:les |environ )?$/.test(dite.slice(0, debut)) ? { dans: true as const } : {}),
    }];
  });
}

/** « 500 » de « 2 kg 500 », « 5 » de « 2 kilos 5 », « et demi » ; null au moindre doute. */
function suiteDe(g: Readonly<Record<string, string | undefined>>, unite: string, sure: boolean): number | null {
  if (g.demi !== undefined) return 0.5;
  const { suite, petite } = g;
  if (suite === undefined) return 0;
  const milliers = unite === 'kg' ? /^g/ : unite === 'L' ? /^m/ : null;
  if (milliers === null) return null;
  if (petite !== undefined) return milliers.test(petite) ? Number(suite) / 1000 : null;
  if (!sure || suite.length === 2) return null;
  return suite.length === 3 ? Number(suite) / 1000 : Number(suite) / 10;
}

/** « dose 2 », « j'ai mis 2 » : un nombre dit comme une dose, sans unité. */
export function dosesSansUnite(phrase: string, noms: readonly string[] = []): readonly { readonly valeur: number; readonly debut: number; readonly fin: number }[] {
  const motif = new RegExp(String.raw`(?<![\p{L}])(?:doses?|mis|met|mets) (?:de |a )?(${NOMBRE})(?![\p{L}\p{N}])(?! ?(?:${TOUTES}|${COMPTE})${FIN})`, 'gu');
  return [...sansNoms(plate(phrase), noms).matchAll(motif)].map((m) => ({ valeur: lireNombre(m[1] ?? ''), debut: m.index, fin: m.index + m[0].length }));
}

/** « 15 mètres de long », « la moitié » : une partie de la surface, à indiquer. */
export function partiesDites(phrase: string): readonly { readonly texte: string; readonly debut: number; readonly fin: number }[] {
  const motif = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:(?:sur )?${NOMBRE} ?(?:metres?|m)(?: lineaires?| de long(?:ueur)?)?|(?:sur )?(?:la |une )?moitie|(?:sur )?(?:le |un |les |${MOT_NOMBRE} )(?:tiers|quarts?)|(?:sur )?une partie)(?![\p{L}\p{N}²³]| carres?| cubes?)`, 'gu');
  return [...plate(phrase).matchAll(motif)].map((m) => ({ texte: phrase.slice(m.index, m.index + m[0].length), debut: m.index, fin: m.index + m[0].length }));
}

/** Valeur ramenée aux unités de base, et ses grandeurs ; null si l'unité n'est pas connue. */
function enBase(valeur: number, unite: string): { readonly n: number; readonly grandeur: string } | null {
  const [num, den] = unite.split('/').map((u) => MESURES.find((m) => m.nom === u));
  if (num === undefined || (unite.includes('/') && den === undefined)) return null;
  return { n: (valeur * num.base) / (den?.base ?? 1), grandeur: `${num.grandeur}/${den?.grandeur ?? ''}` };
}

/** La même quantité, à la conversion près (« 200 grammes » et 0,2 kg) ; jamais entre un total et un « par ». */
export function memeQuantite(a: { readonly valeur: number; readonly unite: string }, q: QuantiteDite): boolean {
  if (q.valeur === null) return false;
  const [x, y] = [enBase(a.valeur, a.unite), enBase(q.valeur, q.unite)];
  return x !== null && y !== null && x.grandeur === y.grandeur && Math.abs(x.n - y.n) <= 1e-6 * Math.max(Math.abs(x.n), Math.abs(y.n));
}

export const estSurface = (q: QuantiteDite): boolean => ['m²', 'are', 'ha'].includes(q.unite);

// ── Récolté (T182) ───────────────────────────────────────────────────────────────────────────

/** Une quantité récoltée, en unité de récolte (« 500 grammes » : 0,5 kg) ; `unite` null : un nombre sans unité (« 30 asperges »). */
export interface RecolteDite {
  readonly texte: string;
  readonly valeur: number | null;
  readonly unite: UniteDictee | null;
  readonly debut: number;
  readonly fin: number;
}

/** Un jour, puis un nombre et rien d'autre : « hier 20 kilos et ce matin 25 ». */
const APRES_UN_JOUR = String.raw`(?<=(?:hier|avant[- ]hier|aujourd'hui|matin|midi|soir|apres[- ]midi|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche),? )`;
const COMPTEES: readonly (readonly [UniteDictee, string])[] = [['botte', 'bottes?'], ['barquette', 'barquettes?'], ['piece', 'pieces?']];

/** Ce que la phrase dit avoir récolté, dans l'ordre. Un nombre sans unité ne compte que si aucune quantité n'a la sienne. */
export function recoltesDites(phrase: string): readonly RecolteDite[] {
  const dite = plate(phrase);
  const pesees = quantitesDites(phrase).flatMap((q): readonly RecolteDite[] => {
    const base = enBase(q.valeur ?? 0, q.unite);
    return base?.grandeur !== 'masse/' ? [] : [{ texte: q.texte, valeur: q.valeur === null ? null : Number((base.n / 1000).toFixed(9)), unite: 'kg', debut: q.debut, fin: q.fin }];
  });
  const lire = (motif: string, unite: UniteDictee | null): readonly RecolteDite[] =>
    [...dite.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}.,/])(?<n>${NOMBRE})${motif}`, 'gu'))].map((m) => ({ texte: phrase.slice(m.index, m.index + m[0].length), valeur: lireNombre(m.groups?.n ?? ''), unite, debut: m.index, fin: m.index + m[0].length }));
  const comptees = COMPTEES.flatMap(([unite, mots]) => lire(` (?:${mots})${FIN}`, unite));
  const mesurees = [...pesees, ...comptees].sort((a, b) => a.debut - b.debut);
  // L'unité est celle d'avant.
  const suites = [...dite.matchAll(new RegExp(String.raw`${APRES_UN_JOUR}(?<n>${NOMBRE})(?= *(?:$|[,.;!?](?!\d)|et${FIN}))`, 'gu'))].flatMap((m): readonly RecolteDite[] => {
    const avant = mesurees.findLast((q) => q.debut < m.index);
    return avant === undefined || mesurees.some((q) => q.debut <= m.index && m.index < q.fin) ? [] : [{ texte: phrase.slice(m.index, m.index + m[0].length), valeur: lireNombre(m.groups?.n ?? ''), unite: avant.unite, debut: m.index, fin: m.index + m[0].length }];
  });
  const dites = [...mesurees, ...suites].sort((a, b) => a.debut - b.debut);
  return dites.length > 0 ? dites : lire(String.raw`(?= (?:de |d')?\p{L}{4,})(?! (?:${TOUTES}|${COMPTE})${FIN})`, null);
}

/** « Les 2 gouttières », « 8 rangs » : combien, et où c'est dit. */
export const rangsComptes = (phrase: string): readonly { readonly valeur: number; readonly debut: number; readonly fin: number }[] =>
  [...plate(phrase).matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}.,/])(?<n>${NOMBRE}) (?:rangs|planches|gouttieres)${FIN}(?! (?:\d|de droite|de gauche|a droite|a gauche))`, 'gu'))].map((m) => ({ valeur: lireNombre(m.groups?.n ?? ''), debut: m.index, fin: m.index + m[0].length }));

/** « Les 3 rangs de droite », « trois à gauche » : ce nombre est bien celui des rangs, pas celui des kilos. */
export function nombreDeRangsDit(phrase: string, nombre: number): boolean {
  // « Le rang de droite » : un seul.
  if (nombre === 1 && /(?<!\p{L})(?:le|la|l') ?(?:rang|planche|gouttiere) (?:de|a) (?:la )?(?:droite|gauche)(?!\p{L})/u.test(plate(phrase))) return true;
  const motif = new RegExp(String.raw`(?<![\p{L}\p{N}.,/])(?<n>${NOMBRE}) (?:(?:rangs?|planches?|gouttieres?|premiers?|premieres?|derniers?|dernieres?|autres)${FIN}|(?:de|a|du cote|sur la) (?:la )?(?:droit|gauche))`, 'gu');
  return [...plate(phrase).matchAll(motif)].some((m) => lireNombre(m.groups?.n ?? '') === nombre);
}

// ── Planches nommées ─────────────────────────────────────────────────────────────────────────

export interface PlancheDansPhrase {
  readonly numero: number;
  /** La zone dite avec elle ; null : aucune. */
  readonly zone: string | null;
  /** « sauf la planche 2 » : dite pour ne pas être comptée. */
  readonly exclue?: true;
  /** Où la liste est dite, « planches » compris. */
  readonly debut: number;
  readonly fin: number;
}

const MOT_PLANCHE = /^(?:planches?|rangs?|gouttieres?)$/;
/** Ce qui se nomme par numéro : les mots qui l'annoncent, et la lettre de son code (« P3 », « V12 »). */
interface Numerotee {
  readonly mot: RegExp;
  readonly lettre: 'p' | 'v';
}
const PLANCHES: Numerotee = { mot: MOT_PLANCHE, lettre: 'p' };
/** T143d — les vannes : « vannes 12 à 15 », « V12 ». */
export const VANNES: Numerotee = { mot: /^(?:vannes?|electrovannes?|secteurs?)$/, lettre: 'v' };
/** « Le premier rang », « la 2e planche » : le rang 1, la planche 2. Au singulier : « les deux premiers rangs » se comptent. */
const ORDINAUX: Readonly<Record<string, number>> = { premier: 1, premiere: 1, second: 2, seconde: 2, deuxieme: 2, troisieme: 3, quatrieme: 4, cinquieme: 5, sixieme: 6, septieme: 7, huitieme: 8, neuvieme: 9, dixieme: 10 };
const ordinal = (mot: string): number | null => ORDINAUX[mot] ?? (/^\d{1,2}(?:er|ere|e|eme)$/.test(mot) ? Number.parseInt(mot, 10) : null);
const UNITE_SEULE = new RegExp(`^(?:${TOUTES}|metres?|demie?|minutes?|min|mn|heures?|h|fois)$`, 'u');
const SAUF = /^(?:sauf|excepte|hormis|hors|pas|sans)$/;
const LIENS_ZONE = new Set(['de', 'du', 'en', 'dans', 'sur', 'la', 'le', 'l', 'a', 'au']);

/** « planches 1 à 4 de E1 », « P1 et P2 », « rangs 3, 5 » : chaque numéro dit, et sa zone. `quoi` : les planches, ou les vannes (T143d). */
export function planchesDansPhrase(phrase: string, zones: readonly string[], quoi: Numerotee = PLANCHES): readonly PlancheDansPhrase[] {
  const code = new RegExp(`^${quoi.lettre}0*(\\d{1,3})$`);
  const lus = [...plate(phrase).matchAll(/\d+[.,]\d+|[\p{L}\p{N}%²]+|[,+&/]|(?<=\d)-(?=\d)/gu)];
  const mots = lus.map((m) => m[0]);
  const finDe = (i: number): number => (lus[i]?.index ?? 0) + (mots[i]?.length ?? 0);
  // Les zones d'abord, la plus longue : « Tunnel 2 » n'est pas la planche 2.
  const lieux: { readonly nom: string; readonly debut: number; readonly fin: number }[] = [];
  const dansLieu = (i: number) => lieux.find((z) => i >= z.debut && i < z.fin);
  for (const nom of [...zones].sort((a, b) => b.length - a.length)) {
    const cle = motsDe(nom).join('');
    for (let i = 0; cle !== '' && i < mots.length; i++) {
      let suite = '';
      for (let j = i; j < mots.length && suite.length < cle.length && dansLieu(j) === undefined; j++) {
        suite += mots[j] ?? '';
        if (suite === cle) lieux.push({ nom, debut: i, fin: j + 1 });
      }
    }
  }
  const numeroA = (i: number, premier: boolean): number | null => {
    const mot = mots[i] ?? '';
    const parCode = code.exec(mot);
    if (parCode !== null) return Number(parCode[1]);
    const suivant = mots[i + 1] ?? '';
    if (dansLieu(i) !== undefined || UNITE_SEULE.test(suivant) || MOT_PLANCHE.test(suivant) || quoi.mot.test(suivant) || (!premier && /^une?$/.test(mot))) return null;
    return nombre(mot);
  };
  const dites: PlancheDansPhrase[] = [];
  /** Où une liste reprend après sa zone (« 1 et 2 de E1 et 3 de E2 », « la 1 et la 2 ») ; et la zone d'avant. */
  let reprise = null as { readonly ou: number; readonly zone: string | null } | null;
  for (let i = 0; i < mots.length; i++) {
    const rangDit = quoi === PLANCHES && /^(?:planche|rang|gouttiere)$/.test(mots[i + 1] ?? '') && numeroA(i + 2, true) === null ? ordinal(mots[i] ?? '') : null;
    if (rangDit !== null) {
      let k = i + 2;
      while (LIENS_ZONE.has(mots[k] ?? '') && dansLieu(k) === undefined) k++;
      const zone = (k > i + 2 ? dansLieu(k) : undefined) ?? lieux.filter((z) => z.fin <= i).sort((a, b) => b.fin - a.fin)[0] ?? lieux.filter((z) => z.debut >= i).sort((a, b) => a.debut - b.debut)[0];
      const exclue = mots.slice(Math.max(0, i - 2), i).some((m) => SAUF.test(m));
      dites.push({ numero: rangDit, zone: zone?.nom ?? null, debut: lus[i]?.index ?? 0, fin: finDe(i + 1), ...(exclue ? { exclue: true as const } : {}) });
      i++;
      continue;
    }
    // « Les trois premiers rangs » : 1, 2 et 3 ; « les 3 premiers à gauche » se comptent depuis ce côté.
    const premiers = quoi === PLANCHES && /^(?:premiers|premieres)$/.test(mots[i + 1] ?? '') && /^(?:rangs|planches|gouttieres)$/.test(mots[i + 2] ?? '') && !/^(?:droite|gauche)$/.test(mots.slice(i + 3, i + 6).find((m) => !LIENS_ZONE.has(m)) ?? '') ? nombre(mots[i]) : null;
    if (premiers !== null) {
      const zone = lieux.filter((z) => z.debut >= i + 3).sort((a, b) => a.debut - b.debut)[0] ?? lieux.filter((z) => z.fin <= i).sort((a, b) => b.fin - a.fin)[0];
      const exclue = mots.slice(Math.max(0, i - 2), i).some((m) => SAUF.test(m));
      for (let numero = 1; numero <= premiers; numero++) dites.push({ numero, zone: zone?.nom ?? null, debut: lus[i]?.index ?? 0, fin: finDe(i + 2), ...(exclue ? { exclue: true as const } : {}) });
      i += 2;
      continue;
    }
    const suiteDeListe = reprise?.ou === i ? reprise : null;
    const parMot = quoi.mot.test(mots[i] ?? '');
    // « E1 sauf la 2 » : le mot « planche » n'est pas dit.
    const apresSauf = SAUF.test(mots[i] ?? '') && !/^(?:pas|sans)$/.test(mots[i] ?? '') ? i + (/^(?:la|les)$/.test(mots[i + 1] ?? '') ? 2 : 1) : null;
    if (apresSauf !== null && numeroA(apresSauf, true) !== null) reprise = { ou: apresSauf, zone: null };
    if (suiteDeListe === null && !parMot && !(code.test(mots[i] ?? '') && dansLieu(i) === undefined)) continue;
    // « Planche 1 du tunnel 2, la 13 vingt minutes » : une vanne et sa durée, pas la suite des planches.
    if (suiteDeListe !== null && !parMot && quoi === PLANCHES && nombre(mots[i + 1]) !== null && /^(?:minutes?|min|mn|heures?|h)$/.test(mots[i + 2] ?? '')) continue;
    const debut = i;
    let j = parMot ? i + 1 : i;
    if (parMot && /^(?:de|n|no|numeros?)$/.test(mots[j] ?? '')) j++;
    const numeros: number[] = [];
    let n = numeroA(j, true);
    let plage = false;
    while (n !== null) {
      const avant = numeros.at(-1);
      if (plage && avant !== undefined && n > avant && n - avant <= 100) for (let k = avant + 1; k < n; k++) numeros.push(k);
      numeros.push(n);
      j++;
      const lien = mots[j] ?? '';
      if (!['et', 'puis', ',', 'a', 'au', '-', '+', '&'].includes(lien)) break;
      plage = lien === '-' || lien === 'a' || lien === 'au';
      let k = lien === ',' && mots[j + 1] === 'et' ? j + 2 : j + 1;
      // « Du rang 1 au rang 4 », « de la planche 2 à la planche 5 » : le mot est redit.
      const redit = /^(?:la|le)$/.test(mots[k] ?? '') ? k + 1 : k;
      if (plage && quoi.mot.test(mots[redit] ?? '')) k = redit + 1;
      n = numeroA(k, false);
      if (n !== null) j = k;
    }
    if (numeros.length === 0) continue;
    let k = j;
    while (LIENS_ZONE.has(mots[k] ?? '') && dansLieu(k) === undefined) k++;
    const collee = k > j ? dansLieu(k) : undefined;
    const zone: { readonly nom: string } | undefined = collee ?? lieux.find((z) => suiteDeListe !== null && z.nom === suiteDeListe.zone) ?? lieux.filter((z) => z.fin <= debut).sort((a, b) => b.fin - a.fin)[0] ?? lieux.filter((z) => z.debut >= j).sort((a, b) => a.debut - b.debut)[0];
    const exclue = mots.slice(Math.max(0, debut - 3), debut).some((m, x, t) => SAUF.test(m) && t.slice(x + 1).every((y) => LIENS_ZONE.has(y) || y === 'les'));
    // « sauf la planche 2 » : l'exclusion en fait partie.
    let debutListe = debut;
    const saufAvant = mots.slice(Math.max(0, debut - 3), debut).findIndex((m) => SAUF.test(m));
    if (exclue && saufAvant >= 0) debutListe = Math.max(0, debut - 3) + saufAvant;
    if (exclue && mots[debutListe] === 'pas' && mots[debutListe - 1] === 'mais') debutListe--;
    dites.push(...numeros.map((numero) => ({ numero, zone: zone?.nom ?? null, debut: lus[debutListe]?.index ?? 0, fin: finDe(j - 1), ...(exclue ? { exclue: true as const } : {}) })));
    let r = collee?.fin ?? j;
    if (['et', 'puis', ',', '+', '&'].includes(mots[r] ?? '')) {
      r += mots[r + 1] === 'la' ? 2 : 1;
      reprise = numeroA(r, false) === null ? null : { ou: r, zone: zone?.nom ?? null };
    }
    i = Math.max(j, i + 1) - 1;
  }
  return dites;
}
