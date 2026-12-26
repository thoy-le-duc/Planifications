/** T105 — ce que l'écran « Dicter » lit de la base du téléphone pour vérifier une proposition : les lectures des écrans existants. */
import type { Occupation } from '@planif/core';
import { periodeOccupation } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';
import { lireCulturesEnPlace, lireFiniesAnciennes, lireProduitsUtilisables, type CultureEnPlace as CultureTraitable, type FinieAncienne, type ProduitUtilisable } from '../aujourdhui/traitement/donnees.ts';
import { calculerJournee, lireJournee, lirePerennes, type Culture, type CultureRecoltee, type TacheJour } from '../aujourdhui/calculs.ts';
import { lireTraitements, type TraitementsDar } from '../aujourdhui/dar.ts';
import { lirePlantables, type DonneesPlantation } from '../plantation/donnees.ts';
import { modeDe, objetJson, type Bibliotheque } from '../serie/calculs.ts';
import { lireBibliotheque } from '../serie/donnees.ts';
import { lireTerrain, type DonneesTerrain } from './terrain-donnees.ts';

/** Une série du plan, avec ce qui en est déjà fait. */
export interface SerieAuPlan {
  readonly culture: Culture;
  readonly mode: ReturnType<typeof modeDe>;
  readonly prevuPepiniere: string | null;
  readonly prevuMiseEnPlace: string | null;
  /** Première date de chaque étape faite. */
  readonly faits: ReadonlyMap<string, string>;
}

export interface CultureEnPlace {
  readonly culture: Culture;
  readonly du: string;
  readonly au: string | null;
}

export interface DonneesDictee {
  readonly bib: Bibliotheque;
  /** T142 : où peut être une plantation pérenne (rangs compris). */
  readonly plantables: DonneesPlantation;
  readonly series: ReadonlyMap<string, SerieAuPlan>;
  /** Séries et campagnes par emplacement. */
  readonly enPlace: ReadonlyMap<string, readonly CultureEnPlace[]>;
  /** T182 : les pérennes en place, par jour de récolte, comme au pavé d'Aujourd'hui (campagne ou non) ; null : pas demandées. */
  readonly perennes: ReadonlyMap<string, readonly CultureRecoltee[]> | null;
  /** Tâches de la semaine et en retard (semainier). */
  readonly taches: readonly TacheJour[];
  readonly traitements: TraitementsDar;
  /** T143d : vannes, engrais, serres ; toujours lus : un nom de la ferme dit et repris nulle part se voit dans toute phrase. */
  readonly terrain: DonneesTerrain | null;
  /** T143b : les fiches, et les cultures des jours utiles. */
  readonly phyto: DonneesPhyto | null;
}

/** T143b : ce que lit le formulaire de traitement. Tout est sur le téléphone. */
export interface DonneesPhyto {
  /** Cultures en place, par jour de traitement. */
  readonly cultures: ReadonlyMap<string, readonly CultureTraitable[]>;
  readonly produits: readonly ProduitUtilisable[];
  /** Noms des fiches archivées de la ferme : un nom dit en partie peut parler d'elles. */
  readonly archives: readonly string[];
  /** T176 : par jour, les cultures finies depuis plus d'un an, pas proposées : de quoi le dire. */
  readonly anciennes: ReadonlyMap<string, readonly FinieAncienne[]>;
}

export async function lirePhyto(porte: PorteDonnees, fermeId: string, jours: readonly string[]): Promise<DonneesPhyto> {
  const [produits, archivees, anciennes, ...cultures] = await Promise.all([
    lireProduitsUtilisables(porte, fermeId),
    porte.lire<{ readonly nom: string }>('SELECT nom_commercial AS nom FROM produit_phyto WHERE ferme_id = ? AND supprime_le IS NOT NULL ORDER BY nom_commercial, id', [fermeId]),
    Promise.all(jours.map(async (jour) => [jour, await lireFiniesAnciennes(porte, fermeId, jour)] as const)),
    ...jours.map(async (jour) => [jour, await lireCulturesEnPlace(porte, fermeId, jour)] as const),
  ]);
  return { cultures: new Map(cultures), produits, archives: archivees.map((a) => a.nom), anciennes: new Map(anciennes) };
}

export const lirePerennesDes = async (porte: PorteDonnees, fermeId: string, jours: readonly string[]): Promise<ReadonlyMap<string, readonly CultureRecoltee[]>> => new Map(await Promise.all(jours.map(async (jour) => [jour, await lirePerennes(porte, fermeId, jour)] as const)));

const texte = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** `recoltes` : les jours des récoltes. */
export async function lireDonnees(porte: PorteDonnees, fermeId: string, aujourdhui: string, jours: readonly string[] = [], avecTerrain: boolean | ReadonlySet<string> = true, recoltes: readonly string[] = jours): Promise<DonneesDictee> {
  const [bib, lignes, traitements, phyto, terrain, perennes] = await Promise.all([lireBibliotheque(porte, fermeId, aujourdhui), lireJournee(porte, fermeId, aujourdhui, new Date()), lireTraitements(porte, fermeId, aujourdhui), lirePhyto(porte, fermeId, jours), avecTerrain === false ? null : lireTerrain(porte, fermeId, aujourdhui, avecTerrain === true ? null : avecTerrain), recoltes.length === 0 ? null : lirePerennesDes(porte, fermeId, recoltes)]);
  const plantables = await lirePlantables(porte, fermeId, aujourdhui, bib);
  const journee = calculerJournee(lignes, aujourdhui);

  const faits = new Map<string, Map<string, string>>();
  for (const r of lignes.realises) {
    const [serie, etape, date] = [texte(r.serie_id), texte(r.etape), texte(r.date)];
    if (serie === null || etape === null || date === null) continue;
    const siens = faits.get(serie) ?? new Map<string, string>();
    siens.set(etape, date);
    faits.set(serie, siens);
  }
  const series = new Map<string, SerieAuPlan>();
  for (const l of lignes.series) {
    const id = texte(l.id);
    const culture = id === null ? undefined : journee.cultures.get(id);
    if (id === null || culture === undefined) continue;
    series.set(id, {
      culture,
      mode: modeDe(objetJson(texte(l.parametres))),
      prevuPepiniere: texte(l.prevu_semis_pepiniere),
      prevuMiseEnPlace: texte(l.prevu_mise_en_place),
      faits: faits.get(id) ?? new Map<string, string>(),
    });
  }
  const campagnes = new Map(lignes.campagnes.map((c) => [texte(c.plantation_id), texte(c.id)]));
  const cultureDe = ({ occupant }: Occupation): Culture | undefined => {
    const id = occupant.sorte === 'serie' ? occupant.serieId : occupant.sorte === 'plantation' ? campagnes.get(occupant.plantationId) : null;
    return id == null ? undefined : journee.cultures.get(id);
  };
  const enPlace = new Map<string, readonly CultureEnPlace[]>();
  for (const [emplacementId, occupations] of bib.occupationsPar) {
    enPlace.set(
      emplacementId,
      occupations.flatMap(({ occupation }) => {
        const culture = cultureDe(occupation);
        return culture === undefined ? [] : [{ culture, ...periodeOccupation(occupation) }];
      }),
    );
  }
  return { bib, plantables, series, enPlace, perennes, taches: journee.taches, traitements, phyto, terrain };
}
