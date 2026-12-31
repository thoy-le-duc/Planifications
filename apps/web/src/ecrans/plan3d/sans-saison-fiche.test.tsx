// @vitest-environment happy-dom
/**
 * T190, relecture — sur la saison finie, la fiche d'une planche occupée en fin d'année n'annonce pas « Planter ici
 * dès Sxx » (une semaine passée que le formulaire ne reprendra pas), mais « Planter ici ». Ferme du plan, saison 2027
 * regardée en 2028.
 */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chargerPlan, chargerSaisons } from '../plan/calculs.ts';
import { attendre, creerBanc, texte } from '../serie/test/outils.ts';
import { EMPLACEMENT, FERME, SAISON } from '../serie/test/ferme-serie.ts';
import { FichePlanche } from './FichePlanche.tsx';

afterEach(() => {
  vi.useRealTimers();
});

describe('T190 : libellé de « Planter ici »', () => {
  for (const [jour, attendu] of [['2027-03-01', /^Planter ici dès S\d\d$/], ['2028-01-04', /^Planter ici$/]] as const)
    it(`le ${jour}`, async () => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${jour}T08:00:00Z`) });
      const b = await creerBanc();
      const saison = (await chargerSaisons(b.porte, FERME)).find((s) => s.id === SAISON.s2027);
      if (saison === undefined) throw new Error('saison 2027 absente');
      const plan = await chargerPlan(b.porte, FERME, { saison, aujourdhui: jour });
      const conteneur = document.createElement('div');
      const racine = createRoot(conteneur);
      // Semaine du 12 avril : la laitue occupe la planche.
      const semaine = plan.semaines.findIndex((s) => s.lundi === '2027-04-12');
      await act(async () => {
        racine.render(createElement(FichePlanche, { porte: b.porte, plan, plancheId: EMPLACEMENT.t2p02, semaine, occupationId: null, surFermer: () => undefined, surPlanter: () => undefined }));
        await Promise.resolve();
      });
      const planter = (): Element | null => conteneur.querySelector('[data-testid="planter-ici"]');
      await attendre(() => planter() !== null, '« Planter ici » affiché');
      expect(texte(planter())).toMatch(attendu);
      act(() => {
        racine.unmount();
      });
      b.base.fermer();
    });
});
