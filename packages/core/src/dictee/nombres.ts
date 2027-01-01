/**
 * T183b — les nombres français d'une phrase. Une suite de mots n'est un nombre que si elle se dit ainsi : « vingt-cinq »,
 * « quatre-vingt-dix-sept », « deux cent trente ». « Dix douze », « deux-trois », « vingt trente » sont des fourchettes, pas
 * une somme : null, et l'écran demande. Pur.
 *
 *   moins de cent : 0 à 16 ; dix-sept à dix-neuf ; vingt à soixante, seuls, suivis de 1 à 9 ou de « et un » ;
 *                   soixante et quatre-vingt, suivis de 1 à 19 (« soixante et onze »)
 *   centaines     : cent, 2 à 9 cents (aussi « quinze cents »), puis moins de cent
 *   milliers      : mille, 2 à 999 mille, puis moins de mille
 *   avec          : « virgule » ou « point » et des décimales qui sont un nombre, « et demi »
 */
import { nombre } from './dates.ts';

const MOTS_NOMBRES: Readonly<Record<string, number>> = { zero: 0, onze: 11, douze: 12, treize: 13, quatorze: 14, seize: 16, trente: 30, quarante: 40, cinquante: 50, soixante: 60 };
export const MOT_NOMBRE = `(?:zero|une?|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|quinze|vingts?|cents?|mille|${Object.keys(MOTS_NOMBRES).join('|')})`;
/** Des mots de nombres à la suite ; « et » seulement devant « un » ou « onze », après une dizaine. */
export const MOTS_A_LA_SUITE = String.raw`${MOT_NOMBRE}(?:(?:[ -]|(?<=vingt|trente|quarante|cinquante|soixante)[ -]et[ -](?=(?:une?|onze)(?![\p{L}\p{N}])))${MOT_NOMBRE})*`;
const SIMPLE = String.raw`(?:\d+|${MOTS_A_LA_SUITE})`;
export const NOMBRE = String.raw`(?:${SIMPLE} (?:virgule|point) ${SIMPLE}|une?[ -]demie?|${SIMPLE} et demie?|demie?|\d{1,3}(?: \d{3})+|\d+(?:[.,]\d+)?|${MOTS_A_LA_SUITE})`;

type Mots = readonly string[];
const CENT = /^cents?$/;

function moinsDeCent(m: Mots): number | null {
  const [premier = '', ...suite] = m;
  const n = MOTS_NOMBRES[premier] ?? nombre(premier);
  if (n === null || m.length === 0 || CENT.test(premier)) return null;
  if (suite.length === 0) return n;
  // « Quatre-vingt(s) », puis 1 à 19.
  if (n === 4 && /^vingts?$/.test(suite[0] ?? '')) {
    const reste = suite.slice(1);
    const r = reste.length === 0 ? 0 : moinsDeCent(reste);
    return r === null || (reste.length > 0 && (r < 1 || r > 19)) ? null : 80 + r;
  }
  if (n === 10) return suite.length === 1 && /^(?:sept|huit|neuf)$/.test(suite[0] ?? '') ? 10 + (nombre(suite[0]) ?? 0) : null;
  if (![20, 30, 40, 50, 60].includes(n)) return null;
  const et = suite[0] === 'et';
  const r = moinsDeCent(et ? suite.slice(1) : suite);
  if (r === null || r < 1 || r > (n === 60 ? 19 : 9)) return null;
  return et && r !== 1 && !(n === 60 && r === 11) ? null : n + r;
}

function moinsDeMille(m: Mots): number | null {
  const i = m.findIndex((x) => CENT.test(x));
  if (i < 0) return moinsDeCent(m);
  const combien = i === 0 ? 1 : moinsDeCent(m.slice(0, i));
  const reste = i === m.length - 1 ? 0 : moinsDeCent(m.slice(i + 1));
  if (combien === null || reste === null || (i > 0 && (combien < 2 || combien > 16 || combien === 10)) || (reste === 0 && i < m.length - 1)) return null;
  return combien * 100 + reste;
}

/** Un nombre entier dit en mots ; null : ce n'en est pas un. */
function enMots(t: string): number | null {
  const m = t.split(/[ -]/);
  const i = m.indexOf('mille');
  if (i < 0) return moinsDeMille(m);
  const combien = i === 0 ? 1 : moinsDeMille(m.slice(0, i));
  const reste = i === m.length - 1 ? 0 : moinsDeMille(m.slice(i + 1));
  return combien === null || reste === null || (i > 0 && combien < 2) || (reste === 0 && i < m.length - 1) ? null : combien * 1000 + reste;
}

/** « 1 200 », « 2,5 », « deux cents », « deux et demi », « un demi » ; null : pas un nombre, ou deux façons de le lire. */
export function lireNombre(t: string): number | null {
  const [entiere, decimales] = t.split(/ virgule | point /);
  if (entiere !== undefined && decimales !== undefined) {
    // « zéro virgule deux », « deux virgule vingt-cinq », « zéro virgule zéro cinq ».
    const zeros = /^(?:(?:zero|0) )*/.exec(decimales)?.[0].trim().split(' ').filter((m) => m !== '').length ?? 0;
    const suite = decimales.replace(/^(?:(?:zero|0) )*/, '');
    const [e, d] = [lireNombre(entiere), /^\d+$/.test(suite) ? suite : enMots(suite)];
    return e === null || d === null ? null : Number(`${String(e)}.${'0'.repeat(zeros)}${String(d)}`);
  }
  if (/^(?:une?[ -])?demie?$/.test(t)) return 0.5;
  const demi = / et demie?$/.exec(t);
  if (demi !== null) {
    const n = lireNombre(t.slice(0, demi.index));
    return n === null ? null : n + 0.5;
  }
  if (!/^\d/.test(t)) return enMots(t);
  // « 1.500 » : mille cinq cents, ou un et demi ?
  return /^[1-9]\d*\.\d{3}$/.test(t) ? null : Number(t.replace(/ /g, '').replace(',', '.'));
}

export interface NombreEnMots {
  readonly debut: number;
  readonly fin: number;
  /** null : plusieurs nombres, ou pas tout compris (« dix douze », « vingt et quelques »). */
  readonly valeur: number | null;
}
const EN_MOTS = new RegExp(String.raw`(?<![\p{L}\p{N}])${MOTS_A_LA_SUITE}(?![\p{L}\p{N}])`, 'gu');
const DUREE_APRES = /^[ -]?(?:minutes?|min|mn|heures?|h|demi[- ]?heures?|quarts? d'heure|fois)(?![\p{L}\p{N}])/u;
/** « Vingt et deux », « vingt et quelques » : vingt-deux, ou vingt et un peu plus ? */
const ET_APRES = /^[ -]et[ -](?:deux|trois|quatre|cinq|six|sept|huit|neuf|quelques?|des poussieres|plus)(?![\p{L}\p{N}])/u;

/** T183c — les nombres dits en mots dans une phrase sans accents (`plate`), chacun en entier. « Douze vingt minutes » : douze, puis une durée. */
export function nombresEnMots(dite: string): readonly NombreEnMots[] {
  return [...dite.matchAll(EN_MOTS)].map((m): NombreEnMots => {
    const debut = m.index;
    const entier = { debut, fin: debut + m[0].length, valeur: lireNombre(m[0]) };
    const suite = dite.slice(entier.fin);
    const et = /(?:vingt|trente|quarante|cinquante|soixante)$/.test(m[0]) ? ET_APRES.exec(suite) : null;
    if (et !== null) return { debut, fin: entier.fin + et[0].length, valeur: null };
    if (entier.valeur !== null || !DUREE_APRES.test(suite)) return entier;
    const coupes = [...m[0].matchAll(/[ -]/g)].flatMap(({ index }) => {
      const [avant, duree] = [lireNombre(m[0].slice(0, index)), lireNombre(m[0].slice(index + 1))];
      return avant === null || duree === null ? [] : [{ debut, fin: debut + index, valeur: avant }];
    });
    const [seule] = coupes;
    return seule === undefined || coupes.length > 1 ? entier : seule;
  });
}
