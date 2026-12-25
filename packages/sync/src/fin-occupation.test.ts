/** T157 — la fin d'une occupation en SQLite est exactement celle de `periodeOccupation` ; et la porte s'en sert (T152). */
import { describe, expect, it } from 'vitest';
import { DATE_SANS_FIN, finOccupationSqlite, periodeOccupation, type DateCalendaire, type Id } from '@planif/core';
import { SCHEMA_LOCAL } from './schema.ts';
import { creerBaseMemoire } from './test/base-memoire.ts';
import { culturesMalComptees } from './unites.ts';

const CAS: readonly (readonly [nom: string, serie: boolean, prevuDu: string, prevuAu: string, du: string | null, au: string | null, fin: string])[] = [
  ['rien de noté', true, '2027-04-05', '2027-06-07', null, null, '2027-06-07'],
  ['5 jours en retard', true, '2027-04-05', '2027-06-07', '2027-04-10', null, '2027-06-12'],
  ['en avance', true, '2027-04-05', '2027-06-07', '2027-03-31', null, '2027-06-07'],
  ['à cheval sur un 29 février et une année', true, '2027-12-20', '2028-02-25', '2027-12-27', null, '2028-03-03'],
  ['en retard, arrachée', true, '2027-04-05', '2027-06-07', '2027-04-10', '2027-05-18', '2027-05-18'],
  ['pérenne plantée plus tard que noté : pas de report', false, '2027-04-05', '2028-06-07', '2027-04-10', null, '2028-06-07'],
  ['sans fin', false, '2024-04-01', DATE_SANS_FIN, '2024-04-05', null, DATE_SANS_FIN],
  ['série sans fin', true, '2024-04-01', DATE_SANS_FIN, '2024-04-05', null, DATE_SANS_FIN],
];

describe('T157 : fin d’une occupation, SQLite et cœur', () => {
  it.each(CAS)('%s', async (_nom, serie, prevuDu, prevuAu, du, au, fin) => {
    const base = creerBaseMemoire(SCHEMA_LOCAL);
    await base.execute('INSERT INTO occupation (id, serie_id, plantation_id, prevu_du, prevu_au, reel_du, reel_au) VALUES (?, ?, ?, ?, ?, ?, ?)', ['o', serie ? 's' : null, serie ? null : 'p', prevuDu, prevuAu, du, au]);
    expect(base.lireDirect<{ fin: string }>(`SELECT ${finOccupationSqlite('o')} AS fin FROM occupation o`)[0]?.fin).toBe(fin);
    base.fermer();
    const coeur = periodeOccupation({
      occupant: serie ? { sorte: 'serie', serieId: 's' as Id<'Serie'> } : { sorte: 'plantation', plantationId: 'p' as Id<'Plantation'> },
      prevuDu: prevuDu as DateCalendaire,
      prevuAu: prevuAu as DateCalendaire,
      reel: du === null ? null : { du: du as DateCalendaire, au: au as DateCalendaire | null },
    });
    expect(coeur.au ?? DATE_SANS_FIN).toBe(fin);
  });

  it('unités (T152) : en retard et encore là, la culture mal comptée se voit ; à l’heure, elle est finie', async () => {
    const base = creerBaseMemoire(SCHEMA_LOCAL);
    await base.execute(`INSERT INTO emplacement (id, code, sorte, longueur_m) VALUES ('e', 'G1', 'gouttiere', 20)`);
    await base.execute(`INSERT INTO occupation (id, emplacement_id, serie_id, longueur_m, prevu_du, prevu_au, reel_du) VALUES ('o', 'e', 's', 10, '2027-04-05', '2027-06-07', '2027-04-10')`);
    const lire = <T,>(sql: string, p?: readonly unknown[]) => base.getAll<T>(sql, p);
    expect((await culturesMalComptees(lire, '2027-06-09')).map((c) => c.id)).toEqual(['o']);
    await base.execute(`UPDATE occupation SET reel_du = '2027-04-05'`);
    expect(await culturesMalComptees(lire, '2027-06-09')).toEqual([]);
    base.fermer();
  });
});
