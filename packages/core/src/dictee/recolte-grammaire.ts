/**
 * T183b — la petite grammaire des récoltes. Comme pour un arrachage (./arrachage-grammaire.ts), la phrase n'est comprise
 * que si CHAQUE mot y a son sens : un mot inconnu, un compte qui ne tombe pas juste, deux lectures possibles : null, et
 * l'écran demande. « Jeté », « environ », « le restaurant veut » n'y sont pas interdits : ils n'y sont pas, c'est tout. Pur.
 *
 * Une récolte, c'est une quantité, et au plus une culture, une zone, des planches et un jour, dans n'importe quel ordre :
 *   récolté 3 kilos de tomates en E1 planche 1 hier ; tomates E1 12 kilos ; en E1 planche 4 j'ai fait 40 bottes de radis
 * Plusieurs récoltes se séparent par une virgule, « et » ou un point, chacune avec sa quantité :
 *   2 kilos de courgettes à la serre 1 et 3 kilos au jardin       la culture d'avant, à un autre endroit ou un autre jour
 *   hier 6 kilos de haricots et 9 kilos de tomates                 un jour en tête, ou tout à la fin, vaut pour toutes
 */
import { datesDites } from './date-phrase.ts';
import { lemme } from './explication.ts';
import { colle, lieuA, nommer, type MorceauLieu, type MorceauNomme, type NomsArrachage } from './morceaux.ts';
import { motsDe } from './noms.ts';
import { lireNombre, NOMBRE } from './nombres.ts';
import { plate, recoltesDites, sure } from './quantites.ts';
import type { UniteDictee } from './types.ts';

/**
 * Les mots de tous les jours, liste fermée : « haricots verts » est un haricot, « tomates cerises » une tomate. Jamais
 * « chou-fleur » ni « chou rouge » : d'autres cultures.
 */
const QUALIFICATIFS: Readonly<Record<string, readonly string[]>> = { haricot: ['vert', 'verts'], tomate: ['cerise', 'cerises', 'grappe', 'ancienne', 'anciennes'], carotte: ['nouvelle', 'nouvelles'] };
/** Ce qui se dit « salade » : l'une pour l'autre, quand une seule est en place. */
export const SALADES: readonly string[] = ['Salade', 'Laitue', 'Batavia', 'Feuille de chêne'];
const NOMS_DE_SALADES = /^(?:salade|laitue|batavia|chene|scarole|frisee?|chicoree|romaine|sucrine|iceberg|mache|roquette|mesclun)$/;
const PAS_DES_SALADES = /^(?:artichaut|topinambour|salsifi|tournesol)$/;
/** Le nom dit une salade : « Laitue pommée », « Chicorée frisée ». */
export const nomDeSalade = (nom: string): boolean => motsDe(nom).map(lemme).some((m) => NOMS_DE_SALADES.test(m));
/** Peut se dire « salade » : par son nom, ou par sa famille, sauf ce qui n'en est clairement pas une. */
export const peutEtreSalade = (nom: string, famille: string): boolean => nomDeSalade(nom) || (/^(?:asteracees|composees)$/.test(motsDe(famille)[0] ?? '') && !motsDe(nom).map(lemme).some((m) => PAS_DES_SALADES.test(m)));

/** Les qualificatifs qui ne disent rien de plus ici : aucun nom de la ferme (`portes`) ne les porte. */
export function qualificatifsLibres(portes: readonly string[]): ReadonlySet<string> {
  const pris = new Set(portes.flatMap(motsDe).map(lemme));
  return new Set(Object.values(QUALIFICATIFS).flat().filter((q) => !pris.has(lemme(q))));
}
/** « Haricot vert », de la bibliothèque : le haricot, avec un de ces mots. */
export const estQualifiee = (nom: string): boolean => {
  const [tete = '', ...suite] = motsDe(nom);
  return suite.length === 1 && (QUALIFICATIFS[lemme(tete)] ?? []).includes(suite[0] ?? '');
};

export interface NomsRecolte extends NomsArrachage {
  /** Voir `qualificatifsLibres`. */
  readonly qualificatifs?: ReadonlySet<string>;
  /** Les planches qu'on peut nommer par leur code entier : « T2-P07 ». */
  readonly planches?: readonly { readonly code: string; readonly numero: number; readonly zone: string }[];
}

/** Ce que la phrase dit récolté. */
export interface ObjetRecolte {
  /** null : ce qui pousse au lieu dit. */
  readonly espece: string | null;
  readonly variete: string | null;
  /** « Cerises », de « tomates cerises ». */
  readonly qualificatif: string | null;
  /** null : pas dite (« récolté des tomates »). */
  readonly quantite: number | null;
  /** null avec une quantité : un nombre seul, « 30 salades ». */
  readonly unite: UniteDictee | null;
  readonly numeros: readonly number[] | null;
  readonly cote: { readonly cote: 'droite' | 'gauche'; readonly nombre: number } | null;
  /** « Les 2 planches de tomates » : il doit y en avoir autant. */
  readonly compte: number | null;
  readonly zone: string | null;
  /** null : aucun jour, ou on ne sait pas lequel (`jours` en dit). */
  readonly jour: { readonly debut: number; readonly fin: number } | null;
}
export interface PhraseRecolte {
  readonly objets: readonly ObjetRecolte[];
  readonly jours: number;
  /** « Récolter 5 kilos », « récolte 5 kilos » : un ordre, ou un accent mal entendu. « C'est fait ? » */
  readonly incertain: boolean;
}

type Sorte = 'jour' | 'zone' | 'culture' | 'quantite' | 'lieu' | 'aux' | 'verbe' | 'virgule' | 'et' | 'point';
interface Morceau {
  readonly sorte: Sorte;
  readonly debut: number;
  readonly fin: number;
  readonly nom?: string;
  readonly variete?: string;
  readonly qualificatif?: string;
  readonly lieu?: MorceauLieu & { readonly zone?: string };
  readonly valeur?: number;
  readonly unite?: UniteDictee | null;
  readonly incertain?: true;
}

const AUX = colle("(?:j'(?:en )?ai|jai|on (?:en )?a|nous (?:en )?avons|(?:ils |elles )?(?:sont|ont ete)|(?:il |elle )?(?:est|a ete))");
/** « Fait 40 bottes », « sorti 25 kilos » : ces verbes ne disent une récolte qu'avec une quantité. */
const VERBE = colle('(?:(?:recolt|ramass|coup|rentr|ramen)ee?s?|cueillie?s?|sortie?s?|faite?s?)');
const VERBE_FRANC = /^(?:recolt|ramass|cueill)/;
/** Le nom : « récolte de tomates : 12 kilos ». */
const RECOLTE_DE = /recolte(?= (?:de|d')| ?:)/uy;
const DOUTEUX = colle('(?:recolter|recolte|ramasser|ramasse|cueillir)');
export const ET = colle('(?:et puis|ainsi que|et|puis|ensuite)');
export const RIEN = colle("(?:bonjour|salut|merci|voila|bon alors|alors|donc|euh|heu)");
export const ARTICLE = /(?:de la |de l'|de |des |du |d'|les |la |le |l'|mes |nos |en )?/uy;
export const CODES = colle(String.raw`(?:sur |en |de )?(?<codes>p\d{1,2}(?:(?: ?, ?(?:et )?| et )p\d{1,2})*)`);
const NOMBRE_SEUL = new RegExp(String.raw`${NOMBRE}(?= \p{L})`, 'uy');
export const PARTOUT = colle('sur (?:tous les rangs|toutes les (?:planches|gouttieres))');
export const DEVANT_PLANCHE = /(?:en |dans |a |au )(?:la |le |les )?(?=(?:planche|rang|gouttiere)s? )|sur (?=les )/uy;

/** Les codes entiers que la phrase peut dire, le plus long d'abord, et comment ils se disent. */
export function codesDits(texte: string, noms: NomsRecolte): readonly { readonly code: string; readonly numero: number; readonly zone: string; readonly motif: RegExp }[] {
  const colles = motsDe(texte).join('');
  return (noms.planches ?? []).filter((x) => colles.includes(motsDe(x.code).join(''))).sort((a, b) => b.code.length - a.code.length).map((x) => ({ ...x, motif: colle(`(?:en |sur |de |a )?(?:la )?(?:planche )?${motsDe(x.code).join('[- ]?')}`) }));
}

/** « Verts », après « haricots » : le qualificatif qui suit cette culture, s'il ne dit rien de plus ici. */
export function qualificatifApres(dite: string, culture: MorceauNomme, noms: NomsRecolte): string | undefined {
  const mot = culture.variete !== undefined ? undefined : /^ (?<q>\p{L}+)/u.exec(dite.slice(culture.fin))?.groups?.q;
  return mot !== undefined && noms.qualificatifs?.has(mot) === true && (QUALIFICATIFS[lemme(motsDe(culture.nom).join(' '))] ?? []).includes(mot) ? mot : undefined;
}

/** La phrase en morceaux ; null au premier mot qui n'a pas de sens ici. */
function decouper(texte: string, noms: NomsRecolte): readonly Morceau[] | null {
  const dite = plate(texte);
  const quantites = recoltesDites(texte).filter((q) => q.unite !== null);
  // « Planche 2, 24 salades » : la planche 2, pas la 24.
  const { cultureA, zoneA } = nommer(dite, noms, true);
  const apresPlanche = [...dite.matchAll(/(?<=(?:planche|rang|gouttiere) \d{1,2}, )\d{1,4} (?=\p{L})/gu)].filter((m) => cultureA(m.index + m[0].length) !== null).map((m) => ({ debut: m.index, fin: m.index + m[0].length - 1 }));
  // « Lundi 12 bottes » n'est pas le 12 ; « planches 1, 2 et 3, 5 kilos » n'a pas de planche 5.
  const sansQuantites = [...quantites, ...apresPlanche].reduce((t, q) => t.slice(0, q.debut) + '¤'.repeat(q.fin - q.debut) + t.slice(q.fin), dite);
  const jours = datesDites(sansQuantites);
  const lire = (motif: RegExp, i: number): RegExpExecArray | null => {
    motif.lastIndex = i;
    return motif.exec(dite);
  };

  // Des centaines de planches : celles dont le code est dit, seulement.
  const codesEntiers = codesDits(texte, noms);

  /** Un lieu ou un jour commence ici. */
  const ailleurs = (k: number): boolean => {
    const lieu = lieuA(sansQuantites, k + (lire(DEVANT_PLANCHE, k)?.[0].length ?? 0));
    return (lieu !== null && lieu !== 'illisible' && lieu.sorte === 'planches') || zoneA(k) !== null || jours.some((x) => x.debut === k) || codesEntiers.some((x) => lire(x.motif, k) !== null) || lire(CODES, k) !== null;
  };

  const morceaux: Morceau[] = [];
  let i = 0;
  while (i < dite.length) {
    const blanc = /^\s+/u.exec(dite.slice(i));
    if (blanc !== null) {
      i += blanc[0].length;
      continue;
    }
    const rien = lire(RIEN, i);
    if (rien !== null) {
      i += rien[0].length;
      continue;
    }
    const debut = i;
    const morceau = ((): Morceau | null => {
      const de = (sorte: Sorte, m: RegExpExecArray | null, plus: Partial<Morceau> = {}): Morceau | null => (m === null ? null : { sorte, debut, fin: debut + m[0].length, ...plus });
      const quantite = quantites.find((q) => q.debut === debut);
      if (quantite !== undefined) return quantite.valeur === null ? null : { sorte: 'quantite', debut, fin: quantite.fin, valeur: quantite.valeur, unite: quantite.unite };
      // Ce qui est dit d'un autre geste sépare, comme un point.
      const coupe = /^(?:[,;.:!]|ø+(?:['"()/-]+(?=ø))?|- )+/u.exec(dite.slice(debut));
      if (coupe !== null) return { sorte: /^[,:]$|^- $/.test(coupe[0]) ? 'virgule' : 'point', debut, fin: debut + coupe[0].length };
      const jour = jours.find((x) => x.debut === debut);
      // « Cette semaine », « le matin » ne disent pas quel jour ; « et le 3 » est peut-être un rang.
      if (jour !== undefined) return /^(?:le |au |l')?(?:matin|soir|apres[- ]midi)$|^le \d{1,2}$|^cette semaine$/.test(dite.slice(jour.debut, jour.fin)) ? null : { sorte: 'jour', debut, fin: jour.fin };
      const parCode = codesEntiers.map((x) => ({ x, m: lire(x.motif, debut) })).find((c) => c.m !== null);
      if (parCode?.m != null) return de('lieu', parCode.m, { lieu: { sorte: 'planches', debut, fin: debut + parCode.m[0].length, numeros: [parCode.x.numero], zone: parCode.x.zone } });
      const zone = zoneA(debut);
      if (zone !== null) return { sorte: 'zone', debut, fin: zone.fin, nom: zone.nom };
      const devant = lire(DEVANT_PLANCHE, debut)?.[0].length ?? 0;
      const lieu = lieuA(sansQuantites, debut + devant);
      if (lieu !== null) return lieu === 'illisible' || lieu.sorte === 'vers' ? null : { sorte: 'lieu', debut, fin: lieu.fin, lieu };
      const partout = lire(PARTOUT, debut);
      if (partout !== null) return de('lieu', partout, { lieu: { sorte: 'rangs', debut, fin: debut + partout[0].length } });
      const codes = lire(CODES, debut);
      if (codes !== null) return de('lieu', codes, { lieu: { sorte: 'planches', debut, fin: debut + codes[0].length, numeros: [...(codes.groups?.codes ?? '').matchAll(/\d+/g)].map((m) => Number(m[0])) } });
      const aux = lire(AUX, debut);
      if (aux !== null) return de('aux', aux);
      const nomme = lire(RECOLTE_DE, debut);
      if (nomme !== null) return de('verbe', nomme);
      const verbe = lire(VERBE, debut);
      if (verbe !== null) {
        const accent = /^(?:cueil|sort|fait)/.test(verbe[0]) || texte.slice(debut, debut + verbe[0].length).normalize('NFC').includes('é', 3) || morceaux.at(-1)?.sorte === 'aux';
        return de('verbe', verbe, accent ? {} : { incertain: true });
      }
      const doute = lire(DOUTEUX, debut);
      if (doute !== null) return de('verbe', doute, morceaux.at(-1)?.sorte === 'aux' && doute[0].endsWith('r') ? {} : { incertain: true });
      const et = lire(ET, debut);
      if (et !== null) return de('et', et);
      // « 30 salades » : le nombre touche la culture.
      const n = lire(NOMBRE_SEUL, debut);
      const valeur = n === null ? null : lireNombre(n[0]);
      if (n !== null && cultureA(debut + n[0].length + 1) !== null) return valeur === null || !sure(valeur, n[0]) ? null : { sorte: 'quantite', debut, fin: debut + n[0].length, valeur, unite: null };
      // « 24 salades en J-02 et 18 en J-03 » : l'unité d'avant, ailleurs ou un autre jour.
      const avant = morceaux.findLast((x) => x.sorte === 'quantite');
      if (n !== null && valeur !== null && avant !== undefined && COUPURES.has(morceaux.at(-1)?.sorte ?? 'aux') && sure(valeur, n[0]) && ailleurs(debut + n[0].length + 1)) return { sorte: 'quantite', debut, fin: debut + n[0].length, valeur, unite: avant.unite ?? null };
      const article = lire(ARTICLE, debut)?.[0].length ?? 0;
      const culture = cultureA(debut + article);
      if (culture === null) return null;
      const q = qualificatifApres(dite, culture, noms);
      return { sorte: 'culture', debut, fin: culture.fin + (q === undefined ? 0 : q.length + 1), nom: culture.nom, ...(q === undefined ? {} : { qualificatif: q }), ...(culture.variete === undefined ? {} : { variete: culture.variete }) };
    })();
    if (morceau === null) return null;
    morceaux.push(morceau);
    i = morceau.fin;
  }
  return morceaux;
}

const COUPURES: ReadonlySet<Sorte> = new Set<Sorte>(['virgule', 'et', 'point']);
const coupe = (m: Morceau | undefined): boolean => m !== undefined && COUPURES.has(m.sorte);
const ebarber = (xs: readonly Morceau[]): readonly Morceau[] => {
  const debut = xs.findIndex((m) => !coupe(m));
  return debut < 0 ? [] : xs.slice(debut, xs.findLastIndex((m) => !coupe(m)) + 1);
};

/** Une seule récolte : jamais deux fois la même chose, jamais un « et » au milieu. */
function entiere(xs: readonly Morceau[], sansQuantite: boolean): boolean {
  const compte = (s: Sorte): number => xs.filter((m) => m.sorte === s).length;
  return compte('quantite') === (sansQuantite ? 0 : 1) && compte('et') === 0 && compte('point') === 0 && (['culture', 'zone', 'jour', 'verbe', 'aux'] as const).every((s) => compte(s) <= 1) && compte('lieu') <= 1;
}

/** Toutes les façons de couper en récoltes. Une virgule coupe ou non ; « et » et le point toujours. `partout` : même sans rien entre deux. */
function parties(xs: readonly Morceau[], partout: boolean): readonly (readonly (readonly Morceau[])[])[] {
  const restants = ebarber(xs);
  if (restants.length === 0) return [];
  return restants.flatMap((_, i): readonly (readonly (readonly Morceau[])[])[] => {
    const premiere = ebarber(restants.slice(0, i + 1));
    const fini = i === restants.length - 1;
    if (!entiere(premiere, false)) return [];
    if (fini) return [[premiere]];
    if (coupe(restants[i]) || (!partout && !coupe(restants[i + 1]))) return [];
    return parties(restants.slice(i + 1), partout).map((suite) => [premiere, ...suite]);
  });
}

function objetsDe(groupes: readonly (readonly Morceau[])[], jours: number, phrases: number): readonly ObjetRecolte[] | null {
  const de = (xs: readonly Morceau[], s: Sorte): Morceau | undefined => xs.find((m) => m.sorte === s);
  const [premier = []] = groupes;
  /** Ce qui est dit avant la quantité et la culture vaut pour toute la phrase : « hier en E1, … ». */
  const tete = premier.slice(0, premier.findIndex((m) => m.sorte === 'quantite' || m.sorte === 'culture'));
  const dernier = groupes.at(-1) ?? [];
  // « …, 8 kilos de radis hier » : à la fin, et sans redire « récolté », il vaut pour toutes. Un point le coupe du reste.
  const ferme = dernier.at(-1)?.sorte === 'jour' && de(dernier, 'verbe') === undefined ? dernier.at(-1) : undefined;
  const jourPartout = jours !== 1 || (phrases > 1 && groupes.length > 1) ? undefined : (de(tete, 'jour') ?? ferme);
  // « En E1 planche 4, 40 bottes de radis et 3 kilos de tomates » : la planche 4 des deux ?
  if (groupes.length > 1 && de(tete, 'lieu') !== undefined && groupes.slice(1).some((g) => de(g, 'lieu') === undefined)) return null;
  // « 5 kilos, 12 kilos de tomates » : les 5 kilos de quoi ?
  if (groupes.length > 1 && de(premier, 'culture') === undefined && de(premier, 'zone') === undefined && de(premier, 'lieu') === undefined) return null;
  const objets: ObjetRecolte[] = [];
  for (const [i, g] of groupes.entries()) {
    const avant = objets[i - 1];
    const culture = de(g, 'culture');
    const lieu = de(g, 'lieu')?.lieu;
    const jour = de(g, 'jour') ?? jourPartout;
    // « 3 kilos planche 2 » : la culture d'avant, ailleurs ou un autre jour. Sinon on ne sait pas ce que c'est.
    const suite = culture === undefined && avant !== undefined;
    if (suite && lieu === undefined && de(g, 'zone') === undefined && de(g, 'jour') === undefined) return null;
    const zone = de(g, 'zone')?.nom ?? lieu?.zone ?? (suite && lieu !== undefined ? avant.zone : de(tete, 'zone')?.nom) ?? null;
    const memeEndroit = suite && lieu === undefined && de(g, 'zone') === undefined;
    const q = de(g, 'quantite');
    objets.push({
      espece: suite ? avant.espece : (culture?.nom ?? null),
      variete: suite ? avant.variete : (culture?.variete ?? null),
      qualificatif: suite ? avant.qualificatif : (culture?.qualificatif ?? null),
      quantite: q?.valeur ?? null,
      unite: q?.unite ?? null,
      numeros: memeEndroit ? avant.numeros : (lieu?.numeros ?? null),
      cote: memeEndroit ? avant.cote : lieu?.sorte === 'cote' ? { cote: lieu.cote ?? 'droite', nombre: lieu.nombre ?? 0 } : null,
      compte: lieu?.sorte === 'rangs' ? (lieu.nombre ?? null) : null,
      zone: memeEndroit ? avant.zone : zone,
      jour: jour === undefined ? null : { debut: jour.debut, fin: jour.fin },
    });
  }
  return objets;
}

/** Ce que cette partie de phrase dit récolté, si elle est comprise en entier et d'une seule façon ; sinon null. `texte` : ce qui est dit d'un autre geste y est masqué par des « ø ». */
export function comprendreRecolte(texte: string, noms: NomsRecolte): PhraseRecolte | null {
  const tous = decouper(texte, noms);
  if (tous === null || tous.length > 40) return null;
  // « Hier en E1, … et récolté… » : rien ne coupe l'en-tête de la récolte.
  const corps = tous.findIndex((m) => ['quantite', 'culture', 'verbe'].includes(m.sorte));
  const morceaux = tous.filter((m, i) => i >= corps || !coupe(m));
  const jours = morceaux.filter((m) => m.sorte === 'jour').length;
  const verbes = morceaux.filter((m) => m.sorte === 'verbe');
  // « J'ai 5 kilos de tomates » : en stock ? Un auxiliaire seul ne dit pas une récolte.
  if (morceaux.some((m, i) => m.sorte === 'aux' && !verbes.some((v) => v.debut >= m.fin && !morceaux.slice(i, morceaux.indexOf(v)).some((x) => x.sorte === 'culture' || x.sorte === 'quantite')))) return null;
  const phrases = 1 + ebarber(morceaux).filter((m) => m.sorte === 'point').length;
  const incertain = verbes.some((v) => v.incertain === true);
  const utiles = ebarber(morceaux);
  if (!utiles.some((m) => m.sorte === 'quantite')) {
    // « Récolté des tomates » : seule la quantité manque.
    const franc = verbes.some((v) => VERBE_FRANC.test(plate(texte.slice(v.debut, v.fin))));
    return franc && entiere(utiles, true) && utiles.some((m) => ['culture', 'zone', 'lieu'].includes(m.sorte)) ? { objets: objetsDe([utiles], jours, phrases) ?? [], jours, incertain } : null;
  }
  const lues = (partout: boolean): ReadonlyMap<string, readonly ObjetRecolte[]> =>
    new Map(parties(utiles, partout).flatMap((g) => {
      const objets = objetsDe(g, jours, phrases);
      return objets === null ? [] : [[JSON.stringify(objets), objets] as const];
    }));
  const coupees = lues(false);
  const retenues = coupees.size > 0 ? coupees : lues(true);
  const [objets] = retenues.values();
  return objets === undefined || retenues.size > 1 ? null : { objets, jours, incertain };
}

/** L'en-tête d'une phrase à plusieurs gestes ne dit-il qu'un jour, un lieu et des politesses ? */
export const enTeteRecolte = (texte: string, noms: NomsRecolte): boolean => decouper(texte, noms)?.every((m) => ['jour', 'zone', 'lieu', 'aux'].includes(m.sorte) || coupe(m)) === true;
