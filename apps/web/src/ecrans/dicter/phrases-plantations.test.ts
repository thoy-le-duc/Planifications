// @vitest-environment happy-dom
/**
 * T183c — le banc pour planter et semer (./test/table-plantations.ts) : une phrase, un cas. Zéro erreur muette ; une
 * phrase claire reste en un tap, et se corrige d'une confirmation.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aConfirmer, PHRASES, reponsesFausses, TablePlantations } from './test/table-plantations.ts';

let table: TablePlantations;
beforeAll(async () => {
  table = await TablePlantations.creer();
});
afterAll(() => {
  table.b.fermer();
});

const montrer = (fautes: readonly string[]): string => `${String(fautes.length)} fautes\n${fautes.slice(0, 12).join('\n')}`;

it('le banc : au moins 150 phrases différentes, des trois classes, et aucune altération filtrée', () => {
  expect(new Set(PHRASES.map((p) => p.phrase)).size).toBe(PHRASES.length);
  expect(PHRASES.length).toBeGreaterThanOrEqual(150);
  for (const classe of ['tap', 'tolere', 'demander']) expect(PHRASES.filter((p) => p.classe === classe).length).toBeGreaterThanOrEqual(15);
  expect(PHRASES.reduce((n, p) => n + reponsesFausses(p).length, 0)).toBeGreaterThan(10_000);
  expect(PHRASES.reduce((n, p) => n + aConfirmer(p).length, 0)).toBeGreaterThan(200);
});

describe.each([['un tap', 'tap'], ['tolérée', 'tolere'], ['à demander', 'demander']] as const)('phrases « %s »', (_nom, classe) => {
  const cas = PHRASES.filter((p) => p.classe === classe).map((p) => [p.phrase, p] as const);
  it.each(cas)('réponse juste : « %s »', (_p, p) => {
    const fautes = table.juste(p);
    expect(fautes.length, montrer(fautes)).toBe(0);
  });
  it.each(cas)('aucune erreur muette : « %s »', (_p, p) => {
    const fautes = table.muettes(p);
    expect(fautes.length, montrer(fautes)).toBe(0);
  });
});

describe('l’assistant se trompe : la ligne suit la phrase et l’annonce', () => {
  it.each(PHRASES.filter((p) => aConfirmer(p).length > 0).map((p) => [p.phrase, p] as const))('« %s »', (_p, p) => {
    const fautes = table.confirmations(p);
    expect(fautes.length, montrer(fautes)).toBe(0);
  });
});
