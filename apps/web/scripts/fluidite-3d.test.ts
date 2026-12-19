/**
 * T29b — seuil d'un intervalle fautif des e2e 3D : max(58,3 ms ; 2 × plancher mesuré), plafonné à
 * 100 ms (sinon une machine saturée relèverait le seuil jusqu'à ne plus rien voir).
 */
import { describe, expect, it } from 'vitest';
import { jugerDefilementRelatif, MEDIANE_NAVIGATION_MAX_MS, type ReleveCharge, PLANCHER_MAX_MS, SEUIL_FAUTIF_PLAFOND_MS, seuilFautif } from '../e2e/fluidite-3d.ts';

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

/** T115 : un passage de 100 intervalles de `base` ms, avec un intervalle de 100 ms aux rangs `fautifs` ; `fins` cumulés depuis `debut`. */
function passage(fautifs: readonly number[], debut: number, base = 16.7): { intervalles: number[]; fins: number[] } {
  const intervalles = Array.from({ length: 100 }, (_, k) => (fautifs.includes(k) ? 100 : base));
  let t = debut;
  const fins = intervalles.map((d) => (t += d));
  return { intervalles, fins };
}
/** Cinq passages, chacun avec `n` intervalles fautifs (rangs 10, 20, …), séparés de 10 s. */
function cinq(n: number, base = 16.7) {
  return Array.from({ length: 5 }, (_, p) => passage(Array.from({ length: n }, (_, k) => 10 * (k + 1)), 10_000 * p, base));
}
/** Début (ms) de l'intervalle de rang `rang` du passage `p` de `cinq(n)`. */
function debutIntervalle(p: number, rang: number, n: number, base = 16.7): number {
  const dep = 10_000 * p;
  const fautifsAvant = Array.from({ length: n }, (_, k) => 10 * (k + 1)).filter((r) => r < rang).length;
  return dep + (rang - fautifsAvant) * base + fautifsAvant * 100;
}
const SANS_CHARGE: ReleveCharge = { taches: [], frames: [], loaf: true };

describe('T115 : jugerDefilementRelatif, intervalles fautifs imputés au code seulement s\u2019une tâche longue ou un script lourd les recouvre', () => {
  it('relevé impossible (null) ou absent : règle stricte, aucun fautif excusé', () => {
    for (const charge of [null, undefined]) {
      const v = jugerDefilementRelatif(cinq(2), 58.3, 4, 6, { charge });
      expect(v.passagesSaccades).toBe(5);
      expect(v.fautifsTotal).toBe(10);
      expect(v.chargeMesuree).toBe(false);
      expect(v.fluide).toBe(false);
    }
  });

  it('passages sans instants de fin : règle stricte même avec un relevé', () => {
    const sansFins = cinq(2).map(({ intervalles }) => ({ intervalles }));
    expect(jugerDefilementRelatif(sansFins, 58.3, 4, 6, { charge: SANS_CHARGE }).fautifsTotal).toBe(10);
  });

  it('CI lente de T114 : 35 fautifs, aucune tâche longue : excusés, fluide', () => {
    const v = jugerDefilementRelatif(cinq(7), 58.3, 4, 6, { charge: SANS_CHARGE });
    expect(v.fautifsBruts).toBe(35);
    expect(v.fautifsTotal).toBe(0);
    expect(v.passagesSaccades).toBe(0);
    expect(v.chargeMesuree).toBe(true);
    expect(v.fluide).toBe(true);
  });

  it('témoin : une tâche longue sur chaque à-coup, tous imputés, échec', () => {
    const taches = Array.from({ length: 5 }, (_, p) => Array.from({ length: 4 }, (_, k) => ({ debut: debutIntervalle(p, 10 * (k + 1), 4), duree: 100 }))).flat();
    const v = jugerDefilementRelatif(cinq(4), 58.3, 4, 6, { charge: { taches, frames: [], loaf: true } });
    expect(v.passagesSaccades).toBe(5);
    expect(v.fautifsTotal).toBe(20);
    expect(v.fluide).toBe(false);
  });

  it('recouvrement temporel : une tâche longue ailleurs dans la scène n\u2019excuse pas les autres intervalles (et inversement)', () => {
    // Une seule tâche longue, sur le premier fautif du passage 0 : 1 imputé sur 35, les 34 autres sont excusés.
    const une = [{ debut: debutIntervalle(0, 10, 7), duree: 100 }];
    const v = jugerDefilementRelatif(cinq(7), 58.3, 4, 6, { charge: { taches: une, frames: [], loaf: true } });
    expect(v.fautifsTotal).toBe(1);
    expect(v.passagesSaccades).toBe(1);
    // Des tâches longues nombreuses mais loin de tout fautif : rien n'est imputé à tort, ni excusé à tort.
    const loin = Array.from({ length: 50 }, (_, k) => ({ debut: 60_000 + 200 * k, duree: 100 }));
    expect(jugerDefilementRelatif(cinq(2), 58.3, 4, 6, { charge: { taches: loin, frames: [], loaf: true } }).fautifsTotal).toBe(0);
  });

  it('par passage : 7 imputés dans un seul passage dépassent les 6, sans autre passage saccadé', () => {
    const p0 = passage([10, 20, 30, 40, 50, 60, 70], 0);
    const autres = Array.from({ length: 4 }, (_, p) => passage([], 10_000 * (p + 1)));
    const taches = [10, 20, 30, 40, 50, 60, 70].map((r) => ({ debut: p0.fins[r] ?? 0, duree: 100 }));
    const v = jugerDefilementRelatif([p0, ...autres], 58.3, 4, 6, { charge: { taches, frames: [], loaf: true } });
    expect(v.fautifsTotal).toBe(7);
    expect(v.passagesSaccades).toBe(1);
    expect(v.fluide).toBe(false);
  });

  it('image longue (LoAF) avec 25 ms de script ou plus : impute l\u2019intervalle, même sans tâche longue (régression de 42 à 50 ms)', () => {
    const frames = [{ debut: debutIntervalle(0, 10, 1) + 40, duree: 45, script: 30 }];
    const v = jugerDefilementRelatif(cinq(1), 58.3, 4, 6, { charge: { taches: [], frames, loaf: true } });
    expect(v.fautifsTotal).toBe(1);
    expect(v.passagesSaccades).toBe(1);
    const legere = [{ debut: frames[0]?.debut ?? 0, duree: 45, script: 5 }];
    expect(jugerDefilementRelatif(cinq(1), 58.3, 4, 6, { charge: { taches: [], frames: legere, loaf: true } }).fautifsTotal).toBe(0);
  });

  it('lenteur continue : intervalle médian au-delà de 50 ms, échec même sans tâche longue', () => {
    const lent = [{ intervalles: Array.from({ length: 100 }, () => 66.7), fins: Array.from({ length: 100 }, (_, k) => 66.7 * (k + 1)) }];
    expect(jugerDefilementRelatif(lent, 100, 1, 6, { charge: SANS_CHARGE, medianeMaxMs: MEDIANE_NAVIGATION_MAX_MS }).fluide).toBe(false);
    expect(jugerDefilementRelatif(cinq(0, 33.4), 58.3, 4, 6, { charge: SANS_CHARGE, medianeMaxMs: MEDIANE_NAVIGATION_MAX_MS }).fluide).toBe(true);
  });
});
