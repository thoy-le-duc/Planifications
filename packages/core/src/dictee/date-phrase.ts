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
  String.raw`(?:le |ce )?(?:${JOUR} )?(?:le )?(?:\d{1,2}(?:er)?|premier) (?:${MOIS.join('|')})(?: \d{4})?`, String.raw`le \d{1,2}/\d{1,2}(?:/\d{4})?`, String.raw`(?:le )?${JOUR} \d{1,2}(?! ?(?:kilos?|kg|g|grammes?|l|litres?|%))`,
  `(?:le |ce )?${JOUR}(?: dernier| passe| prochain| suivant| en huit| en quinze)?${MOMENT}`, `(?:le |au )?matin|l'apres[- ]midi|le soir`,
  String.raw`le \d{1,2}(?! ?(?:kilos?|kg|g|grammes?|l|litres?|%|m²|metres?))`,
].map((m) => `(?:${m})`).join('|');
const DATE = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${QUAND})(?![\p{L}\p{N}])`, 'gu');
/** L'heure s'entend, elle ne se note pas. */
const HEURE = /(?<![\p{L}\p{N}])(?:(?:a|vers) )?\d{1,2} ?(?:heures?|h)(?: ?\d{1,2})?(?![\p{L}\p{N}])/gu;

/** À venir, à faire, ou nié. « J'ai fini de traiter » est fait. */
const PAS_FAIT = /(?<![\p{L}\p{N}])(?:il (?:faut|faudra|faudrait)|faut|faudra|faudrait|(?:je |on |nous )?(?:dois|doit|devons|devrai|devra|devrais|devrait|vais|va|allons|compte|comptons|veux|voudrais)|(?:pense[rsz]?|penser) a|a prevoir|prevoir|prevu|a traiter|traiter(?:ai|a|as|ons|ont|ez)?|(?:je |on |nous )?traitons|pulveriser(?:ai|a|ons|ont)?|n'(?:ai|a|avons|ont) (?:pas|jamais|rien)|(?:pas|jamais|rien|pas encore) (?:ete )?(?:traite|pulverise|passe|mis|fait)e?s?|sans traiter|oublie de)(?![\p{L}\p{N}])/gu;
const FAIT = /(?:fini|termine|viens|vient|venons) (?:de |d')(?:traiter|pulveriser)/gu;

export function dateDeLaPhrase(phrase: string, aujourdhui: DateCalendaire): DateDePhrase {
  const dite = plate(phrase);
  const etendue = (m: RegExpMatchArray) => ({ debut: m.index ?? 0, fin: (m.index ?? 0) + m[0].length });
  const faits = [...dite.matchAll(FAIT)].map(etendue);
  const nies = [
    ...[...dite.matchAll(PAS_FAIT)].map(etendue).filter((x) => !faits.some((f) => x.debut >= f.debut && x.fin <= f.fin)),
    // « Je traite » n'est pas « j'ai traité » : l'accent fait la différence.
    ...[...phrase.matchAll(/(?<!\p{L})(?:je|on) traite(?!\p{L})/giu)].map(etendue),
  ];
  const trouvees = [...dite.matchAll(DATE)].map((m) => ({ ...etendue(m), texte: m[0].replace(/^le (?=\d{1,2}\/)/, '').replace(/[-/]/g, ' ').replace(/^tout a l'heure|^a l'instant|^maintenant/, "aujourd'hui") }));
  // « le matin », « l'après-midi » : un moment, dont le jour est dit ailleurs, ou aujourd'hui.
  const jours = trouvees.filter((t) => !/^(?:le |au |l')?(?:matin|soir|apres midi)$/.test(t.texte));
  const dits = [...trouvees, ...[...dite.matchAll(HEURE)].map(etendue)].map(({ debut, fin }) => ({ debut, fin }));
  const passe = /(?<!\p{L})(?:trait|pulv[ée]ris|appliqu|pass)[ée]e?s?(?!\p{L})|j['’]ai|on a |nous avons/iu.test(phrase.normalize('NFC').replace(/(?<!\p{L})(?:traite|traites|passe|applique)(?!\p{L})/giu, ''));
  const temps = nies.length > 0 ? 'futur' : passe ? 'passe' : null;
  const lues = jours.map((j) => dateDictee({ quand: j.texte, decalageJours: null, temps, dejaFait: true }, aujourdhui));
  // Sans verbe au passé, « lundi » peut être celui qui vient.
  const lusSansVerbe = temps === null ? jours.map((j) => dateDictee({ quand: j.texte, decalageJours: null, temps: null, dejaFait: false }, aujourdhui)) : lues;
  const base = { dits, quand: jours.length === 0 ? null : jours.map((j) => phrase.slice(j.debut, j.fin)).join(', '), pasFait: nies.length > 0 || lues.some((l) => l.date > aujourdhui), pasFaitDits: [...nies, ...faits] };
  const [premiere] = lusSansVerbe;
  if (premiere === undefined) return { ...base, date: aujourdhui, possibles: [], probleme: null };
  const possibles = [...new Set(lusSansVerbe.flatMap((l) => (l.possibles.length > 0 ? l.possibles : [l.date])))].filter((d) => d <= aujourdhui);
  if (new Set(lusSansVerbe.map((l) => l.date)).size > 1) return { ...base, date: aujourdhui, possibles, probleme: 'date_ambigue' };
  return { ...base, date: premiere.date, possibles, probleme: premiere.probleme };
}
