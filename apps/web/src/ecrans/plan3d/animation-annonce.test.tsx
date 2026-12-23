/**
 * T135 (suites) — ce que la toile annonce est ce qu'on voit : véhicules et éclairages ne sont là qu'une fois leur pièce entièrement montrée
 * (jamais pendant un geste qui la retient), et l'animation n'est « figée » qu'après avoir roulé, ou s'il n'y a rien à faire rouler.
 * Temps simulé.
 * @vitest-environment happy-dom
 */
import { createRoot, extend, type RootState } from '@react-three/fiber';
import { act } from 'react';
import { InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PAUSE_ANIMATION_MS } from './animation.ts';
import { genererCirculation, type Circulation } from './circulation.ts';
import { FermeAnimee } from './FermeAnimee.tsx';
import type { Scene } from './scene.ts';

extend({ InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
});
let demonter: (() => Promise<void>) | null = null;
afterEach(async () => {
  await demonter?.();
  demonter = null;
  vi.useRealTimers();
});

const chemins = [{ id: 'c', nom: null, largeur: 6, epaisseur: 0.02, nature: 'route' as const, segments: [{ cx: 0, cz: 0, longueur: 200, angle: 0 }] }];
const ROULE: Circulation = genererCirculation({ socles: [], volumes: [], batiments: [], chemins }, 'g');
const VIDE: Circulation = { trajets: [], vehicules: [], route: null };

async function monter(circulation: Circulation) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const toile = document.createElement('canvas');
  const rien = (): undefined => undefined;
  const moteur = {
    domElement: toile, compileAsync: () => Promise.resolve(), setPixelRatio: rien, setSize: rien, render: rien, dispose: rien, getPixelRatio: () => 1, shadowMap: {}, info: { autoReset: true, reset: rien }, outputColorSpace: '', toneMapping: 0,
    xr: { enabled: false, addEventListener: rien, removeEventListener: rien, setAnimationLoop: rien },
  };
  const r = createRoot(toile);
  await r.configure({ gl: (() => moteur) as never, frameloop: 'never', size: { width: 400, height: 300, top: 0, left: 0 }, dpr: 1 } as never);
  const auRepos = (t: () => void) => {
    const id = setTimeout(t, 0);
    return () => {
      clearTimeout(id);
    };
  };
  const scene = { chemins, batiments: [] } as unknown as Scene;
  const surAnimation = vi.fn<(montree: boolean) => void>();
  let etat: RootState | undefined;
  const montrer = (suspendu = false) =>
    act(async () => {
      etat = r
        .render(<FermeAnimee scene={scene} abris={scene} etats={false} belle={false} prete auRepos={auRepos} surAnimation={surAnimation} circulation={circulation} circulationAffichee eclairages={{ lampadaires: [], fenetres: [] }} nuit={false} suspendu={suspendu} />)
        .getState();
      await Promise.resolve();
    });
  demonter = () =>
    act(async () => {
      r.unmount();
      await Promise.resolve();
    });
  let t = 0;
  const passer = async (ms: number, chaque: () => void = () => undefined): Promise<void> => {
    const fin = performance.now() + ms;
    while (performance.now() < fin) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20);
        chaque();
        etat?.advance((t += 0.02));
      });
    }
  };
  /** Des maillages de la scène, combien restent cachés. */
  const caches = (): number => {
    let [tous, vus] = [0, 0];
    etat?.scene.traverse((o) => (tous += o instanceof Mesh ? 1 : 0));
    etat?.scene.traverseVisible((o) => (vus += o instanceof Mesh ? 1 : 0));
    return tous - vus;
  };
  return { toile, montrer, passer, caches, surAnimation };
}

it('un geste retient la pièce : ni véhicule annoncé ni « figee » ; au calme elle arrive, roule 10 s, puis se fige', async () => {
  expect(ROULE.vehicules.length).toBeGreaterThan(0);
  const b = await monter(ROULE);
  await b.montrer();
  document.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, buttons: 1 }));
  await b.passer(2000);
  expect(b.surAnimation).not.toHaveBeenCalledWith(true);
  expect(b.toile.dataset.animation).toBeUndefined();
  document.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
  for (let i = 0; i < 200 && b.toile.dataset.animation === undefined; i += 1) {
    if (b.caches() > 0) expect(b.surAnimation).not.toHaveBeenCalledWith(true);
    await b.passer(20);
  }
  expect(b.caches()).toBe(0);
  expect(b.surAnimation).toHaveBeenLastCalledWith(true);
  expect(b.toile.dataset.animation).toBe('active');
  await b.passer(PAUSE_ANIMATION_MS - 500);
  expect(b.toile.dataset.animation, 'dix secondes comptées depuis qu’on la voit').toBe('active');
  await b.passer(1000);
  expect(b.toile.dataset.animation).toBe('figee');
});

it('arrivée pendant la lecture de la saison : pas « figee » avant d’avoir roulé une première fois', async () => {
  const b = await monter(ROULE);
  await b.montrer(true);
  await b.passer(45_000); // Une étape toutes les 3 s au plus : la semaine ne change pas.
  expect(b.surAnimation).toHaveBeenLastCalledWith(true);
  expect(b.toile.dataset.animation).not.toBe('figee');
  await b.montrer(false);
  await b.passer(200);
  expect(b.toile.dataset.animation).not.toBe('figee');
});

it('aucun véhicule : rien ne roulera, « figee » dès que la pièce est là', async () => {
  const b = await monter(VIDE);
  await b.montrer();
  await b.passer(4000);
  expect(b.surAnimation).toHaveBeenLastCalledWith(true);
  expect(b.toile.dataset.animation).toBe('figee');
});
