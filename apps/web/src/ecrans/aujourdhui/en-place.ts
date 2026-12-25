/**
 * « Autre culture » (T161) : toutes les cultures en place ce jour, lues à l'ouverture de la liste
 * seulement : rien de plus à l'ouverture d'Aujourd'hui.
 */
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

/**
 * T161 : toutes les cultures en place ce jour. Les séries viennent de la journée (en terre et pas
 * arrachées ; plantation pas notée, dès que sa date prévue est arrivée : au champ on récolte souvent
 * sans avoir tout noté) ; ni abandonnée, ni terminée, ni supprimée. Les pérennes sont lues ici.
 */
export async function lireEnPlace(porte: PorteDonnees, fermeId: string, journee: Journee): Promise<CultureEnPlace[]> {
  const perennes = await lirePerennes(porte, fermeId, journee.aujourdhui);
  const base = basesEnPlace.get(journee);
  if (base === undefined) return [];
  const { socle, realises } = base;
  const J = socle.jour;
  const liste = new Map<string, CultureEnPlace>();
  for (const s of socle.actives) {
    const r = realises.series.get(s.id);
    const culture = socle.cultures.get(s.id);
    if (culture === undefined || r?.finRecolte !== undefined) continue;
    const notee = r?.miseEnPlace !== undefined || r?.debutRecolte !== undefined;
    if (!notee && s.datesPrevues.miseEnPlace > J) continue;
    const { fin } = periodeRecolte(s, r);
    const mentions = [
      ...(r?.miseEnPlace === undefined ? [s.mode === 'semis_direct' ? 'Semis pas noté' : 'Plantation pas notée'] : []),
      ...(fin < J ? [`Fin prévue le ${dateCourte(fin)}${fin.startsWith(J.slice(0, 4)) ? '' : ` ${fin.slice(0, 4)}`}, arrachage pas noté`] : []),
    ];
    liste.set(s.id, { culture: surLesPlanchesRestantes(realises, culture), mention: mentions.length === 0 ? null : mentions.join(' · ') });
  }
  for (const c of perennes) liste.set(c.cibleId, { culture: c, mention: null });
  // La même culture que dans les récoltes en cours : mêmes planches, donc même délai avant récolte.
  for (const c of journee.recoltesEnCours) liste.set(c.cibleId, { culture: c, mention: liste.get(c.cibleId)?.mention ?? null });
  return [...liste.values()].sort((a, b) => comparerEnPlace(journee.dernieresRecoltes, a.culture, b.culture));
}

