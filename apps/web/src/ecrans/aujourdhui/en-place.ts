/**
 * « Autre culture » (T161) : toutes les cultures en place ce jour, lues à l'ouverture de la liste
 * seulement : rien de plus à l'ouverture d'Aujourd'hui.
 */
import type { DateCalendaire, EtapeSerie, SerieSemainier } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';
import {
  basesEnPlace,
  COLLATEUR,
  dateCourte,
  lirePerennes,
  nomCulture,
  periodeRecolte,
  surLesPlanchesRestantes,
  type CultureRecoltee,
  type DerniereRecolte,
  type Journee,
} from './calculs.ts';

/** T161 : une culture de « Autre culture ». */
export interface CultureEnPlace {
  readonly culture: CultureRecoltee;
  /** « Fin prévue le 7 juin, arrachage pas noté », « Plantation pas notée », ou null. */
  readonly mention: string | null;
}

/** Récoltées récemment d'abord, puis par zone, planche et nom. */
function comparerEnPlace(dernieres: ReadonlyMap<string, DerniereRecolte>, a: CultureRecoltee, b: CultureRecoltee): number {
  const da = dernieres.get(a.cibleId)?.date ?? '';
  const db = dernieres.get(b.cibleId)?.date ?? '';
  if (da !== db) return da < db ? 1 : -1;
  const za = a.emplacements[0]?.zone ?? '';
  const zb = b.emplacements[0]?.zone ?? '';
  return (
    Number(za === '') - Number(zb === '') ||
    COLLATEUR.compare(za, zb) ||
    COLLATEUR.compare(a.emplacements[0]?.code ?? '', b.emplacements[0]?.code ?? '') ||
    COLLATEUR.compare(nomCulture(a), nomCulture(b))
  );
}

/** Même culture sur les mêmes planches : la date de plantation (ou de semis) en plus, là seulement. */
function distinguer(liste: readonly CultureEnPlace[], dates: ReadonlyMap<string, string>): CultureEnPlace[] {
  const cle = ({ culture: c }: CultureEnPlace) => JSON.stringify([c.especeId, c.varieteId, c.emplacements.map((e) => e.id)]);
  const combien = new Map<string, number>();
  for (const x of liste) combien.set(cle(x), (combien.get(cle(x)) ?? 0) + 1);
  return liste.map((x) => {
    const date = (combien.get(cle(x)) ?? 0) > 1 ? dates.get(x.culture.cibleId) : undefined;
    return date === undefined ? x : { ...x, mention: [date, x.mention].filter((m) => m !== null).join(' · ') };
  });
}

/** T176 : « 7 juin », l'année en plus quand ce n'est pas celle de `jour`. */
export const dateDeFin = (fin: string, jour: string): string => `${dateCourte(fin)}${fin.startsWith(jour.slice(0, 4)) ? '' : ` ${fin.slice(0, 4)}`}`;

/** Une série encore en terre : ce que « Autre culture » et la saisie d'un traitement (T176) en disent. */
export interface SerieEnTerre {
  readonly s: SerieSemainier;
  readonly r: Partial<Record<EtapeSerie, DateCalendaire>> | undefined;
  /** Ses planches qui restent. */
  readonly culture: CultureRecoltee;
  /** Sa fin de récolte si elle est passée, sinon null. */
  readonly finPassee: string | null;
}

/**
 * LA règle « encore en terre » : en terre et pas arrachée ; plantation pas notée, dès que sa date
 * prévue est arrivée (au champ on récolte souvent sans avoir tout noté) ; ni abandonnée, ni
 * terminée, ni supprimée. `journee` doit avoir été calculée ici (`calculerJournee`).
 */
export function seriesEnTerre(journee: Journee): SerieEnTerre[] {
  const base = basesEnPlace.get(journee);
  if (base === undefined) return [];
  const { socle, realises } = base;
  const J = socle.jour;
  const liste: SerieEnTerre[] = [];
  for (const s of socle.actives) {
    const r = realises.series.get(s.id);
    const culture = socle.cultures.get(s.id);
    if (culture === undefined || r?.finRecolte !== undefined) continue;
    const notee = r?.miseEnPlace !== undefined || r?.debutRecolte !== undefined;
    // Règle 3 : semée en pépinière et pas notée plantée, elle y est encore, même la date passée.
    if (!notee && (r?.semisPepiniere !== undefined || s.datesPrevues.miseEnPlace > J)) continue;
    const { fin } = periodeRecolte(s, r);
    liste.push({ s, r, culture: surLesPlanchesRestantes(realises, culture), finPassee: fin < J ? fin : null });
  }
  return liste;
}

/**
 * T161 : toutes les cultures en place ce jour. Les séries viennent de la journée (`seriesEnTerre`),
 * les pérennes sont lues ici.
 */
export async function lireEnPlace(porte: PorteDonnees, fermeId: string, journee: Journee): Promise<CultureEnPlace[]> {
  const perennes = await lirePerennes(porte, fermeId, journee.aujourdhui);
  if (!basesEnPlace.has(journee)) return [];
  const liste = new Map<string, CultureEnPlace>();
  /** Par série : de quoi distinguer deux cartes identiques. */
  const dates = new Map<string, string>();
  for (const { s, r, culture, finPassee } of seriesEnTerre(journee)) {
    const direct = s.mode === 'semis_direct';
    const le = r?.miseEnPlace;
    dates.set(s.id, `${le === undefined ? (direct ? 'Semis prévu' : 'Plantation prévue') : direct ? 'Semée' : 'Plantée'} le ${dateCourte(le ?? s.datesPrevues.miseEnPlace)}`);
    const mentions = [
      ...(le === undefined ? [direct ? 'Semis pas noté' : 'Plantation pas notée'] : []),
      ...(finPassee === null ? [] : [`Fin prévue le ${dateDeFin(finPassee, journee.aujourdhui)}, arrachage pas noté`]),
    ];
    liste.set(s.id, { culture, mention: mentions.length === 0 ? null : mentions.join(' · ') });
  }
  for (const c of perennes) liste.set(c.cibleId, { culture: c, mention: null });
  // La même culture que dans les récoltes en cours : mêmes planches, donc même délai avant récolte.
  for (const c of journee.recoltesEnCours) liste.set(c.cibleId, { culture: c, mention: liste.get(c.cibleId)?.mention ?? null });
  return distinguer([...liste.values()], dates).sort((a, b) => comparerEnPlace(journee.dernieresRecoltes, a.culture, b.culture));
}

