/**
 * T183 — la petite grammaire des arrachages. Arracher est rare et grave : la phrase n'est comprise que si CHAQUE mot y a
 * son sens. Un mot inconnu, une forme qui n'est pas ici, deux lectures possibles : null, et l'écran demande. On n'y
 * cherche pas les tournures dangereuses (« un rang », « sauf », « il reste ») : elles n'y sont pas, c'est tout. Pur.
 *
 * Une proposition, jour et lieu facultatifs partout :
 *   « (j'ai) arraché », « fini d'arracher » + un ou plusieurs OBJETS            arraché les radis en E1 et le rang 4 d'asperges hier
 *   OBJETS + « (sont, tout) arrachés »                     les kiwis, tout arraché ce matin
 *   « (on a) tout arraché », avec un lieu ou une culture   on a tout arraché en E1 ; on a tout arraché, les kiwis
 *   « arraché » + des planches et leur zone                arraché la planche 3 en E1
 * Un OBJET :
 *   les CULTURE                    toute la culture (aussi « tous les rangs de », « les plants de », « le champ de »)
 *   les CULTURE + rangs ou côté    les asperges rangs 4 à 6
 *   rangs ou côté + de CULTURE     le rang 4 d'asperges ; le rang 1 et le rang 2 d'asperges ; les 3 rangs de droite d'asperges
 *   les N rangs de CULTURE         toute la culture, si elle en a N
 */
import { datesDites } from './date-phrase.ts';
import { nombre } from './dates.ts';
import { zonesEntendues } from './ecoute.ts';
import { lemme } from './explication.ts';
import { motsDe } from './noms.ts';
import { plate } from './quantites.ts';

export interface NomsArrachage {
  readonly zones: readonly string[];
  readonly especes: readonly string[];
  readonly varietes: readonly { readonly nom: string; readonly espece: string }[];
}

/** Un morceau de phrase qui dit un jour. */
export interface JourDit {
  readonly debut: number;
  readonly fin: number;
}

/** Ce que la phrase dit arraché. */
export interface ObjetArrache {
  /** null : tout ce qui est au lieu dit. */
  readonly espece: string | null;
  readonly variete: string | null;
  readonly numeros: readonly number[] | null;
  readonly cote: { readonly cote: 'droite' | 'gauche'; readonly nombre: number } | null;
  /** « Les 8 rangs d'asperges » : il doit y en avoir autant. */
  readonly compte: number | null;
  readonly zone: string | null;
  /** null : aucun jour, ou on ne sait pas lequel (`jours` en dit). */
  readonly jour: JourDit | null;
}
export interface PhraseArrachage {
  readonly objets: readonly ObjetArrache[];
  /** Combien de jours sont dits. */
  readonly jours: number;
}

type Sorte = 'jour' | 'zone' | 'planches' | 'cote' | 'rangs' | 'vers' | 'les' | 'aux' | 'verbe' | 'tout' | 'culture' | 'de' | 'et';
/** Une lettre par sorte : la suite des morceaux se lit avec des expressions régulières. */
const LETTRES: Readonly<Record<Sorte, string>> = { jour: 'j', zone: 'z', planches: 'p', cote: 'k', rangs: 'r', vers: 'g', les: 'd', aux: 'a', verbe: 'v', tout: 't', culture: 'c', de: 'e', et: 's' };
interface Morceau {
  readonly sorte: Sorte;
  readonly debut: number;
  readonly fin: number;
  readonly nom?: string;
  readonly variete?: string;
  readonly numeros?: readonly number[];
  readonly nombre?: number;
  readonly cote?: 'droite' | 'gauche';
}

const ICI = String.raw`(?![\p{L}\p{N}])`;
const N = String.raw`(?:\d{1,2}|un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)`;
const NOM = '(?:rangs?|planches?|gouttieres?)';
const NOMS = '(?:rangs|planches|gouttieres)';
const LISTE = String.raw`${N}${ICI}(?: ?(?:a|au|-) ?${N}${ICI})?(?:(?: ?, ?(?:et )?| et )${N}${ICI}(?: ?(?:a|au|-) ?${N}${ICI})?)*`;
const ORDINAUX = ['premier', 'premiere', 'deuxieme', 'second', 'seconde', 'troisieme', 'quatrieme', 'cinquieme', 'sixieme', 'septieme', 'huitieme', 'neuvieme', 'dixieme'];
const RANG_ORDINAL: Readonly<Record<string, number>> = { premier: 1, premiere: 1, deuxieme: 2, second: 2, seconde: 2, troisieme: 3, quatrieme: 4, cinquieme: 5, sixieme: 6, septieme: 7, huitieme: 8, neuvieme: 9, dixieme: 10 };
const DEVANT = String.raw`(?:(?:du |de la |de l'|sur (?:le |la |les |l')?|(?:tout |toute )?(?:le |la |les |l')))?`;
const colle = (motif: string): RegExp => new RegExp(motif + ICI, 'uy');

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
const ENTIERS = '(?:rangs|plants|pieds|planches|gouttieres)';
const CHAMP = '(?:tout le champ|toute la parcelle|toute la plantation|le champ|la parcelle|la plantation)';
const LES = colle(`(?:(?:tous |toutes )?(?:les|mes|nos)(?: ${ENTIERS} (?:de|des))?|${CHAMP} (?:de|des))`);
const LES_APOSTROPHE = new RegExp(`(?:(?:tous |toutes )?(?:les|mes|nos) ${ENTIERS}|${CHAMP}) d'`, 'uy');
const AUX = colle("(?:j'ai|j'avais|(?:je les|je l') ?ai|(?:on|on les) a|on l'a|nous (?:les )?avons|(?:ils |elles )?(?:sont|ont ete)|est|a ete)");
const FINI = colle("(?:fini|termine) d'(?:arracher|dessoucher)|fini de deraciner");
const VERBE = colle('(?:arrach|dessouch|deracin)ee?s?');
const ET = colle('(?:et puis|ainsi que|et|puis|ensuite)');
const RIEN = colle('(?:bonjour|merci|voila)');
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

/** La phrase en morceaux ; null au premier mot qui n'a pas de sens ici. */
function decouper(texte: string, noms: NomsArrachage): readonly Morceau[] | null {
  const dite = plate(texte);
  const jours = datesDites(texte);
  const cultures = [...noms.especes.map((nom) => ({ nom, variete: undefined, cle: cle(nom) })), ...noms.varietes.map((v) => ({ nom: v.espece, variete: v.nom, cle: cle(v.nom) }))].filter((x) => x.cle !== '');
  const motsDeCultures = new Set(cultures.flatMap((x) => motsDe(x.variete ?? x.nom).map(lemme)));
  /** Les fins de mots à partir d'ici, de la plus proche à la plus loin. */
  const fins = (i: number): readonly number[] => [...dite.slice(i).matchAll(/[\p{L}\p{N}]+/gu)].slice(0, 6).map((m) => i + m.index + m[0].length).filter((fin) => !/[,;.:!?ø]/.test(dite.slice(i, fin)));
  const cultureA = (i: number): Morceau | null => {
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
  const zoneA = (i: number): Morceau | null => {
    AU_LIEU.lastIndex = i;
    const devant = AU_LIEU.exec(dite);
    const debut = i + (devant?.[0].length ?? 0);
    for (const fin of [...fins(debut)].reverse()) {
      const mots = motsDe(dite.slice(debut, fin)).map((m) => String(nombre(m) ?? lemme(m)));
      const exactes = noms.zones.filter((z) => cle(z) === mots.join(''));
      const homonyme = mots.every((m) => motsDeCultures.has(m) || LIAISONS.has(m));
      if (exactes.length === 1 && (!homonyme || devant?.groups?.zone !== undefined)) return { sorte: 'zone', debut: i, fin, nom: exactes[0] ?? '' };
      if (exactes.length > 0 || homonyme || LIAISONS.has(mots[0] ?? 'a') || LIAISONS.has(mots.at(-1) ?? 'a')) continue;
      // « La serre E » dit « Serre à légumes E » : chaque mot est de ce nom-là, et d'aucun autre.
      const [seule, ...autres] = zonesEntendues(dite.slice(debut, fin), noms.zones);
      if (seule !== undefined && autres.length === 0 && mots.every((m) => LIAISONS.has(m) || motsDe(seule).map((x) => String(nombre(x) ?? lemme(x))).includes(m))) return { sorte: 'zone', debut: i, fin, nom: seule };
    }
    return null;
  };
  const lire = (motif: RegExp, i: number): RegExpExecArray | null => {
    motif.lastIndex = i;
    return motif.exec(dite);
  };
  const cote = (m: RegExpExecArray): 'droite' | 'gauche' => ((m.groups?.cote ?? m.groups?.vers) === 'gauche' ? 'gauche' : 'droite');

  const morceaux: Morceau[] = [];
  let i = 0;
  while (i < dite.length) {
    const blanc = /^\s+/u.exec(dite.slice(i));
    if (blanc !== null) {
      i += blanc[0].length;
      continue;
    }
    // Ce qui est dit d'un autre geste sépare, comme une virgule.
    const coupe = /^(?:[,;.:!]|ø+(?:['"()/-]+(?=ø))?)+/u.exec(dite.slice(i));
    const rien = lire(RIEN, i);
    if (rien !== null) {
      i += rien[0].length;
      continue;
    }
    const debut = i;
    const morceau = ((): Morceau | null => {
      const de = (sorte: Sorte, m: RegExpExecArray | null, plus: Partial<Morceau> = {}): Morceau | null => (m === null ? null : { sorte, debut, fin: debut + m[0].length, ...plus });
      if (coupe !== null) return { sorte: 'et', debut, fin: debut + coupe[0].length };
      const jour = jours.find((x) => x.debut === debut);
      if (jour !== undefined) {
        const dit = dite.slice(jour.debut, jour.fin);
        // « Le matin » ne dit pas quel jour ; « et le 3 » est peut-être un rang.
        return /^(?:le |au |l')?(?:matin|soir|apres[- ]midi)$|^le \d{1,2}$/.test(dit) ? null : { sorte: 'jour', debut, fin: jour.fin };
      }
      const zone = zoneA(debut);
      if (zone !== null) return zone;
      const plage = lire(PLAGE, debut);
      if (plage !== null) {
        const numeros = numerosDe(`${plage.groups?.de ?? ''} a ${plage.groups?.a ?? ''}`);
        return numeros === null ? null : de('planches', plage, { numeros });
      }
      const liste = lire(LISTES, debut);
      if (liste !== null) {
        const numeros = numerosDe(liste.groups?.liste ?? '');
        return numeros === null ? null : de('planches', liste, { numeros });
      }
      const ordinal = lire(ORDINAL, debut);
      if (ordinal !== null) return de('planches', ordinal, { numeros: [RANG_ORDINAL[ordinal.groups?.ordinal ?? ''] ?? Number.parseInt(ordinal.groups?.ordinal ?? '', 10)] });
      const premiers = lire(PREMIERS, debut);
      if (premiers !== null) return de('planches', premiers, { numeros: Array.from({ length: nombre(premiers.groups?.nombre) ?? 0 }, (_, k) => k + 1) });
      const duCote = lire(COTE, debut);
      if (duCote !== null) return de('cote', duCote, { nombre: nombre(duCote.groups?.nombre) ?? 0, cote: cote(duCote) });
      const seul = lire(UN_COTE, debut);
      if (seul !== null) return de('cote', seul, { nombre: 1, cote: cote(seul) });
      const compte = lire(COMPTE, debut);
      if (compte !== null) return de('rangs', compte, { nombre: nombre(compte.groups?.nombre) ?? 0 });
      const vers = lire(VERS, debut);
      if (vers !== null) return de('vers', vers, { cote: cote(vers) });
      const les = lire(LES_APOSTROPHE, debut) ?? lire(LES, debut);
      if (les !== null) return de('les', les);
      const aux = lire(AUX, debut);
      if (aux !== null) return de('aux', aux);
      const fini = lire(FINI, debut);
      if (fini !== null) return de('verbe', fini);
      const verbe = lire(VERBE, debut);
      if (verbe !== null) {
        // « Arrache les kiwis » est un ordre ; « j'ai arrache », un accent oublié.
        const accent = texte.slice(debut, debut + verbe[0].length).normalize('NFC').includes('é', 3);
        return accent || morceaux.at(-1)?.sorte === 'aux' ? de('verbe', verbe) : null;
      }
      const et = lire(ET, debut);
      if (et !== null) return de('et', et);
      const culture = cultureA(debut);
      if (culture !== null) return culture;
      return de('tout', lire(colle('tout'), debut)) ?? de('de', lire(/d'(?=\p{L})/uy, debut) ?? lire(colle('(?:de|des|du)'), debut));
    })();
    if (morceau === null) return null;
    // Une coupure en vaut deux : « , et ».
    if (morceau.sorte !== 'et' || morceaux.at(-1)?.sorte !== 'et') morceaux.push(morceau);
    i = morceau.fin;
  }
  return morceaux;
}

// ── Les formes ───────────────────────────────────────────────────────────────────────────────

const TETE = '(?:[zj]s?)*';
const OBJET = '(?:dc[zj]*(?:[pk][zj]*)?|(?:p(?:sp)*|k(?:sk)*)e?c[zj]*|rec(?:g|)[zj]*)';
const LISTE_OBJETS = `${OBJET}(?:s${OBJET})*`;
const FORMES: readonly { readonly nom: 'objets' | 'tout_ici' | 'tout_culture' | 'planches'; readonly motif: RegExp }[] = [
  { nom: 'objets', motif: new RegExp(`^(?<tete>${TETE}a?[zj]*v[zj]*)(?<objets>${LISTE_OBJETS})(?<fin>)$`) },
  { nom: 'objets', motif: new RegExp(`^(?<tete>${TETE})(?<objets>${LISTE_OBJETS})(?<fin>s?a?v[zj]*)$`) },
  // « Les asperges, tout arraché ce matin ».
  { nom: 'objets', motif: new RegExp(`^(?<tete>${TETE})(?<objets>dc[zj]*(?:sdc[zj]*)*)(?<fin>s?a?tv[zj]*)$`) },
  { nom: 'tout_culture', motif: new RegExp(`^(?<tete>${TETE}a?tvj*s)(?<objets>dc[zj]*)(?<fin>)$`) },
  { nom: 'tout_ici', motif: new RegExp(`^(?<tete>${TETE}a?(?:tv|vt)[zj]*(?:p[zj]*)?)(?<objets>)(?<fin>)$`) },
  { nom: 'planches', motif: new RegExp(`^(?<tete>${TETE}a?v[zj]*p[zj]*)(?<objets>)(?<fin>)$`) },
];

interface Lue {
  readonly objets: readonly ObjetArrache[];
}

/** Au plus un de cette sorte ; undefined : deux, on ne sait pas lequel. */
const seul = (parmi: readonly Morceau[], ...sortes: readonly Sorte[]): Morceau | null | undefined => {
  const siens = parmi.filter((m) => sortes.includes(m.sorte));
  return siens.length > 1 ? undefined : (siens[0] ?? null);
};

/** Toutes les façons de couper une liste en objets : « le rang 1 et le rang 2 d'asperges » n'en est qu'un. */
function enObjets(morceaux: readonly Morceau[]): readonly (readonly (readonly Morceau[])[])[] {
  const entier = new RegExp(`^${OBJET}$`);
  const lettres = morceaux.map((m) => LETTRES[m.sorte]).join('');
  return [
    ...(entier.test(lettres) ? [[morceaux]] : []),
    ...morceaux.flatMap((m, i) => (m.sorte === 'et' && entier.test(lettres.slice(0, i)) ? enObjets(morceaux.slice(i + 1)).map((suite) => [morceaux.slice(0, i), ...suite]) : [])),
  ];
}

/** Une proposition entière, ou null. */
function proposition(morceaux: readonly Morceau[], jours: number): readonly Lue[] {
  const lettres = morceaux.map((m) => LETTRES[m.sorte]).join('');
  return FORMES.flatMap(({ nom, motif }): readonly Lue[] => {
    const g = motif.exec(lettres)?.groups;
    if (g === undefined) return [];
    const debut = g.tete?.length ?? 0;
    const fin = debut + (g.objets?.length ?? 0);
    const communs = [...morceaux.slice(0, debut), ...morceaux.slice(fin)];
    const zoneCommune = seul(communs, 'zone');
    const jourCommun = seul(communs, 'jour');
    if (zoneCommune === undefined || jourCommun === undefined) return [];
    if (nom === 'tout_ici' || nom === 'planches') {
      if (zoneCommune === null) return [];
      return [{ objets: [{ espece: null, variete: null, numeros: communs.find((m) => m.sorte === 'planches')?.numeros ?? null, cote: null, compte: null, zone: zoneCommune.nom ?? null, jour: jourCommun }] }];
    }
    return enObjets(morceaux.slice(debut, fin)).flatMap((parties): readonly Lue[] => {
    const jourDuDernier = parties.slice(0, -1).every((p) => !p.some((m) => m.sorte === 'jour')) ? (parties.at(-1)?.find((m) => m.sorte === 'jour') ?? null) : null;
    const objets = parties.map((p, i): readonly ObjetArrache[] | null => {
      const culture = p.find((m) => m.sorte === 'culture');
      const lieux = p.filter((m) => m.sorte === 'planches' || m.sorte === 'cote' || m.sorte === 'rangs');
      const [lieu] = lieux;
      const zone = seul([...p, ...communs], 'zone');
      const jour = seul([...p, ...communs], 'jour');
      // « Les asperges et les kiwis rang 1 » : le rang 1 des deux ?
      const suivante = parties[i + 1];
      const vague = lieu === undefined && zone === null && suivante?.[0]?.sorte === 'les' && suivante.some((m) => m.sorte === 'planches' || m.sorte === 'cote');
      const espece = culture?.nom;
      if (espece === undefined || zone === undefined || jour === undefined || vague) return null;
      const vers = p.find((m) => m.sorte === 'vers')?.cote;
      // « Les 2 rangs de gauche et les 3 de droite d'asperges » : deux objets de la même culture.
      return (lieux.length === 0 ? [null] : lieux).map((x) => ({
        espece,
        variete: culture?.variete ?? null,
        numeros: x?.numeros ?? null,
        cote: x?.nombre === undefined || (x.cote ?? vers) === undefined ? null : { cote: x.cote ?? vers ?? 'droite', nombre: x.nombre },
        compte: x?.sorte === 'rangs' && vers === undefined ? (x.nombre ?? null) : null,
        zone: zone?.nom ?? null,
        // « Les kiwis et les asperges hier » : un seul jour, à la fin, vaut pour tous.
        jour: jour ?? (jours === 1 ? jourDuDernier : null),
      }));
    });
    return objets.includes(null) ? [] : [{ objets: objets.flatMap((x) => x ?? []) }];
    });
  });
}

/** Toutes les façons de lire ces morceaux, proposition par proposition. */
function lectures(morceaux: readonly Morceau[], jours: number): readonly Lue[] {
  const [premier] = morceaux;
  if (premier?.sorte === 'et') return lectures(morceaux.slice(1), jours);
  if (morceaux.at(-1)?.sorte === 'et') return lectures(morceaux.slice(0, -1), jours);
  if (premier === undefined) return [];
  return [
    ...proposition(morceaux, jours),
    ...morceaux.flatMap((m, i): readonly Lue[] => {
      if (m.sorte !== 'et') return [];
      const avant = proposition(morceaux.slice(0, i), jours);
      return avant.length === 0 ? [] : lectures(morceaux.slice(i + 1), jours).flatMap((suite) => avant.map((x) => ({ objets: [...x.objets, ...suite.objets] })));
    }),
  ];
}

/**
 * Ce que cette partie de phrase dit arraché, si elle est comprise en entier et d'une seule façon ; sinon null. `texte` :
 * la partie d'arrachage, ce qui est dit d'un autre geste étant masqué par des « ø ».
 */
export function comprendreArrachage(texte: string, noms: NomsArrachage): PhraseArrachage | null {
  const morceaux = decouper(texte, noms);
  // Au-delà, ce n'est plus une phrase simple.
  if (morceaux === null || morceaux.length > 40) return null;
  const jours = morceaux.filter((m) => m.sorte === 'jour').length;
  const lues = new Map(lectures(morceaux, jours).map((l) => [JSON.stringify(l.objets), l]));
  const [seule] = lues.values();
  return seule === undefined || lues.size > 1 ? null : { objets: seule.objets, jours };
}

/** L'en-tête d'une phrase à plusieurs gestes ne dit-il qu'un jour, un lieu et des politesses ? Sinon il parle peut-être de l'arrachage. */
export const enTeteSimple = (texte: string, noms: NomsArrachage): boolean => decouper(texte, noms)?.every((m) => ['jour', 'zone', 'et', 'aux'].includes(m.sorte)) === true;
