/** T161 (relecture) — MCP `recoltes` : l'espèce d'une récolte sans série ni campagne, par la règle du cœur. */
import { describe, expect, it } from 'vitest';
import { lireRecoltes, type Client } from './lectures.ts';

const recolte = (id: string, planches: readonly string[]) => ({ id, date: '2026-07-14', serie_id: null, campagne_id: null, espece: null, quantite: 30, unite: 'kg', categorie: null, emplacement_ids: planches });
const occupation = (planche: string, espece: string) => ({ emplacement_id: planche, serie_id: null, plantation_id: `p-${espece}`, espece_id: espece, variete_id: null, prevu_du: '2019-03-01', prevu_au: '9999-12-31', reel_du: null, reel_au: null });

/** Postgres simulé : les récoltes, les occupations des planches, les espèces. */
const client = (recoltes: readonly object[]): Client =>
  ({
    query: (sql: string) =>
      Promise.resolve({
        rows: sql.includes("e.type = 'recolte'") ? recoltes : sql.includes('FROM occupation') ? [occupation('a', 'e1'), occupation('b', 'e1'), occupation('b', 'e2')] : [{ id: 'e1', nom: 'Asperge' }, { id: 'e2', nom: 'Kiwi' }],
      }),
  }) as unknown as Client;

describe('MCP : recoltes', () => {
  it('nomme la pérenne de la planche ; ambigu ou sans planche : « sans culture reconnue »', async () => {
    const lignes = await lireRecoltes(client([recolte('1', ['a']), recolte('2', ['b']), recolte('3', [])]), 'f', '2026-07-01', '2026-07-31', 0);
    expect(lignes.map((l) => l.espece)).toEqual(['Asperge', 'sans culture reconnue', 'sans culture reconnue']);
  });
});
