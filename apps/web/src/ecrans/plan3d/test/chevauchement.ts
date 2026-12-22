/** Relecture de T119 : une seconde batavia sur T2-P02, à partir du 3 mai, avant le départ de la première (7 juin). */
import type { Banc } from '../../serie/test/outils.ts';
import { OCCUPATION_LAITUE, SERIE_LAITUE } from '../../serie/test/ferme-serie.ts';

export const SERIE_SECONDE = '0192f0c1-1212-7000-8000-000000000f01';
export const OCCUPATION_SECONDE = '0192f0c1-1212-7000-8000-000000000f02';

async function copier(b: Banc, table: 'serie' | 'occupation', id: string, changements: Readonly<Record<string, string | number>>): Promise<void> {
  const ligne = b.base.lireDirect<Record<string, string | number | null>>(`SELECT * FROM ${table} WHERE id = ?`, [id])[0];
  if (ligne === undefined) throw new Error(`${table} ${id} absente`);
  const copie = { ...ligne, ...changements };
  const colonnes = Object.keys(copie);
  await b.base.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, colonnes.map((c) => copie[c] ?? null));
}

export async function ajouterChevauchement(b: Banc): Promise<void> {
  await copier(b, 'serie', SERIE_LAITUE, { id: SERIE_SECONDE });
  await copier(b, 'occupation', OCCUPATION_LAITUE, { id: OCCUPATION_SECONDE, serie_id: SERIE_SECONDE, prevu_du: '2027-05-03', prevu_au: '2027-07-05' });
}
