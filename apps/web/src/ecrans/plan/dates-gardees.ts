/**
 * T157 — les dates réelles du dernier plan complet montré, gardées sur le téléphone (localStorage) : au lancement
 * suivant, Planches les montre sans relire le journal, qui vient juste après et corrige s'il a changé. Mêmes règles
 * que l'instantané (./instantane.ts) : jamais d'un autre utilisateur ni d'une autre ferme, tout est vérifié, ignoré au
 * moindre doute, effacé à la déconnexion et avec une ferme quittée. Sans elles, les dates de l'instantané ; sans lui,
 * les dates prévues.
 */
import { lireSession } from '../../connexion/session.ts';
import type { DatesConnues, LignePlan, Plan } from './calculs.ts';
import { cleDatesPlan } from './cle-instantane.ts';
import { lireInstantanePlan, type StockageInstantane } from './instantane.ts';

const VERSION = 1;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const estDate = (x: unknown): x is string => typeof x === 'string' && DATE.test(x);
type DatesDUneBarre = DatesConnues extends ReadonlyMap<string, infer D> ? D : never;

const datesDe = (lignes: readonly LignePlan[]): Map<string, DatesDUneBarre> =>
  new Map(lignes.flatMap((l) => (l.sorte === 'emplacement' ? [...l.barres, ...(l.encore === undefined ? [] : [l.encore])].flatMap((b) => (b.serieId === null ? [] : [[b.occupationId, b] as const])) : [])));

/** [occupation, début, fin, en place, peut-être encore là, arrachée le, saisie de l'arrachage] ; vide : absent. */
type Rangee = readonly [string, string, string, 0 | 1, 0 | 1, string, string];

function deRangee(x: unknown): readonly [string, DatesDUneBarre] | null {
  if (!Array.isArray(x)) return null;
  const [id, du, au, reel, aVerifier, arracheeLe, arrachageId] = x as readonly unknown[];
  if (typeof id !== 'string' || !estDate(du) || !(au === '' || estDate(au)) || !(arracheeLe === '' || estDate(arracheeLe)) || typeof arrachageId !== 'string') return null;
  return [id, { du, au: au === '' ? null : au, etat: reel === 1 ? 'reel' : 'prevu', ...(aVerifier === 1 ? { aVerifier: true as const } : {}), ...(arracheeLe === '' ? {} : { arracheeLe }), ...(arrachageId === '' ? {} : { arrachageId }) }];
}

/** Garde les dates de ce plan complet ; seulement pour la session rangée. Stockage plein ou refusé : rien. */
export function garderDates(stockage: StockageInstantane, ids: { readonly utilisateurId: string; readonly fermeId: string }, plan: Plan): void {
  try {
    if (lireSession(stockage)?.utilisateurId !== ids.utilisateurId) return;
    const dates = [...datesDe(plan.lignes)].map(([id, b]): Rangee => [id, b.du, b.au ?? '', b.etat === 'reel' ? 1 : 0, b.aVerifier === true ? 1 : 0, b.arracheeLe ?? '', b.arrachageId ?? '']);
    stockage.setItem(cleDatesPlan(ids.utilisateurId), JSON.stringify({ version: VERSION, ...ids, dates }));
  } catch {
    try {
      stockage.removeItem(cleDatesPlan(ids.utilisateurId));
    } catch {
      // Refusé : rien de lisible à retirer.
    }
  }
}

/** Les dernières dates montrées de cette ferme à l'utilisateur de la session ; vide s'il n'y en a pas. Ne lève jamais. */
export function dernieresDates(stockage: StockageInstantane | null, fermeId: string): DatesConnues {
  if (stockage === null) return new Map();
  try {
    const utilisateurId = lireSession(stockage)?.utilisateurId;
    if (utilisateurId === undefined) return new Map();
    const lu = JSON.parse(stockage.getItem(cleDatesPlan(utilisateurId)) ?? 'null') as Readonly<Record<string, unknown>> | null;
    if (lu !== null && lu.version === VERSION && lu.utilisateurId === utilisateurId && lu.fermeId === fermeId && Array.isArray(lu.dates)) {
      const dates = (lu.dates as readonly unknown[]).map(deRangee);
      if (!dates.includes(null)) return new Map(dates.filter((d) => d !== null));
    }
    return datesDe(lireInstantanePlan(stockage, { utilisateurId, fermeId })?.plan.lignes ?? []);
  } catch {
    return new Map();
  }
}
