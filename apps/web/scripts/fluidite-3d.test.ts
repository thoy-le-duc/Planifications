/**
 * T29b — seuil d'un intervalle fautif des e2e 3D : max(58,3 ms ; 2 × plancher mesuré), plafonné à
 * 100 ms (sinon une machine saturée relèverait le seuil jusqu'à ne plus rien voir).
 */
import { describe, expect, it } from 'vitest';
import { jugerDefilementRelatif, MEDIANE_NAVIGATION_MAX_MS, PLANCHER_MAX_MS, SEUIL_FAUTIF_PLAFOND_MS, seuilFautif } from '../e2e/fluidite-3d.ts';

describe('T29b : seuilFautif', () => {
  it('plancher rapide : le seuil historique de T27 (plus de 2 images perdues, 58,3 ms)', () => {
    expect(seuilFautif(10, 2)).toBeCloseTo(58.33, 1);
    expect(seuilFautif(16.7, 2)).toBeCloseTo(58.33, 1);
  });

  it('plancher lent : 2 × plancher', () => {
    expect(seuilFautif(40, 2)).toBe(80);
  });

  it('plancher très lent : plafonné à 100 ms', () => {
    expect(seuilFautif(500, 2)).toBe(100);
    expect(SEUIL_FAUTIF_PLAFOND_MS).toBe(100);
  });

  it('le test refuse de juger au-delà de 40 ms de plancher', () => {
    expect(PLANCHER_MAX_MS).toBe(40);
  });
});

/** T115 : cinq passages de 100 intervalles de 16,7 ms, dont `fautifs` intervalles de 100 ms par passage. */
function passages(fautifs: number, base = 16.7): { intervalles: number[] }[] {
  return Array.from({ length: 5 }, () => ({ intervalles: [...Array.from({ length: fautifs }, () => 100), ...Array.from({ length: 100 - fautifs }, () => base)] }));
}

describe('T115 : jugerDefilementRelatif, intervalles fautifs imputés aux tâches longues du fil principal', () => {
  it('sans relevé de tâches longues : tous les intervalles fautifs comptent (T27, T29)', () => {
    const v = jugerDefilementRelatif(passages(2), 58.3, 4, 6);
    expect(v.passagesSaccades).toBe(5);
    expect(v.fautifsTotal).toBe(10);
    expect(v.fluide).toBe(false);
  });

  it('CI lente de T114 : 36 intervalles fautifs, aucune tâche longue : fluide (le rendu ou la machine, pas le code)', () => {
    const v = jugerDefilementRelatif(passages(7), 58.3, 4, 6, { tachesLongues: 0 });
    expect(v.fautifsBruts).toBe(35);
    expect(v.fautifsTotal).toBe(0);
    expect(v.passagesSaccades).toBe(0);
    expect(v.fluide).toBe(true);
  });

  it('témoin : un fil principal bloqué (une tâche longue par à-coup) échoue comme avant', () => {
    const v = jugerDefilementRelatif(passages(4), 58.3, 4, 6, { tachesLongues: 20 });
    expect(v.passagesSaccades).toBe(5);
    expect(v.fautifsTotal).toBe(20);
    expect(v.fluide).toBe(false);
  });

  it('au plus autant d\u2019intervalles imputés que de tâches longues : 3 tâches longues, 3 intervalles imputés (sous le seuil de 6)', () => {
    const v = jugerDefilementRelatif(passages(7), 58.3, 4, 6, { tachesLongues: 3 });
    expect(v.fautifsTotal).toBe(3);
    expect(v.passagesSaccades).toBe(3);
    expect(v.fluide).toBe(true);
  });

  it('7 tâches longues sur autant d\u2019intervalles fautifs : 7 imputés, au-delà de 6 : échec', () => {
    expect(jugerDefilementRelatif(passages(7), 58.3, 4, 6, { tachesLongues: 7 }).fluide).toBe(false);
  });

  it('lenteur continue : intervalle médian au-delà de 50 ms, échec même sans tâche longue', () => {
    const lent = [{ intervalles: Array.from({ length: 100 }, () => 66.7) }];
    expect(jugerDefilementRelatif(lent, 100, 1, 6, { tachesLongues: 0, medianeMaxMs: MEDIANE_NAVIGATION_MAX_MS }).fluide).toBe(false);
    expect(jugerDefilementRelatif(passages(0, 33.4), 58.3, 4, 6, { tachesLongues: 0, medianeMaxMs: MEDIANE_NAVIGATION_MAX_MS }).fluide).toBe(true);
  });
});
