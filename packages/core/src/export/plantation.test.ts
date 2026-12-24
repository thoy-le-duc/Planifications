/**
 * Tests d'acceptation T142 — export : une année reste une année. La colonne `plantation.precision_date`
 * est exportée ; quand elle vaut 'annee', `date_plantation` sort « 2019 » (CSV et ferme.json), jamais un
 * 1er janvier.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { chargerExport, type ModuleExport } from './test/contrat.ts';
import { lireCsv, objetsCsv } from './test/csv.ts';

let m: ModuleExport;
beforeAll(async () => {
  m = await chargerExport();
});

const horo = { cree_le: '2026-12-24T08:00:00.000Z', modifie_le: '2026-12-24T08:00:00.000Z', supprime_le: null };
const ligne = (id: string, ferme: string, date: string, precision: string) => ({ id, ferme_id: ferme, espece_id: 'e', variete_id: null, date_plantation: date, precision_date: precision, nombre_plants: null, date_arrachage: null, ...horo });

function fichiers() {
  return m.construireExport({
    fermeId: 'A',
    genereLe: '2026-12-24T08:00:00.000Z',
    tables: { plantation: [ligne('annee', 'A', '2019-01-01', 'annee'), ligne('jour', 'A', '2019-01-01', 'jour'), ligne('voisine', 'B', '2018-01-01', 'annee')] },
  });
}
const contenu = (chemin: string) => fichiers().find((f) => f.chemin === chemin)?.contenu ?? '';

describe('T142 export des plantations', () => {
  it('la précision est une colonne décrite', () => {
    expect(JSON.stringify(m.TABLES_EXPORTEES.plantation)).toContain('precision_date');
  });
  it('CSV : année seule « 2019 », date complète entière, pas l’autre ferme', () => {
    const lignes = objetsCsv(lireCsv(contenu('plantation.csv')));
    expect(lignes.map((l) => [l.id, l.date_plantation, l.precision_date, l.nombre_plants])).toEqual([
      ['annee', '2019', 'annee', ''],
      ['jour', '2019-01-01', 'jour', ''],
    ]);
  });
  it('ferme.json : de même', () => {
    const texte = contenu('ferme.json');
    expect(texte).toMatch(/"date_plantation":\s*"2019"/);
    expect(texte).toMatch(/"precision_date":\s*"annee"/);
    expect(texte).not.toContain('2018');
  });
});
