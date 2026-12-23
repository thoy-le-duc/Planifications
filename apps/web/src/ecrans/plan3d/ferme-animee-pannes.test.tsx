/**
 * T135 (relecture) — une panne n'emporte pas le reste : un calcul qui lève se journalise et l'autre moitié arrive ; des programmes qui ne se
 * préparent pas n'empêchent ni leur pièce de se montrer, ni les suivantes d'arriver.
 * @vitest-environment happy-dom
 */
import { createRoot, extend, type RootState } from '@react-three/fiber';
import { act } from 'react';
import { InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial, type Object3D } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EntreeCirculation } from './circulation.ts';
import { FermeAnimee } from './FermeAnimee.tsx';
import { preparerFerme, type FermeVivante } from './preparation-ferme.ts';
import type { Scene } from './scene.ts';

extend({ InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial });

afterEach(() => {
  vi.restoreAllMocks();
});

const chemins = [{ id: 'c', nom: null, largeur: 4, epaisseur: 0.02, nature: 'route' as const, segments: [{ cx: 0, cz: 0, longueur: 200, angle: 0 }] }];
const hangar: EntreeCirculation['batiments'][number] = { id: 'h', nom: 'h', type: 'hangar', x: 40, z: 0, largeur: 10, profondeur: 20, angle: 0 };

/** Prépare la ferme d'un trait, tous les temps libres accordés. */
function preparer(entree: EntreeCirculation): FermeVivante[] {
  const file: (() => void)[] = [];
  const recues: FermeVivante[] = [];
  preparerFerme(entree, 'g', (t) => (file.push(t), () => undefined), (f) => recues.push(f));
  for (let t = file.shift(); t !== undefined; t = file.shift()) t();
  return recues;
}

describe('T135 : une étape du calcul lève', () => {
  it('les trajets : journalisé, les lampadaires et fenêtres arrivent, sans véhicule', () => {
    const journal = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const panne = new Error('trajets');
    const recues = preparer({
      get socles(): never {
        throw panne;
      },
      volumes: [],
      batiments: [hangar],
      chemins,
    });
    expect(recues).toHaveLength(1);
    expect(recues[0]?.ferme).toBe('g');
    expect(recues[0]?.eclairages.lampadaires.length).toBeGreaterThan(0);
    expect(recues[0]?.circulation.vehicules).toEqual([]);
    expect(journal.mock.calls.flat()).toContain(panne);
  });

  it('les éclairages : journalisé, les véhicules arrivent', () => {
    const journal = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const panne = new Error('éclairages');
    let lectures = 0;
    const recues = preparer({
      socles: [],
      volumes: [],
      batiments: [hangar],
      get chemins() {
        lectures += 1;
        if (lectures === 1) throw panne;
        return chemins;
      },
    });
    expect(recues).toHaveLength(1);
    expect(recues[0]?.eclairages).toEqual({ lampadaires: [], fenetres: [] });
    expect(recues[0]?.circulation.vehicules.length).toBeGreaterThan(0);
    expect(journal.mock.calls.flat()).toContain(panne);
  });
});

it('T135 : la préparation des programmes lève aussitôt : les routes puis le décor se montrent quand même', async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const journal = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const panne = new Error('compile');
  const compiler = vi.fn(() => {
    throw panne;
  });
  const toile = document.createElement('canvas');
  const moteur = {
    domElement: toile,
    compileAsync: compiler,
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
  const file: (() => void)[] = [];
  const auRepos = (t: () => void) => {
    file.push(t);
    return () => {
      const i = file.indexOf(t);
      if (i >= 0) file.splice(i, 1);
    };
  };
  const scene = { chemins, batiments: [], surfaces: [{ id: 's', sorte: 'cour', contour: [{ x: 0, z: 0 }, { x: 9, z: 0 }, { x: 9, z: 9 }] }] } as unknown as Scene;
  let etat: RootState | undefined;
  await act(async () => {
    etat = r
      .render(<FermeAnimee scene={scene} abris={scene} etats={false} belle={false} prete={false} auRepos={auRepos} circulation={{ trajets: [], vehicules: [], route: null }} circulationAffichee={false} eclairages={{ lampadaires: [], fenetres: [] }} nuit={false} suspendu={false} />)
      .getState();
    await Promise.resolve();
  });
  if (etat === undefined) throw new Error('racine fiber introuvable');
  const { scene: racine, advance } = etat;
  // Temps libres et images, tant qu'il en est demandé.
  for (let i = 0; i < 20; i += 1) {
    await act(async () => {
      file.shift()?.();
      await new Promise((f) => setTimeout(f, 0));
      advance(i);
    });
  }
  const maillages: Object3D[] = [];
  racine.traverseVisible((o) => {
    if (o instanceof Mesh) maillages.push(o);
  });
  expect(compiler, 'une fois par pièce : les routes, le décor').toHaveBeenCalledTimes(2);
  expect(maillages, 'les routes et la cour, visibles').toHaveLength(2);
  expect(journal.mock.calls.flat()).toContain(panne);
  await act(async () => {
    r.unmount();
    await Promise.resolve();
  });
});
