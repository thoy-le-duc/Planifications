/**
 * T128 et T135 — la toiture arrive comme les autres pièces : cachée tant que ses programmes ne sont pas prêts, un maillage par image, et la
 * bâche ne s'en va qu'une fois tout montré. Puis l'ombre se refait quand un toit s'efface ou revient (serres fictives).
 * @vitest-environment happy-dom
 */
import { createRoot, extend, type ReconcilerRoot, type RootState } from '@react-three/fiber';
import { act } from 'react';
import { InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { Plan } from '../plan/calculs.ts';
import { FermeAnimee } from './FermeAnimee.tsx';
import { versScene, type Scene } from './scene.ts';

extend({ InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial });

const scene: Scene = versScene(
  { semaines: [{ libelle: 'S1' }], lignes: [], batiments: [{ id: 'b', nom: 'B', type: 'serre_chapelle', longueurM: 40, largeurM: 28.8, hauteurM: 6, centre: { x: 0, y: 0 }, orientationDeg: 90, zoneId: null, nbChapelles: 3, couverture: 'verre_solaire' }] } as unknown as Plan,
  0,
);
let racine: ReconcilerRoot<HTMLCanvasElement> | null = null;
let etat: RootState | undefined;
let libres: (() => void)[] = [];
const compilations: (() => void)[] = [];
const surToiture = vi.fn();
afterEach(async () => {
  await act(async () => {
    racine?.unmount();
    await Promise.resolve();
  });
});

const auRepos = (t: () => void) => {
  libres.push(t);
  return () => {
    libres = libres.filter((x) => x !== t);
  };
};
async function afficher(plancheChoisie: boolean): Promise<void> {
  await act(async () => {
    etat = racine
      ?.render(<FermeAnimee scene={scene} abris={scene} etats={false} belle prete={false} auRepos={auRepos} couleurs={null} plancheChoisie={plancheChoisie} surToiture={surToiture} circulation={{ trajets: [], vehicules: [], route: null }} circulationAffichee={false} eclairages={{ lampadaires: [], fenetres: [] }} nuit={false} suspendu={false} />)
      .getState();
    await Promise.resolve();
  });
}
let temps = 0;
/** Un temps libre, puis une image. */
async function avancer(): Promise<void> {
  await act(async () => {
    libres.shift()?.();
    await new Promise((f) => setTimeout(f, 0));
    etat?.advance((temps += 16));
  });
}
const visibles = (): Mesh[] => {
  const m: Mesh[] = [];
  etat?.scene.traverseVisible((o) => {
    if (o instanceof Mesh) m.push(o as Mesh);
  });
  return m;
};

it('T128 : la bâche reste jusqu’à ce que la toiture, compilée, soit à l’écran ; un toit qui s’efface refait les ombres', async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const toile = document.createElement('canvas');
  const rien = (): undefined => undefined;
  const moteur = {
    domElement: toile, setPixelRatio: rien, setSize: rien, render: rien, dispose: rien, getPixelRatio: () => 1, shadowMap: {}, info: { autoReset: true, reset: rien }, outputColorSpace: '', toneMapping: 0,
    compileAsync: () => new Promise<void>((fini) => compilations.push(fini)),
    xr: { enabled: false, addEventListener: rien, removeEventListener: rien, setAnimationLoop: rien },
  };
  racine = createRoot(toile);
  await racine.configure({ gl: (() => moteur) as never, frameloop: 'never', size: { width: 400, height: 300, top: 0, left: 0 }, dpr: 1, camera: { position: [0, 300, 0] } } as never);
  await afficher(false);
  for (let i = 0; i < 4; i += 1) await avancer();
  expect(compilations, 'la toiture d’abord').toHaveLength(1);
  expect(visibles(), 'rien ne se montre avant la compilation').toHaveLength(0);
  expect(surToiture).not.toHaveBeenCalledWith(true);

  compilations[0]?.();
  const vus: number[] = [];
  for (let i = 0; i < 8; i += 1) {
    await avancer();
    vus.push(visibles().length);
    if (visibles().length < 2) expect(surToiture).not.toHaveBeenCalledWith(true);
  }
  expect(vus, 'un maillage de plus par image').toContain(1);
  expect(vus.at(-1)).toBe(2);
  expect(surToiture).toHaveBeenLastCalledWith(true);

  const porteur = visibles().find((m) => m.castShadow);
  const version = (): unknown => porteur?.userData.versionOmbre;
  const avant = version();
  await avancer();
  expect(version(), 'au repos, les ombres ne se refont pas').toBe(avant);
  await afficher(true);
  await avancer();
  const efface = version();
  expect(efface).not.toBe(avant);
  await afficher(false);
  await avancer();
  expect([avant, efface]).not.toContain(version());
});
