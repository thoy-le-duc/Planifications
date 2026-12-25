/**
 * T152 — ce qu'il faut pour déclarer des planches hors-sol : les emplacements de la ferme, ce qui les
 * occupe, les séries, et les itinéraires (d'où viennent « plants par pain » et, au retour, la densité au sol). Lu en
 * ordre, pour servir aussi DANS la transaction d'écriture (la ferme a pu changer entre-temps).
 */
import type { Emplacement, Occupation } from '@planif/core';
import { objetJson } from '../serie/calculs.ts';
import { versEmplacement, versOccupation, type LigneLocale } from '../plan/calculs.ts';

export type Lire = <T>(sql: string, parametres?: readonly unknown[]) => Promise<T[]>;

export interface PlancheLue {
  readonly emplacement: Emplacement;
  readonly supprimee: boolean;
  readonly enService: boolean;
  readonly nomZone: string;
  /** Les colonnes que la déclaration change. */
  readonly avant: LigneLocale;
  /** L'ancien nombre de places d'une gouttière (T51) : il s'efface avec elle. */
  readonly anciennesPlaces: number | null;
}

export interface OccupationLue {
  readonly occupation: Occupation;
  /** « Fraise Gariguette ». */
  readonly libelle: string;
  readonly especeId: string;
  readonly nomEspece: string;
  readonly varieteId: string | null;
  readonly avant: LigneLocale;
}

export interface ItineraireLu {
  readonly id: string;
  readonly nom: string;
  readonly mode: string;
  readonly deLaFerme: boolean;
  readonly especeId: string;
  readonly nomEspece: string;
  readonly varieteId: string | null;
  /** Comptée en pains, ou au sol. */
  readonly densite: Densite;
}
export type Densite = Readonly<Record<string, unknown>>;

export interface DonneesHorsSol {
  readonly planches: ReadonlyMap<string, PlancheLue>;
  /** Non supprimées, dans l'ordre des dates. */
  readonly occupations: readonly OccupationLue[];
  readonly series: ReadonlyMap<string, LigneLocale>;
  readonly itineraires: readonly ItineraireLu[];
}

const texte = (v: unknown): string => (typeof v === 'string' ? v : '');
const texteOuNul = (v: unknown): string | null => (typeof v === 'string' ? v : null);

const densiteDe = (parametres: Readonly<Record<string, unknown>> | null): Densite | null => {
  const d = parametres?.densite;
  return typeof d === 'object' && d !== null ? (d as Densite) : null;
};
export const estEnPains = (d: Densite): boolean => d.facon === 'contenants';
/** La densité au sol (écartement, mètre linéaire, volée) d'un instantané ; null s'il se compte en pains. */
export function densiteAuSol(parametres: Readonly<Record<string, unknown>> | null): Densite | null {
  const d = densiteDe(parametres);
  return d === null || estEnPains(d) ? null : d;
}
/** La densité comptée en pains d'un instantané ou d'un itinéraire ; null s'il se compte autrement. */
export function densiteEnPains(parametres: Readonly<Record<string, unknown>> | null): Densite | null {
  const d = densiteDe(parametres);
  return d !== null && estEnPains(d) ? d : null;
}

export async function lireHorsSol(lire: Lire, fermeId: string, aujourdhui: string): Promise<DonneesHorsSol> {
  const zones = new Map((await lire<LigneLocale>('SELECT id, nom FROM zone WHERE ferme_id = ?', [fermeId])).map((z) => [texte(z.id), texte(z.nom)]));
  const planches = new Map(
    (await lire<LigneLocale>('SELECT * FROM emplacement WHERE ferme_id = ?', [fermeId])).map((l) => [
      texte(l.id),
      {
        emplacement: versEmplacement(l),
        supprimee: l.supprime_le !== null,
        enService: l.actif_au === null || texte(l.actif_au) > aujourdhui,
        nomZone: zones.get(texte(l.zone_id)) ?? '',
        avant: { sorte: l.sorte ?? null, nombre_pains: l.nombre_pains ?? null },
        anciennesPlaces: typeof l.nombre_places === 'number' ? l.nombre_places : null,
      },
    ]),
  );
  const occupations = await lire<LigneLocale>(
    `SELECT o.*, p.precision_date, COALESCE(s.espece_id, p.espece_id) AS espece_occupant, COALESCE(s.variete_id, p.variete_id) AS variete_occupant, e.nom AS nom_espece, v.nom AS nom_variete
     FROM occupation o
       LEFT JOIN serie s ON s.id = o.serie_id
       LEFT JOIN plantation p ON p.id = o.plantation_id
       LEFT JOIN espece e ON e.id = COALESCE(s.espece_id, p.espece_id)
       LEFT JOIN variete v ON v.id = COALESCE(s.variete_id, p.variete_id)
     WHERE o.ferme_id = ? AND o.supprime_le IS NULL ORDER BY o.prevu_du, o.id`,
    [fermeId],
  );
  const series = await lire<LigneLocale>('SELECT * FROM serie WHERE ferme_id = ? AND supprime_le IS NULL', [fermeId]);
  const itineraires = await lire<LigneLocale>(
    `SELECT i.id, i.nom, i.mode, i.ferme_id, i.espece_id, i.variete_id, i.parametres, e.nom AS nom_espece FROM itineraire i JOIN espece e ON e.id = i.espece_id
     WHERE (i.ferme_id = ? OR i.ferme_id IS NULL) AND i.supprime_le IS NULL ORDER BY i.nom, i.id`,
    [fermeId],
  );
  return {
    planches,
    occupations: occupations.flatMap((l): OccupationLue[] => {
      const planche = planches.get(texte(l.emplacement_id));
      if (planche === undefined) return [];
      const lue = versOccupation(l, planche.emplacement, l.precision_date === 'annee');
      return [
        {
          // L'unité écrite, pas celle de la planche : une gouttière en défaut porte des mètres.
          occupation: typeof l.longueur_m === 'number' ? { ...lue, place: { unite: 'longueur', longueurM: l.longueur_m } } : { ...lue, place: { unite: 'places', nombrePlaces: Number(l.nombre_places) } },
          libelle: l.nom_espece === null ? 'Couverture' : [texte(l.nom_espece), texte(l.nom_variete)].filter((x) => x !== '').join(' '),
          especeId: texte(l.espece_occupant),
          nomEspece: texte(l.nom_espece),
          varieteId: texteOuNul(l.variete_occupant),
          avant: { longueur_m: l.longueur_m ?? null, nombre_places: l.nombre_places ?? null, position_m: l.position_m ?? null },
        },
      ];
    }),
    series: new Map(series.map((s) => [texte(s.id), s])),
    itineraires: itineraires.flatMap((l): ItineraireLu[] => {
      const densite = densiteDe(objetJson(texteOuNul(l.parametres)));
      return densite === null ? [] : [{ id: texte(l.id), nom: texte(l.nom), mode: texte(l.mode), deLaFerme: l.ferme_id !== null, especeId: texte(l.espece_id), nomEspece: texte(l.nom_espece), varieteId: texteOuNul(l.variete_id), densite }];
    }),
  };
}

/** Ce que les cultures étaient avant de se compter en pains, d'après l'historique : mètres et place des occupations, densité des séries. */
export interface Anciennes {
  readonly metres: ReadonlyMap<string, { readonly longueurM: number; readonly positionM: number | null; readonly pains: number }>;
  readonly densites: ReadonlyMap<string, Densite>;
}

export async function lireAnciennes(lire: Lire, fermeId: string): Promise<Anciennes> {
  const lignes = await lire<LigneLocale>(
    "SELECT nom_table, ligne_id, avant, apres FROM modification WHERE ferme_id = ? AND nom_table IN ('Occupation', 'Serie') AND operation = 'modification' AND supprime_le IS NULL ORDER BY horodatage, id",
    [fermeId],
  );
  const metres = new Map<string, { longueurM: number; positionM: number | null; pains: number }>();
  const densites = new Map<string, Densite>();
  const parametres = (o: Readonly<Record<string, unknown>> | null): Readonly<Record<string, unknown>> | null => {
    const p = o?.parametres;
    return typeof p === 'string' ? objetJson(p) : typeof p === 'object' && p !== null ? (p as Readonly<Record<string, unknown>>) : null;
  };
  // Dans l'ordre : le dernier passage en pains l'emporte.
  for (const l of lignes) {
    const [avant, apres, id] = [objetJson(texteOuNul(l.avant)), objetJson(texteOuNul(l.apres)), texte(l.ligne_id)];
    if (l.nom_table === 'Occupation') {
      if (typeof avant?.longueur_m === 'number' && typeof apres?.nombre_places === 'number') metres.set(id, { longueurM: avant.longueur_m, positionM: typeof avant.position_m === 'number' ? avant.position_m : null, pains: apres.nombre_places });
    } else {
      const ancienne = densiteAuSol(parametres(avant));
      if (ancienne !== null) densites.set(id, ancienne);
    }
  }
  return { metres, densites };
}
