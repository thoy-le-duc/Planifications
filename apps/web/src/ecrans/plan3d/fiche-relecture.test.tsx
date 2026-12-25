// @vitest-environment happy-dom
/**
 * T157 — la fiche d'une planche en 3D : ouverte, elle reste ouverte quand le plan est relu, et le suit, sans perdre
 * le focus ; « Arraché ? » y paraît une fois la culture notée en terre, jamais pour une série seulement prévue.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BufferGeometry } from 'three';
import { chargerPlan, chargerSaisons } from '../plan/calculs.ts';
import { creerBanc } from '../serie/test/outils.ts';
import { EMPLACEMENT, FERME, OCCUPATION_LAITUE, SAISON } from '../serie/test/ferme-serie.ts';
import { ChoixPlanche } from './ChoixPlanche.tsx';
import type { VolumeFiltre } from './scene.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-04-12T10:00:00') });
});
afterEach(() => {
  vi.useRealTimers();
});

it('plan relu, fiche ouverte : la même fiche, à jour', async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const b = await creerBanc();
  const saison = (await chargerSaisons(b.porte, FERME)).find((s) => s.id === SAISON.s2027);
  if (saison === undefined) throw new Error('saison 2027 absente');
  const conteneur = document.createElement('div');
  document.body.append(conteneur);
  const racine = createRoot(conteneur);
  const un = (testid: string) => conteneur.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
  const relire = async (): Promise<void> => {
    const plan = await chargerPlan(b.porte, FERME, { saison, aujourdhui: '2027-04-12' });
    const volume = { id: EMPLACEMENT.t2p02, x: 0, z: 0, longueur: 30, largeur: 1, angle: 0, hauteurRendue: 0.1, occupationId: OCCUPATION_LAITUE } as unknown as VolumeFiltre;
    await act(async () => {
      racine.render(
        <ChoixPlanche
          porte={b.porte}
          plan={plan}
          semaine={plan.semaines.findIndex((s) => s.lundi === '2027-04-12')}
          volumes={[volume]}
          plants={null}
          decor={{ batiments: [], arbres: [] }}
          cameraRef={{ current: null }}
          toileRef={{ current: null }}
          toucherRef={{ current: null }}
          piloteRef={{ current: () => undefined }}
          marcheRef={{ current: null }}
          depart={EMPLACEMENT.t2p02}
          surArracher={() => undefined}
          forme={() => ({ dispose: () => undefined }) as unknown as BufferGeometry}
          surSurbrillance={() => undefined}
        />,
      );
      await new Promise((suite) => setTimeout(suite, 0));
    });
  };

  await relire();
  const fiche = un('fiche-planche');
  expect(fiche).not.toBeNull();
  const avant = un('fiche-culture')?.textContent;
  expect(un('fiche-arracher'), 'seulement prévue').toBeNull();
  const fermer = un('fiche-fermer');
  fermer?.focus();

  await b.base.execute(`UPDATE occupation SET reel_du = '2027-04-01' WHERE id = ?`, [OCCUPATION_LAITUE]);
  await relire();
  expect(un('fiche-planche'), 'la même fiche').toBe(fiche);
  expect(un('fiche-culture')?.textContent).not.toBe(avant);
  expect(document.activeElement).toBe(fermer);
  expect(un('fiche-arracher')).not.toBeNull();

  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  b.base.fermer();
});
