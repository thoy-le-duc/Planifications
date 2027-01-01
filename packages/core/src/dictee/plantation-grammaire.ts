/**
 * T183c — la petite grammaire de ce qui se plante et se sème. Comme pour un arrachage et une récolte
 * (./arrachage-grammaire.ts, ./recolte-grammaire.ts), la phrase n'est comprise que si CHAQUE mot y a son sens, et d'une
 * seule façon ; sinon null, et l'écran demande. « Pas », « environ », « les piquets », « préparer » n'y sont pas
 * interdits : ils n'y sont pas, c'est tout. Pur.
 *
 * Une mise en place, c'est un verbe (sans lui, l'écran demande « C'est fait ? ») et une culture, et au plus un nombre de plants, une zone, des planches, un jour :
 *   planté 40 plants de tomates en E1 planche 3 hier ; en E1 planche 3 j'ai planté des tomates ; tomates plantées en E1
 *   je vais planter, on plantera, il faut semer, 120 plants de salades à mettre au jardin       à venir
 * Plusieurs se séparent par une virgule, « et » ou un point, chacune avec son lieu :
 *   planté des tomates en E1 planche 3 et des salades au jardin planche 2                       le verbe d'avant
 */
import { datesDites } from './date-phrase.ts';
import { colle, lieuA, nommer, type MorceauLieu } from './morceaux.ts';
import { lireNombre, MOT_NOMBRE, NOMBRE } from './nombres.ts';
import { plate } from './quantites.ts';
import { ARTICLE, codesDits, CODES, DEVANT_PLANCHE, ET, PARTOUT, qualificatifApres, RIEN, type NomsRecolte } from './recolte-grammaire.ts';
import type { SemisDicte, TempsDicte } from './types.ts';

export interface NomsPlantation extends NomsRecolte {
  /** « T2 », le début des codes de Tunnel 2, dit cette zone. */
  readonly abreges?: readonly { readonly dit: string; readonly zone: string }[];
}

/** Ce que la phrase dit planté ou semé. */
export interface ObjetPlante {
  /** null : aucun verbe, « batavia planche 1 du tunnel 2 ». */
  readonly geste: 'planter' | 'semer' | null;
  /** null : « planter des salades », « semis de carottes », « planté …, il faut le faire » : fait, ou à faire ? */
  readonly temps: TempsDicte | null;
  /** « J'ai 120 plants à mettre en E1 » : ils sont là, c'est pour aujourd'hui s'il n'y a pas d'autre jour. */
  readonly enMain: boolean;
  /** null : pas dite. */
  readonly espece: string | null;
  readonly variete: string | null;
  readonly qualificatif: string | null;
  readonly plants: number | null;
  readonly numeros: readonly number[] | null;
  /** « Rangs 1 et 2 » : pas des planches, sauf pour une pérenne ou une culture d'un rang par planche. */
  readonly enRangs: boolean;
  /** Les planches dites par leur code : « P3 », « J-02 ». */
  readonly codes: readonly string[] | null;
  readonly cote: { readonly cote: 'droite' | 'gauche'; readonly nombre: number } | null;
  /** « Les 3 planches de E1 » : il doit y en avoir autant. */
  readonly compte: number | null;
  readonly zone: string | null;
  readonly semis: SemisDicte | null;
  /** null : aucun jour, ou on ne sait pas lequel (`jours` en dit). */
  readonly jour: { readonly debut: number; readonly fin: number } | null;
  /** « En 2019 » : le jour d'une pérenne ; pour une série, le jour se demande si ce n'est pas la sienne. */
  readonly annee: number | null;
  /** Dit au passé, puis à faire, ou décrit (« les tomates plantées en E1 ») : « C'est fait ? », même avec un jour. */
  readonly aConfirmer: boolean;
}
export interface PhrasePlantation {
  readonly objets: readonly ObjetPlante[];
  readonly jours: readonly { readonly debut: number; readonly fin: number }[];
}

type Sorte = 'jour' | 'annee' | 'zone' | 'culture' | 'plants' | 'lieu' | 'semis' | 'pour' | 'aux' | 'verbe' | 'virgule' | 'et' | 'point';
interface Morceau {
  readonly sorte: Sorte;
  readonly debut: number;
  readonly fin: number;
  readonly nom?: string;
  readonly variete?: string;
  readonly qualificatif?: string;
  readonly lieu?: MorceauLieu & { readonly zone?: string; readonly codes?: readonly string[]; readonly enRangs?: boolean };
  readonly valeur?: number;
  readonly semis?: SemisDicte;
  readonly geste?: 'planter' | 'semer';
  readonly temps?: TempsDicte | null;
  /** « À mettre », « mis » : « mis » ne dit une plantation qu'avec des plants comptés. */
  readonly mettre?: true;
  /** « En mottes » : d'un semis, la pépinière ; d'une plantation, rien de plus. */
  readonly mottes?: true;
  /** « Les tomates » : celles-là. */
  readonly article?: true;
  /** Ce qui a été dit juste avant, depuis le morceau d'avant. */
  readonly depuis?: Depuis;
}
interface Depuis {
  readonly et: boolean;
  readonly point: boolean;
  /** « Bon », « alors » ; « euh », « … » : une liste, ou une correction ? */
  readonly reprise: boolean;
  readonly hesite: boolean;
}
const RIEN_AVANT: Depuis = { et: false, point: false, reprise: false, hesite: false };

const AUX = colle("(?:j'(?:en )?ai|jai|on (?:en )?a|nous (?:en )?avons|sont|ont ete|est|a ete)");
const RACINE = '(?<r>(?:re)?plant|repiqu|sem)';
const PARTICIPE = colle(`${RACINE}ee?s?`);
const FINI = colle(`(?:fini|termine|(?:je |on |nous )?(?:viens|vient|venons)) de ${RACINE}er`);
const FUTUR = colle(`(?:je |on |nous )?${RACINE}er(?:ai|a|ons)`);
const PRESENT = colle(`(?:je |on )${RACINE}e`);
const PRESENT_NOUS = colle(`nous ${RACINE}ons`);
const A_FAIRE = colle(`(?:je vais|on va|nous allons|(?:il )?(?:faut|faudra|faudrait)|(?:je |on |nous )(?:dois|doit|devons|devrai|devra|devrons)|je compte|on compte|prevu de) ${RACINE}er`);
const A_METTRE = colle('a mettre(?: en (?:place|terre))?');
const A_PLANTER = colle(`a ${RACINE}er`);
const INFINITIF = colle(`${RACINE}er`);
const NOM = /(?<r>plantation|repiquage|semis)(?= (?:de |d'|des |du ))/uy;
const MIS_EN_PLACE = colle('mise?s? en (?:place|terre)');
const MIS = colle('mis');
/** « Ça, il faudrait que je le fasse la semaine prochaine » : le jour de ce qui précède. */
const RENVOI = colle("(?:(?:ca|cela),? )?(?:il )?(?:faut|faudra|faudrait) (?:que (?:je|on) (?:le |la |les |l')fasse|(?:le|la|les) faire)");
const PEPINIERE = colle('en (?:pepiniere|plaques?|mottes?|godets?|terrines?)');
const PLACE = colle('(?:directement )?en (?:place|pleine terre)|directement en terre|directement|en direct');
const ANNEE = colle(String.raw`en (?<annee>(?:19|20)\d{2})`);
const POUR = colle('pour');
/** « Ici » : la planche ou la zone ouverte, que l'écran connaît ; sinon le lieu manque, et se demande. */
const BON = colle('(?:bon|ben|bah|allez|ici)');
const HESITATION = /^(?:euh|heu)/;
/** « Les tomates plantées en E1 » décrit ; « tomates plantées en E1 », « 40 plants de tomates plantés » racontent. */
const DEFINI = /^(?:les|la|le|l'|des|mes|nos)/;
/** « Planche 1 à deux », « planches 1 et 2 à trois » : jusqu'à la planche 2, ou à deux personnes ? */
const A_PLUSIEURS = /^(?!d(?:e|u) ).*(?<!\p{L})(?:planche|rang|gouttiere) (?:\p{L}+|\d+) (?:a|au) [\p{L}\d]+$|\d a \p{L}+$/u;
const ENTRE_CODES = / ?, ?(?:et )?| et /uy;
/** « Après le compost » : un repère, pas un geste. */
const REPERE = colle(String.raw`(?:apres|avant) (?:le |la |l')\p{L}+`);
/** Ce qui se demande à côté : « …, il reste combien de mètres en E1 ? » ; « …, quelle planche ? » demande ce qui manque. */
const QUESTION = /(?:^|[,.;!])(?<q>[^,.;!?]*(?<!\p{L})(?:combien|quels?|quelles?)(?!\p{L})[^,.;!?]*\?)/gu;
const A_COTE = /(?<!\p{L})(?:reste|libres?|(?:de )?place|metres?|kilos?|kg|bottes?|barquettes?|litres?|recolt\p{L}*|vendu\p{L}*)(?!\p{L})/u;
const DIT_PLANTER = /(?<!\p{L})(?:(?:re)?plant|repiqu|sem[eé])/u;
const DEVANT_CODE = /(?:sur |en |de )?(?:la |les )(?=p\d)/uy;
const PLANTS = /^ (?:plants?|pieds?)(?![\p{L}\p{N}])/u;
/** « Des plants de tomates » : autant qu'il en faut. */
const DES_PLANTS = /(?:des |les |mes |nos )(?:plants|pieds)(?: (?:de |d')|(?= (?:en|a|au|sur|dans) ))/uy;
const PLANTS_MAX = 100_000;
const SUIVI_D_UN_NOMBRE = new RegExp(String.raw`^ ${MOT_NOMBRE}(?![\p{L}\p{N}])`, 'u');

const gesteDe = (racine: string | undefined): 'planter' | 'semer' => (racine?.startsWith('sem') === true ? 'semer' : 'planter');
const COUPURES: ReadonlySet<Sorte> = new Set<Sorte>(['virgule', 'et', 'point']);
const coupe = (m: Morceau | undefined): boolean => m !== undefined && COUPURES.has(m.sorte);
const ebarber = (xs: readonly Morceau[]): readonly Morceau[] => {
  const debut = xs.findIndex((m) => !coupe(m));
  return debut < 0 ? [] : xs.slice(debut, xs.findLastIndex((m) => !coupe(m)) + 1);
};

/** Une question à côté d'un geste a sa réponse ailleurs (T143) ; elle ne dit rien de ce qui est planté. */
const sansQuestion = (texte: string): string =>
  [...plate(texte).matchAll(QUESTION)].reduce((t, m) => {
    const q = m.groups?.q ?? '';
    const fin = m.index + m[0].length;
    return DIT_PLANTER.test(q) || !A_COTE.test(q) ? t : t.slice(0, fin - q.length) + 'ø'.repeat(q.length) + t.slice(fin);
  }, texte);

/** La phrase en morceaux ; null au premier mot qui n'a pas de sens ici. */
function decouper(brut: string, noms: NomsPlantation): { readonly morceaux: readonly Morceau[]; readonly consigne: boolean } | null {
  const texte = sansQuestion(brut);
  const dite = plate(texte);
  const { cultureA, zoneA } = nommer(dite, noms, true);
  /** « 40 plants », « 90 salades ». `valeur` null : deux façons de le lire. */
  const comptes = [...dite.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}.,/'-])${NOMBRE}(?= \p{L})`, 'gu'))].flatMap((m): readonly { readonly debut: number; readonly fin: number; readonly valeur: number | null }[] => {
    const debut = m.index;
    const avant = dite.slice(0, debut);
    if (/(?:^|[^\p{L}])(?:planches?|rangs?|gouttieres?|semaine) $/u.test(avant)) return [];
    const mot = PLANTS.exec(dite.slice(debut + m[0].length))?.[0].length ?? 0;
    if (mot === 0 && cultureA(debut + m[0].length + 1) === null) return [];
    const valeur = lireNombre(m[0]);
    // « E1 1 200 salades » : 1 200, ou 200 ?
    const sure = valeur !== null && Number.isInteger(valeur) && valeur > 0 && valeur <= PLANTS_MAX && !(/\d \d/.test(m[0]) && /\d,? $/.test(avant));
    return [{ debut, fin: debut + m[0].length + mot, valeur: sure ? valeur : null }];
  });
  // « Lundi 12 salades » n'est pas le 12 ; « planches 1 et 2, 40 salades » n'a pas de planche 40.
  const sansComptes = comptes.reduce((t, q) => t.slice(0, q.debut) + '¤'.repeat(q.fin - q.debut) + t.slice(q.fin), dite);
  const jours = datesDites(sansComptes);
  const codesEntiers = codesDits(texte, noms);
  const abreges = (noms.abreges ?? []).map((x) => ({ zone: x.zone, motif: colle(`(?:en |a |au |dans |sur |de |du )?(?:le |la )?${plate(x.dit)}(?!-)`) }));
  const lire = (motif: RegExp, i: number): RegExpExecArray | null => {
    motif.lastIndex = i;
    return motif.exec(dite);
  };
  const morceaux: Morceau[] = [];

  /** Le verbe dit ici, et son temps ; l'accent, ou « j'ai », fait le passé. */
  const verbeA = (debut: number): Morceau | null => {
    const aux = morceaux.at(-1)?.sorte === 'aux';
    const lu = (motif: RegExp, temps: (accent: boolean) => TempsDicte | null, plus: Partial<Morceau> = {}): Morceau | null => {
      const m = lire(motif, debut);
      if (m === null) return null;
      const fin = debut + m[0].length;
      return { sorte: 'verbe', debut, fin, geste: gesteDe(m.groups?.r), temps: temps(/é(?:e?s?)$/iu.test(texte.slice(debut, fin).normalize('NFC'))), ...plus };
    };
    return (
      lu(FINI, () => 'passe') ??
      lu(A_FAIRE, () => 'futur') ??
      lu(FUTUR, () => 'futur') ??
      // « On planté » : « on a planté », ou « on plante » ?
      lu(PRESENT, (accent) => (accent ? null : 'futur')) ??
      lu(PRESENT_NOUS, () => 'futur') ??
      lu(A_METTRE, () => 'futur', { mettre: true }) ??
      lu(A_PLANTER, () => 'futur') ??
      lu(MIS_EN_PLACE, () => 'passe') ??
      lu(MIS, () => 'passe', { mettre: true }) ??
      lu(PARTICIPE, (accent) => (aux || accent ? 'passe' : null)) ??
      lu(INFINITIF, () => (aux ? 'passe' : null)) ??
      lu(NOM, () => null)
    );
  };

  /** Des planches dites ici ; `false` : il y en a, mais on ne sait pas lesquelles. */
  const lieuIci = (debut: number): Morceau | false | null => {
    const parCode = codesEntiers.map((x) => ({ x, m: lire(x.motif, debut) })).find((c) => c.m !== null);
    if (parCode?.m != null) {
      const dits = [parCode.x];
      let fin = debut + parCode.m[0].length;
      // « Sur T2-P01 et T2-P02 » : une seule liste, dans une seule zone.
      for (let lien = lire(ENTRE_CODES, fin); lien !== null; lien = lire(ENTRE_CODES, fin)) {
        const depuis = fin + lien[0].length;
        const suivant = codesEntiers.map((x) => ({ x, m: lire(x.motif, depuis) })).find((c) => c.m !== null && c.x.zone === parCode.x.zone);
        if (suivant?.m == null) break;
        dits.push(suivant.x);
        fin = depuis + suivant.m[0].length;
      }
      return { sorte: 'lieu', debut, fin, lieu: { sorte: 'planches', debut, fin, numeros: dits.map((x) => x.numero), codes: dits.map((x) => x.code), zone: parCode.x.zone } };
    }
    const devant = lire(DEVANT_PLANCHE, debut)?.[0].length ?? 0;
    const lieu = lieuA(sansComptes, debut + devant);
    if (lieu !== null) {
      if (lieu === 'illisible' || lieu.sorte === 'vers') return false;
      if (lieu.sorte === 'planches' && A_PLUSIEURS.test(dite.slice(debut, lieu.fin))) return false;
      // « Planche dix sept salades », « planche 1 200 salades » : la planche, ou le nombre ?
      const suite = dite.slice(lieu.fin);
      const colleAuNombre = lieu.sorte === 'planches' && (/^ \d{3}(?!\d)/.test(suite) || (/\p{L}$/u.test(dite.slice(0, lieu.fin)) && SUIVI_D_UN_NOMBRE.test(suite)));
      return colleAuNombre ? false : { sorte: 'lieu', debut, fin: lieu.fin, lieu: { ...lieu, enRangs: /(?<!\p{L})rangs?(?!\p{L})/u.test(dite.slice(debut, lieu.fin)) } };
    }
    const partout = lire(PARTOUT, debut);
    if (partout !== null) return { sorte: 'lieu', debut, fin: debut + partout[0].length, lieu: { sorte: 'rangs', debut, fin: debut + partout[0].length } };
    // « Sur la P2 ».
    const avant = lire(DEVANT_CODE, debut)?.[0].length ?? 0;
    const dits = lire(CODES, debut + avant);
    if (dits === null) return null;
    const codes = [...(dits.groups?.codes ?? '').matchAll(/p(\d+)/g)];
    const fin = debut + avant + dits[0].length;
    return { sorte: 'lieu', debut, fin, lieu: { sorte: 'planches', debut, fin, numeros: codes.map((m) => Number(m[1])), codes: codes.map((m) => m[0]) } };
  };

  let i = 0;
  let depuis = RIEN_AVANT;
  let consigne = false;
  while (i < dite.length) {
    const parole = lire(RIEN, i) ?? lire(BON, i);
    if (parole !== null) depuis = { ...depuis, reprise: true, hesite: depuis.hesite || HESITATION.test(parole[0]) };
    const rien = parole ?? /^\s+/u.exec(dite.slice(i)) ?? lire(REPERE, i);
    if (rien !== null) {
      i += rien[0].length;
      continue;
    }
    const renvoi = lire(RENVOI, i);
    if (renvoi !== null) {
      if (!morceaux.some((m) => m.sorte === 'verbe')) return null;
      while (coupe(morceaux.at(-1))) morceaux.pop();
      consigne = true;
      i += renvoi[0].length;
      continue;
    }
    const debut = i;
    const morceau = ((): Morceau | null => {
      const de = (sorte: Sorte, m: RegExpExecArray | null, plus: Partial<Morceau> = {}): Morceau | null => (m === null ? null : { sorte, debut, fin: debut + m[0].length, ...plus });
      // Ce qui est dit d'un autre geste sépare, comme un point.
      const separe = /^(?:[,;.:!]|ø+(?:['"()/-]+(?=ø))?|- )+/u.exec(dite.slice(debut));
      if (separe !== null) return de(/^[,:]$|^- $/.test(separe[0]) ? 'virgule' : 'point', separe);
      const annee = lire(ANNEE, debut);
      if (annee !== null) return de('annee', annee, { valeur: Number(annee.groups?.annee) });
      // « En semaine 15 ».
      const jour = jours.find((x) => x.debut === debut || (x.debut === debut + 3 && dite.startsWith('en semaine ', debut)));
      // « Cette semaine », « le matin » ne disent pas quel jour ; « et le 3 » est peut-être un rang.
      if (jour !== undefined) return /^(?:le |au |l')?(?:matin|soir|apres[- ]midi)$|^le \d{1,2}$|^cette semaine$/.test(dite.slice(jour.debut, jour.fin)) ? null : { sorte: 'jour', debut, fin: jour.fin };
      const zone = codesEntiers.some((x) => lire(x.motif, debut) !== null) ? null : zoneA(debut);
      if (zone !== null) return { sorte: 'zone', debut, fin: zone.fin, nom: zone.nom };
      const lieu = lieuIci(debut);
      if (lieu !== null) return lieu === false ? null : lieu;
      const abrege = abreges.map((x) => ({ x, m: lire(x.motif, debut) })).find((c) => c.m !== null);
      if (abrege !== undefined) return de('zone', abrege.m, { nom: abrege.x.zone });
      const pepiniere = lire(PEPINIERE, debut);
      const connu = verbeA(debut) ?? de('aux', lire(AUX, debut)) ?? de('semis', pepiniere, { semis: 'pepiniere', ...(pepiniere?.[0].includes('motte') === true ? { mottes: true as const } : {}) }) ?? de('semis', lire(PLACE, debut), { semis: 'place' });
      if (connu !== null) return connu;
      const compte = comptes.find((x) => x.debut === debut);
      if (compte !== undefined) return compte.valeur === null ? null : { sorte: 'plants', debut, fin: compte.fin, valeur: compte.valeur };
      const et = de('et', lire(ET, debut)) ?? de('pour', lire(POUR, debut));
      if (et !== null) return et;
      const article = lire(DES_PLANTS, debut) ?? lire(ARTICLE, debut);
      const culture = cultureA(debut + (article?.[0].length ?? 0));
      if (culture === null) return null;
      const q = qualificatifApres(dite, culture, noms);
      return { sorte: 'culture', debut, fin: culture.fin + (q === undefined ? 0 : q.length + 1), nom: culture.nom, ...(DEFINI.test(article?.[0] ?? '') ? { article: true as const } : {}), ...(q === undefined ? {} : { qualificatif: q }), ...(culture.variete === undefined ? {} : { variete: culture.variete }) };
    })();
    if (morceau === null) return null;
    if (coupe(morceau)) {
      // « Planche 1… planche 2 ».
      depuis = { ...depuis, et: depuis.et || morceau.sorte === 'et', point: depuis.point || morceau.sorte === 'point', hesite: depuis.hesite || dite.slice(debut, morceau.fin).includes('..') };
      morceaux.push(morceau);
    } else {
      morceaux.push({ ...morceau, depuis });
      depuis = RIEN_AVANT;
    }
    i = morceau.fin;
  }
  return { morceaux, consigne };
}

/** Une seule mise en place : jamais deux fois la même chose, jamais un « et » au milieu. */
function entiere(xs: readonly Morceau[]): boolean {
  const ou = (s: Sorte): number => xs.findIndex((m) => m.sorte === s);
  const compte = (s: Sorte): number => xs.filter((m) => m.sorte === s).length;
  if (compte('et') + compte('point') > 0 || (['culture', 'plants', 'zone', 'lieu', 'jour', 'annee', 'semis', 'pour', 'verbe', 'aux'] as const).some((s) => compte(s) > 1)) return false;
  if (!xs.some((m) => m.sorte === 'culture' || m.sorte === 'zone' || m.sorte === 'lieu')) return false;
  const verbe = xs[ou('verbe')];
  // « Mis 30 plants » ; « mis des salades » : en caisse, peut-être.
  if (verbe?.mettre === true && verbe.temps === 'passe' && compte('plants') === 0) return false;
  // « J'ai des tomates plantées en E1 » décrit ce qui y est ; « j'ai 120 plants à mettre », ce qui reste à faire.
  if (ou('aux') >= 0 && (verbe === undefined || ou('verbe') < ou('aux') || (verbe.temps !== 'futur' && xs.slice(ou('aux'), ou('verbe')).some((m) => m.sorte === 'culture' || m.sorte === 'plants')))) return false;
  // « Semé en pépinière pour la planche 2 ».
  return ou('pour') < 0 || (xs.some((m) => m.semis === 'pepiniere') && ['zone', 'lieu'].includes(xs[ou('pour') + 1]?.sorte ?? ''));
}

/** Toutes les façons de couper en mises en place. Une virgule coupe ou non ; « et » et le point toujours. */
function parties(xs: readonly Morceau[]): readonly (readonly (readonly Morceau[])[])[] {
  const restants = ebarber(xs);
  return restants.flatMap((_, i): readonly (readonly (readonly Morceau[])[])[] => {
    const fini = i === restants.length - 1;
    if (coupe(restants[i]) || (!fini && !coupe(restants[i + 1]))) return [];
    const premiere = restants.slice(0, i + 1);
    if (!entiere(premiere)) return [];
    return fini ? [[premiere]] : parties(restants.slice(i + 1)).map((suite) => [premiere, ...suite]);
  });
}

/** « Planche 1, euh, planche 2 », « planche 1, bon, planche 2 », « planche 1, planche 2 » : les deux, ou la seconde ? « … Bon, semé des radis… » dit bien un autre geste. */
function corrige(groupes: readonly (readonly Morceau[])[], i: number): boolean {
  const g = groupes[i] ?? [];
  const avant = g[0]?.depuis ?? RIEN_AVANT;
  const a = (x: readonly Morceau[], s: Sorte): boolean => x.some((m) => m.sorte === s);
  const entier = a(g, 'verbe') && a(g, 'culture');
  return avant.hesite || (avant.reprise && !(entier && (avant.point || avant.et))) || (!a(g, 'culture') && !avant.et && !groupes.slice(i + 1).some((x) => !a(x, 'culture') && x[0]?.depuis?.et === true));
}

function objetsDe(groupes: readonly (readonly Morceau[])[], jours: number, phrases: number, consigne: boolean): readonly ObjetPlante[] | null {
  if (groupes.some((_, i) => i > 0 && corrige(groupes, i))) return null;
  const de = (xs: readonly Morceau[], s: Sorte): Morceau | undefined => xs.find((m) => m.sorte === s);
  const [premier = []] = groupes;
  const dernier = groupes.at(-1) ?? [];
  const seul = groupes.length === 1;
  /** Ce qui est dit avant la culture vaut pour toute la phrase : « hier en E1, … ». */
  const tete = premier.slice(0, premier.findIndex((m) => m.sorte === 'plants' || m.sorte === 'culture'));
  // « …, et des salades au jardin hier » : à la fin, et sans redire « planté », il vaut pour toutes. Un point le coupe du reste.
  const ferme = dernier.at(-1)?.sorte === 'jour' && de(dernier, 'verbe') === undefined ? dernier.at(-1) : undefined;
  const jourPartout = jours !== 1 || (phrases > 1 && !seul) ? undefined : (de(tete, 'jour') ?? ferme);
  const objets: ObjetPlante[] = [];
  let verbe: Morceau | undefined;
  let decrit = false;
  for (const [i, g] of groupes.entries()) {
    const avant = objets[i - 1];
    const culture = de(g, 'culture');
    const sien = de(g, 'verbe');
    if (sien !== undefined) decrit = culture?.article === true && culture.debut < sien.debut && sien.temps !== 'futur' && de(g, 'aux') === undefined;
    verbe = sien ?? verbe;
    const passe = verbe !== undefined && verbe.temps !== 'futur';
    const lieu = de(g, 'lieu')?.lieu;
    const zoneDite = de(g, 'zone')?.nom ?? lieu?.zone;
    const plants = de(g, 'plants')?.valeur ?? null;
    // « Des tomates et des salades en E1 » : où sont les tomates ? « … planche 1 et … planche 2 de E1 » : la 1 est-elle en E1 ?
    if (!seul && zoneDite === undefined && lieu === undefined) return null;
    if (!seul && zoneDite === undefined && avant?.zone == null && groupes.slice(i + 1).some((x) => de(x, 'zone') !== undefined)) return null;
    const suite = culture === undefined && avant !== undefined;
    // « Planche 1 et rang 2 » : le rang 2 de la planche 1 ?
    if (suite && lieu !== undefined && avant.numeros !== null && (lieu.enRangs === true) !== avant.enRangs) return null;
    // « 40 tomates en E1 et au jardin » : 40 à chaque endroit, ou en tout ?
    if (suite && (avant.espece === null || avant.plants !== null || plants !== null || sien !== undefined)) return null;
    const aConfirmer = passe && (consigne || decrit);
    const semis = de(g, 'semis');
    const jour = de(g, 'jour') ?? jourPartout;
    objets.push({
      geste: verbe?.geste ?? null,
      temps: aConfirmer ? null : (verbe?.temps ?? null),
      enMain: verbe?.temps === 'futur' && verbe.mettre === true && plants !== null,
      espece: suite ? avant.espece : (culture?.nom ?? null),
      variete: suite ? avant.variete : (culture?.variete ?? null),
      qualificatif: suite ? avant.qualificatif : (culture?.qualificatif ?? null),
      plants,
      numeros: lieu?.numeros ?? null,
      enRangs: lieu?.enRangs === true,
      codes: lieu?.codes ?? null,
      cote: lieu?.sorte === 'cote' ? { cote: lieu.cote ?? 'droite', nombre: lieu.nombre ?? 0 } : null,
      compte: lieu?.sorte === 'rangs' ? (lieu.nombre ?? null) : null,
      zone: zoneDite ?? avant?.zone ?? null,
      semis: semis?.mottes === true && verbe?.geste === 'planter' ? null : (semis?.semis ?? null),
      jour: jour === undefined ? null : { debut: jour.debut, fin: jour.fin },
      annee: de(g, 'annee')?.valeur ?? null,
      aConfirmer,
    });
  }
  return objets;
}

/** Ce que cette partie de phrase dit planté ou semé, si elle est comprise en entier et d'une seule façon ; sinon null. `texte` : ce qui est dit d'un autre geste y est masqué par des « ø ». */
export function comprendrePlantation(texte: string, noms: NomsPlantation): PhrasePlantation | null {
  const lu = decouper(texte, noms);
  const tous = lu?.morceaux ?? [];
  if (lu === null || tous.length > 40 || tous.filter((m) => m.sorte === 'virgule').length > 10) return null;
  // « Hier en E1, … et planté… » : rien ne coupe l'en-tête.
  const corps = tous.findIndex((m) => ['plants', 'culture', 'verbe'].includes(m.sorte));
  const morceaux = ebarber(tous.filter((m, i) => i >= corps || !coupe(m)));
  const jours = morceaux.filter((m) => m.sorte === 'jour').map(({ debut, fin }) => ({ debut, fin }));
  const phrases = 1 + morceaux.filter((m) => m.sorte === 'point').length;
  // Le moins de mises en place possible : « des tomates en E1, planche 3 » n'en est qu'une.
  const coupees = parties(morceaux);
  const moins = Math.min(...coupees.map((g) => g.length));
  const lues = new Map(coupees.filter((g) => g.length === moins).flatMap((g) => {
    const objets = objetsDe(g, jours.length, phrases, lu.consigne);
    return objets === null ? [] : [[JSON.stringify(objets), objets] as const];
  }));
  const [objets] = lues.values();
  // Sans verbe, une culture et son lieu, rien de moins.
  if (objets?.some((o) => o.geste === null && (o.espece === null || (o.zone === null && o.numeros === null))) === true) return null;
  return objets === undefined || lues.size > 1 ? null : { objets, jours };
}

/** L'en-tête d'une phrase à plusieurs gestes ne dit-il qu'un jour, un lieu et des politesses ? */
export const enTetePlantation = (texte: string, noms: NomsPlantation): boolean => decouper(texte, noms)?.morceaux.every((m) => ['jour', 'zone', 'lieu', 'aux'].includes(m.sorte) || coupe(m)) === true;
