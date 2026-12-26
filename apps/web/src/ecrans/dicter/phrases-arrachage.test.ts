// @vitest-environment happy-dom
/**
 * T183 — le banc d'arrachage (./test/table-arrachage.ts). Une réponse fausse du modèle n'écrit rien, ou exactement
 * ce que la phrase dit ; une réponse juste s'écrit en un tap, ou la phrase est dans la liste de celles qui demandent
 * un geste.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fermerTout } from './test/ferme-perennes.ts';
import { PHRASES_ARRACHAGE, reponsesFausses, TableArrachage, type PhraseArrachage } from './test/table-arrachage.ts';

let table: TableArrachage;
beforeAll(async () => {
  table = await TableArrachage.creer();
});
afterAll(() => {
  fermerTout();
});

const justes = PHRASES_ARRACHAGE.filter((p) => p.demande === undefined);
const demandes = PHRASES_ARRACHAGE.filter((p) => p.demande !== undefined);

describe('T183 : le banc d’arrachage', () => {
  it('assez de phrases, et la liste de celles qui demandent un geste reste courte', () => {
    expect(PHRASES_ARRACHAGE.filter((p) => p.juste.some((m) => m.type === 'arracher' || m.tache === 'arrachage')).length).toBeGreaterThanOrEqual(40);
    expect(demandes.length).toBeLessThanOrEqual(10);
  });

  const serie = (p: PhraseArrachage): boolean => p.juste.some((m) => m.tache === 'arrachage');
  it('assez de séries, et assez de réponses fausses', () => {
    expect(justes.filter(serie).length).toBeGreaterThanOrEqual(10);
    expect(PHRASES_ARRACHAGE.reduce((n, p) => n + reponsesFausses(p).length, 0)).toBeGreaterThan(5_000);
  });

  const cas = (phrases: readonly PhraseArrachage[]) => phrases.map((p) => [p.phrase, p] as const);
  it.each(cas(justes))('« %s » : la réponse juste s’écrit en un tap, telle que la phrase le dit', (_, p) => {
    const { ecrit, pourquoi } = table.lire(p.phrase, p.juste);
    expect(ecrit, pourquoi.join(' ; ')).toEqual([...p.attendu].sort());
  });

  it.each(cas(demandes))('« %s » demande un geste : la réponse juste n’écrit rien en un tap', (_, p) => {
    expect(table.lire(p.phrase, p.juste).ecrit, p.demande).toBeNull();
  });

  it.each(cas(PHRASES_ARRACHAGE))('« %s », réponse fausse : aucun arrachage faux écrit en silence', (_, p) => {
    const attendu = JSON.stringify([...p.attendu].sort());
    const erreurs = reponsesFausses(p).flatMap(([famille, modele]) => {
      const { ecrit } = table.lire(p.phrase, modele);
      return ecrit === null || JSON.stringify(ecrit) === attendu ? [] : [`${famille} · ${JSON.stringify(modele)}\n  ${ecrit.join(' ; ')}`];
    });
    expect(erreurs.join('\n')).toBe('');
  });
});
