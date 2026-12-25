/** T143b — « 2 kilos en tout » sur plusieurs cultures : réparti selon la surface, au total exact. */
import { describe, expect, it } from 'vitest';
import { repartirQuantite } from './index.ts';

describe('T143b : répartir une quantité totale selon la surface', () => {
  it('2 kg sur 48 et 24 m² : deux tiers, un tiers', () => {
    expect(repartirQuantite(2, [48, 24])).toEqual([1.333, 0.667]);
  });
  it.each<[number, number[]]>([[2, [1, 1, 1]], [0.05, [13, 29, 7]], [500, [3, 3, 1]], [1.2345, [10, 20]], [7, [48]], [15, [0.5, 1000]]])('%d sur %j : la somme fait le total', (total, surfaces) => {
    const parts = repartirQuantite(total, surfaces) ?? [];
    expect(parts).toHaveLength(surfaces.length);
    expect(parts.reduce((s, x) => s + x, 0)).toBeCloseTo(total, 9);
    expect(parts.every((p) => p > 0)).toBe(true);
  });
  it.each<[number, number[]]>([[0, [1]], [-2, [1]], [Number.NaN, [1]], [2, []], [2, [48, 0]], [2, [48, -1]], [2, [48, Number.NaN]], [1, [1, 10_000_000]]])('%d sur %j : pas de part inventée', (total, surfaces) => {
    expect(repartirQuantite(total, surfaces)).toBeNull();
  });
});
