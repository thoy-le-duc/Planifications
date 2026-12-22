/**
 * T120 — ce qu'« À prévoir » lit dans la base locale (lecture seule), pour un mois : les séries
 * prévues ou en cours qui se sèment ou se plantent ce mois-là, leurs planches, ce qui est déjà
 * fait. Les quantités et les totaux viennent du cœur (`aPrevoir`, sur les besoins de T05).
 */
import { aPrevoir, type DateCalendaire, type Id, type OperationAPrevoir, type SerieAPrevoir, type SorteAPrevoir, type TotalAPrevoir } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';
import { etendueDe } from '../serie/besoins-serie.ts';
import { entreeBesoins, modeDe, objetJson, type VarieteLue } from '../serie/calculs.ts';
import type { LigneLocale } from '../serie/donnees.ts';
import { bornesDuMois } from './temps.ts';

export interface PlancheAPrevoir {
  readonly id: string;
  readonly code: string;
}

export interface LigneAPrevoir extends OperationAPrevoir {
  readonly culture: string;
  readonly variete: string | null;
  readonly planches: readonly PlancheAPrevoir[];
}

export interface CultureAPrevoir extends TotalAPrevoir {
  readonly cle: string;
  readonly culture: string;
  readonly variete: string | null;
  readonly planches: readonly PlancheAPrevoir[];
}

export interface AffichageAPrevoir {
  readonly operations: readonly LigneAPrevoir[];
  readonly cultures: readonly CultureAPrevoir[];
  readonly faites: number;
}

const texte = (v: unknown): string => (typeof v === 'string' ? v : '');
const nombre = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const date = (v: unknown): DateCalendaire | null => (typeof v === 'string' && v !== '' ? (v as DateCalendaire) : null);
export const cleCulture = (especeId: string, varieteId: string | null): string => `${especeId}|${varieteId ?? ''}`;

/** La ferme affichée seulement (T13c) ; la bibliothèque commune (`ferme_id` nul) prête ses noms. */
const SQL_SERIES = `SELECT s.id, s.espece_id, s.variete_id, s.parametres, s.prevu_semis_pepiniere, s.prevu_mise_en_place,
    e.nom AS espece, v.nom AS variete, v.poids_mille_graines_g, v.taux_germination
  FROM serie s
  LEFT JOIN espece e ON e.id = s.espece_id AND (e.ferme_id = s.ferme_id OR e.ferme_id IS NULL)
  LEFT JOIN variete v ON v.id = s.variete_id AND (v.ferme_id = s.ferme_id OR v.ferme_id IS NULL)
  WHERE s.ferme_id = ? AND s.supprime_le IS NULL AND s.statut IN ('prevue', 'en_cours')
    AND (s.prevu_semis_pepiniere BETWEEN ? AND ? OR s.prevu_mise_en_place BETWEEN ? AND ?)
  ORDER BY s.prevu_mise_en_place, s.id`;
const SQL_OCCUPATIONS = `SELECT o.serie_id, o.longueur_m, o.nombre_places, em.id AS emplacement_id, em.code, em.sorte
  FROM occupation o LEFT JOIN emplacement em ON em.id = o.emplacement_id AND em.ferme_id = o.ferme_id
  WHERE o.ferme_id = ? AND o.serie_id IN (SELECT value FROM json_each(?)) AND o.supprime_le IS NULL ORDER BY em.code, o.id`;
/** Les étapes réalisées en vigueur : ni annulation, ni saisie remplacée. */
const SQL_REALISES = `SELECT e.serie_id, CASE WHEN json_valid(e.detail) THEN json_extract(e.detail, '$.etape') END AS etape
  FROM evenement e
  WHERE e.serie_id IN (SELECT value FROM json_each(?)) AND e.ferme_id = ? AND e.type = 'realise'
    AND COALESCE(e.remplace_sorte, '') <> 'annulation'
    AND e.id NOT IN (SELECT remplace_evenement_id FROM evenement WHERE ferme_id = ? AND remplace_evenement_id IS NOT NULL)`;

function versSerie(l: LigneLocale, occupations: readonly LigneLocale[], faites: ReadonlySet<SorteAPrevoir>): SerieAPrevoir {
  const parametres = objetJson(texte(l.parametres) || null);
  const variete: VarieteLue | undefined =
    l.variete_id === null ? undefined : { id: texte(l.variete_id), especeId: texte(l.espece_id), nom: texte(l.variete), pmgG: nombre(l.poids_mille_graines_g), germination: nombre(l.taux_germination) };
  let itineraire: SerieAPrevoir['itineraire'] = null;
  try {
    itineraire = parametres === null ? null : entreeBesoins(parametres, variete);
  } catch {
    // Instantané incomplet : la série est listée sans quantité.
  }
  return {
    serieId: texte(l.id) as Id<'Serie'>,
    especeId: texte(l.espece_id) as Id<'Espece'>,
    varieteId: variete === undefined ? null : (variete.id as Id<'Variete'>),
    mode: modeDe(parametres),
    itineraire,
    etendue: etendueDe(parametres, occupations),
    semisPepiniere: date(l.prevu_semis_pepiniere),
    miseEnPlace: date(l.prevu_mise_en_place),
    faites,
  };
}

export async function lireAPrevoir(porte: PorteDonnees, fermeId: string, mois: string): Promise<AffichageAPrevoir> {
  const { du, au } = bornesDuMois(mois);
  const series = await porte.lire<LigneLocale>(SQL_SERIES, [fermeId, du, au, du, au]);
  const ids = JSON.stringify(series.map((s) => texte(s.id)));
  const [occupations, realises] = await Promise.all([
    porte.lire<LigneLocale>(SQL_OCCUPATIONS, [fermeId, ids]),
    porte.lire<LigneLocale>(SQL_REALISES, [ids, fermeId, fermeId]),
  ]);
  const noms = new Map<string, { readonly culture: string; readonly variete: string | null }>();
  const planches = new Map<string, PlancheAPrevoir[]>();
  const calculees = series.map((s) => {
    const id = texte(s.id);
    const siennes = occupations.filter((o) => o.serie_id === id);
    noms.set(id, { culture: texte(s.espece) || 'Culture', variete: texte(s.variete) || null });
    planches.set(
      id,
      siennes.flatMap((o) => (typeof o.emplacement_id === 'string' ? [{ id: o.emplacement_id, code: texte(o.code) }] : [])),
    );
    const faites = new Set(realises.filter((r) => r.serie_id === id).map((r) => texte(r.etape) as SorteAPrevoir));
    return versSerie(s, siennes, faites);
  });
  const resultat = aPrevoir(calculees, { du, au });
  const lignes: LigneAPrevoir[] = resultat.operations.map((o) => ({ ...o, ...(noms.get(o.serieId) ?? { culture: 'Culture', variete: null }), planches: planches.get(o.serieId) ?? [] }));
  const cultures = resultat.totaux
    .map((t): CultureAPrevoir => {
      const cle = cleCulture(t.especeId, t.varieteId);
      const siennes = lignes.filter((l) => cleCulture(l.especeId, l.varieteId) === cle);
      const toutes = new Map(siennes.flatMap((l) => l.planches).map((p) => [p.id, p]));
      return { ...t, cle, culture: siennes[0]?.culture ?? 'Culture', variete: siennes[0]?.variete ?? null, planches: [...toutes.values()] };
    })
    .sort((a, b) => a.culture.localeCompare(b.culture, 'fr') || (a.variete ?? '').localeCompare(b.variete ?? '', 'fr'));
  return { operations: lignes, cultures, faites: resultat.faites };
}
