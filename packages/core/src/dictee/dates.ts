/**
 * T105 — date d'une phrase dictée. Le modèle ne calcule JAMAIS de date : il rend le jour nommé ou la
 * semaine tels que dictés (« jeudi », « lundi prochain », « semaine 15 ») dans `quand`, et le temps du
 * verbe (`temps`) ; ce fichier seul en tire une date. Ce qui peut se lire de deux façons n'est pas
 * tranché : `possibles` porte les dates à proposer, l'utilisateur choisit.
 */
import { ajouterJours, dateDepuisJourAbsolu, ecartEnJours, estDateValide, jourAbsolu, lundiDeSemaine, nombreSemainesIso, semaineIso, type DateCalendaire } from '../dates/index.ts';
import { motsDe } from './noms.ts';

export type TempsDicte = 'passe' | 'futur';
export type ProblemeDate = 'date_ambigue' | 'date_passee' | 'date_future' | 'date_incomprise' | 'date_discordante';

export interface DateDictee {
  readonly date: DateCalendaire;
  /** Dates à proposer quand `probleme` est posé, la plus vraisemblable d'abord. */
  readonly possibles: readonly DateCalendaire[];
  readonly probleme: ProblemeDate | null;
}

export interface QuandDicte {
  readonly quand: string | null;
  readonly decalageJours: number | null;
  readonly temps: TempsDicte | null;
  /** Une récolte ou un travail fait ne peut pas être à venir. */
  readonly dejaFait: boolean;
}

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
export const MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const RELATIFS: Readonly<Record<string, number>> = { 'aujourd hui': 0, demain: 1, 'apres demain': 2, hier: -1, 'avant hier': -2 };

const PETITS_MOTS = new Set(['le', 'la', 'l', 'du', 'de', 'des', 'en', 'ce', 'cet', 'cette', 'pour', 'au', 'a']);
/** Un moment du jour : aujourd'hui, ou le jour nommé avec lui (« demain matin »). */
const MOMENT = / ?(matin|midi|soir|apres midi)$/;
const NOMBRES: Readonly<Record<string, number>> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, quinze: 15, vingt: 20 };
export const nombre = (mot: string | undefined): number | null => (mot === undefined ? null : (NOMBRES[mot] ?? (/^\d{1,3}$/.test(mot) ? Number(mot) : null)));
/** « 8 jours » et « 15 jours » se disent pour une et deux semaines. */
const enJours = (n: number, unite: string): number => (unite.startsWith('semaine') ? 7 * n : n === 8 ? 7 : n === 15 ? 14 : n);

const lundiDe = (d: DateCalendaire): DateCalendaire => {
  const s = semaineIso(d);
  return lundiDeSemaine(s.annee, s.semaine);
};
const deux = (n: number): string => String(n).padStart(2, '0');

const jourNomme = (quand: string): number => JOURS.findIndex((j) => motsDe(quand).includes(j));

/** Lectures possibles de la phrase, la plus probable d'abord ; [] si elle ne se lit pas. */
export function joursDits(quand: string, aujourdhui: DateCalendaire, temps: TempsDicte | null): DateCalendaire[] {
  let t = motsDe(quand)
    .filter((m) => !PETITS_MOTS.has(m))
    .join(' ')
    .replace(MOMENT, '')
    .replace(/^premier /, '1 ');
  // « ce matin », « cet après-midi ».
  if (t === '' && MOMENT.test(motsDe(quand).join(' '))) return [aujourdhui];
  const jour = jourNomme(t);
  if (jour >= 0) t = t.split(' ').filter((m) => m !== JOURS[jour]).join(' ');
  const relatif = RELATIFS[t];
  if (relatif !== undefined) return [ajouterJours(aujourdhui, relatif)];
  const duree = /^(dans|il y) (\w+) (jours?|semaines?)$/.exec(t);
  const n = nombre(duree?.[2]);
  if (duree !== null && n !== null) return [ajouterJours(aujourdhui, (duree[1] === 'dans' ? 1 : -1) * enJours(n, duree[3] ?? ''))];
  const cetteAnnee = semaineIso(aujourdhui).annee;
  // Une semaine sans jour : son lundi ; la semaine en cours : aujourd'hui.
  const dansLaSemaine = (lundi: DateCalendaire): DateCalendaire => (jour < 0 && lundi === lundiDe(aujourdhui) ? aujourdhui : ajouterJours(lundi, Math.max(0, jour)));

  if (t === 'semaine') return [dansLaSemaine(lundiDe(aujourdhui))];
  if (/^semaine (prochaine|suivante)$/.test(t)) return [dansLaSemaine(ajouterJours(lundiDe(aujourdhui), 7))];
  if (/^semaine (derniere|passee|precedente)$/.test(t)) return [dansLaSemaine(ajouterJours(lundiDe(aujourdhui), -7))];

  const semaine = /^(?:semaine|s) ?(\d{1,2})(?: (\d{4}))?$/.exec(t);
  if (semaine !== null) {
    const numero = Number(semaine[1]);
    const annees = semaine[2] === undefined ? [cetteAnnee, cetteAnnee + 1, cetteAnnee - 1] : [Number(semaine[2])];
    return parTemps(annees.filter((a) => a >= 2000 && a <= 2100 && numero >= 1 && numero <= nombreSemainesIso(a)).map((a) => dansLaSemaine(lundiDeSemaine(a, numero))), aujourdhui, temps);
  }

  const mois = /^(\d{1,2})(?:er)? (\d{1,2}|[a-z]+)(?: (\d{4}))?$/.exec(t);
  if (mois !== null) {
    const m = /^\d/.test(mois[2] ?? '') ? Number(mois[2]) : MOIS.indexOf(mois[2] ?? '') + 1;
    const an = Number(aujourdhui.slice(0, 4));
    const annees = mois[3] === undefined ? [an, an + 1, an - 1] : [Number(mois[3])];
    return parTemps(annees.map((a) => `${String(a)}-${deux(m)}-${deux(Number(mois[1]))}`).filter((d): d is DateCalendaire => estDateValide(d)), aujourdhui, temps);
  }

  // « le 3 » : celui du mois, le dernier passé ou le prochain.
  const leJour = /^(\d{1,2})$/.exec(t);
  if (leJour !== null) return parQuantieme(Number(leJour[1]), aujourdhui, temps);

  if (jour < 0) return [];
  const ceJour = dansLaSemaine(lundiDe(aujourdhui));
  const avant = ecartEnJours(aujourdhui, ceJour) < 0 ? ceJour : ajouterJours(ceJour, -7);
  const apres = ecartEnJours(aujourdhui, ceJour) > 0 ? ceJour : ajouterJours(ceJour, 7);
  // « jeudi en huit », « en quinze » : une ou deux semaines après le prochain.
  if (t === 'huit' || t === 'quinze') return [ajouterJours(ceJour === aujourdhui ? ceJour : apres, t === 'huit' ? 7 : 14)];
  // « jeudi prochain » dit un lundi : celui de cette semaine, ou le suivant ? Les deux se disent.
  if (/^(prochain|suivant)$/.test(t)) return apres === ceJour ? [apres, ajouterJours(apres, 7)] : [apres];
  if (/^(dernier|passe)$/.test(t)) return avant === ceJour ? [avant, ajouterJours(avant, -7)] : [avant];
  if (t !== '') return [];
  // Le jour même : aujourd'hui, ou à une semaine d'ici.
  if (ceJour === aujourdhui) return temps === 'passe' ? [aujourdhui, avant] : [aujourdhui, apres];
  return temps === 'passe' ? [avant] : temps === 'futur' ? [apres] : [avant, apres];
}

function parQuantieme(jour: number, aujourdhui: DateCalendaire, temps: TempsDicte | null): DateCalendaire[] {
  const mois = Number(aujourdhui.slice(0, 4)) * 12 + Number(aujourdhui.slice(5, 7)) - 1;
  const dates = [-2, -1, 0, 1, 2].map((n) => `${String(Math.floor((mois + n) / 12))}-${deux(((mois + n) % 12) + 1)}-${deux(jour)}`).filter((d): d is DateCalendaire => estDateValide(d));
  const passee = dates.findLast((d) => d <= aujourdhui);
  const aVenir = dates.find((d) => d >= aujourdhui);
  return (temps === 'passe' ? [passee] : temps === 'futur' ? [aVenir] : [passee, aVenir]).filter((d) => d !== undefined);
}

/** Un moment sans jour précis (« ce week-end », « la semaine dernière ») : ses jours, à proposer ; null sinon. */
function joursImprecis(quand: string, aujourdhui: DateCalendaire, temps: TempsDicte | null): readonly DateCalendaire[] | null {
  if (jourNomme(quand) >= 0) return null;
  const mots = motsDe(quand);
  const lundi = lundiDe(aujourdhui);
  if (/\bweek ?end\b/.test(mots.join(' '))) {
    const samedi = ajouterJours(lundi, 5);
    const decalage = mots.includes('prochain') ? 7 : mots.includes('dernier') || (temps === 'passe' && samedi > aujourdhui) ? -7 : 0;
    return [ajouterJours(samedi, decalage), ajouterJours(samedi, decalage + 1)];
  }
  if (!mots.includes('semaine') || mots.includes('dans') || mots.includes('y') || temps === 'futur') return null;
  // Une semaine à venir se prévoit à son lundi ; une semaine passée ne dit pas quel jour c'était.
  const [seule, autre] = joursDits(quand, aujourdhui, temps);
  return seule === undefined || autre !== undefined || seule >= lundi ? null : [0, 1, 2, 3, 4, 5, 6].map((n) => ajouterJours(seule, n));
}

/** Une date sans année : la plus proche dans le sens du verbe ; sans temps, à venir d'abord. */
function parTemps(dates: readonly DateCalendaire[], aujourdhui: DateCalendaire, temps: TempsDicte | null): DateCalendaire[] {
  if (dates.length <= 1) return [...dates];
  const ecart = (d: DateCalendaire) => ecartEnJours(aujourdhui, d);
  const proches = [...dates].sort((a, b) => Math.abs(ecart(a)) - Math.abs(ecart(b)));
  const passee = proches.find((d) => ecart(d) <= 0);
  const aVenir = proches.find((d) => ecart(d) >= 0);
  const [premiere, seconde] = temps === 'passe' ? [passee, null] : temps === 'futur' ? [aVenir, null] : [proches[0], proches[0] === passee ? aVenir : null];
  // À venir mais la semaine de cette année est déjà passée : dit, pas décidé (cette année, l'an prochain).
  if (temps === 'futur' && passee !== undefined && passee !== aVenir && aVenir !== undefined && ecart(passee) > -183) return [passee, aVenir];
  return [premiere, seconde].filter((d): d is DateCalendaire => d !== undefined && d !== null);
}

export function dateDictee(q: QuandDicte, aujourdhui: DateCalendaire): DateDictee {
  // Une récolte ou un travail se dit au passé, sauf si le verbe dit le contraire : alors c'est signalé.
  const temps = q.temps ?? (q.dejaFait ? 'passe' : null);
  const quand = q.quand?.trim() ?? '';
  if (quand === '') {
    // « Il faudra planter des tomates » : à venir, mais quand ? Jamais « planté aujourd'hui ».
    if (temps === 'futur' && !q.dejaFait && q.decalageJours === null) return { date: aujourdhui, possibles: [aujourdhui], probleme: 'date_incomprise' };
    const date = ajouterJours(aujourdhui, q.decalageJours ?? 0);
    return juger([date], aujourdhui, q);
  }
  const imprecis = joursImprecis(quand, aujourdhui, temps);
  if (imprecis !== null) return { date: aujourdhui, possibles: imprecis, probleme: 'date_incomprise' };
  const lues = [...new Set(joursDits(quand, aujourdhui, temps))];
  const [premiere] = lues;
  if (premiere === undefined) return { date: aujourdhui, possibles: [aujourdhui], probleme: 'date_incomprise' };
  // « jeudi 9 avril » quand le 9 est un vendredi : la date et le jour se contredisent, rien n'est tranché.
  const jour = jourNomme(quand);
  const nomme = jour < 0 ? premiere : ajouterJours(lundiDe(premiere), jour);
  if (nomme !== premiere) return { date: premiere, possibles: [premiere, nomme], probleme: 'date_discordante' };
  // « demain » et « jeudi » rendus ensemble : d'accord, l'un départage l'autre ; sinon c'est signalé.
  if (q.decalageJours !== null) {
    const decalee = ajouterJours(aujourdhui, q.decalageJours);
    return lues.includes(decalee) ? juger([decalee], aujourdhui, q) : { date: decalee, possibles: [decalee, ...lues], probleme: 'date_discordante' };
  }
  return juger(lues, aujourdhui, q);
}

function juger(lues: readonly DateCalendaire[], aujourdhui: DateCalendaire, q: QuandDicte): DateDictee {
  const [date = aujourdhui] = lues;
  const ecart = ecartEnJours(aujourdhui, date);
  const possibles = lues;
  if (q.dejaFait && ecart > 0) return { date, possibles: [aujourdhui], probleme: 'date_future' };
  if (!q.dejaFait && q.temps === 'futur' && ecart < 0) return { date, possibles: lues.length > 1 ? [...lues].reverse() : [aujourdhui], probleme: 'date_passee' };
  return { date, possibles, probleme: lues.length > 1 ? 'date_ambigue' : null };
}

/** Lundi de la semaine `n` semaines après celle de `date` (première semaine libre). */
export const lundiApres = (date: DateCalendaire, n: number): DateCalendaire => dateDepuisJourAbsolu(jourAbsolu(lundiDe(date)) + 7 * n);
