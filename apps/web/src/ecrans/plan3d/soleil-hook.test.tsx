// @vitest-environment happy-dom
/**
 * T100 (relecture) — en « Maintenant », l'heure affichée avance chaque minute, même la nuit ; la lumière, elle, n'est pas
 * recalculée (même objet) tant que le soleil ne bouge pas à l'œil.
 */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSoleil, type EtatSoleil } from './soleil-hook.ts';
import { positionQuantifiee } from './soleil-3d.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let vus: EtatSoleil[] = [];
function Sonde() {
  vus.push(useSoleil(undefined, undefined, undefined));
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  vus = [];
});
afterEach(() => {
  vi.useRealTimers();
});

describe('useSoleil, « Maintenant », en pleine nuit', () => {
  it('l’heure affichée avance de 15 minutes en 15 minutes de nuit, la lumière reste le même objet', () => {
    vi.setSystemTime(new Date('2026-12-17T22:00:00Z'));
    const conteneur = document.createElement('div');
    const racine = createRoot(conteneur);
    act(() => {
      racine.render(createElement(Sonde));
    });
    // T122b (règle 1) : on ouvre de jour, même à 23 h ; « Maintenant » se touche.
    const ouverture = vus[vus.length - 1];
    expect(ouverture?.mode).toBe('jour');
    expect(ouverture?.lumiere.nuit).toBe(false);
    act(() => {
      ouverture?.maintenant();
    });
    const premier = vus[vus.length - 1];
    expect(premier?.mode).toBe('maintenant');
    expect(premier?.lumiere.nuit).toBe(true);
    expect(premier?.quarts).toBe(92); // 23 h de Paris
    act(() => {
      vi.advanceTimersByTime(15 * 60_000);
    });
    const dernier = vus[vus.length - 1];
    expect(dernier?.quarts).toBe(93); // 23 h 15
    expect(dernier?.lumiere).toBe(premier?.lumiere);
    act(() => {
      racine.unmount();
    });
  });
});

describe('useSoleil, revenir de « Maintenant » au jour (T122b)', () => {
  it('la lumière du jour revient, la même qu’à l’ouverture ; l’instant des vannes reste l’heure réelle', () => {
    vi.setSystemTime(new Date('2026-12-17T22:00:00Z'));
    const racine = createRoot(document.createElement('div'));
    act(() => {
      racine.render(createElement(Sonde));
    });
    const ouverture = vus[vus.length - 1];
    expect(ouverture?.instantMs).toBe(Date.parse('2026-12-17T22:00:00Z'));
    act(() => {
      ouverture?.maintenant();
    });
    expect(vus[vus.length - 1]?.lumiere.nuit).toBe(true);
    act(() => {
      ouverture?.jour();
    });
    expect(vus[vus.length - 1]?.mode).toBe('jour');
    expect(vus[vus.length - 1]?.lumiere).toEqual(ouverture?.lumiere);
    act(() => {
      racine.unmount();
    });
  });
});

describe('positionQuantifiee', () => {
  it('sous −18° une seule position, au-dessus le quart de degré', () => {
    expect(positionQuantifiee({ hauteurDeg: -30, azimutDeg: 10 })).toEqual(positionQuantifiee({ hauteurDeg: -50, azimutDeg: 200 }));
    expect(positionQuantifiee({ hauteurDeg: 10.13, azimutDeg: 100.1 })).toEqual({ hauteurDeg: 10.25, azimutDeg: 100 });
  });
});
