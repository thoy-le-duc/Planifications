/**
 * T114 — regroupement des pastilles de travaux qui se toucheraient sur l'écran : une seule pastille
 * « N travaux » à la place (pastilles-groupes.ts). Un pastille « fixe » (le travail choisi, ou les
 * travaux des autres, grisés) n'entre jamais dans un groupe.
 */
import { describe, expect, it } from 'vitest';
import { libelleGroupe, regrouper, type ElementPastille } from './pastilles-groupes.ts';

const el = (id: string, x: number, y: number, nombre = 1, fixe = false): ElementPastille => ({ id, x, y, largeur: 44, hauteur: 44, nombre, fixe });

describe('T114 : regrouper', () => {
  it('deux pastilles qui se touchent deviennent un groupe de la somme de leurs travaux', () => {
    const g = regrouper([el('a', 100, 100, 2), el('b', 120, 110, 1)]);
    expect(g).toHaveLength(1);
    expect(g[0]?.membres).toEqual(['a', 'b']);
    expect(g[0]?.chef).toBe('a');
    expect(g[0]?.nombre).toBe(3);
    expect(g[0]?.x).toBe(110);
    expect(g[0]?.y).toBe(105);
  });

  it('deux pastilles éloignées restent seules', () => {
    expect(regrouper([el('a', 100, 100), el('b', 300, 100)])).toEqual([]);
  });

  it('un contact en chaîne fait un seul groupe', () => {
    const g = regrouper([el('a', 100, 100), el('b', 140, 100), el('c', 180, 100)]);
    expect(g).toHaveLength(1);
    expect(g[0]?.membres).toEqual(['a', 'b', 'c']);
    expect(g[0]?.nombre).toBe(3);
  });

  it('deux groupes séparés restent deux groupes', () => {
    const g = regrouper([el('a', 0, 0), el('b', 20, 0), el('c', 500, 500), el('d', 520, 500)]);
    expect(g.map((x) => x.membres)).toEqual([['a', 'b'], ['c', 'd']]);
  });

  it('une pastille fixe (travail choisi, travaux des autres) n’entre jamais dans un groupe', () => {
    expect(regrouper([el('a', 100, 100, 1, true), el('b', 110, 100)])).toEqual([]);
  });

  it('le texte du groupe : « 3 travaux »', () => {
    expect(libelleGroupe(3)).toBe('3 travaux');
  });
});
