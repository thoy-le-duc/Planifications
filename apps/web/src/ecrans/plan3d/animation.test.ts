/**
 * Tests d'acceptation T118 (règles 6 et 7) : la batterie. L'animation des véhicules tourne tant qu'on regarde et se fige 10 s après le
 * dernier geste (toucher, molette, clavier) ; elle repart au prochain geste ; elle s'arrête quand l'onglet est caché. Pur.
 *
 * Contrat (animation.ts) :
 *   `PAUSE_ANIMATION_MS` = 10 000 ;
 *   `animationEncore(dernierGesteMs, maintenantMs, pageCachee)` : vrai tant que le dernier geste date de moins de 10 s et que la
 *     page est visible ; faux sans geste (null) ;

 *   T118 (relecture) : `animationEncore(dernierGesteMs, maintenantMs, pageCachee, suspendu?)` : `suspendu` vrai (lecture de la saison en
 *     cours) : jamais, même juste après un geste ; faux par défaut.
 *   `tempsEcoule(precedentMs, maintenantMs)` : secondes écoulées depuis l'image précédente, plafonnées à 0,25 s (une reprise après
 *     la pause ne fait pas sauter les véhicules) ; 0 sans image précédente.
 */
import { describe, expect, it } from 'vitest';
import { animationEncore, PAUSE_ANIMATION_MS, tempsEcoule } from './animation.ts';

describe('T118 : pause de l’animation', () => {
  it('la pause dure 10 s', () => {
    expect(PAUSE_ANIMATION_MS).toBe(10_000);
  });

  it('tourne juste après un geste, se fige 10 s après', () => {
    expect(animationEncore(1000, 1000, false)).toBe(true);
    expect(animationEncore(1000, 10_999, false)).toBe(true);
    expect(animationEncore(1000, 11_000, false)).toBe(false);
    expect(animationEncore(1000, 60_000, false)).toBe(false);
  });

  it('repart au prochain geste', () => {
    expect(animationEncore(1000, 20_000, false)).toBe(false);
    expect(animationEncore(20_000, 20_001, false)).toBe(true);
  });

  it('s’arrête dès que l’onglet est caché, et sans geste ni ouverture', () => {
    expect(animationEncore(1000, 1500, true)).toBe(false);
    expect(animationEncore(null, 1500, false)).toBe(false);
  });
});

describe('T118 : suspension pendant la lecture de la saison', () => {
  it('suspendue : aucune image d’animation, même juste après un geste ; reprise à la fin de la lecture', () => {
    expect(animationEncore(1000, 1001, false, true)).toBe(false);
    expect(animationEncore(1000, 1001, false, false)).toBe(true);
    expect(animationEncore(1000, 1001, false)).toBe(true);
    expect(animationEncore(1000, 5000, false, true)).toBe(false);
  });
});

describe('T118 : temps écoulé', () => {
  it('l’intervalle réel, en secondes', () => {
    expect(tempsEcoule(1000, 1033)).toBeCloseTo(0.033, 6);
  });

  it('plafonné à 0,25 s, nul sans image précédente ni retour en arrière', () => {
    expect(tempsEcoule(1000, 31_000)).toBe(0.25);
    expect(tempsEcoule(null, 31_000)).toBe(0);
    expect(tempsEcoule(5000, 4000)).toBe(0);
  });
});
