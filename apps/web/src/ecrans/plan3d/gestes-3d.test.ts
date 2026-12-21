/**
 * Tests d'acceptation T117 (règles 3 et 6) : les gestes de la caméra et la distance d'affichage des noms.
 *
 * Contrat (gestes-3d.ts) :
 *   `distanceApresPincement(distanceDebut, ecartDebut, ecartActuel, bornes)` : les doigts s'écartent (ecartActuel >
 *     ecartDebut) → la caméra s'approche (distance plus petite), dans le même rapport ; ils se rapprochent → elle
 *     s'éloigne. Le résultat reste dans `bornes = { min, max }`. Un écart nul ou non fini laisse la distance de départ.
 *   `nomsLisibles(distance, distanceOuverture)` : vrai tant que la caméra n'est pas plus loin que 1,5 fois la vue
 *     d'ouverture (toute la ferme cadrée) ; faux au-delà (les noms disparaissent quand la caméra est loin).
 */
import { describe, expect, it } from 'vitest';
import { distanceApresPincement, nomsLisibles } from './gestes-3d.ts';

const BORNES = { min: 10, max: 300 } as const;

describe('T117 : pincement', () => {
  it('doigts écartés du double : la caméra s’approche de moitié', () => {
    expect(distanceApresPincement(100, 80, 160, BORNES)).toBeCloseTo(50, 6);
  });

  it('doigts rapprochés de moitié : la caméra s’éloigne du double', () => {
    expect(distanceApresPincement(100, 160, 80, BORNES)).toBeCloseTo(200, 6);
  });

  it('sans mouvement des doigts, la distance ne change pas', () => {
    expect(distanceApresPincement(123, 90, 90, BORNES)).toBeCloseTo(123, 9);
  });

  it('reste dans les bornes', () => {
    expect(distanceApresPincement(100, 10, 1000, BORNES)).toBe(10);
    expect(distanceApresPincement(100, 1000, 10, BORNES)).toBe(300);
  });

  it('un écart nul ou non fini laisse la distance de départ', () => {
    expect(distanceApresPincement(100, 0, 50, BORNES)).toBe(100);
    expect(distanceApresPincement(100, 50, 0, BORNES)).toBe(100);
    expect(distanceApresPincement(100, Number.NaN, 50, BORNES)).toBe(100);
  });
});

describe('T117 : noms selon la distance de la caméra', () => {
  it('visibles à la vue d’ouverture et un peu plus loin', () => {
    expect(nomsLisibles(100, 100)).toBe(true);
    expect(nomsLisibles(150, 100)).toBe(true);
  });

  it('visibles de près', () => {
    expect(nomsLisibles(20, 100)).toBe(true);
  });

  it('disparus quand la caméra est loin (au-delà de 1,5 fois la vue d’ouverture)', () => {
    expect(nomsLisibles(151, 100)).toBe(false);
    expect(nomsLisibles(400, 100)).toBe(false);
  });
});
