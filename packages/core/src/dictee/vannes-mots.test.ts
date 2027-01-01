/**
 * T183c, « à corriger en premier » — une vanne dite en mots se lit avec la grammaire des nombres (./nombres.ts) : en
 * entier, ou pas du tout. « Vanne vingt et un » n'est pas la vanne 20 ; « quatre-vingt-un » n'est pas la 4.
 */
import { describe, expect, it } from 'vitest';
import { vannesDites } from './index.ts';
import { lireNombre } from './nombres.ts';

const numeros = (phrase: string): readonly number[] => vannesDites(phrase, ['Tunnel 2', 'E1']).map((v) => v.numero);

describe('T183c : une vanne dite en mots, en entier', () => {
  it.each<[string, readonly number[]]>([
    ['arrosé la vanne vingt et un', [21]],
    ['arrosé la vanne vingt-et-un', [21]],
    ['arrosé la vanne vingt et une, 20 minutes', [21]],
    ['arrosé la vanne cinquante et un', [51]],
    ['arrosé la vanne soixante et onze', [71]],
    ['arrosé la vanne soixante-et-onze', [71]],
    ['arrosé la vanne soixante-dix-sept', [77]],
    ['arrosé la vanne quatre-vingt-un', [81]],
    ['arrosé la vanne quatre vingt un', [81]],
    ['arrosé la vingt et un', [21]],
    ['arrosé la vingt-et-un 20 minutes', [21]],
    ['arrosé la soixante-dix-sept', [77]],
    ['arrosé le secteur trente et un', [31]],
    ['arrosé la vanne numéro vingt et un', [21]],
    ['arrosé la V vingt et un', [21]],
    ['arrosé les vannes vingt et un et vingt-deux', [21, 22]],
    ['arrosé les vannes 12 et treize', [12, 13]],
    ['arrosé la vanne vingt et un et la vingt-deux', [21, 22]],
    ['arrosé la vanne cent un', [101]],
  ])('« %s » : %j', (phrase, attendu) => {
    expect(numeros(phrase)).toEqual(attendu);
  });
});

describe('T183c : un nombre pas compris n’est jamais deviné', () => {
  it.each<[string, readonly number[]]>([
    // [phrase, numéros qui seraient devinés]
    ['arrosé la vanne dix douze', [10, 12]],
    ['arrosé la vanne vingt trente', [20, 30, 50]],
    ['arrosé la vanne deux-trois', [2, 3, 5]],
    ['arrosé la vanne vingt et deux', [20, 2, 22]],
    ['arrosé la vanne vingt et quelques', [20]],
  ])('« %s » : aucune de %j', (phrase, devines) => {
    expect(numeros(phrase).filter((n) => devines.includes(n))).toEqual([]);
  });
});

describe('T183c : les traits d’union ne changent pas un nombre', () => {
  it.each<[string, number]>([['vingt-et-un', 21], ['soixante-et-onze', 71], ['quatre-vingt-un', 81], ['trente-et-un', 31]])('« %s » → %d', (dit, n) => {
    expect(lireNombre(dit)).toBe(n);
  });
});

describe('T183c : garde, déjà juste', () => {
  it.each<[string, readonly number[]]>([
    ['arrosé la vanne vingt 20 minutes', [20]],
    ['arrosé la 21', [21]],
    ['arrosé la vanne n° 21', [21]],
    ['arrosé la douze 20 minutes', [12]],
  ])('« %s » : %j', (phrase, attendu) => {
    expect(numeros(phrase)).toEqual(attendu);
  });
});
