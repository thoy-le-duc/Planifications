/**
 * T143 — la période que dit une question (« la semaine prochaine », « ce mois-ci », « le 15 juin »), en
 * jours, bornes comprises. Ce qui se lit de deux façons ne se lit pas : la question est reposée, jamais
 * « aujourd'hui » par défaut. Les jours dits se lisent comme ceux de la dictée (../dictee/dates.ts).
 */
import { ajouterJours, lundiDeSemaine, nombreSemainesIso, semaineIso, ecartEnJours, type DateCalendaire } from '../dates/index.ts';
import { dateDictee, joursDits, MOIS, type TempsDicte } from '../dictee/dates.ts';
import { motsDe } from '../dictee/noms.ts';

export interface Periode {
  readonly du: DateCalendaire;
  readonly au: DateCalendaire;
}

const deux = (n: number): string => String(n).padStart(2, '0');

/** Le mois `n` (0 : janvier de l'an 0), du premier au dernier jour. */
function mois(n: number): Periode {
  const jour = (m: number) => `${String(Math.floor(m / 12)).padStart(4, '0')}-${deux((m % 12) + 1)}-01` as DateCalendaire;
  return { du: jour(n), au: ajouterJours(jour(n + 1), -1) };
}

/**
 * Une date sans année. 'passe' (récolté) : la dernière commencée ; 'futur' (prévoir) : la prochaine qui n'est
 * pas finie ; sans sens, la plus proche d'aujourd'hui.
 */
function choisir(periodes: readonly Periode[], aujourdhui: DateCalendaire, temps: TempsDicte | null): Periode | null {
  const ecart = (p: Periode) => (p.du <= aujourdhui && aujourdhui <= p.au ? 0 : Math.min(Math.abs(ecartEnJours(aujourdhui, p.du)), Math.abs(ecartEnJours(aujourdhui, p.au))));
  const possibles = temps === 'passe' ? periodes.filter((p) => p.du <= aujourdhui) : temps === 'futur' && periodes.length > 1 ? periodes.filter((p) => p.au >= aujourdhui) : periodes;
  return [...possibles].sort((a, b) => ecart(a) - ecart(b))[0] ?? null;
}

const DEMANDES = new Set(['ce', 'cette', 'la', 'le', 'l', 'en', 'de', 'du', 'des', 'd', 'pour', 'sur', 'pendant', 'mois', 'ci', 'cours', 'an', 'annee', 'semaine', 'week', 'end', 'weekend']);
/** −1 : dernier ; 0 : celui-ci ; 1 : prochain ; null : autre chose est dit. */
function decalage(mots: readonly string[]): number | null {
  const reste = mots.filter((m) => !DEMANDES.has(m)).join(' ');
  if (reste === '') return 0;
  if (/^(prochaine?|suivante?|qui vient)$/.test(reste)) return 1;
  return /^(dernier|derniere|passee?|precedente?)$/.test(reste) ? -1 : null;
}

export function periodeDite(quand: string | null | undefined, aujourdhui: string, temps: TempsDicte | null = null): Periode | null {
  const jour = aujourdhui as DateCalendaire;
  const mots = motsDe(quand ?? '');
  if ((quand ?? '').trim() === '') return { du: jour, au: jour };
  const phrase = mots.join(' ');
  const annee = Number(jour.slice(0, 4));
  const ceMois = annee * 12 + Number(jour.slice(5, 7)) - 1;
  const iso = semaineIso(jour);
  const semaineDuLundi = (lundi: DateCalendaire): Periode => ({ du: lundi, au: ajouterJours(lundi, 6) });

  const numero = /^(?:en |la )?(?:semaine|s) ?(\d{1,2})(?: (\d{4}))?$/.exec(phrase);
  if (numero !== null) {
    const n = Number(numero[1]);
    const annees = numero[2] === undefined ? [iso.annee, iso.annee + 1, iso.annee - 1] : [Number(numero[2])];
    return choisir(annees.filter((a) => a >= 2000 && a <= 2100 && n >= 1 && n <= nombreSemainesIso(a)).map((a) => semaineDuLundi(lundiDeSemaine(a, n))), jour, temps);
  }
  const sorte = mots.includes('week') || mots.includes('weekend') ? 'week-end' : mots.includes('semaine') ? 'semaine' : mots.includes('mois') ? 'mois' : mots.includes('annee') || mots.includes('an') ? 'annee' : null;
  if (sorte !== null) {
    const n = decalage(mots);
    if (n !== null) {
      const lundi = ajouterJours(lundiDeSemaine(iso.annee, iso.semaine), 7 * n);
      if (sorte === 'semaine') return semaineDuLundi(lundi);
      if (sorte === 'week-end') return { du: ajouterJours(lundi, 5), au: ajouterJours(lundi, 6) };
      if (sorte === 'mois') return mois(ceMois + n);
      return { du: `${String(annee + n)}-01-01` as DateCalendaire, au: `${String(annee + n)}-12-31` as DateCalendaire };
    }
  }
  const nomme = new RegExp(`^(?:en |au mois de |au mois d |mois de |mois d )?(${MOIS.join('|')})(?: (20\\d{2}))?$`).exec(phrase);
  if (nomme !== null) {
    const m = MOIS.indexOf(nomme[1] ?? '');
    return choisir((nomme[2] === undefined ? [annee, annee + 1, annee - 1] : [Number(nomme[2])]).map((a) => mois(a * 12 + m)), jour, temps);
  }

  const dit = quand ?? '';
  if (dateDictee({ quand: dit, decalageJours: null, temps, dejaFait: false }, jour).probleme === 'date_discordante') return null;
  // « le 15 juin » : le plus proche, ou le prochain ; « jeudi », « le 3 » : selon le sens de la question, sinon à redire.
  const date = /\d{1,2}(er)? (\d{1,2}|[a-z]+)/.test(phrase) && !/\bjours?\b|\bsemaines?\b/.test(phrase);
  const lus = [...new Set(joursDits(dit, jour, temps))].filter((d, _, tous) => !(date && temps === 'futur' && tous.length > 1 && d < jour));
  const [premier] = lus;
  if (premier === undefined) return null;
  const retenu = lus.length === 1 || date ? premier : lus.includes(jour) ? jour : null;
  return retenu === null ? null : { du: retenu, au: retenu };
}
