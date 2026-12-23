/**
 * T135 (CI) — les pièces de la ferme animée attendent la fin d'un geste, d'un vol, d'un mouvement de caméra ; pendant la lecture de la
 * saison (`suspendu`), une étape au plus par semaine affichée, juste après son image.
 * Temps simulé : le résultat ne dépend pas de la charge de la machine.
 * @vitest-environment happy-dom
 */
import { createRoot, extend, type RootState } from '@react-three/fiber';
import { act } from 'react';
import { InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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

async function monter() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const toile = document.createElement('canvas');
  const hote = document.createElement('div');
  hote.append(toile);
  document.body.append(hote);
  let etapes = 0;
  const moteur = {
    domElement: toile,
    compileAsync: () => Promise.resolve(),
    setPixelRatio: () => undefined,
    setSize: () => undefined,
    render: () => undefined,
    dispose: () => undefined,
    getPixelRatio: () => 1,
    shadowMap: {},
    xr: { enabled: false, addEventListener: () => undefined, removeEventListener: () => undefined, setAnimationLoop: () => undefined },
    info: { autoReset: true, reset: () => undefined },
    outputColorSpace: '',
    toneMapping: 0,
  };
  const r = createRoot(toile);
  await r.configure({ gl: (() => moteur) as never, frameloop: 'never', size: { width: 400, height: 300, top: 0, left: 0 }, dpr: 1 } as never);
  const auRepos = (t: () => void) => {
    const id = setTimeout(() => {
      etapes += 1;
      t();
    }, 0);
    return () => {
      clearTimeout(id);
    };
  };
  const chemins = [{ id: 'c', nom: null, largeur: 4, epaisseur: 0.02, nature: 'route', segments: [{ cx: 0, cz: 0, longueur: 200, angle: 0 }] }];
  const scene = { chemins, batiments: [], surfaces: [{ id: 's', sorte: 'cour', contour: [{ x: 0, z: 0 }, { x: 9, z: 0 }, { x: 9, z: 9 }] }] } as unknown as Scene;
  let etat: RootState | undefined;
  const montrer = (semaine: number, suspendu: boolean) =>
    act(async () => {
      etat = r
        .render(<FermeAnimee scene={scene} semaine={semaine} abris={scene} etats={false} belle={false} prete={false} auRepos={auRepos} circulation={{ trajets: [], vehicules: [], route: null }} circulationAffichee={false} eclairages={{ lampadaires: [], fenetres: [] }} nuit={false} suspendu={suspendu} />)
        .getState();
      await Promise.resolve();
    });
  demonter = () =>
    act(async () => {
      r.unmount();
      hote.remove();
      await Promise.resolve();
    });
  let t = 0;
  /** Des images tous les 10 ms environ, pendant `ms`. */
  const passer = async (ms: number, chaque: () => void = () => undefined): Promise<void> => {
    const fin = performance.now() + ms;
    while (performance.now() < fin) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
        chaque();
        etat?.advance((t += 0.01));
      });
    }
  };
  /** Maillages montés, montrés ou non. */
  const montes = (): number => {
    let n = 0;
    etat?.scene.traverse((o) => {
      if (o instanceof Mesh) n += 1;
    });
    return n;
  };
  const visibles = (): number => {
    let n = 0;
    etat?.scene.traverseVisible((o) => {
      if (o instanceof Mesh) n += 1;
    });
    return n;
  };
  const camera = () => {
    if (etat === undefined) throw new Error('racine fiber introuvable');
    return etat.camera;
  };
  return { toile, hote, montrer, passer, montes, visibles, camera, etapes: () => etapes };
}

it('doigt posé, vol en cours, caméra qui bouge : aucune pièce ne se monte ; au calme, toutes arrivent', async () => {
  const b = await monter();
  // Le morceau arrive au milieu d'un glissé : la scène le dit (Vue3d, `data-geste`).
  b.hote.dataset.geste = 'oui';
  await b.montrer(0, false);
  await b.passer(400);
  expect(b.montes(), 'glissé déjà commencé').toBe(0);
  document.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, buttons: 1 }));
  delete b.hote.dataset.geste;
  await b.passer(400);
  expect(b.montes(), 'doigt posé').toBe(0);
  b.toile.dataset.vol = 'oui';
  document.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
  await b.passer(400);
  expect(b.montes(), 'vol en cours').toBe(0);
  let x = 0;
  b.toile.dataset.vol = 'non';
  await b.passer(400, () => {
    b.camera().position.x = x += 1;
  });
  expect(b.montes(), 'caméra qui bouge').toBe(0);
  await b.passer(700);
  expect(b.visibles(), 'les routes et la cour').toBe(2);
});

it('un doigt se pose entre deux pièces : la suite attend qu’il se lève', async () => {
  const b = await monter();
  await b.montrer(0, false);
  while (b.montes() === 0) await b.passer(10);
  document.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, buttons: 1 }));
  const avant = b.visibles();
  await b.passer(400);
  expect([b.montes(), b.visibles()]).toEqual([1, avant]);
  document.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 }));
  await b.passer(700);
  expect(b.visibles()).toBe(2);
});

it('pendant la lecture : une étape au plus par semaine affichée', async () => {
  const b = await monter();
  await b.montrer(0, true);
  for (let semaine = 1; semaine <= 4; semaine += 1) {
    const avant = b.etapes();
    await b.montrer(semaine, true);
    await b.passer(150);
    expect(b.etapes() - avant).toBe(1);
  }
  await b.montrer(4, false);
  await b.passer(700);
  expect(b.visibles(), 'lecture finie, tout arrive').toBe(2);
});
