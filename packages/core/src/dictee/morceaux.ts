/**
 * T183b — les morceaux que partagent les grammaires de l'arrachage et de la récolte : une culture, une zone, des planches,
 * un côté. Chacun se lit à un endroit de la phrase, ou pas. Pur.
 */
import { nombre } from './dates.ts';
import { zonesEntendues } from './ecoute.ts';
import { lemme } from './explication.ts';
import { motsDe } from './noms.ts';
import { MOT_NOMBRE } from './nombres.ts';

export interface NomsArrachage {
  readonly zones: readonly string[];
  readonly especes: readonly string[];
  readonly varietes: readonly { readonly nom: string; readonly espece: string }[];
}

export interface MorceauNomme {
  readonly sorte: 'zone' | 'culture';
  readonly debut: number;
  readonly fin: number;
  readonly nom: string;
  readonly variete?: string;
}
export interface MorceauLieu {
  readonly sorte: 'planches' | 'cote' | 'rangs' | 'vers';
  readonly debut: number;
  readonly fin: number;
  readonly numeros?: readonly number[];
  readonly nombre?: number;
  readonly cote?: 'droite' | 'gauche';
}

export const ICI = String.raw`(?![\p{L}\p{N}])`;
const N = String.raw`(?:\d{1,2}|une?|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)`;
const NOM = '(?:rangs?|planches?|gouttieres?)';
const NOMS = '(?:rangs|planches|gouttieres)';
const LISTE = String.raw`${N}${ICI}(?: ?(?:a|au|-) ?${N}${ICI})?(?:(?: ?, ?(?:et )?| et )${N}${ICI}(?: ?(?:a|au|-) ?${N}${ICI})?)*`;
const ORDINAUX = ['premier', 'premiere', 'deuxieme', 'second', 'seconde', 'troisieme', 'quatrieme', 'cinquieme', 'sixieme', 'septieme', 'huitieme', 'neuvieme', 'dixieme'];
const RANG_ORDINAL: Readonly<Record<string, number>> = { premier: 1, premiere: 1, deuxieme: 2, second: 2, seconde: 2, troisieme: 3, quatrieme: 4, cinquieme: 5, sixieme: 6, septieme: 7, huitieme: 8, neuvieme: 9, dixieme: 10 };
const DEVANT = String.raw`(?:(?:du |de la |de l'|sur (?:le |la |les |l')?|(?:tout |toute )?(?:le |la |les |l')))?`;
export const colle = (motif: string): RegExp => new RegExp(motif + ICI, 'uy');

const PLAGE = colle(`(?:du |de la |de l')${NOM} (?<de>${N}) (?:au |a la |a l'|a )(?:${NOM} )?(?<a>${N})`);
const LISTES = colle(`${DEVANT}${NOM} (?<liste>${LISTE})`);
const ORDINAL = colle(`(?:le |la |du |sur le |sur la )(?<ordinal>${ORDINAUX.join('|')}|\\d{1,2}(?:er|ere|e|eme)) (?:rang|planche|gouttiere)`);
const PREMIERS = colle(`les (?<nombre>${N}) (?:premiers|premieres) ${NOMS}`);
/** « Le rang à droite des kiwis » n'est pas un rang de kiwis : « à droite » suivi de « de » n'est pas compris. */
const VERS_COTE = "(?:(?:de |du cote )(?<cote>droit|droite|gauche)|a (?<vers>droite|gauche)(?! (?:de|des|du)(?![\\p{L}\\p{N}])| d'))";
const COTE = colle(`les (?<nombre>${N}) (?:${NOMS} )?${VERS_COTE}`);
const UN_COTE = colle(`(?:le rang|la planche|la gouttiere) ${VERS_COTE}`);
const COMPTE = colle(`les (?<nombre>${N}) ${NOMS}`);
const VERS = colle(VERS_COTE);
const AU_LIEU = /(?:(?:en|a|au|aux|dans|de|du|sur) )?(?:(?:la|le|les) |l')?(?<zone>zone )?/uy;

const cle = (texte: string): string => motsDe(texte).map((m) => String(nombre(m) ?? lemme(m))).join('');
const LIAISONS = new Set(['a', 'au', 'aux', 'la', 'le', 'les', 'l', 'de', 'du', 'des', 'd', 'en', 'dans', 'sur', 'et']);

/** Les numéros d'une liste : « 1, 2 et 4 à 6 » ; null : une plage à l'envers. */
function numerosDe(liste: string): readonly number[] | null {
  const numeros: number[] = [];
  for (const m of liste.matchAll(new RegExp(String.raw`(?<de>${N})${ICI}(?: ?(?:a|au|-) ?(?<a>${N})${ICI})?`, 'gu'))) {
    const de = nombre(m.groups?.de);
    const a = m.groups?.a === undefined ? de : nombre(m.groups.a);
    if (de === null || a === null || a < de) return null;
    for (let n = de; n <= a; n++) numeros.push(n);
  }
  return numeros.length === 0 ? null : numeros;
}

/** « Serre E un » : le mot devant une zone qui s'appelle « E1 ». */
const GENRE = /(?:serre|tunnel|chapelle|zone) /uy;

/** `large` (récolte) : aussi « serre E un » pour E1, « au champ » pour Grand champ s'il n'y a qu'un champ. Lit une culture ou une zone à un endroit de la phrase aplatie (`plate`). */
export function nommer(dite: string, noms: NomsArrachage, large = false): { readonly cultureA: (i: number) => MorceauNomme | null; readonly zoneA: (i: number) => MorceauNomme | null } {
  const cultures = [...noms.especes.map((nom) => ({ nom, variete: undefined, cle: cle(nom) })), ...noms.varietes.map((v) => ({ nom: v.espece, variete: v.nom, cle: cle(v.nom) }))].filter((x) => x.cle !== '');
  const motsDeCultures = new Set(cultures.flatMap((x) => motsDe(x.variete ?? x.nom).map(lemme)));
  /** Les fins de mots à partir d'ici, de la plus proche à la plus loin. */
  const fins = (i: number): readonly number[] => [...dite.slice(i).matchAll(/[\p{L}\p{N}]+/gu)].slice(0, 6).map((m) => i + m.index + m[0].length).filter((fin) => !/[,;.:!?ø]/.test(dite.slice(i, fin)));
  const cultureA = (i: number): MorceauNomme | null => {
    for (const fin of [...fins(i)].reverse()) {
      const c = cultures.find((x) => x.cle === cle(dite.slice(i, fin)));
      if (c === undefined) continue;
      if (c.variete !== undefined) return { sorte: 'culture', debut: i, fin, nom: c.nom, variete: c.variete };
      // « Les tomates Capriccio ».
      const suite = /^ (?:variete )?/u.exec(dite.slice(fin));
      const v = suite === null ? undefined : [...fins(fin + suite[0].length)].reverse().map((f) => ({ f, x: noms.varietes.find((y) => y.espece === c.nom && cle(y.nom) === cle(dite.slice(fin, f).replace(/^ variete /, ''))) })).find((y) => y.x !== undefined);
      return { sorte: 'culture', debut: i, fin: v?.f ?? fin, nom: c.nom, ...(v?.x === undefined ? {} : { variete: v.x.nom }) };
    }
    return null;
  };
  const zoneA = (i: number): MorceauNomme | null => {
    AU_LIEU.lastIndex = i;
    const devant = AU_LIEU.exec(dite);
    const debut = i + (devant?.[0].length ?? 0);
    for (const fin of [...fins(debut)].reverse()) {
      const mots = motsDe(dite.slice(debut, fin)).map((m) => String(nombre(m) ?? lemme(m)));
      const exactes = noms.zones.filter((z) => cle(z) === mots.join(''));
      const homonyme = mots.every((m) => motsDeCultures.has(m) || LIAISONS.has(m));
      if (exactes.length === 1 && (!homonyme || devant?.groups?.zone !== undefined)) return { sorte: 'zone', debut: i, fin, nom: exactes[0] ?? '' };
      if (large && exactes.length === 0) {
        GENRE.lastIndex = debut;
        const genre = GENRE.exec(dite)?.[0].length ?? 0;
        const apres = genre === 0 || debut + genre >= fin ? [] : noms.zones.filter((z) => cle(z) === cle(dite.slice(debut + genre, fin)));
        if (apres.length === 1) return { sorte: 'zone', debut: i, fin, nom: apres[0] ?? '' };
        const [mot = '', ...autresMots] = mots;
        const portent = noms.zones.filter((z) => motsDe(z).map(lemme).includes(mot));
        // « Au champ 2 » : pas celui-là.
        if (autresMots.length === 0 && /^\p{L}{4,}$/u.test(mot) && (devant?.[0].length ?? 0) > 0 && !homonyme && portent.length === 1 && !/^ (?:\d|un(?![\p{L}])|une(?![\p{L}])|\p{L}(?![\p{L}'\d]))/u.test(dite.slice(fin))) return { sorte: 'zone', debut: i, fin, nom: portent[0] ?? '' };
      }
      if (exactes.length > 0 || homonyme || LIAISONS.has(mots[0] ?? 'a') || LIAISONS.has(mots.at(-1) ?? 'a')) continue;
      // « La serre E » dit « Serre à légumes E » : chaque mot est de ce nom-là, et d'aucun autre.
      const [seule, ...autres] = zonesEntendues(dite.slice(debut, fin), noms.zones);
      // « Tunnel vingt-deux kilos », et la ferme a un Tunnel 2 : le 2 est-il à la zone ou aux kilos ?
      const coupee = large && seule !== undefined && /\d/.test(seule) && !mots.some((m) => /\d/.test(m)) && new RegExp(`^[ -](?:\\d|${MOT_NOMBRE})`, 'u').test(dite.slice(fin));
      if (seule !== undefined && !coupee && autres.length === 0 && mots.every((m) => LIAISONS.has(m) || motsDe(seule).map((x) => String(nombre(x) ?? lemme(x))).includes(m))) return { sorte: 'zone', debut: i, fin, nom: seule };
    }
    return null;
  };
  return { cultureA, zoneA };
}

/** Des planches, un côté ou un compte de rangs, dits ici ; null : rien de tel ; 'illisible' : une plage à l'envers. */
export function lieuA(dite: string, debut: number): MorceauLieu | 'illisible' | null {
  const lire = (motif: RegExp): RegExpExecArray | null => {
    motif.lastIndex = debut;
    return motif.exec(dite);
  };
  const cote = (m: RegExpExecArray): 'droite' | 'gauche' => ((m.groups?.cote ?? m.groups?.vers) === 'gauche' ? 'gauche' : 'droite');
  const de = (sorte: MorceauLieu['sorte'], m: RegExpExecArray, plus: Partial<MorceauLieu>): MorceauLieu => ({ sorte, debut, fin: debut + m[0].length, ...plus });
  const planches = (m: RegExpExecArray, liste: string): MorceauLieu | 'illisible' => {
    const numeros = numerosDe(liste);
    return numeros === null ? 'illisible' : de('planches', m, { numeros });
  };
  const plage = lire(PLAGE);
  if (plage !== null) return planches(plage, `${plage.groups?.de ?? ''} a ${plage.groups?.a ?? ''}`);
  const liste = lire(LISTES);
  if (liste !== null) return planches(liste, liste.groups?.liste ?? '');
  const ordinal = lire(ORDINAL);
  if (ordinal !== null) return de('planches', ordinal, { numeros: [RANG_ORDINAL[ordinal.groups?.ordinal ?? ''] ?? Number.parseInt(ordinal.groups?.ordinal ?? '', 10)] });
  const premiers = lire(PREMIERS);
  if (premiers !== null) return de('planches', premiers, { numeros: Array.from({ length: nombre(premiers.groups?.nombre) ?? 0 }, (_, k) => k + 1) });
  const duCote = lire(COTE);
  if (duCote !== null) return de('cote', duCote, { nombre: nombre(duCote.groups?.nombre) ?? 0, cote: cote(duCote) });
  const seul = lire(UN_COTE);
  if (seul !== null) return de('cote', seul, { nombre: 1, cote: cote(seul) });
  const compte = lire(COMPTE);
  if (compte !== null) return de('rangs', compte, { nombre: nombre(compte.groups?.nombre) ?? 0 });
  const vers = lire(VERS);
  return vers === null ? null : de('vers', vers, { cote: cote(vers) });
}
