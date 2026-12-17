import { describe, expect, it } from 'vitest';
import { estDateIso, jourDeParis } from './serveur.ts';

describe('dates de l’agent (T104)', () => {
  it('le jour courant est celui de Paris', () => {
    expect(jourDeParis(new Date('2026-10-10T08:00:00Z'))).toBe('2026-10-10');
    expect(jourDeParis(new Date('2026-10-10T22:30:00Z'))).toBe('2026-10-11');
    expect(jourDeParis(new Date('2026-01-31T23:30:00Z'))).toBe('2026-02-01');
  });

  it('une date est AAAA-MM-JJ et existe au calendrier', () => {
    expect(estDateIso('2026-02-28')).toBe(true);
    expect(estDateIso('2028-02-29')).toBe(true);
    for (const v of ['2026-02-30', '2026-13-01', '2026-1-01', '10/10/2026', '', '2026-10-10T00:00']) expect(estDateIso(v), v).toBe(false);
  });
});
