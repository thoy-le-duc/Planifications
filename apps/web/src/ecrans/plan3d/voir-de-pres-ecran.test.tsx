// @vitest-environment happy-dom
/**
 * T122c (règles 1, 4, 5) — le branchement : « Voir de près », « Remonter » toujours là, le bouton
 * retour du navigateur, Échap. Contrat : ./test/contrat-allee.ts.
 */
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DonneesMonde, ModuleAllee, PoseVue, Trajet } from './test/contrat-allee.ts';
import { TESTID_A_PIED as T } from './test/contrat-allee.ts';

const CHEMIN = './APied.tsx';
const CHEMIN_ALLEE = './allee.ts';
const HAUT: PoseVue = { position: { x: 0, y: 60, z: 70 }, cible: { x: 0, y: 0, z: 0 } };

interface MarcheurCamera {
  readonly pose: () => PoseVue;
  readonly trajet: (depart: PoseVue, arrivee: PoseVue, dureeMs: number) => Trajet;
  readonly fin: () => void;
}
type CiblePilote = { readonly sorte: string } | ((depart: PoseVue) => PoseVue) | null;
interface APied {
  readonly actif: boolean;
  readonly entrer: (cible: { readonly sorte: 'planche' | 'zone'; readonly id: string }) => boolean;
  readonly commandes: ReactElement | null;
}

let racine: Root;
let conteneur: HTMLDivElement;
let toile: HTMLCanvasElement;
let aPied: APied;
const marcheRef: { current: MarcheurCamera | null } = { current: null };
const vols: string[] = [];
const poses: PoseVue[] = [];
/** La caméra de la vue, réduite à son contrat : une cible nommée fait quitter le sol. */
const piloteRef = {
  current: (cible: CiblePilote): void => {
    if (typeof cible === 'function') {
      poses.push(cible(marcheRef.current?.pose() ?? HAUT));
      vols.push('sol');
    } else if (cible === null) poses.push(marcheRef.current?.pose() ?? HAUT);
    else {
      vols.push(cible.sorte);
      const quitte = marcheRef.current;
      marcheRef.current = null;
      quitte?.fin();
    }
  },
};

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vols.length = 0;
  poses.length = 0;
  marcheRef.current = null;
  const { useAPied } = (await import(/* @vite-ignore */ CHEMIN)) as { useAPied: (p: object) => APied };
  const allee = (await import(/* @vite-ignore */ CHEMIN_ALLEE)) as ModuleAllee;
  const donnees: DonneesMonde = { planches: [0, 1].map((i) => ({ id: `p${String(i)}`, zoneId: 'z', x: 0, z: i * 1.5, longueur: 30, largeur: 1, angle: 0, haut: 0.3 })), batiments: [] };
  const monde = allee.mondeDe(donnees);
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  toile = document.createElement('canvas');
  conteneur.append(toile);
  const zone = document.createElement('div');
  conteneur.append(zone);
  const toileRef = { current: toile };
  function Essai() {
    aPied = useAPied({ monde, toileRef, piloteRef, marcheRef, surTap: () => undefined });
    return aPied.commandes;
  }
  racine = createRoot(zone);
  act(() => {
    racine.render(createElement(Essai));
  });
});
afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
});

const un = (id: string): HTMLElement | null => conteneur.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const descendre = (id = 'p0'): void => {
  act(() => {
    aPied.entrer({ sorte: 'planche', id });
  });
};

describe('T122c : descendre et remonter', () => {
  it('en haut : pas de « Remonter » ; au sol : il est là, à 1,65 m, et la toile le dit', () => {
    expect(un(T.remonter)).toBeNull();
    descendre();
    expect(un(T.remonter)).not.toBeNull();
    expect(toile.dataset.aPied).toBe('oui');
    expect(marcheRef.current?.pose().position.y).toBeCloseTo(1.65, 5);
  });

  it('« Remonter » ramène à la vue d’ensemble', () => {
    descendre();
    act(() => {
      un(T.remonter)?.click();
    });
    expect(vols).toEqual(['sol', 'ferme']);
    expect(marcheRef.current).toBeNull();
    expect(un(T.remonter)).toBeNull();
    expect(toile.dataset.aPied).toBeUndefined();
  });

  it('le bouton retour du navigateur remonte, une seule fois ; Échap aussi', () => {
    descendre();
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });
    expect(vols).toEqual(['sol', 'ferme']);
    descendre();
    act(() => {
      toile.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(vols).toEqual(['sol', 'ferme', 'sol', 'ferme']);
  });

  it('au clavier : flèches pour tourner et avancer ; sans geste, rien ne bouge', () => {
    descendre();
    const avant = marcheRef.current?.pose();
    expect(marcheRef.current?.pose()).toEqual(avant);
    const n = poses.length;
    act(() => {
      toile.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    });
    expect(poses.length).toBe(n + 1);
    const p = marcheRef.current?.pose().position;
    expect(Math.hypot((p?.x ?? 0) - (avant?.position.x ?? 0), (p?.z ?? 0) - (avant?.position.z ?? 0))).toBeGreaterThan(0.2);
  });

  it('planche inconnue : on ne descend pas', () => {
    let pris = true;
    act(() => {
      pris = aPied.entrer({ sorte: 'planche', id: 'zzz' });
    });
    expect(pris).toBe(false);
    expect(un(T.remonter)).toBeNull();
  });
});
