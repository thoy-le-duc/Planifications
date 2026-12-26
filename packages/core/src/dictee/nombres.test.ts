import { describe, expect, it } from 'vitest';
import { dosesSansUnite, dureesDites, quantitesDites, recoltesDites } from './index.ts';
import { lireNombre } from './nombres.ts';

describe('T183b : les nombres dits', () => {
  it.each<[string, number]>([
    ['zero', 0], ['un', 1], ['une', 1], ['seize', 16], ['dix-sept', 17], ['dix neuf', 19], ['vingt', 20], ['vingt-cinq', 25], ['vingt et un', 21], ['vingt et une', 21], ['trente et un', 31], ['cinquante cinq', 55],
    ['soixante', 60], ['soixante-dix', 70], ['soixante et onze', 71], ['soixante-quinze', 75], ['soixante dix sept', 77], ['quatre-vingt', 80], ['quatre-vingts', 80], ['quatre vingt un', 81], ['quatre-vingt-dix', 90], ['quatre-vingt-dix-sept', 97],
    ['cent', 100], ['cent vingt', 120], ['deux cents', 200], ['deux cent trente', 230], ['cent vingt et un', 121], ['neuf cent quatre-vingt-dix-neuf', 999], ['mille', 1000], ['deux mille', 2000], ['mille deux cents', 1200], ['trois mille cinq cent vingt', 3520],
    ['2', 2], ['1 200', 1200], ['2,5', 2.5], ['2.5', 2.5], ['0.250', 0.25], ['1,200', 1.2], ['deux et demi', 2.5], ['12 et demi', 12.5], ['une demie', 0.5],
    ['deux virgule cinq', 2.5], ['deux virgule vingt-cinq', 2.25], ['zero virgule zero cinq', 0.05], ['2 virgule 25', 2.25],
  ])('« %s » → %d', (dit, n) => {
    expect(lireNombre(dit)).toBe(n);
  });
  it.each([
    'dix douze', 'deux trois', 'deux-trois', 'trente quarante', 'vingt vingt-cinq', 'vingt-cinq trente', 'un deux', 'quinze vingt', 'cent deux cents', 'cent cent cinquante', 'deux trois cents', 'vingt cent', 'un cent', 'dix vingt', 'vingt et deux', 'soixante quatre-vingts', 'douze douze', 'zero cinq', 'deux mille trois mille',
    'deux virgule sept cinq', '1.500', '1.200',
  ])('« %s » : pas un nombre', (dit) => {
    expect(lireNombre(dit)).toBeNull();
  });

  it('partout : une fourchette ne donne ni dose, ni durée, ni récolte', () => {
    expect(quantitesDites('deux trois litres').map((q) => q.valeur)).toEqual([null]);
    expect(dosesSansUnite('dose deux trois')).toEqual([]);
    expect(dureesDites('arrosé vingt trente minutes').map((x) => x.minutes)).toEqual([null]);
    expect(dureesDites('arrosé vingt et une minutes').map((x) => x.minutes)).toEqual([21]);
    expect(['1.500 kilos', 'E 1 200 kilos', '100 200 kilos', '12000 kilos', '0 kilo'].map((t) => recoltesDites(t).map((q) => q.valeur))).toEqual([[null], [null], [null], [null], [null]]);
    expect(recoltesDites('dix douze bottes').map((q) => q.valeur)).toEqual([null]);
  });
});
