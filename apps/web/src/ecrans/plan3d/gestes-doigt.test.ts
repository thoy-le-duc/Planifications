/** T119 (relecture) : un doigt tremble plus qu'une souris : le seuil entre tap et glissé n'est pas le même. */
import { describe, expect, it } from 'vitest';

const CHEMIN = './gestes-3d.ts';

describe('T119 : seuil entre tap et glissé', () => {
  it('10 px CSS au doigt, 4 à la souris ; un geste relayé depuis un nom (T117) reste à 4', async () => {
    const m = (await import(/* @vite-ignore */ CHEMIN)) as { seuilDeGlisse(type: string, reel: boolean): number };
    expect(m.seuilDeGlisse('touch', true)).toBe(10);
    expect(m.seuilDeGlisse('mouse', true)).toBe(4);
    expect(m.seuilDeGlisse('pen', true)).toBe(4);
    expect(m.seuilDeGlisse('touch', false)).toBe(4);
  });
});
