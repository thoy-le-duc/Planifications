/**
 * Tests d'acceptation T113 (règle 4) : deux étiquettes qui se chevauchent à l'écran ne restent pas
 * toutes les deux : la plus lointaine se cache. Module pur `etiquettes-visibles.ts`.
 *
 * Contrat : `etiquettesACacher(etiquettes)` reçoit des rectangles d'écran (px) { id, x, y, largeur, hauteur,
 * profondeur } où (x, y) est le centre et `profondeur` la distance à la caméra ; rend l'ensemble des `id` à
 * cacher. Parcours du plus proche au plus lointain : une étiquette est gardée si elle ne recouvre aucune
 * étiquette déjà gardée (bords qui se touchent : pas de recouvrement), sinon cachée. Égalité de profondeur :
 * l'ordre d'entrée. Une étiquette cachée n'en cache pas d'autre.
 */
import { describe, expect, it } from 'vitest';
import { etiquettesACacher } from './etiquettes-visibles.ts';

const e = (id: string, x: number, y: number, profondeur: number, largeur = 80, hauteur = 20) => ({ id, x, y, largeur, hauteur, profondeur });

describe('T113 : masquage des étiquettes qui se chevauchent', () => {
  it('aucune étiquette ne se chevauche : aucune cachée', () => {
    expect(etiquettesACacher([e('a', 50, 50, 10), e('b', 200, 50, 20), e('c', 50, 200, 30)]).size).toBe(0);
  });

  it('deux étiquettes qui se recouvrent : la plus lointaine se cache', () => {
    expect([...etiquettesACacher([e('proche', 100, 100, 10), e('loin', 130, 105, 25)])]).toEqual(['loin']);
    expect([...etiquettesACacher([e('loin', 130, 105, 25), e('proche', 100, 100, 10)])]).toEqual(['loin']);
  });

  it('bords qui se touchent seulement : les deux restent', () => {
    expect(etiquettesACacher([e('a', 100, 100, 10), e('b', 180, 100, 20)]).size).toBe(0);
  });

  it('une étiquette cachée n’en cache pas une troisième : a (proche) cache b, mais c ne touche que b', () => {
    const cachees = etiquettesACacher([e('a', 100, 100, 10), e('b', 150, 100, 20), e('c', 220, 100, 30)]);
    expect([...cachees]).toEqual(['b']);
  });

  it('une chaîne dense ne garde que des étiquettes disjointes, les plus proches d’abord', () => {
    const rangee = [0, 1, 2, 3, 4, 5].map((i) => e(`n${String(i)}`, 100 + i * 40, 100, 10 + i));
    const cachees = etiquettesACacher(rangee);
    const gardees = rangee.filter((r) => !cachees.has(r.id));
    expect(gardees.map((g) => g.id)).toEqual(['n0', 'n2', 'n4']);
  });

  it('même profondeur : l’ordre d’entrée décide', () => {
    expect([...etiquettesACacher([e('premier', 100, 100, 10), e('second', 110, 100, 10)])]).toEqual(['second']);
  });

  it('les trois étiquettes des serres de la capture de Théophane (Serre M1, Tunnel 1, Tunnel 2) : seules les moins proches disparaissent', () => {
    const cachees = etiquettesACacher([e('M1', 400, 1700, 30, 140, 28), e('T1', 500, 1710, 25, 140, 28), e('T2', 590, 1720, 20, 140, 28)]);
    expect(cachees.has('T2')).toBe(false);
    expect(cachees.has('T1')).toBe(true);
    expect(cachees.has('M1')).toBe(false);
  });
});
