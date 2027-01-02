// @vitest-environment happy-dom
/**
 * T148, relecture — la fiche d'une planche dans la 3D : « Pérenne » réservé au gérant et rangé après
 * le travail, hors de la barre du bas ; le nom de la culture déjà dit par le travail n'est pas répété.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chargerPlan, chargerSaisons, type Plan } from '../plan/calculs.ts';
import { creerBanc, type Banc } from '../serie/test/outils.ts';
import { EMPLACEMENT, FERME, OCCUPATION_LAITUE, SAISON, SERIE_LAITUE } from '../serie/test/ferme-serie.ts';
import { FichePlanche, type ProprietesFichePlanche } from './FichePlanche.tsx';

let b: Banc;
let plan: Plan;
let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  const saison = (await chargerSaisons(b.porte, FERME)).find((s) => s.id === SAISON.s2027);
  if (saison === undefined) throw new Error('saison 2027 absente');
  plan = await chargerPlan(b.porte, FERME, { saison, aujourdhui: '2027-03-01' });
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
});
afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  b.base.fermer();
});

async function rendre(p: Partial<ProprietesFichePlanche>): Promise<void> {
  await act(async () => {
    racine.render(
      createElement(FichePlanche, { porte: b.porte, plan, plancheId: EMPLACEMENT.t2p02, semaine: plan.semaines.findIndex((s) => s.lundi === '2027-04-12'), occupationId: OCCUPATION_LAITUE, surFermer: () => undefined, surDicter: () => undefined, hoteTravail: () => undefined, ...p }),
    );
    await Promise.resolve();
  });
}
const un = (testid: string): HTMLElement | null => conteneur.querySelector<HTMLElement>(`[data-testid="${testid}"]`);

describe('T148, relecture : la fiche', () => {
  it('ouvrier : « Dicter ici », pas de « Pérenne »', async () => {
    await rendre({ gerant: false });
    expect(un('fiche-dicter')).not.toBeNull();
    expect(un('fiche-perenne')).toBeNull();
  });

  it('gérant : « Pérenne » après la culture et le travail, hors de la barre du bas', async () => {
    await rendre({ gerant: true });
    const perenne = un('fiche-perenne');
    expect(perenne?.closest('.fiche-corps')).not.toBeNull();
    const culture = un('fiche-culture');
    if (perenne === null || culture === null) throw new Error('fiche incomplète');
    expect(culture.compareDocumentPosition(perenne) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('culture déjà nommée par le travail : la fiche ne la répète pas à l’écran', async () => {
    await rendre({ nommees: [SERIE_LAITUE] });
    expect(un('fiche-culture')?.querySelector('strong')?.className).toBe('fiche-nom-repete');
    await rendre({ nommees: [] });
    expect(un('fiche-culture')?.querySelector('strong')?.className).toBe('');
  });
});
