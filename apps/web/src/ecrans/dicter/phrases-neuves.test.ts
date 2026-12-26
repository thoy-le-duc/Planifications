// @vitest-environment happy-dom
/**
 * T183 — les phrases neuves (./test/table-neuves.ts) : deux ou trois gestes mêlés à un arrachage, et des façons de
 * parler. La réponse juste écrit l'attendu, ou se demande ; une réponse fausse n'arrache jamais autre chose.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fermerTout } from './test/ferme-perennes.ts';
import { TableArrachage } from './test/table-arrachage.ts';
import { alterees, PHRASES_NEUVES, planchesArrachees } from './test/table-neuves.ts';

let table: TableArrachage;
beforeAll(async () => {
  table = await TableArrachage.creer();
});
afterAll(() => {
  fermerTout();
});

const arrachages = (l: readonly string[]): string => JSON.stringify(planchesArrachees(l));

describe('T183 : phrases neuves', () => {
  it.each(PHRASES_NEUVES.map((p) => [p.phrase, p] as const))('« %s »', (_, p) => {
    const { ecrit, pourquoi } = table.lire(p.phrase, p.juste);
    expect(ecrit ?? [], pourquoi.join(' ; ')).toEqual([...p.attendu].sort());
    const faux = alterees(p).flatMap((m) => {
      const lu = table.lire(p.phrase, m).ecrit;
      return lu === null || arrachages(lu) === arrachages(p.vrai ?? p.attendu) ? [] : [`${JSON.stringify(m)}\n  ${lu.join(' ; ')}`];
    });
    expect(faux.join('\n')).toBe('');
  });
});
