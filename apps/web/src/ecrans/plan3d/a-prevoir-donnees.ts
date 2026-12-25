/**
 * T120 — ce qu'« À prévoir » lit dans la base locale (lecture seule), pour un mois : les séries
 * prévues ou en cours qui se sèment ou se plantent ce mois-là, leurs planches, ce qui est déjà
 * fait, ce qui manque pour compter, et les plantations pérennes à venir. Les quantités et les
 * totaux viennent du cœur (`aPrevoir`, sur les besoins de T05). Un mois est fait de semaines
 * entières : une semaine appartient au mois de son jeudi (./temps.ts).
 */
import { aPrevoir, semaineIso, type DateCalendaire, type Id, type OperationAPrevoir, type SerieAPrevoir, type SorteAPrevoir, type TotalAPrevoir } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';
import { compteLaGermination, donneesManquantes, etendueDe } from '../serie/besoins-serie.ts';
import { entreeBesoins, modeDe, objetJson, type VarieteLue } from '../serie/calculs.ts';
import type { LigneLocale } from '../serie/donnees.ts';
import { periodeDuMois } from './temps.ts';

export interface PlancheAPrevoir {
  readonly id: string;
  readonly code: string;
}

export interface LigneAPrevoir extends OperationAPrevoir {
  readonly culture: string;
  readonly variete: string | null;
  readonly planches: readonly PlancheAPrevoir[];
  /** Les quantités de la ligne tiennent compte d'une marge de sécurité. */
  readonly margeComprise: boolean;
  /** Semis : les graines sont comptées comme si toutes levaient. */
  readonly germinationInconnue: boolean;
  /** Semis : ce qui manque dans la bibliothèque, nommé comme dans la fiche d'une planche. */
  readonly manques: readonly string[];
}

export interface PerenneAPrevoir {
  readonly id: string;
  readonly culture: string;
  readonly variete: string | null;
  readonly date: DateCalendaire;
  readonly semaine: number;
  readonly nombrePlants: number;
  readonly planches: readonly PlancheAPrevoir[];
}

export interface CultureAPrevoir extends TotalAPrevoir {
  readonly cle: string;
  readonly culture: string;
  readonly variete: string | null;
  readonly planches: readonly PlancheAPrevoir[];
  readonly margeComprise: boolean;
  readonly germinationInconnue: boolean;
  readonly manques: readonly string[];
}

export interface AffichageAPrevoir {
  readonly operations: readonly LigneAPrevoir[];
  readonly cultures: readonly CultureAPrevoir[];
  readonly faites: number;
  /** Plantations pérennes à venir ce mois-ci. */
  readonly perennes: readonly PerenneAPrevoir[];
  /** Plantations pérennes en place sans date : aucune période ne peut les lister. */
  readonly perennesSansDate: number;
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
const SQL_PERENNES = `SELECT p.id, p.date_plantation, p.nombre_plants, e.nom AS espece, v.nom AS variete
  FROM plantation p
  LEFT JOIN espece e ON e.id = p.espece_id AND (e.ferme_id = p.ferme_id OR e.ferme_id IS NULL)
  LEFT JOIN variete v ON v.id = p.variete_id AND (v.ferme_id = p.ferme_id OR v.ferme_id IS NULL)
  WHERE p.ferme_id = ? AND p.supprime_le IS NULL AND p.date_arrachage IS NULL
    AND (COALESCE(p.date_plantation, '') = '' OR p.date_plantation BETWEEN ? AND ?)
  ORDER BY p.date_plantation, p.id`;
const SQL_OCCUPATIONS_PERENNES = `SELECT o.plantation_id, em.id AS emplacement_id, em.code
  FROM occupation o JOIN emplacement em ON em.id = o.emplacement_id AND em.ferme_id = o.ferme_id
  WHERE o.ferme_id = ? AND o.plantation_id IN (SELECT value FROM json_each(?)) AND o.supprime_le IS NULL ORDER BY em.code, o.id`;
/** Les étapes réalisées en vigueur : ni annulation, ni saisie remplacée. */
const SQL_REALISES = `SELECT e.serie_id, CASE WHEN json_valid(e.detail) THEN json_extract(e.detail, '$.etape') END AS etape
  FROM evenement e
  WHERE e.serie_id IN (SELECT value FROM json_each(?)) AND e.ferme_id = ? AND e.type = 'realise'
    AND COALESCE(e.remplace_sorte, '') <> 'annulation'
    AND e.id NOT IN (SELECT remplace_evenement_id FROM evenement WHERE ferme_id = ? AND remplace_evenement_id IS NOT NULL)`;

interface SerieLue {
  readonly serie: SerieAPrevoir;
  readonly margeComprise: boolean;
  readonly germinationInconnue: boolean;
  readonly manques: readonly string[];
}

function versSerie(l: LigneLocale, occupations: readonly LigneLocale[], faites: ReadonlySet<SorteAPrevoir>): SerieLue {
  const parametres = objetJson(texte(l.parametres) || null);
  const variete: VarieteLue | undefined =
    l.variete_id === null ? undefined : { id: texte(l.variete_id), especeId: texte(l.espece_id), nom: texte(l.variete), pmgG: nombre(l.poids_mille_graines_g), germination: nombre(l.taux_germination) };
  let itineraire: SerieAPrevoir['itineraire'] = null;
  try {
    itineraire = parametres === null ? null : entreeBesoins(parametres, variete);
  } catch {
    // Instantané incomplet : la série est listée sans quantité.
  }
  const lue: SerieAPrevoir = {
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
  return {
    serie: lue,
    margeComprise: (nombre(parametres?.margeSecurite) ?? 0) > 0,
    germinationInconnue: compteLaGermination(parametres) && (variete?.germination ?? null) === null,
    manques: donneesManquantes(parametres, variete),
  };
}

/** Le jour du téléphone, 'AAAA-MM-JJ'. */
function ceJour(): string {
  const d = new Date();
  return `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function lirePerennes(porte: PorteDonnees, fermeId: string, du: string, au: string, aujourdhui: string): Promise<Pick<AffichageAPrevoir, 'perennes' | 'perennesSansDate'>> {
  const lignes = await porte.lire<LigneLocale>(SQL_PERENNES, [fermeId, du, au]);
  const datees = lignes.filter((l) => date(l.date_plantation) !== null && texte(l.date_plantation) >= aujourdhui);
  const occupations = await porte.lire<LigneLocale>(SQL_OCCUPATIONS_PERENNES, [fermeId, JSON.stringify(datees.map((l) => texte(l.id)))]);
  return {
    perennes: datees.map((l) => ({
      id: texte(l.id),
      culture: texte(l.espece) || 'Culture',
      variete: texte(l.variete) || null,
      date: texte(l.date_plantation) as DateCalendaire,
      semaine: semaineIso(texte(l.date_plantation) as DateCalendaire).semaine,
      nombrePlants: nombre(l.nombre_plants) ?? 0,
      planches: occupations.flatMap((o) => (o.plantation_id === l.id ? [{ id: texte(o.emplacement_id), code: texte(o.code) }] : [])),
    })),
    perennesSansDate: lignes.filter((l) => date(l.date_plantation) === null).length,
  };
}

export async function lireAPrevoir(porte: PorteDonnees, fermeId: string, mois: string, aujourdhui: string = ceJour()): Promise<AffichageAPrevoir> {
  const { du, au } = periodeDuMois(mois);
  const series = await porte.lire<LigneLocale>(SQL_SERIES, [fermeId, du, au, du, au]);
  const ids = JSON.stringify(series.map((s) => texte(s.id)));
  const [occupations, realises, perennes] = await Promise.all([
    porte.lire<LigneLocale>(SQL_OCCUPATIONS, [fermeId, ids]),
    porte.lire<LigneLocale>(SQL_REALISES, [ids, fermeId, fermeId]),
    lirePerennes(porte, fermeId, du, au, aujourdhui),
  ]);
  const infos = new Map<string, Omit<LigneAPrevoir, keyof OperationAPrevoir> & Pick<SerieLue, 'manques' | 'germinationInconnue'>>();
  const calculees = series.map((s) => {
    const id = texte(s.id);
    const siennes = occupations.filter((o) => o.serie_id === id);
    const faites = new Set(realises.filter((r) => r.serie_id === id).map((r) => texte(r.etape) as SorteAPrevoir));
    const { serie, ...reste } = versSerie(s, siennes, faites);
    infos.set(id, {
      culture: texte(s.espece) || 'Culture',
      variete: texte(s.variete) || null,
      // Une planche une fois, même quand la série y prend deux morceaux (T144).
      planches: [...new Map(siennes.flatMap((o) => (typeof o.emplacement_id === 'string' ? [[o.emplacement_id, { id: o.emplacement_id, code: texte(o.code) }] as const] : []))).values()],
      ...reste,
    });
    return serie;
  });
  const resultat = aPrevoir(calculees, { du, au });
  const lignes: LigneAPrevoir[] = resultat.operations.map((o) => {
    const info = infos.get(o.serieId);
    // La germination et les grammes ne concernent que les semences.
    const semis = o.sorte !== 'plantation';
    return {
      ...o,
      culture: info?.culture ?? 'Culture',
      variete: info?.variete ?? null,
      planches: info?.planches ?? [],
      margeComprise: info?.margeComprise ?? false,
      germinationInconnue: semis && (info?.germinationInconnue ?? false),
      manques: semis ? (info?.manques ?? []) : [],
    };
  });
  const cultures = resultat.totaux
    .map((t): CultureAPrevoir => {
      const cle = cleCulture(t.especeId, t.varieteId);
      const siennes = lignes.filter((l) => cleCulture(l.especeId, l.varieteId) === cle);
      const comptees = siennes.filter((l) => l.manque === null);
      const toutes = new Map(siennes.flatMap((l) => l.planches).map((p) => [p.id, p]));
      return {
        ...t,
        cle,
        culture: siennes[0]?.culture ?? 'Culture',
        variete: siennes[0]?.variete ?? null,
        planches: [...toutes.values()],
        margeComprise: comptees.length > 0 && comptees.every((l) => l.margeComprise),
        germinationInconnue: siennes.some((l) => l.germinationInconnue),
        manques: [...new Set(siennes.flatMap((l) => l.manques))],
      };
    })
    .sort((a, b) => a.culture.localeCompare(b.culture, 'fr') || (a.variete ?? '').localeCompare(b.variete ?? '', 'fr'));
  return { operations: lignes, cultures, faites: resultat.faites, ...perennes };
}
