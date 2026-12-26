/**
 * T143b — le jour d'un traitement, lu dans la phrase par le code : jamais celui du modèle. Rien de dit :
 * aujourd'hui. Un mot de date qui ne donne pas un seul jour se demande. Pur.
 */
import type { DateCalendaire } from '../dates/index.ts';
import { dateDictee, MOIS, type DateDictee } from './dates.ts';
import { plate } from './quantites.ts';

export interface DateDePhrase extends DateDictee {
  /** Les mots de date de la phrase : « hier soir ». */
  readonly dits: readonly { readonly debut: number; readonly fin: number }[];
  readonly quand: string | null;
  /** « Il faut traiter », « demain », « je n'ai pas traité » : pas dit comme fait. */
  readonly pasFait: boolean;
  /** « Arroser la 12 », « ferme les portes » : dit comme un ordre, ou un « é » mal entendu. À demander. */
  readonly incertain: boolean;
  readonly pasFaitDits: readonly { readonly debut: number; readonly fin: number }[];
}

const N = String.raw`(?:\d{1,2}|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|quinze|vingt)`;
const JOUR = '(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)';
const MOMENT = String.raw`(?: (?:au |dans l[ae'] ?|en )?(?:matin|matinee|midi|soir|soiree|apres[- ]midi|nuit))?`;
const QUAND = [
  `avant[- ]hier${MOMENT}`, `hier${MOMENT}`, `apres[- ]demain${MOMENT}`, `demain${MOMENT}`, `aujourd'hui${MOMENT}`,
  String.raw`(?:ce|cet|cette) (?:matin|midi|soir|apres[- ]midi|nuit)`, "tout a l'heure", "a l'instant", 'maintenant',
  `il y a ${N} (?:jours?|semaines?)`, `dans ${N} (?:jours?|semaines?)`,
  String.raw`(?:la |cette )?semaine (?:derniere|passee|precedente|prochaine|suivante|\d{1,2})`, 'cette semaine', '(?:ce |le )?week[- ]?end(?: dernier| passe| prochain)?',
  String.raw`(?:le |ce )?(?:${JOUR} )?(?:le )?(?:\d{1,2}(?:er)?|premier) (?:${MOIS.join('|')})(?: \d{4})?`, String.raw`le \d{1,2}/\d{1,2}(?:/\d{4})?`, String.raw`(?:le )?${JOUR} \d{1,2}(?! ?(?:kilos?|kg|g|grammes?|l|litres?|%|minutes?|min|heures?|h|tonnes?|t|m3|m³))`,
  `(?:le |ce )?${JOUR}(?: dernier| passe| prochain| suivant| en huit| en quinze)?${MOMENT}`, `(?:le |au )?matin|l'apres[- ]midi|le soir`,
  String.raw`le \d{1,2}(?! ?(?:kilos?|kg|g|grammes?|l|litres?|%|m²|metres?|minutes?|min|heures?|h|tonnes?|t|m3|m³))`,
].map((m) => `(?:${m})`).join('|');
const DATE = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${QUAND})(?![\p{L}\p{N}])`, 'gu');
/** L'heure s'entend, elle ne se note pas. */
const HEURE = /(?<![\p{L}\p{N}])(?:(?:a|vers) )?\d{1,2} ?(?:heures?|h)(?: ?\d{1,2})?(?![\p{L}\p{N}])/gu;

/** Les verbes des saisies, à l'infinitif, sans accent. */
const INFINITIF = '(?:traiter|pulveriser|arroser|irriguer|fertiliser|epandre|apporter|amender|ouvrir|fermer|refermer|allumer|eteindre|couper|poser|retirer|enlever|derouler|enrouler|mettre|remettre|butter|desherber|pailler|tailler|palisser|effeuiller|eclaircir|arracher|dessoucher|deraciner)';
const FUTUR = '(?:traiter|pulveriser|arroser|irriguer|fertiliser|epandr|apporter|amender|ouvrir|fermer|allumer|eteindr|couper|poser|retirer|enlever|derouler|enrouler|mettr|butter|desherber|pailler|tailler|palisser|effeuiller|eclaircir|arracher|dessoucher|deraciner)(?:ai|a|as|ons|ont|ez)';
const PARTICIPE = '(?:traite|pulverise|passe|mis|fait|arrose|irrigue|fertilise|epandu|apporte|ouvert|ferme|allume|eteint|coupe|pose|retire|enleve|butte|desherbe|paille|taille|palisse|effeuille|arrache|dessouche|deracine)e?s?';
/** À venir, à faire, ou nié. « J'ai fini de traiter » est fait. */
const PAS_FAIT = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:il (?:faut|faudra|faudrait)|faut|faudra|faudrait|(?:je |on |nous )?(?:dois|doit|devons|devrai|devra|devrais|devrait|vais|va|allons|compte|comptons|veux|voudrais)|(?:pense[rsz]?|penser) a|a prevoir|prevoir|prevu|a ${INFINITIF}|${FUTUR}|(?:je |on |nous )?(?:traitons|arrosons|irriguons|ouvrons|fermons|mettons|epandons)|n'(?:ai|a|avons|ont|est|sont) (?:pas|jamais|rien|plus)|(?:pas|jamais|rien|pas encore|plus) (?:ete )?${PARTICIPE}|sans ${INFINITIF}|oublie d(?:e|(?=')))(?![\p{L}\p{N}])`,
  'gu',
);
const FAIT = new RegExp(String.raw`(?:fini|termine|viens|vient|venons) (?:de |d')${INFINITIF}`, 'gu');
/** « Je traite » n'est pas « j'ai traité » : l'accent fait la différence. */
const PRESENT = /(?<!\p{L})(?:(?:je|on) |j['’])(?:traite|arrose|irrigue|fertilise|épands?|apporte|ouvre|ferme|allume|éteins|éteint|coupe|pose|retire|enlève|mets|met|butte|désherbe|paille|taille|palisse|arrache|dessouche|déracine)(?!\p{L})/giu;
const ORDRE = new RegExp(String.raw`(?<!(?:la|ma|a la|en|de|d') )(?<!\p{L})(?:${INFINITIF}|traite|arrose|irrigue|ferme|allume|ouvre|eteins|epands|arrache|dessouche|deracine)(?!\p{L})`, 'gu');
const ACCENTUE = /é(?:e?s?)$/iu;

/** Où un jour est dit. */
export const datesDites = (phrase: string): readonly { readonly debut: number; readonly fin: number }[] => [...plate(phrase).matchAll(DATE)].map((m) => ({ debut: m.index, fin: m.index + m[0].length }));

export function dateDeLaPhrase(phrase: string, aujourdhui: DateCalendaire): DateDePhrase {
  const dite = plate(phrase);
  const etendue = (m: RegExpMatchArray) => ({ debut: m.index ?? 0, fin: (m.index ?? 0) + m[0].length });
  const faits = [...dite.matchAll(FAIT)].map(etendue);
  const nies = [
    ...[...dite.matchAll(PAS_FAIT)].map(etendue).filter((x) => !faits.some((f) => x.debut >= f.debut && x.fin <= f.fin)),
    ...[...phrase.matchAll(PRESENT)].map(etendue),
  ];
  const trouvees = [...dite.matchAll(DATE)].map((m) => ({ ...etendue(m), texte: m[0].replace(/^le (?=\d{1,2}\/)/, '').replace(/[-/]/g, ' ').replace(/^tout a l'heure|^a l'instant|^maintenant/, "aujourd'hui") }));
  // « le matin », « l'après-midi » : un moment, dont le jour est dit ailleurs, ou aujourd'hui.
  const jours = trouvees.filter((t) => !/^(?:le |au |l')?(?:matin|soir|apres midi)$/.test(t.texte));
  const dits = [...trouvees, ...[...dite.matchAll(HEURE)].map(etendue)].map(({ debut, fin }) => ({ debut, fin }));
  const aide = /j['’]ai|on a |nous avons|(?<!\p{L})(?:a|ont|est|sont|été) /iu.test(phrase);
  const incertain = !aide && [...dite.matchAll(ORDRE)].map(etendue).some((x) => !ACCENTUE.test(phrase.slice(x.debut, x.fin).normalize('NFC')) && ![...faits, ...nies].some((f) => x.debut >= f.debut && x.fin <= f.fin));
  const passe = /(?<!\p{L})(?:(?:trait|pulv[ée]ris|appliqu|pass|arros|irrigu|fertilis|apport|ferm|allum|coup|pos|retir|enlev|repér|observ|constat|remarqu|butt|désherb|paill|taill|paliss|effeuill|arrach)[ée]e?s?|épandu|ouverte?s?|éteinte?s?|vue?s?|mise?s?)(?!\p{L})|j['’]ai|on a |nous avons/iu.test(phrase.normalize('NFC').replace(/(?<!\p{L})(?:traite|traites|passe|applique|arrose|irrigue|ferme|allume|coupe|pose|retire|enleve|butte|paille|taille|palisse|apporte|observe|constate|remarque|arrache|arraches)(?!\p{L})/giu, ''));
  const temps = nies.length > 0 ? 'futur' : passe ? 'passe' : null;
  const lues = jours.map((j) => dateDictee({ quand: j.texte, decalageJours: null, temps, dejaFait: true }, aujourdhui));
  // Sans verbe au passé, « lundi » peut être celui qui vient.
  const lusSansVerbe = temps === null ? jours.map((j) => dateDictee({ quand: j.texte, decalageJours: null, temps: null, dejaFait: false }, aujourdhui)) : lues;
  const base = { dits, quand: jours.length === 0 ? null : jours.map((j) => phrase.slice(j.debut, j.fin)).join(', '), pasFait: nies.length > 0 || lues.some((l) => l.date > aujourdhui), incertain, pasFaitDits: [...nies, ...faits] };
  const [premiere] = lusSansVerbe;
  if (premiere === undefined) return { ...base, date: aujourdhui, possibles: [], probleme: null };
  const possibles = [...new Set(lusSansVerbe.flatMap((l) => (l.possibles.length > 0 ? l.possibles : [l.date])))].filter((d) => d <= aujourdhui);
  if (new Set(lusSansVerbe.map((l) => l.date)).size > 1) return { ...base, date: aujourdhui, possibles, probleme: 'date_ambigue' };
  return { ...base, date: premiere.date, possibles, probleme: premiere.probleme };
}
