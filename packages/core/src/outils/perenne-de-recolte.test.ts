/**
 * T161 (relecture) — la culture d'une récolte sans série ni campagne : la pérenne en place sur ses
 * planches ce jour-là. Une seule règle, pour la voix et MCP ; ambigu ou sans planche : rien n'est
 * deviné.
 */
import { describe, expect, it } from 'vitest';
import { cultureDesPlanches } from './perenne-de-recolte.ts';

const occupation = (planche: string, espece: string, du: string, au = '9999-12-31', plantation: string | null = `p-${espece}`, variete: string | null = null) => ({
  emplacement_id: planche,
  serie_id: plantation === null ? 's' : null,
  plantation_id: plantation,
  espece_id: espece,
  variete_id: variete,
  prevu_du: du,
  prevu_au: au,
  reel_du: null,
  reel_au: null,
});

describe('cultureDesPlanches', () => {
  const asperge = occupation('a', 'asperge', '2019-03-01');

  it('la pérenne en place sur la planche ce jour-là', () => {
    expect(cultureDesPlanches('2026-07-15', ['A'], [asperge])).toEqual({ especeId: 'asperge', varieteId: null });
  });

  it('arrachée le jour même, après la récolte du matin : c’est encore elle ; replantée d’une autre espèce ce jour-là : ambigu', () => {
    const fraise = occupation('a', 'fraise', '2024-03-01', '2026-07-15');
    expect(cultureDesPlanches('2026-07-15', ['a'], [fraise])).toEqual({ especeId: 'fraise', varieteId: null });
    expect(cultureDesPlanches('2026-07-15', ['a'], [fraise, occupation('a', 'kiwi', '2026-07-15')])).toBeNull();
  });

  it('ni avant sa plantation, ni après son arrachage, ni une série, ni une autre planche', () => {
    expect(cultureDesPlanches('2019-02-28', ['a'], [asperge])).toBeNull();
    expect(cultureDesPlanches('2026-07-15', ['a'], [occupation('a', 'asperge', '2019-03-01', '2026-07-14')])).toBeNull();
    expect(cultureDesPlanches('2026-07-15', ['a'], [occupation('a', 'radis', '2026-07-01', '2026-08-01', null)])).toBeNull();
    expect(cultureDesPlanches('2026-07-15', ['b'], [asperge])).toBeNull();
  });

  it('deux espèces possibles, ou sans planche : rien n’est deviné', () => {
    expect(cultureDesPlanches('2026-07-15', ['a', 'b'], [asperge, occupation('b', 'kiwi', '2019-03-01')])).toBeNull();
    expect(cultureDesPlanches('2026-07-15', [], [asperge])).toBeNull();
  });
});
