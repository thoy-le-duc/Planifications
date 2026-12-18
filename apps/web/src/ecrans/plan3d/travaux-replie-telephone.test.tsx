// @vitest-environment happy-dom
/**
 * T114 — au téléphone, « Travaux du jour » s'ouvre replié : une ligne fine « 9 travaux aujourd'hui »
 * au-dessus de la barre ; un tap le déplie. Sur grand écran, il reste ouvert au départ.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PanneauTravaux3d } from './PanneauTravaux.tsx';
import type { Travail3d } from './choix-travail.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const travaux: readonly Travail3d[] = Array.from({ length: 9 }, (_, i) => ({ rang: i + 1, cle: `t${String(i)}`, texte: `${String(i + 1)}. Semer — Serre`, planche: `p${String(i)}`, enRetard: false }));

let racine: Root | null = null;
let hote: HTMLElement | null = null;
function rendre(telephone: boolean): HTMLElement {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: telephone && q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
  hote = document.createElement('div');
  document.body.append(hote);
  racine = createRoot(hote);
  act(() => {
    racine?.render(createElement(PanneauTravaux3d, { travaux, actif: null, surChoisir: () => undefined }));
  });
  const p = hote.querySelector<HTMLElement>('[data-testid="travaux-du-jour-3d"]');
  if (p === null) throw new Error('panneau absent');
  return p;
}
afterEach(() => {
  act(() => {
    racine?.unmount();
  });
  hote?.remove();
  vi.unstubAllGlobals();
});

describe('T114 : panneau replié au téléphone', () => {
  it('au téléphone : replié au départ, une ligne « 9 travaux aujourd’hui »', () => {
    const p = rendre(true);
    expect(p.dataset.replie).toBe('oui');
    expect(p.textContent).toContain('9 travaux aujourd’hui');
    expect(p.querySelector('[data-testid="travaux-liste-3d"]')?.hasAttribute('hidden')).toBe(true);
  });

  it('un tap le déplie', () => {
    const p = rendre(true);
    act(() => {
      p.querySelector<HTMLElement>('[data-testid="travaux-replier-3d"]')?.click();
    });
    expect(p.dataset.replie).toBe('non');
  });

  it('sur grand écran : ouvert au départ', () => {
    expect(rendre(false).dataset.replie).toBe('non');
  });
});
