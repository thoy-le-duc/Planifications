// @vitest-environment happy-dom
/**
 * T183b — le banc des récoltes de séries (./test/table-recoltes-series.ts) : une phrase, un cas. Zéro récolte fausse
 * écrite sans que l'écart soit annoncé ; les phrases claires restent en un tap, et se corrigent d'une confirmation.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aConfirmer, PHRASES, reponsesFausses, TableSeries } from './test/table-recoltes-series.ts';

let table: TableSeries;
beforeAll(async () => {
  table = await TableSeries.creer();
});
afterAll(() => {
  table.b.fermer();
});

it('le banc : au moins 150 phrases différentes, des trois classes, et aucune altération filtrée', () => {
  expect(new Set(PHRASES.map((p) => p.phrase)).size).toBe(PHRASES.length);
  expect(PHRASES.length).toBeGreaterThanOrEqual(150);
  for (const classe of ['tap', 'tolere', 'demander']) expect(PHRASES.filter((p) => p.classe === classe).length).toBeGreaterThanOrEqual(15);
  expect(PHRASES.reduce((n, p) => n + reponsesFausses(p).length, 0)).toBeGreaterThan(10_000);
  expect(PHRASES.reduce((n, p) => n + aConfirmer(p).length, 0)).toBeGreaterThan(300);
});

describe.each([['un tap', 'tap'], ['tolérée', 'tolere'], ['à demander', 'demander']] as const)('phrases « %s »', (_nom, classe) => {
  it.each(PHRASES.filter((p) => p.classe === classe).map((p) => [p.phrase, p] as const))('« %s »', (_p, p) => {
    const fautes = table.fautes(p);
    expect(fautes.length, `${String(fautes.length)} fautes\n${fautes.slice(0, 12).join('\n')}`).toBe(0);
  });
});
