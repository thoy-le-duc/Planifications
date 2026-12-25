/**
 * T119 — les besoins d'une série déjà planifiée (graines, grammes, plants), lus pour la fiche d'une
 * planche dans la 3D. La MÊME fonction que le formulaire (./calculs.ts, T05) sur les mêmes entrées :
 * rien n'est recalculé autrement. Ce qui manque dans la bibliothèque est nommé, jamais inventé.
 */
import type { PorteDonnees } from '@planif/sync';
import { besoins, enContenants, modeDe, objetJson, sommeLongueurs, type BesoinAffiche, type VarieteLue } from './calculs.ts';
import { lireVarieteDeSerie, type LigneLocale } from './donnees.ts';

export interface BesoinsDeSerie {
  readonly besoins: readonly BesoinAffiche[];
  /** Phrases prêtes à afficher : la donnée qui manque et ce qu'elle empêche. */
  readonly manques: readonly string[];
  /** Planches (ou gouttières) de la série : les besoins valent pour toutes. */
  readonly nbEmplacements: number;
}

const DENSITE_INCOMPLETE = 'Aucun besoin calculé : la densité de l’itinéraire est incomplète.';

/** Les graines comptées tiennent-elles compte du taux de germination ? (ni au mètre, ni à la volée, ni plants achetés) */
export function compteLaGermination(parametres: Readonly<Record<string, unknown>> | null): boolean {
  const mode = modeDe(parametres);
  const facon = (parametres?.densite as { readonly facon?: unknown } | null | undefined)?.facon;
  return mode === 'plant_maison' || (mode === 'semis_direct' && facon !== 'metre_lineaire' && facon !== 'volee');
}

/** Ce qui manque pour calculer les besoins d'un itinéraire (instantané de la série) et de sa variété. */
export function donneesManquantes(parametres: Readonly<Record<string, unknown>> | null, variete: VarieteLue | undefined): readonly string[] {
  const mode = modeDe(parametres);
  if (parametres === null || mode === null) return ['Itinéraire illisible : les besoins ne se calculent pas.'];
  const densite = parametres.densite as { readonly facon?: unknown } | null | undefined;
  // Plants achetés : aucune graine. Semis à la volée : la dose est en grammes, ni graines ni poids de mille graines.
  if (mode === 'plant_achete' || (mode === 'semis_direct' && densite?.facon === 'volee')) return [];
  const germine = compteLaGermination(parametres);
  if (variete === undefined) return [`Aucune variété choisie : pas de poids de semences${germine ? ', germination comptée à 100 %' : ''}.`];
  const manques: string[] = [];
  if (variete.pmgG === null) manques.push(`Poids de mille graines non renseigné pour ${variete.nom} : pas de poids de semences.`);
  if (germine && variete.germination === null) manques.push(`Taux de germination non renseigné pour ${variete.nom} : compté à 100 %.`);
  return manques;
}

/** L'étendue d'une série d'après ses occupations (avec la sorte de leur emplacement) : comme le formulaire, des pains en contenants, sinon des centimètres de planche. */
export function etendueDe(parametres: Readonly<Record<string, unknown>> | null, occupations: readonly LigneLocale[]): number {
  const quantites = (gouttiere: boolean): number[] =>
    occupations.flatMap((o) => {
      const q = o.longueur_m ?? o.nombre_places;
      return (o.sorte === 'gouttiere') === gouttiere && typeof q === 'number' && q > 0 ? [q] : [];
    });
  return enContenants(parametres) ? quantites(true).reduce((t, n) => t + n, 0) : Math.round(sommeLongueurs(quantites(false)) * 100);
}

export async function lireBesoinsSerie(porte: PorteDonnees, serieId: string): Promise<BesoinsDeSerie | null> {
  const [series, occupations, variete] = await Promise.all([
    porte.lire<LigneLocale>('SELECT parametres FROM serie WHERE id = ? AND supprime_le IS NULL', [serieId]),
    porte.lire<LigneLocale>(
      'SELECT o.emplacement_id, o.longueur_m, o.nombre_places, e.sorte FROM occupation o LEFT JOIN emplacement e ON e.id = o.emplacement_id WHERE o.serie_id = ? AND o.supprime_le IS NULL',
      [serieId],
    ),
    lireVarieteDeSerie(porte, serieId),
  ]);
  const serie = series[0];
  if (serie === undefined) return null;
  const parametres = objetJson(typeof serie.parametres === 'string' ? serie.parametres : null);
  const etendue = etendueDe(parametres, occupations);
  const liste = parametres === null ? [] : besoins(parametres, variete ?? undefined, etendue);
  const manques = donneesManquantes(parametres, variete ?? undefined);
  return {
    besoins: liste,
    manques: liste.length === 0 ? [DENSITE_INCOMPLETE, ...manques] : manques,
    nbEmplacements: new Set(occupations.map((o) => o.emplacement_id)).size,
  };
}
