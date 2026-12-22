/**
 * T111 : le garde-fou « publication ↔ flux » (T67) lit aussi les flux à plusieurs requêtes (`queries`), sans rien perdre de sa rigueur :
 * chaque requête compte, et une forme inconnue lève au lieu de passer.
 */
import { describe, expect, it } from 'vitest';
import { ecartsPublicationFlux, tablesDesFlux } from './test/publication-flux.ts';

const SELECTION = (table: string): string => `SELECT * FROM ${table} WHERE ferme_id IN (SELECT ferme_id FROM fermes_actives)`;
const regles = (flux: string): string => `config:
  edition: 3
with:
  fermes_actives: SELECT id AS ferme_id FROM ferme
streams:
  zone:
    query: ${SELECTION('zone')}
  plan:
    auto_subscribe: true
${flux}`;
const PLAN = regles(`    queries:
      - ${SELECTION('emplacement')}
      - ${SELECTION('arbre')}
`);

describe('T111 : flux à plusieurs requêtes', () => {
  it('la table principale de chaque requête compte', () => {
    expect(tablesDesFlux(PLAN)).toEqual({ principales: ['arbre', 'emplacement', 'zone'], lues: ['arbre', 'emplacement', 'ferme', 'zone'] });
    expect(ecartsPublicationFlux(['arbre', 'emplacement', 'zone', 'ferme'], PLAN).sansPublication).toEqual([]);
  });

  it('une table lue par la 2e requête d’un flux mais non publiée est signalée', () => {
    expect(ecartsPublicationFlux(['emplacement', 'zone', 'ferme'], PLAN).sansPublication).toEqual(['arbre']);
  });

  it('une table publiée absente de toute requête est signalée', () => {
    expect(ecartsPublicationFlux(['arbre', 'emplacement', 'surface_plan', 'zone'], PLAN).sansFlux).toEqual(['surface_plan']);
  });

  it.each([
    ['`query` et `queries` à la fois', `    query: ${SELECTION('emplacement')}\n    queries:\n      - ${SELECTION('arbre')}\n`, /à la fois/],
    ['ni `query` ni `queries`', '', /requête attendue/],
    ['`queries` vide', '    queries: []\n', /liste non vide/],
    ['`queries` qui n’est pas une liste', `    queries: ${SELECTION('arbre')}\n`, /liste non vide/],
    ['une entrée qui n’est pas un texte', `    queries:\n      - ${SELECTION('arbre')}\n      - 12\n`, /requête 2 : requête attendue/],
    ['une entrée sans table', `    queries:\n      - ${SELECTION('arbre')}\n      - SELECT 1\n`, /aucune table lue/],
  ])('%s : lève une erreur', (_cas, flux, attendu) => {
    expect(() => tablesDesFlux(regles(flux))).toThrow(attendu);
  });
});
