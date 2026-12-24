// @vitest-environment happy-dom
/**
 * T142 — « Voir dans la 3D » après une dictée : la 3D s'ouvre sur le début du plan, la planche arrive
 * avec la suite. La caméra l'attend (avant : « planche inconnue », page rechargée).
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import type { BufferGeometry } from 'three';
import type { PorteDonnees } from '@planif/sync';
import type { Plan } from '../plan/calculs.ts';
import { ChoixPlanche, type ProprietesChoixPlanche } from './ChoixPlanche.tsx';
import type { VolumeFiltre } from './scene.ts';

it('planche pas encore dans la scène : aucun vol ; dès qu’elle y est : un seul', () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const vols: unknown[] = [];
  const commun: Omit<ProprietesChoixPlanche, 'volumes'> = {
    porte: { lire: () => Promise.resolve([]) } as unknown as PorteDonnees,
    plan: { saison: { id: 's', nom: '2027', debut: '2027-01-01', fin: '2027-12-31' }, semaines: [], semaineCourante: null, lignes: [] } as Plan,
    semaine: 0,
    plants: null,
    decor: { batiments: [], arbres: [] },
    cameraRef: { current: null },
    toileRef: { current: null },
    toucherRef: { current: null },
    piloteRef: { current: (v) => vols.push(v) },
    marcheRef: { current: null },
    depart: 'a08',
    forme: () => ({ dispose: () => undefined }) as unknown as BufferGeometry,
    surSurbrillance: () => undefined,
  };
  const conteneur = document.createElement('div');
  const racine = createRoot(conteneur);
  const rendre = (volumes: readonly VolumeFiltre[]) => {
    act(() => {
      racine.render(<ChoixPlanche {...commun} volumes={volumes} />);
    });
  };
  const volume = { id: 'a08', x: 0, z: 0, longueur: 30, largeur: 1, angle: 0, hauteurRendue: 0.1, occupationId: null } as unknown as VolumeFiltre;
  rendre([]);
  expect(vols).toEqual([]);
  rendre([volume]);
  rendre([volume]);
  expect(vols).toEqual([{ sorte: 'planche', id: 'a08' }]);
  act(() => {
    racine.unmount();
  });
});
