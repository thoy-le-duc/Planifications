/**
 * T120 — le temps de la 3D, lu en mois : « avril 2027 · S15 », aller à un mois, passer d'une
 * saison à l'autre. Pur : des dates 'AAAA-MM-JJ' et les saisons de la ferme.
 */
import { ajouterJours, lundiDeSemaine, semaineIso, type DateCalendaire } from '@planif/core';
import type { SaisonPlan } from '../plan/calculs.ts';

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const plus = (date: string, jours: number): string => ajouterJours(date as DateCalendaire, jours);

/** Le mois ('AAAA-MM') d'une semaine : celui de son jeudi, comme l'année ISO. */
export function moisDeSemaine(lundi: string): string {
  return plus(lundi, 3).slice(0, 7);
}

/** '2027-04' → 'avril 2027'. */
export function libelleMois(mois: string): string {
  return `${MOIS[Number(mois.slice(5, 7)) - 1] ?? ''} ${mois.slice(0, 4)}`;
}

export function libelleTemps(lundi: string, semaine: string): string {
  return `${libelleMois(moisDeSemaine(lundi))} · ${semaine}`;
}

/** '2027-04' → '2027-05'. */
function moisSuivant(mois: string): string {
  const a = Number(mois.slice(0, 4));
  const m = Number(mois.slice(5, 7));
  return m === 12 ? `${String(a + 1)}-01` : `${String(a)}-${String(m + 1).padStart(2, '0')}`;
}

/** Premier et dernier jour du mois, compris. */
export function bornesDuMois(mois: string): { readonly du: DateCalendaire; readonly au: DateCalendaire } {
  const du = `${mois}-01` as DateCalendaire;
  return { du, au: ajouterJours(`${moisSuivant(mois)}-01` as DateCalendaire, -1) };
}

/** Le lundi de la première semaine du mois : celle de son premier jeudi (convention ISO). */
function premierLundi(mois: string): DateCalendaire {
  const { annee, semaine } = semaineIso(`${mois}-01` as DateCalendaire);
  const lundi = lundiDeSemaine(annee, semaine);
  return moisDeSemaine(lundi) === mois ? lundi : ajouterJours(lundi, 7);
}

/** Les semaines d'un mois, entières : du lundi de la première au dimanche de la dernière. */
export function periodeDuMois(mois: string): { readonly du: DateCalendaire; readonly au: DateCalendaire } {
  return { du: premierLundi(mois), au: ajouterJours(premierLundi(moisSuivant(mois)), -1) };
}

/** La saison qui a la semaine de ce lundi : celle d'abord ouverte, sinon celle du jeudi, sinon une qui la touche. */
function saisonDeSemaine(saisons: readonly SaisonPlan[], courante: string, lundi: string): SaisonPlan | null {
  const dimanche = plus(lundi, 6);
  const jeudi = plus(lundi, 3);
  const touchees = saisons.filter((s) => s.debut <= dimanche && s.fin >= lundi);
  return touchees.find((s) => s.id === courante) ?? touchees.find((s) => s.debut <= jeudi && jeudi <= s.fin) ?? touchees[0] ?? null;
}

export type Voisine =
  | { readonly sorte: 'semaine'; readonly saisonId: string; readonly lundi: string }
  /** Aucune saison n'a cette semaine : `annee` est celle qui manque. */
  | { readonly sorte: 'absente'; readonly annee: string };

/** La semaine d'à côté ; passé le bord de la saison ouverte, celle de la saison qui la contient. */
export function semaineVoisine(saisons: readonly SaisonPlan[], courante: string, lundis: readonly string[], rang: number, sens: 1 | -1): Voisine {
  const ici = lundis[rang + sens];
  if (ici !== undefined) return { sorte: 'semaine', saisonId: courante, lundi: ici };
  const bord = lundis[rang] ?? '';
  const lundi = plus(bord, 7 * sens);
  const autres = saisons.filter((s) => s.id !== courante);
  const saison = saisonDeSemaine(autres, courante, lundi);
  if (saison !== null) return { sorte: 'semaine', saisonId: saison.id, lundi };
  // Saisons non jointives (mars à octobre) : la suivante s'ouvre à son début, la précédente à sa fin.
  const loin = autres.filter((s) => (sens === 1 ? s.debut > bord : s.fin < bord)).sort((a, b) => sens * a.debut.localeCompare(b.debut))[0];
  if (loin !== undefined) {
    const { annee, semaine } = semaineIso((sens === 1 ? loin.debut : loin.fin) as DateCalendaire);
    return { sorte: 'semaine', saisonId: loin.id, lundi: lundiDeSemaine(annee, semaine) };
  }
  // L'année qui manque : celle de la semaine d'à côté, ou la suivante si elle a déjà sa saison.
  const annee = Number(plus(lundi, 3).slice(0, 4));
  return { sorte: 'absente', annee: String(saisons.some((s) => s.debut.startsWith(String(annee))) ? annee + sens : annee) };
}

/** Indice de la semaine de ce lundi ; hors de la saison, la plus proche. */
export function indexDuLundi(lundis: readonly string[], lundi: string): number {
  const i = lundis.findIndex((l) => l >= lundi);
  return i === -1 ? Math.max(0, lundis.length - 1) : i;
}

/** Tous les mois des saisons, dans l'ordre, sans doublon. */
export function moisDesSaisons(saisons: readonly SaisonPlan[]): string[] {
  const mois = new Set<string>();
  for (const s of saisons) for (let m = s.debut.slice(0, 7); m <= s.fin.slice(0, 7); m = moisSuivant(m)) mois.add(m);
  return [...mois].sort();
}

/** La première semaine du mois (le premier jeudi) et la saison qui l'a ; `null` sans saison. */
export function allerAuMois(saisons: readonly SaisonPlan[], courante: string, mois: string): { readonly saisonId: string; readonly lundi: string } | null {
  const { du, au } = bornesDuMois(mois);
  const quinze = `${mois}-15`;
  const avec = saisons.filter((s) => s.debut <= au && s.fin >= du);
  const saison = avec.find((s) => s.id === courante && s.debut <= quinze && quinze <= s.fin) ?? avec.find((s) => s.debut <= quinze && quinze <= s.fin) ?? avec[0];
  if (saison === undefined) return null;
  const lundi = premierLundi(mois);
  return { saisonId: saison.id, lundi };
}
