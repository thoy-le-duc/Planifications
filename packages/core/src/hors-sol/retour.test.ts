/**
 * T152 (relecture critique, point 2) — le chemin inverse : les cultures en pains d'une gouttière qui
 * redevient une planche se comptent en mètres.
 *
 * preparerRetourEnPlanche({ emplacements, metresConnus, occupations, aujourdhui })
 *   - emplacements : gouttières à rendre planches, ou planches déjà cultivées en pains (en défaut) ;
 *   - metresConnus : par id d'occupation, { longueurM, positionM } d'avant, repris tels quels tant que
 *     tous ceux de la planche tiennent ensemble dans sa longueur ;
 *   → { ok: true, occupations: [{ id, longueurM, positionM }] } (en cours et à venir seulement) ;
 *   sinon la part de pains en centimètres entiers, sans jamais dépasser la longueur.
 *   Planche en défaut : ses pains ne sont plus écrits ; 1 par mètre, ou le plus grand nombre porté.
 * planchesEnPains(emplacements, occupations, aujourdhui) → ids des planches et rangs cultivés en pains.
 */
import { describe, expect, it } from 'vitest';
import type { Emplacement, Occupation } from '../index.ts';
import { planchesEnPains, preparerRetourEnPlanche } from './index.ts';

const JOUR = '2026-12-24';
const e = (sorte: 'gouttiere' | 'planche', nombrePains = 30, longueurM = 30): Emplacement => ({ id: 'g', code: 'G1', longueurM, sorte, ...(sorte === 'gouttiere' ? { nombrePains } : {}) }) as unknown as Emplacement;
const o = (id: string, nombrePlaces: number, du = '2026-09-01', au = '2027-07-01'): Occupation =>
  ({ id, supprimeLe: null, emplacementId: 'g', occupant: { sorte: 'serie', serieId: id }, place: { unite: 'places', nombrePlaces }, positionM: null, prevuDu: du, prevuAu: au, reel: null }) as unknown as Occupation;
function metres(occupations: readonly Occupation[], emplacement = e('gouttiere'), metresConnus: Record<string, { longueurM: number; positionM: number | null }> = {}) {
  const r = preparerRetourEnPlanche({ emplacements: [emplacement], metresConnus, occupations, aujourdhui: JOUR });
  if (!r.ok) throw new Error(r.message);
  return r.occupations;
}

describe('T152 : pains → mètres', () => {
  it('à proportion, au centimètre, sans jamais dépasser', () => {
    expect(metres([o('a', 10), o('b', 20)])).toEqual([{ id: 'a', longueurM: 10, positionM: null }, { id: 'b', longueurM: 20, positionM: null }]);
    const tiers = metres([o('a', 9), o('b', 9), o('c', 9)], e('gouttiere', 27, 29.6));
    expect(tiers.map((x) => x.longueurM)).toEqual([9.86, 9.86, 9.86]);
  });

  it('les mètres d’avant sont repris, position comprise', () => {
    expect(metres([o('a', 9)], e('gouttiere', 27), { a: { longueurM: 10.37, positionM: 2 } })).toEqual([{ id: 'a', longueurM: 10.37, positionM: 2 }]);
  });

  it('… sauf s’ils ne tiennent plus avec ce qui a été posé depuis', () => {
    expect(metres([o('a', 15), o('b', 15)], e('gouttiere'), { a: { longueurM: 30, positionM: 0 } }).map((x) => [x.longueurM, x.positionM])).toEqual([[15, null], [15, null]]);
  });

  it('passées : laissées en pains ; cultures qui se suivent : chacune la sienne', () => {
    expect(metres([o('vieille', 30, '2025-01-01', '2025-06-01'), o('a', 30, '2026-09-01', '2027-01-01'), o('b', 30, '2027-01-01', '2027-06-01')]).map((x) => [x.id, x.longueurM])).toEqual([['a', 30], ['b', 30]]);
  });

  it('gouttière trop pleine : refusé, la planche est nommée', () => {
    const r = preparerRetourEnPlanche({ emplacements: [e('gouttiere')], metresConnus: {}, occupations: [o('a', 20), o('b', 20)], aujourdhui: JOUR });
    expect(!r.ok && r.message).toMatch(/G1/);
  });

  it('planche déjà cultivée en pains : signalée, et comptée à 1 pain par mètre au plus', () => {
    expect(planchesEnPains([e('planche')], [o('a', 10)], JOUR)).toEqual(['g']);
    expect(planchesEnPains([e('gouttiere')], [o('a', 10)], JOUR)).toEqual([]);
    expect(planchesEnPains([e('planche')], [o('a', 10, '2025-01-01', '2025-06-01')], JOUR)).toEqual([]);
    expect(metres([o('a', 10)], e('planche')).map((x) => x.longueurM)).toEqual([10]);
    expect(metres([o('a', 60)], e('planche')).map((x) => x.longueurM)).toEqual([30]);
  });
});
