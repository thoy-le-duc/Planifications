// @vitest-environment happy-dom
/** T119 (relecture) : une seule fiche à la fois dans la 3D (planche, serre, vanne) ; le panneau des travaux se replie. */
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

const CHEMIN = './fiche-unique.ts';
type Hook = (qui: string, ouverte: boolean, fermer: () => void) => void;

describe('T119 : une seule fiche à la fois', () => {
  it('ouvrir une fiche ferme les autres, dans les deux sens', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const { useFicheUnique } = (await import(/* @vite-ignore */ CHEMIN)) as { useFicheUnique: Hook };
    const ouvrir: Record<string, () => void> = {};
    function Fiche({ qui }: { readonly qui: string }) {
      const [ouverte, setOuverte] = useState(false);
      ouvrir[qui] = () => {
        setOuverte(true);
      };
      useFicheUnique(qui, ouverte, () => {
        setOuverte(false);
      });
      return ouverte ? createElement('p', null, qui) : null;
    }
    const conteneur = document.createElement('div');
    const racine = createRoot(conteneur);
    act(() => {
      racine.render(['planche', 'vanne', 'abri'].map((qui) => createElement(Fiche, { key: qui, qui })));
    });
    for (const qui of ['vanne', 'planche', 'abri', 'planche']) {
      act(() => {
        ouvrir[qui]?.();
      });
      expect(conteneur.textContent).toBe(qui);
    }
    act(() => {
      racine.unmount();
    });
  });
});
