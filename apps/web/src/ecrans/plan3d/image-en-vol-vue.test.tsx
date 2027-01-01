/**
 * T180 — la retenue dans la scène : seules les animations d'ambiance (véhicules, balancement des plants) attendent la carte graphique ;
 * un geste et un changement à l'écran ont leur image tout de suite. Toile « à la demande » simulée : une image n'est dessinée que si
 * elle a été demandée. Temps simulé.
 * @vitest-environment happy-dom
 */
import { createRoot, extend, useFrame } from '@react-three/fiber';
import { act, type ReactElement } from 'react';
import { InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PAUSE_ANIMATION_MS } from './animation.ts';
import { useBalancement } from './balancement-hook.ts';
import { imageDeBalancement } from './balancement.ts';
import { genererCirculation, type Circulation } from './circulation.ts';
import { FermeAnimee } from './FermeAnimee.tsx';
import { ATTENTE_MAX_MS } from './image-en-vol.ts';
import type { Scene } from './scene.ts';

extend({ InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial });

let cachee = false;
beforeEach(() => {
  cachee = false;
  // Global : laissé posé par les images des véhicules des essais précédents (la vue l'efface à chaque image).
  imageDeBalancement.attendue = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => cachee });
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
const scene = { chemins, batiments: [] } as unknown as Scene;

/** Une carte qui finit ses images ou non, au choix. */
function carte() {
  const barrieres: { rendue: boolean }[] = [];
  const c = {
    finit: false,
    lectures: 0,
    barrieres,
    SYNC_GPU_COMMANDS_COMPLETE: 1,
    SYNC_STATUS: 2,
    UNSIGNALED: 3,
    fenceSync: () => {
      const b = { rendue: false };
      barrieres.push(b);
      return b;
    },
    getSyncParameter: () => {
      c.lectures += 1;
      return c.finit ? 4 : 3;
    },
    deleteSync: (b: object) => {
      (b as { rendue: boolean }).rendue = true;
    },
  };
  return c;
}

async function monter(contexte: unknown, piece: (nuit: boolean) => ReactElement) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const toile = document.createElement('canvas');
  const rien = (): undefined => undefined;
  const moteur = {
    domElement: toile, getContext: () => contexte, compileAsync: () => Promise.resolve(), setPixelRatio: rien, setSize: rien, render: rien, dispose: rien, getPixelRatio: () => 1, shadowMap: {}, info: { autoReset: true, reset: rien }, outputColorSpace: '', toneMapping: 0,
    xr: { enabled: false, addEventListener: rien, removeEventListener: rien, setAnimationLoop: rien },
  };
  const r = createRoot(toile);
  await r.configure({ gl: (() => moteur) as never, frameloop: 'never', size: { width: 400, height: 300, top: 0, left: 0 }, dpr: 1 } as never);
  let demandee = true;
  let images = 0;
  let t = 0;
  let store: ReturnType<typeof r.render> | undefined;
  const montrer = (nuit = false) =>
    act(async () => {
      store = r.render(piece(nuit));
      await Promise.resolve();
    });
  await montrer();
  await act(async () => {
    store?.setState({
      invalidate: () => {
        demandee = true;
      },
    });
    await Promise.resolve();
  });
  demonter = () =>
    act(async () => {
      r.unmount();
      await Promise.resolve();
    });
  /** Fait passer le temps ; rend le nombre d'images dessinées. Page cachée : le navigateur n'en dessine aucune. */
  const passer = async (ms: number): Promise<number> => {
    const avant = images;
    for (let fait = 0; fait < ms; fait += 10) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
        if (!demandee || cachee) return;
        demandee = false;
        images += 1;
        store?.getState().advance((t += 0.01));
      });
    }
    return images - avant;
  };
  /** La toile change de moteur (refaite) : les retenues sont à reprendre ; une image est demandée, comme le fait la vue. */
  const refaire = async (): Promise<void> => {
    await act(async () => {
      store?.setState({ gl: { ...moteur } as never });
      await Promise.resolve();
    });
    demandee = true;
  };
  return { montrer, passer, refaire };
}

const ferme = (nuit: boolean): ReactElement => {
  const auRepos = (t: () => void) => {
    const id = setTimeout(t, 0);
    return () => {
      clearTimeout(id);
    };
  };
  return <FermeAnimee scene={scene} abris={scene} etats={false} belle={false} prete auRepos={auRepos} surAnimation={() => undefined} circulation={ROULE} circulationAffichee eclairages={{ lampadaires: [], fenetres: [] }} nuit={nuit} suspendu={false} />;
};

function Balance(): null {
  const balancer = useBalancement();
  useFrame(() => {
    balancer(true, () => undefined);
  });
  return null;
}

/** Véhicules arrivés, en train de rouler. */
async function rouler(contexte: unknown) {
  const vue = await monter(contexte, ferme);
  await vue.passer(2000);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
  await vue.passer(200);
  return vue;
}

it('carte à jour : les véhicules gardent leur cadence (environ 30 images par seconde)', async () => {
  const c = carte();
  c.finit = true;
  const vue = await rouler(c);
  expect(await vue.passer(1000)).toBeGreaterThanOrEqual(20);
});

it('carte en retard : au plus une image par seconde, sans jamais se figer ; rattrapée, la cadence revient', async () => {
  const c = carte();
  const vue = await rouler(c);
  const lentes = await vue.passer(4000);
  expect(lentes).toBeGreaterThanOrEqual(3);
  expect(lentes).toBeLessThanOrEqual(5);
  c.finit = true;
  await vue.passer(ATTENTE_MAX_MS);
  expect(await vue.passer(1000)).toBeGreaterThanOrEqual(20);
});

it('carte en retard : un changement à l’écran a son image tout de suite', async () => {
  const c = carte();
  const vue = await rouler(c);
  await vue.montrer(true);
  expect(await vue.passer(10)).toBe(1);
});

it('carte en retard, vue figée : un geste a son image tout de suite', async () => {
  const c = carte();
  const vue = await rouler(c);
  await vue.passer(PAUSE_ANIMATION_MS + 2 * ATTENTE_MAX_MS);
  expect(await vue.passer(1000), 'figée').toBe(0);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
  expect(await vue.passer(10)).toBe(1);
});

it('onglet caché pendant une attente : elle s’arrête au bout du délai, plus aucune lecture ; au retour, les véhicules repartent', async () => {
  const c = carte();
  const vue = await rouler(c);
  cachee = true;
  await vue.passer(2 * ATTENTE_MAX_MS);
  const lectures = c.lectures;
  await vue.passer(2000);
  expect(c.lectures).toBe(lectures);
  cachee = false;
  document.dispatchEvent(new Event('visibilitychange'));
  expect(await vue.passer(2000)).toBeGreaterThanOrEqual(1);
});

it('démontage : la barrière est rendue, plus aucune n’est posée ni lue', async () => {
  const c = carte();
  const vue = await rouler(c);
  await demonter?.();
  demonter = null;
  const [posees, lectures] = [c.barrieres.length, c.lectures];
  await vi.advanceTimersByTimeAsync(5000);
  expect(c.barrieres.every((b) => b.rendue)).toBe(true);
  expect([c.barrieres.length, c.lectures]).toEqual([posees, lectures]);
  expect(await vue.passer(100)).toBeLessThanOrEqual(1);
});

it('WebGL 1 (pas de barrière) : rien n’est retenu, aucune erreur', async () => {
  const vue = await rouler({});
  expect(await vue.passer(1000)).toBeGreaterThanOrEqual(20);
});

it('balancement des plants, carte en retard : pas d’image de plus', async () => {
  const c = carte();
  const vue = await monter(c, () => <Balance />);
  // Le balancement dure 2 s après la dernière image qui n'est pas la sienne ; à 80 ms d'écart, une vingtaine d'images sans retenue.
  expect(await vue.passer(1900)).toBeLessThanOrEqual(4);
});

it('balancement : la toile refaite pendant qu’une image est prévue, il repart à l’image suivante', async () => {
  const c = carte();
  c.finit = true;
  const vue = await monter(c, () => <Balance />);
  await vue.passer(200);
  await vue.refaire();
  expect(await vue.passer(1000)).toBeGreaterThanOrEqual(8);
});
