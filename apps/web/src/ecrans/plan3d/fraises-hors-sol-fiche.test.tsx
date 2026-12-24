// @vitest-environment happy-dom
/**
 * Test d'acceptation T146 (règle 5) — des fraises dessinées au sol (ni pains, ni gouttière, ni zone
 * hors-sol) : la fiche de planche propose d'un tap au gérant d'aller le déclarer.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chargerPlan, chargerSaisons, type Plan } from '../plan/calculs.ts';
import { creerBanc, texte, type Banc } from '../serie/test/outils.ts';
import { EMPLACEMENT, FERME, OCCUPATION_LAITUE, SAISON } from '../serie/test/ferme-serie.ts';
import { FichePlanche, type StadeAffiche } from './FichePlanche.tsx';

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

async function rendre(stade: StadeAffiche, surDeclarerHorsSol: (() => void) | undefined): Promise<HTMLElement | null> {
  await act(async () => {
    racine.render(createElement(FichePlanche, { porte: b.porte, plan, plancheId: EMPLACEMENT.t2p01, semaine: 10, occupationId: null, stade, surDeclarerHorsSol, surFermer: () => undefined }));
    await Promise.resolve();
  });
  return conteneur.querySelector<HTMLElement>('[data-testid="declarer-hors-sol"]');
}
const fraise = (surelevationM: number): StadeAffiche => ({ stade: 'croissance', recolte: { phase: 'aucune' }, cleFruit: 'fraise', surelevationM });

describe('T146 : la fiche propose de déclarer le hors-sol', () => {
  it('fraises au sol, gérant : un tap ouvre la fiche où le déclarer', async () => {
    let taps = 0;
    const bouton = await rendre(fraise(0), () => (taps += 1));
    expect(texte(bouton)).toContain('hors-sol');
    act(() => {
      bouton?.click();
    });
    expect(taps).toBe(1);
  });

  it('ouvrier (pas d’action possible), fraises déjà hors-sol, ou autre culture : rien', async () => {
    expect(await rendre(fraise(0), undefined)).toBeNull();
    expect(await rendre(fraise(1), () => undefined)).toBeNull();
    expect(await rendre({ ...fraise(0), cleFruit: 'tomate' }, () => undefined)).toBeNull();
  });

  it('juste après une cueillette, la fiche le dit', async () => {
    await act(async () => {
      racine.render(createElement(FichePlanche, { porte: b.porte, plan, plancheId: EMPLACEMENT.t2p02, semaine: 14, occupationId: OCCUPATION_LAITUE, stade: { stade: 'pleine_production', recolte: { phase: 'fruits-en-formation', apresCueillette: true } }, surFermer: () => undefined }));
      await Promise.resolve();
    });
    expect(texte(conteneur.querySelector<HTMLElement>('[data-testid="fiche-culture"]'))).toContain('Cueillies');
  });
});
