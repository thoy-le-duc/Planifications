/**
 * T102 (relecture) — le balancement des plants ne tient pas la vue éveillée : il dure 2 s après le dernier geste, s'arrête page cachée,
 * et ses images ne comptent pas pour la mesure de la qualité. Pur, sous Node.
 */
import { describe, expect, it } from 'vitest';
import { balancementEncore, DUREE_BALANCEMENT_MS, imageANoter, imageDeBalancement } from './balancement.ts';

describe('T102 : durée du balancement', () => {
  it('continue pendant 2 s après la dernière activité, pas au-delà', () => {
    expect(balancementEncore(1000, 1000, false)).toBe(true);
    expect(balancementEncore(1000, 1000 + DUREE_BALANCEMENT_MS - 1, false)).toBe(true);
    expect(balancementEncore(1000, 1000 + DUREE_BALANCEMENT_MS, false)).toBe(false);
    expect(DUREE_BALANCEMENT_MS).toBeLessThanOrEqual(2000);
  });
  it('ne démarre pas sans activité, et s’arrête aussitôt que la page est cachée', () => {
    expect(balancementEncore(null, 5, false)).toBe(false);
    expect(balancementEncore(1000, 1001, true)).toBe(false);
  });
});

describe('T102 : les images de balancement ne sont pas notées', () => {
  it('une image attendue par le balancement n’est pas notée, la suivante l’est', () => {
    imageDeBalancement.attendue = true;
    expect(imageANoter()).toBe(false);
    expect(imageANoter()).toBe(true);
  });
});
