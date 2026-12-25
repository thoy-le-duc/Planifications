/**
 * T58 — l'état des serres : lignes lues et événement écrit, communs aux boutons (./serres-commun.tsx) et à la dictée
 * (../dicter/terrain.ts, T143d). Les règles sont celles du cœur (@planif/core/abris).
 */
import { comparerAbris, equipementsDeZone, validerEquipementsAbri, EQUIPEMENTS_ABRI, type EvenementEtatAbri, type ZoneAbri } from '@planif/core/abris';
import type { DateCalendaire, EquipementAbri, Id, SourceSaisie, TypeAbri } from '@planif/core';
import type { RequeteSurveillee, SaisieEvenement } from '@planif/sync';

type Requete<T> = RequeteSurveillee<T> & { readonly convertir: (l: Readonly<Record<string, unknown>>) => T };
type L = Readonly<Record<string, unknown>>;
const txt = (v: unknown): string => (typeof v === 'string' ? v : '');
const TYPES_ABRI: readonly string[] = ['plein_champ', 'tunnel', 'serre', 'hors_sol'];
const estEquipement = (v: unknown): v is EquipementAbri => typeof v === 'string' && (EQUIPEMENTS_ABRI as readonly string[]).includes(v);

/** Une zone lue de la base locale (liste illisible : celle de son type d'abri, comme une liste nulle). */
function zoneDeLigne(l: L): ZoneAbri {
  const brute = l.equipements_abri;
  const liste = brute === null || brute === undefined ? null : validerEquipementsAbri(brute);
  const typeAbri = TYPES_ABRI.includes(txt(l.type_abri)) ? (txt(l.type_abri) as TypeAbri) : 'plein_champ';
  return { id: txt(l.id), nom: txt(l.nom), typeAbri, equipementsAbri: liste?.ok === true ? liste.valeur : null };
}

/** Un changement d'état lu du journal local ; null si son détail est illisible. */
function evenementDeLigne(l: L): EvenementEtatAbri | null {
  const equipement = l.equipement;
  const zoneId = txt(l.zone).toLowerCase();
  if (!estEquipement(equipement) || zoneId === '') return null;
  const sorte = l.remplace_sorte;
  return {
    id: txt(l.id),
    zoneId,
    equipement,
    // json_extract rend 1 ou 0 pour un booléen JSON.
    actif: l.actif === 1 || l.actif === true,
    horodatage: txt(l.horodatage),
    remplaceSorte: sorte === 'correction' || sorte === 'annulation' ? sorte : null,
    remplaceEvenementId: typeof l.remplace_evenement_id === 'string' ? l.remplace_evenement_id : null,
  };
}

/** Abris de LA ferme, non supprimés, qui déclarent au moins un équipement ; triés par nom. */
export function abrisDeclares(zones: readonly ZoneAbri[]): ZoneAbri[] {
  return zones.filter((z) => equipementsDeZone(z).length > 0).sort(comparerAbris);
}

/** Les zones non supprimées de la ferme, avec leur liste d'équipements. */
export const requeteZonesAbri = (fermeId: string): Requete<ZoneAbri> => ({
  sql: 'SELECT id, nom, type_abri, equipements_abri FROM zone WHERE ferme_id = ? AND supprime_le IS NULL',
  parametres: [fermeId],
  tables: ['zone'],
  convertir: zoneDeLigne,
});

/** Les changements d'état écrits dans LA ferme, chaînes comprises : le cœur juge ce qui est en vigueur. */
export const requeteEtatsAbri = (fermeId: string): Requete<EvenementEtatAbri | null> => ({
  sql: `SELECT id, horodatage, remplace_sorte, remplace_evenement_id,
               json_extract(detail, '$.zoneId') AS zone, json_extract(detail, '$.equipement') AS equipement, json_extract(detail, '$.actif') AS actif
        FROM evenement WHERE ferme_id = ? AND type = 'etat_abri' AND json_valid(detail)`,
  parametres: [fermeId],
  tables: ['evenement'],
  convertir: evenementDeLigne,
});

export interface DetailEtat {
  readonly zoneId: string;
  readonly equipement: EquipementAbri;
  readonly actif: boolean;
}

/** L'événement d'un changement d'état ; `note` (dictée) : ce qu'ouvert ou fermé ne dit pas (« à moitié »). */
export function saisieEtatAbri(date: string, detail: DetailEtat, remplace: SaisieEvenement['remplaceEvenement'], source: SourceSaisie = 'tap', note: string | null = null): SaisieEvenement {
  return { type: 'etat_abri', date: date as DateCalendaire, source, culture: null, emplacementIds: [], note, photos: [], remplaceEvenement: remplace, detail: { ...detail, zoneId: detail.zoneId as Id<'Zone'> } };
}
