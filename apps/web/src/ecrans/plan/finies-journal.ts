/**
 * T157 — ce que les colonnes seules ne disent pas des cultures finies, lu au journal de ces séries-là, au moment d'ouvrir
 * la liste ou de toucher « Arraché ? » : ont-elles été plantées ? récoltées jusqu'à quand ? déjà notées arrachées, avant
 * que l'appli ne range ces dates ? Et, le geste fait, quelles planches sont vraiment libres.
 */
import { ECRITURES_MAX_PAR_LOT, enVigueurDesTraitements, occupationsReelles, serieClose, suiviDesCultures, type DateCalendaire, type Id, type OccupationARanger, type SaisieDeCulture, type SuiviDeCulture } from '@planif/core';
import { placeLibre } from '@planif/core/place-libre';
import type { PorteDonnees } from '@planif/sync';
import { lireSaisies, ordresDeRangement } from '@planif/sync/dates-reelles';
import { versEmplacement, versOccupation, type LigneLocale } from './calculs.ts';
import type { CultureFinie } from './finies.ts';
import { indicesDePlantation, seriesPlantees, type IndiceDePlantation } from './preuves.ts';

const lire = (porte: PorteDonnees) => <T,>(sql: string, parametres?: readonly unknown[]): Promise<T[]> => porte.lire<T>(sql, parametres);

export interface FinieDatee extends CultureFinie {
  /** Arrachage proposé : la fin prévue, ou la dernière récolte si elle est venue après. */
  readonly date: string;
  /** Pas une preuve de plantation, mais à dire (./preuves.ts). */
  readonly indice?: IndiceDePlantation;
}
export interface FiniesTriees {
  readonly plantees: readonly FinieDatee[];
  /** Rien au journal ne prouve qu'elle a été plantée (./preuves.ts), sur aucune planche de la série. */
  readonly jamais: readonly FinieDatee[];
  /** Arrachage déjà au journal, pas encore rangé dans le plan. */
  readonly dejaNotees: readonly CultureFinie[];
  /** Arrachage noté sans dire la planche (T174) : il ne libère rien, et la porte refuse d'en noter un second. */
  readonly ecartees: readonly CultureFinie[];
}

/** Les séries dont un arrachage en vigueur ne dit aucune planche. `journal` : leurs arrachages au moins, corrections et annulations comprises. */
export function arracheesSansPlanche(journal: readonly SaisieDeCulture[]): ReadonlySet<string> {
  const sansPlanche = (s: SaisieDeCulture): boolean => s.etape === 'arrachage' && s.emplacementIds.length === 0;
  const suspectes = new Set(journal.filter(sansPlanche).map((s) => s.serieId));
  if (suspectes.size === 0) return suspectes;
  return new Set(enVigueurDesTraitements(journal.filter((s) => suspectes.has(s.serieId))).filter(sansPlanche).map((s) => s.serieId));
}

const cleDe = (serieId: string, planche: string): string => `${serieId}|${planche}`;

async function lireSuivi(porte: PorteDonnees, fermeId: string, cultures: readonly { readonly serieId: string; readonly planches: readonly { readonly id: string }[]; readonly du: string }[]): Promise<{ readonly suivi: ReadonlyMap<string, SuiviDeCulture>; readonly sansPlanche: ReadonlySet<string> }> {
  const occupations = cultures.flatMap((c) =>
    c.planches.map(
      (p): OccupationARanger => ({
        id: cleDe(c.serieId, p.id) as Id<'Occupation'>,
        fermeId: fermeId as Id<'Ferme'>,
        supprimeLe: null,
        emplacementId: p.id as Id<'Emplacement'>,
        occupant: { sorte: 'serie', serieId: c.serieId as Id<'Serie'> },
        prevuDu: c.du as DateCalendaire,
      }),
    ),
  );
  const journal = await lireSaisies(lire(porte), fermeId, [...new Set(cultures.map((c) => c.serieId))]);
  return { suivi: suiviDesCultures(occupations, journal), sansPlanche: arracheesSansPlanche(journal) };
}

export async function trierFinies(porte: PorteDonnees, fermeId: string, aujourdhui: string, finies: readonly CultureFinie[]): Promise<FiniesTriees> {
  const { suivi, sansPlanche } = await lireSuivi(porte, fermeId, finies);
  const indices = await indicesDePlantation(lire(porte), fermeId, aujourdhui, [...new Set(finies.filter((f) => f.planches.every((p) => suivi.get(cleDe(f.serieId, p.id))?.plantee !== true)).map((f) => f.serieId))]);
  const plantees: FinieDatee[] = [];
  const jamais: FinieDatee[] = [];
  const dejaNotees: CultureFinie[] = [];
  const ecartees: CultureFinie[] = [];
  for (const f of finies) {
    const de = (p: { readonly id: string }) => suivi.get(cleDe(f.serieId, p.id));
    const notees = f.planches.filter((p) => de(p)?.arracheeLe != null);
    if (notees.length > 0) dejaNotees.push({ ...f, planches: notees });
    const reste = f.planches.filter((p) => de(p)?.arracheeLe == null);
    if (reste.length === 0) continue;
    if (sansPlanche.has(f.serieId)) {
      ecartees.push({ ...f, planches: reste });
      continue;
    }
    const date = reste.reduce((max, p) => {
      const r = de(p)?.derniereRecolte ?? '';
      return r > max && r <= aujourdhui ? r : max;
    }, f.fin);
    const indice = indices.get(f.serieId);
    if (reste.some((p) => de(p)?.plantee === true)) plantees.push({ ...f, planches: reste, date });
    else jamais.push({ ...f, planches: reste, date, ...(indice === undefined ? {} : { indice }) });
  }
  return { plantees, jamais, dejaNotees, ecartees };
}

/** Rien au journal ne dit que cette série a été mise en place. */
export const jamaisPlantee: (porte: PorteDonnees, fermeId: string, serieId: string, plancheId: string) => Promise<boolean> = async (porte, fermeId, serieId) =>
  // Quelle que soit la planche touchée : la preuve vaut pour toute la série.
  !(await seriesPlantees(lire(porte), fermeId, [serieId])).has(serieId);

/** Ce qu'une saisie laisse penser de cette série, faute de preuve (T174). */
export const indiceDe = async (porte: PorteDonnees, fermeId: string, aujourdhui: string, serieId: string): Promise<IndiceDePlantation | undefined> => (await indicesDePlantation(lire(porte), fermeId, aujourdhui, [serieId])).get(serieId);

/** Séries lues à la fois. */
const SERIES_PAR_LECTURE = 40;

/**
 * Range dans le plan des arrachages déjà au journal : aucune saisie de plus, le serveur refait le calcul. Vrai si quelque
 * chose a changé. Autant d'envois qu'il faut, de 500 planches au plus ; coupé en route, ce qui est rangé l'est, le reste
 * est encore proposé.
 */
export async function rangerDejaNotees(porte: PorteDonnees, fermeId: string, serieIds: readonly string[]): Promise<boolean> {
  const series = [...new Set(serieIds)];
  let change = false;
  for (let i = 0; i < series.length; i += SERIES_PAR_LECTURE) {
    for (;;) {
      const ordres = await ordresDeRangement(lire(porte), fermeId, series.slice(i, i + SERIES_PAR_LECTURE), ECRITURES_MAX_PAR_LOT);
      if (ordres.length === 0) break;
      await porte.ecrireEnsemble(ordres);
      change = true;
    }
  }
  return change;
}

/** Parmi ces planches, combien sont libres d'un bout à l'autre ce jour-là, sans culture qui y soit peut-être encore. */
export async function planchesLibres(porte: PorteDonnees, fermeId: string, aujourdhui: string, planches: readonly string[]): Promise<number> {
  if (planches.length === 0) return 0;
  const ids = JSON.stringify(planches);
  const [emplacements, lignes] = await Promise.all([
    porte.lire<LigneLocale>('SELECT * FROM emplacement WHERE id IN (SELECT value FROM json_each(?)) AND +ferme_id = ?', [ids, fermeId]),
    porte.lire<LigneLocale>(
      'SELECT o.*, p.precision_date, s.statut AS statut_serie FROM occupation o LEFT JOIN plantation p ON p.id = o.plantation_id LEFT JOIN serie s ON s.id = o.serie_id WHERE o.emplacement_id IN (SELECT value FROM json_each(?)) AND +o.ferme_id = ? AND o.supprime_le IS NULL',
      [ids, fermeId],
    ),
  ]);
  const parId = new Map(emplacements.map((e) => [String(e.id), versEmplacement(e)]));
  const occupations = occupationsReelles({
    occupations: lignes.flatMap((l) => {
      const e = parId.get(String(l.emplacement_id));
      return e === undefined ? [] : [versOccupation(l, e, l.precision_date === 'annee')];
    }),
    aujourdhui,
    closes: new Set(lignes.flatMap((l) => (serieClose(l.statut_serie) ? [String(l.serie_id)] : []))),
    emplacements: parId.values(),
  });
  return [...parId.values()].filter((e) => {
    const jour = { du: aujourdhui as DateCalendaire, au: aujourdhui as DateCalendaire };
    const libre = placeLibre(e, occupations.filter((o) => o.emplacementId === e.id), jour);
    const vide = placeLibre(e, [], jour);
    return libre.aVerifier !== true && (libre.unite === 'cm' ? vide.unite === 'cm' && libre.libreCm > 0 && libre.libreCm === vide.libreCm : vide.unite === 'places' && libre.libre > 0 && libre.libre === vide.libre);
  }).length;
}
