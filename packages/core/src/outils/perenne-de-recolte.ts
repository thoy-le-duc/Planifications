/**
 * T161 — la culture d'une récolte sans série ni campagne (pérenne sans campagne, notée au pavé) : la
 * pérenne en place sur ses planches ce jour-là. UNE règle pour la voix et MCP ; deux espèces
 * possibles ou aucune planche : rien n'est deviné.
 */
import { ajouterJours, type DateCalendaire } from '../dates/index.ts';
import { listeTextes, texte, texteOuNul, type LecteurOutils, type LigneOutil } from './donnees.ts';

export interface CultureDeduite {
  readonly especeId: string;
  /** Null aussi quand les planches portent plusieurs variétés de l'espèce. */
  readonly varieteId: string | null;
}

/** `occupations` : lignes de `LecteurOutils.occupations`. */
export function cultureDesPlanches(date: string, planches: readonly string[], occupations: readonly LigneOutil[]): CultureDeduite | null {
  const vises = new Set(planches.map((p) => p.toLowerCase()));
  const enPlace = occupations.filter(
    (o) =>
      texteOuNul(o.plantation_id) !== null &&
      vises.has(texte(o.emplacement_id).toLowerCase()) &&
      (texteOuNul(o.reel_du) ?? texte(o.prevu_du)) <= date &&
      // Jour de l'arrachage compris : récoltée le matin, arrachée le soir.
      date <= (texteOuNul(o.reel_au) ?? texte(o.prevu_au)),
  );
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
