// @vitest-environment happy-dom
/**
 * Test d'acceptation T146 (règle 4) — juste après une cueillette, la fiche de planche le dit.
 * (La règle 5, le lien pour déclarer le hors-sol, est sortie du ticket : T152.)
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chargerPlan, chargerSaisons, type Plan } from '../plan/calculs.ts';
import { creerBanc, texte, type Banc } from '../serie/test/outils.ts';
import { EMPLACEMENT, FERME, OCCUPATION_LAITUE, SAISON } from '../serie/test/ferme-serie.ts';
import { FichePlanche } from './FichePlanche.tsx';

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

describe('T146 : la fiche après une cueillette', () => {
  it('juste après une cueillette, la fiche le dit', async () => {
    await act(async () => {
      racine.render(createElement(FichePlanche, { porte: b.porte, plan, plancheId: EMPLACEMENT.t2p02, semaine: 14, occupationId: OCCUPATION_LAITUE, stade: { stade: 'pleine_production', recolte: { phase: 'fruits-en-formation', apresCueillette: true } }, surFermer: () => undefined }));
      await Promise.resolve();
    });
    expect(texte(conteneur.querySelector<HTMLElement>('[data-testid="fiche-culture"]'))).toContain('Cueillies');
  });

  it('une plantation pérenne : son nom avec l’année (T142) et l’état de la cueillette, ensemble', async () => {
    const datee: Plan = { ...plan, lignes: plan.lignes.map((l) => (l.sorte === 'emplacement' ? { ...l, barres: l.barres.map((x) => ({ ...x, plantee: 'plantée en 2019' })) } : l)) };
    await act(async () => {
      racine.render(createElement(FichePlanche, { porte: b.porte, plan: datee, plancheId: EMPLACEMENT.t2p02, semaine: 14, occupationId: OCCUPATION_LAITUE, stade: { stade: 'pleine_production', recolte: { phase: 'fruits-en-formation', apresCueillette: true } }, surFermer: () => undefined }));
      await Promise.resolve();
    });
    const vu = texte(conteneur.querySelector<HTMLElement>('[data-testid="fiche-culture"]'));
    expect(vu).toContain('plantée en 2019');
    expect(vu).toContain('Cueillies, ça rougit');
  });
});
