/**
 * T142 — ce qu'une plantation pérenne dit et écrit, pour l'écran de saisie comme pour la dictée : le lieu
 * en clair, ce qui prévient (planche déjà prise, planche pas placée) et la demande à enregistrer. Pur.
 */
import { DATE_SANS_FIN, detecterConflits, periodeOccupation, type DateCalendaire, type Id, type Occupation } from '@planif/core';
import { dateEnClair, type DatePlantation, type DemandePlantation, type ErreurChoix, type PlaceDePlantation, type PrecisionDatePlantation } from '@planif/core/plantation';
import { NOMS_CONFLITS } from '../plan/calculs.ts';
import { encoreSur } from '../serie/encore.ts';
import type { PlancheAPlanter } from './donnees.ts';

/** Pourquoi « les 3 à droite » ne se compte pas. */
export const ERREURS_CHOIX: Readonly<Record<ErreurChoix, string>> = {
  rangs_est_ouest: 'Ces rangs courent d’est en ouest : la droite, c’est quel côté du plan ?',
  planches_non_placees: 'Impossible de compter à droite ou à gauche tant que toutes les planches de la zone ne sont pas placées sur le plan. Cochez-les, ou placez-les d’abord.',
  trop_peu_de_planches: 'Cette zone a moins de planches que cela.',
  cote_ambigu: 'Deux planches sont bout à bout à la limite du compte : cochez les bonnes.',
  aucune_planche: 'Aucune planche ne correspond.',
  chevauchement: 'La même planche est choisie deux fois.',
  planche_inconnue: 'Une planche n’existe plus : rouvrez cet écran.',
};

const uniques = <T>(l: readonly T[]): T[] => [...new Set(l)];

/** Toute la planche : ses mètres, ou les pains de la gouttière. */
const placeEntiere = (p: PlancheAPlanter): PlaceDePlantation => (p.sorte === 'gouttiere' ? { id: p.id, pains: p.nombrePains ?? 0 } : { id: p.id, longueurM: p.longueurM });

/**
 * Les conflits que ces planches auraient, une phrase chacun (moteur T03). Année seule : ceux qui existent quel
 * que soit le jour, entre le 1er janvier et `aujourdhui` (T154 : elle est déjà en terre).
 */
export function conflitsPlantation(planches: readonly PlancheAPlanter[], date: string, precisionDate: PrecisionDatePlantation, aujourdhui: string): string[] {
  const phrases = new Map<string, string[]>();
  for (const p of planches) {
    const place = placeEntiere(p);
    const proposee: Occupation = {
      id: `proposee-${p.id}` as Id<'Occupation'>,
      fermeId: p.emplacement.fermeId,
      supprimeLe: null,
      emplacementId: p.emplacement.id,
      occupant: { sorte: 'plantation', plantationId: 'proposee' as Id<'Plantation'> },
      place: 'pains' in place ? { unite: 'places', nombrePlaces: place.pains } : { unite: 'longueur', longueurM: place.longueurM },
      positionM: null,
      prevuDu: date as DateCalendaire,
      prevuAu: DATE_SANS_FIN,
      reel: null,
      ...(precisionDate === 'annee' ? { anneeSeule: true, saisieLe: aujourdhui as DateCalendaire } : {}),
    };
    const libelles = new Map(p.occupations.map((o) => [o.occupation.id as string, o.libelle]));
    const trouves = detecterConflits(p.emplacement, [...p.occupations.map((o) => o.occupation), proposee]).filter((c) => c.occupations.includes(proposee.id));
    const cultures = uniques(trouves.flatMap((c) => c.occupations.flatMap((id) => libelles.get(id) ?? [])));
    const cle = cultures.length > 0 ? cultures.join(', ') : trouves[0] === undefined ? null : NOMS_CONFLITS[trouves[0].sorte];
    if (cle !== null) phrases.set(cle, [...(phrases.get(cle) ?? []), p.code]);
  }
  // Vingt rangs déjà pris par la même culture : une phrase, pas vingt.
  return [...phrases].map(([cle, codes]) => `Déjà occupé sur ${codes.join(', ')} : ${cle}.`);
}

/**
 * T154 — ce qui a pris la place d'une plantation arrachée, une phrase par planche : « A-02 : Laitue, dès le
 * 20/09/2026 ». `jusque` : le nouveau jour d'arrachage ; null : elle resterait en place.
 */
export function placeReprise(planches: readonly PlancheAPlanter[], plantationId: string, jusque: string | null): string[] {
  return planches.flatMap((p) => {
    const sienne = p.occupations.find(({ occupation: o }) => o.occupant.sorte === 'plantation' && o.occupant.plantationId === plantationId)?.occupation;
    const depuis = sienne?.reel?.au ?? null;
    if (sienne?.reel == null || depuis === null) return [];
    const rouverte: Occupation = { ...sienne, reel: { du: sienne.reel.du, au: jusque as DateCalendaire | null } };
    const autres = p.occupations.filter(({ occupation: o }) => {
      const { au } = periodeOccupation(o);
      return o.id !== sienne.id && (au === null || au > depuis);
    });
    const enCause = new Set(detecterConflits(p.emplacement, [...autres.map((o) => o.occupation), rouverte]).flatMap((c) => (c.occupations.includes(rouverte.id) ? c.occupations : [])));
    const reprises = autres.filter((o) => enCause.has(o.occupation.id));
    return reprises.length === 0 ? [] : [`${p.code} : ${reprises.map((o) => `${o.libelle}, dès le ${dateEnClair(periodeOccupation(o.occupation).du, 'jour')}`).join(' ; ')}`];
  });
}

/** T157 : les planches retenues où une culture finie est peut-être encore. Un avertissement, pas un conflit. */
export const peutEtreEncore = (planches: readonly PlancheAPlanter[], date: string, aujourdhui: string): string[] =>
  planches.flatMap((p) => encoreSur(p.code, p.occupations, { du: date, au: DATE_SANS_FIN }, aujourdhui) ?? []);

export const nonPlacees = (planches: readonly PlancheAPlanter[]): readonly string[] => planches.filter((p) => p.surPlan === null).map((p) => p.code);

/** « Pas placées sur le plan : R3, R4. » */
export const phraseNonPlacees = (codes: readonly string[]): string => `${codes.length > 1 ? 'Pas placées' : 'Pas placée'} sur le plan : ${codes.join(', ')}.`;

/** « Asperges · rangs R1, R2 » : chaque planche retenue, en clair. */
export function lieuPlantation(planches: readonly Pick<PlancheAPlanter, 'nomZone' | 'sorte' | 'code'>[]): string {
  return uniques(planches.map((p) => p.nomZone))
    .map((z) => {
      const siennes = planches.filter((p) => p.nomZone === z);
      const mot = siennes.every((p) => p.sorte === 'rang') ? 'rang' : siennes.every((p) => p.sorte === 'gouttiere') ? 'gouttière' : 'planche';
      return `${z} · ${mot}${siennes.length > 1 ? 's' : ''} ${siennes.map((p) => p.code).join(', ')}`;
    })
    .join(' + ');
}

/** « 8 rangs », « 1 planche », « 2 gouttières ». */
export function comptePlanches(planches: readonly Pick<PlancheAPlanter, 'sorte'>[]): string {
  const mot = planches.every((p) => p.sorte === 'rang') ? 'rang' : planches.every((p) => p.sorte === 'gouttiere') ? 'gouttière' : 'planche';
  return `${String(planches.length)} ${mot}${planches.length > 1 ? 's' : ''}`;
}

export type PlantationAEcrire = Omit<DemandePlantation, 'fermeId'>;

export function plantationAEcrire(
  culture: { readonly especeId: string; readonly varieteId: string | null },
  date: { readonly datePlantation: string; readonly precisionDate: PrecisionDatePlantation },
  planches: readonly PlancheAPlanter[],
  nombrePlants: number | null,
): PlantationAEcrire {
  const { datePlantation, precisionDate } = date as DatePlantation;
  return { ...culture, datePlantation, precisionDate, nombrePlants, emplacements: planches.map(placeEntiere) };
}
