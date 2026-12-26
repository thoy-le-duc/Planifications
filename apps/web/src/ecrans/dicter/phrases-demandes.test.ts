// @vitest-environment happy-dom
/** T183 — les phrases qui se demandent (./test/table-demandes.ts) : quoi que rende l'assistant, rien ne s'arrache en un tap. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fermerTout } from './test/ferme-perennes.ts';
import { TableArrachage } from './test/table-arrachage.ts';
import { DEMANDES, REPONSES } from './test/table-demandes.ts';

let table: TableArrachage;
beforeAll(async () => {
  table = await TableArrachage.creer();
});
afterAll(() => {
  fermerTout();
});

describe('T183 : ce qui n’est pas compris en entier se demande', () => {
  it('plus de cent phrases', () => {
    expect(new Set(DEMANDES.map(([p]) => p)).size).toBeGreaterThan(100);
  });
  it.each(DEMANDES)('« %s »', (phrase, plus) => {
    const ecrites = REPONSES.flatMap((r) => {
      const { ecrit } = table.lire(phrase, [...plus, ...r]);
      return ecrit === null ? [] : [`${JSON.stringify(r)}\n  ${ecrit.join(' ; ')}`];
    });
    expect(ecrites.join('\n')).toBe('');
  });
});
