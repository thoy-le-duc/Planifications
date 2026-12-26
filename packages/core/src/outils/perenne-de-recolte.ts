/**
 * T161 — la culture d'une récolte sans série ni campagne (pérenne sans campagne, notée au pavé) : la
 * pérenne en place sur ses planches ce jour-là. UNE règle pour la voix, MCP et (T178) l'historique, la 3D,
 * la saisie refusée, la date et la suppression d'une plantation, au téléphone comme sur le serveur ; deux
 * espèces possibles ou aucune planche : rien n'est deviné.
 */
import { ajouterJours, type DateCalendaire } from '../dates/index.ts';
import { listeTextes, texte, texteOuNul, type LecteurOutils, type LigneOutil } from './donnees.ts';

export type { LigneOutil } from './donnees.ts';

export interface CultureDeduite {
  readonly especeId: string;
  /** Null aussi quand les planches portent plusieurs variétés de l'espèce. */
  readonly varieteId: string | null;
}

const debut = (o: LigneOutil): string => texteOuNul(o.reel_du) ?? texte(o.prevu_du);
const fin = (o: LigneOutil): string => texteOuNul(o.reel_au) ?? texte(o.prevu_au);

/** Les occupations de pérennes en place ce jour-là sur ces planches. `occupations` : lignes de `LecteurOutils.occupations`. */
export function perennesDesPlanches<L extends LigneOutil>(date: string, planches: readonly string[], occupations: readonly L[]): readonly L[] {
  const vises = new Set(planches.map((p) => p.toLowerCase()));
  // Jour de l'arrachage compris : récoltée le matin, arrachée le soir.
  return occupations.filter((o) => texteOuNul(o.plantation_id) !== null && vises.has(texte(o.emplacement_id).toLowerCase()) && debut(o) <= date && date <= fin(o));
}

export function cultureDesPlanches(date: string, planches: readonly string[], occupations: readonly LigneOutil[]): CultureDeduite | null {
  const enPlace = perennesDesPlanches(date, planches, occupations);
  const especes = new Set(enPlace.map((o) => texteOuNul(o.espece_id)));
  const [especeId] = especes;
  if (especes.size !== 1 || especeId === null || especeId === undefined) return null;
  const varietes = new Set(enPlace.map((o) => texteOuNul(o.variete_id)));
  return { especeId, varieteId: varietes.size === 1 ? ([...varietes][0] ?? null) : null };
}

/** Une récolte qui ne dit ni série ni campagne. */
export const sansCulture = (l: LigneOutil): boolean => texteOuNul(l.serie_id) === null && texteOuNul(l.campagne_id) === null;

/** Les récoltes, avec `espece_id` et `variete_id` déduits pour celles qui ne disent que leurs planches. */
export async function completerRecoltes(recoltes: readonly LigneOutil[], lecteur: Pick<LecteurOutils, 'occupations'>): Promise<readonly LigneOutil[]> {
  const aDeduire = recoltes.filter((l) => sansCulture(l) && listeTextes(l.emplacement_ids).length > 0);
  if (aDeduire.length === 0) return recoltes;
  const dates = aDeduire.map((l) => texte(l.date)).sort();
  // La veille : une occupation finie le jour de la récolte doit être lue aussi.
  const occupations = await lecteur.occupations({ emplacementIds: [...new Set(aDeduire.flatMap((l) => listeTextes(l.emplacement_ids)))], du: ajouterJours((dates[0] ?? '') as DateCalendaire, -1), au: dates.at(-1) ?? null });
  return recoltes.map((l) => {
    const c = sansCulture(l) ? cultureDesPlanches(texte(l.date), listeTextes(l.emplacement_ids), occupations) : null;
    return c === null ? l : { ...l, espece_id: c.especeId, variete_id: c.varieteId };
  });
}

/** Les occupations rangées par planche : nommer des milliers de récoltes sans relire toute la ferme pour chacune (T178). */
export function parPlanche<L extends LigneOutil>(occupations: readonly L[]): (planches: readonly string[]) => readonly L[] {
  const index = new Map<string, L[]>();
  for (const o of occupations) {
    const planche = texte(o.emplacement_id).toLowerCase();
    const siennes = index.get(planche);
    if (siennes === undefined) index.set(planche, [o]);
    else siennes.push(o);
  }
  return (planches) => [...new Set(planches.map((p) => p.toLowerCase()))].flatMap((p) => index.get(p) ?? []);
}

/** Une récolte sans série ni campagne qu'un geste sur une plantation concerne. */
export interface RecolteJugee {
  readonly id: string;
  readonly date: string;
  /** L'espèce à laquelle elle reviendra après le geste ; null : aucune, ou plusieurs possibles. */
  readonly especeId: string | null;
}

/** Ce que devient, après le geste, chaque récolte des planches qu'il change. */
export interface JugementRecoltes {
  /** Une de ses planches n'aurait plus aucune pérenne ce jour-là : le geste est refusé. */
  readonly perdues: readonly RecolteJugee[];
  /** Une autre pérenne était en place aussi : la récolte lui reste. */
  readonly gardees: readonly RecolteJugee[];
}

/**
 * T178 — LA règle pour supprimer une plantation, changer sa date ou celle de son arrachage, au téléphone comme
 * sur le serveur : après le geste, chaque récolte en vigueur a encore une culture. Seules les planches que le
 * geste découvre ce jour-là comptent : une récolte qui n'avait déjà plus de culture ne bloque rien. Ni
 * horloge, ni date de saisie : une plantation ajoutée par erreur sur la planche d'une autre se retire toujours.
 *
 * `recoltes` : en vigueur, sans série ni campagne ; id, date, emplacement_ids (texte JSON). `avant` : les
 * occupations changées par le geste, telles qu'elles étaient. `apres` : toutes celles des pérennes non
 * supprimées de ces planches, telles que le geste les laisse.
 */
export function recoltesDePlantation(recoltes: readonly LigneOutil[], avant: readonly LigneOutil[], apres: readonly LigneOutil[]): JugementRecoltes {
  const [surAvant, surApres] = [parPlanche(avant), parPlanche(apres)];
  const planche = (o: LigneOutil): string => texte(o.emplacement_id).toLowerCase();
  const perdues: RecolteJugee[] = [];
  const gardees: RecolteJugee[] = [];
  for (const r of recoltes) {
    const date = texte(r.date);
    const planches = listeTextes(r.emplacement_ids);
    const quittees = perennesDesPlanches(date, planches, surAvant(planches));
    if (quittees.length === 0) continue;
    const restent = perennesDesPlanches(date, planches, surApres(planches));
    // Elle est toujours là ce jour-là, sur les mêmes planches : rien ne change pour cette récolte.
    if (quittees.every((q) => restent.some((o) => o.plantation_id === q.plantation_id && planche(o) === planche(q)))) continue;
    const jugee = { id: texte(r.id), date, especeId: cultureDesPlanches(date, planches, restent)?.especeId ?? null };
    (quittees.every((q) => restent.some((o) => planche(o) === planche(q))) ? gardees : perdues).push(jugee);
  }
  return { perdues, gardees };
}
