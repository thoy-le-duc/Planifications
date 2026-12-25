/** T143b — une zone n'est retenue que si elle est dite ; deux doses vont chacune au nom le plus proche, ou à personne. */
import { describe, expect, it } from 'vitest';
import { associerDoses, partoutDit, zoneEntendue } from './index.ts';

const ZONES = ['Serre à légumes E', 'E1', 'Tunnel 2', 'Tunnel 3'];

describe('T143b : la zone est-elle dite ?', () => {
  it.each<[string, string, boolean]>([
    ['E1', 'traité les tomates de E1', true], ['E1', 'traité les tomates de E 1', true], ['E1', 'traité les tomates', false], ['Tunnel 2', 'les fraises du tunnel deux', true],
    ['Tunnel 2', 'les fraises du tunnel 3', false], ['Tunnel 2', 'les fraises du tunnel', false], ['Serre à légumes E', 'dans la serre à légumes', true], ['Serre à légumes E', 'dans la serre', true], ['Serre à légumes E', 'les légumes de E1', false],
  ])('%s dans « %s » : %s', (zone, phrase, dite) => {
    expect(zoneEntendue(zone, phrase, ZONES)).toBe(dite);
  });
  it('« toutes les tomates », « partout »', () => {
    expect(['traité toutes les tomates', 'traité partout', 'traité les tomates'].map(partoutDit)).toEqual([true, true, false]);
  });
});

describe('T143b : chaque dose au nom le plus proche', () => {
  const lire = (phrase: string, noms: string[]) => associerDoses(phrase, noms).map((q) => (q === null ? null : [q.valeur, q.unite]));
  it.each<[string, ([number, string] | null)[]]>([
    ['success 4 2 litres hectare et bouillie bordelaise 3 kilos hectare', [[2, 'L/ha'], [3, 'kg/ha']]],
    ['2 litres de success 4 et 3 kilos de bouillie bordelaise', [[2, 'L'], [3, 'kg']]],
    ['bouillie bordelaise 3 kilos, success 4 2 litres', [[2, 'L'], [3, 'kg']]],
    ['success 4 et bouillie bordelaise, 2 litres et 3 kilos', [null, null]],
    ['success 4 2 litres et bouillie bordelaise', [[2, 'L'], null]],
    ['success 4 et bouillie bordelaise 2 kilos', [null, null]],
    ['2 kilos de success 4 et bouillie bordelaise', [null, null]],
    ['success 4 2 litres 3 kilos bouillie bordelaise', [null, null]],
    ['success 4 2 litres dans 300 litres et bouillie bordelaise 3 kilos', [[2, 'L'], [3, 'kg']]],
  ])('« %s »', (phrase, attendu) => {
    expect(lire(phrase, ['success 4', 'bouillie bordelaise'])).toEqual(attendu);
  });
});
