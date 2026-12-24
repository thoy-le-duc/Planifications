/**
 * T142 — les ordres d'une plantation, pour l'écran de saisie comme pour « Valider » de la dictée : les
 * lignes de `preparerPlantation`, vérifiées par les règles que le serveur rejoue. Une plantation, une
 * transaction. Annuler : suppression douce, jamais de DELETE.
 */
import { validerOccupationDePlantation, validerPlantation } from '@planif/core';
import { preparerPlantation } from '@planif/core/plantation';
import type { OrdreEcriture, PorteDonnees } from '@planif/sync';
import { generateur } from '../serie/ecritures.ts';
import type { PlantationAEcrire } from './calculs.ts';

/** Une ligne refusée par les règles du serveur : jamais écrite. */
export class PlantationRefusee extends Error {}

type Valeur = string | number | null;

function inserer(table: 'plantation' | 'occupation', l: Readonly<Record<string, Valeur>>): OrdreEcriture {
  const colonnes = Object.keys(l);
  return { sql: `INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, parametres: Object.values(l) };
}

const horloge = (): Date => new Date();

export function ordresPlantation(fermeId: string, p: PlantationAEcrire, maintenant: () => Date = horloge): { readonly id: string; readonly ordres: readonly OrdreEcriture[] } {
  const { plantation, occupations } = preparerPlantation({ ...p, fermeId }, generateur(maintenant));
  const lue = validerPlantation(plantation);
  if (!lue.ok) throw new PlantationRefusee(lue.erreur.message);
  for (const o of occupations) {
    const r = validerOccupationDePlantation(o, lue.valeur);
    if (!r.ok) throw new PlantationRefusee(r.erreur.message);
  }
  const iso = maintenant().toISOString();
  const horodatee = (l: Readonly<Record<string, Valeur>>) => ({ ...l, cree_le: iso, modifie_le: iso });
  return { id: lue.valeur.id, ordres: [inserer('plantation', horodatee(plantation)), ...occupations.map((o) => inserer('occupation', horodatee(o)))] };
}

type Table = 'plantation' | 'occupation';
const marquer = (table: Table, id: string, supprimeLe: string | null, iso: string): OrdreEcriture => ({ sql: `UPDATE ${table} SET supprime_le = ?, modifie_le = ? WHERE id = ?`, parametres: [supprimeLe, iso, id] });

/** Annuler : la plantation et ses occupations encore actives, supprimées doucement. */
export async function ordresSuppressionPlantation(porte: PorteDonnees, id: string, maintenant: () => Date = horloge): Promise<readonly OrdreEcriture[]> {
  return (await preparerSuppression(porte, id, maintenant)).ordres;
}

/** La suppression, et de quoi rétablir exactement les lignes qu'elle a supprimées. */
export async function preparerSuppression(
  porte: PorteDonnees,
  id: string,
  maintenant: () => Date = horloge,
): Promise<{ readonly ordres: readonly OrdreEcriture[]; readonly retablir: () => readonly OrdreEcriture[] }> {
  const iso = maintenant().toISOString();
  const actives = async (table: Table, colonne: 'id' | 'plantation_id') => (await porte.lire<{ readonly id: string }>(`SELECT id FROM ${table} WHERE ${colonne} = ? AND supprime_le IS NULL`, [id])).map((l) => ({ table, id: l.id }));
  const lignes = [...(await actives('plantation', 'id')), ...(await actives('occupation', 'plantation_id'))];
  return {
    ordres: lignes.map((l) => marquer(l.table, l.id, iso, iso)),
    retablir: () => lignes.map((l) => marquer(l.table, l.id, null, maintenant().toISOString())),
  };
}
