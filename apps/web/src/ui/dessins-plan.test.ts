/** T164 — chaque dessin de culture a son image pour les barres du plan (scripts/dessins-plan.ts). */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DESSINS } from './cultures.ts';

describe('T164 : les dessins du plan', () => {
  it('une image PNG par dessin', () => {
    expect(DESSINS.filter((nom) => !existsSync(new URL(`../../public/cultures-plan/${nom}.png`, import.meta.url)))).toEqual([]);
  });
});
