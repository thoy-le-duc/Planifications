/**
 * T161 — la culture d'une récolte sans série ni campagne (pérenne sans campagne, notée au pavé) : la
 * pérenne en place sur ses planches ce jour-là. UNE règle pour la voix, MCP et (T178) l'historique, la 3D,
 * la saisie refusée, la date et la suppression d'une plantation, au téléphone comme sur le serveur ; deux
 * espèces possibles ou aucune planche : rien n'est deviné.
 */
import { ajouterJours, type DateCalendaire } from '../dates/index.ts';
import { listeTextes, texte, texteOuNul, type LecteurOutils, type LigneOutil } from './donnees.ts';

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

/** Une récolte sans série ni campagne qui est, ou peut être, celle d'une plantation. */
export interface RecolteDePlantation {
  readonly id: string;
  readonly date: string;
  /** Une autre espèce pérenne était aussi sur la planche ce jour-là : elle est peut-être la sienne. */
  readonly partagee: boolean;
  /** Le dernier jour où elle a pu être plantée d'après cette récolte ; null : la récolte n'en dit rien. */
  readonly planteeAuPlusTard: string | null;
}

/**
 * T178 — les récoltes en vigueur, sans série ni campagne, qui comptent pour cette plantation : sur une de ses
 * planches, de sa date de plantation au jour de son arrachage. Au moindre doute, elles comptent. La même
 * réponse décide au téléphone et sur le serveur si elle se supprime et si sa date se corrige.
 *
 * Plantée « en 2019 », sans le jour : une récolte de 2019 a pu avoir lieu avant ou après la plantation. Elle
 * n'empêche qu'une plantation d'une année suivante, et rien du tout quand une autre pérenne, arrachée la même
 * année et pas après elle, était encore là : c'est la récolte de l'ancienne culture.
 *
 * `plantation` : id, espece_id, date_plantation (AVANT correction), precision_date. `recoltes` : id, date,
 * emplacement_ids (texte JSON). `occupations` : toutes celles des pérennes sur ses planches, elle comprise.
 */
export function recoltesDePlantation(plantation: LigneOutil, recoltes: readonly LigneOutil[], occupations: readonly LigneOutil[]): readonly RecolteDePlantation[] {
  const plantee = texte(plantation.date_plantation);
  const finDAnnee = `${plantee.slice(0, 4)}-12-31`;
  // Sa date fait foi : dans un lot, ses planches portent parfois déjà la date corrigée.
  const siennes = occupations.filter((o) => o.plantation_id === plantation.id).map((o) => ({ ...o, prevu_du: plantee, reel_du: plantee }));
  const autres = occupations.filter((o) => o.plantation_id !== plantation.id);
  return recoltes.flatMap((r): RecolteDePlantation[] => {
    const date = texte(r.date);
    const planches = listeTextes(r.emplacement_ids);
    const [sienne] = perennesDesPlanches(date, planches, siennes);
    if (sienne === undefined) return [];
    const voisines = perennesDesPlanches(date, planches, autres);
    const anneeSeule = plantation.precision_date === 'annee' && date <= finDAnnee;
    const ancienne = anneeSeule && voisines.some((o) => fin(o) <= finDAnnee && fin(o) < fin(sienne));
    return [
      {
        id: texte(r.id),
        date,
        partagee: voisines.some((o) => o.espece_id !== plantation.espece_id),
        planteeAuPlusTard: ancienne ? null : anneeSeule ? finDAnnee : date,
      },
    ];
  });
}
