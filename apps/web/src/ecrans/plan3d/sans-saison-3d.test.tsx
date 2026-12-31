// @vitest-environment happy-dom
/** T190 — la ligne du temps de la 3D affiche dès l'ouverture le même message que Planches. */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { Temps3d, type ProprietesTemps3d } from './Temps3d.tsx';

const plan = { saison: { id: 's', nom: '2026', debut: '2026-01-01', fin: '2026-12-31' }, semaines: [{ lundi: '2026-12-28', libelle: 'S53' }] };
const texte = 'Aucune saison pour 2027. Saison 2026 affichée, terminée le 31 décembre 2026.';

describe('T190 : la 3D sans saison pour aujourd’hui', () => {
  it('le message et « Créer la saison » sont là sans rien toucher ; la date affichée reste dite', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    let creations = 0;
    const conteneur = document.createElement('div');
    const racine = createRoot(conteneur);
    const props = { plan, semaine: 0, saisons: [plan.saison], volumes: [], toileRef: { current: null }, piloteRef: { current: null }, surSemaine: () => undefined, surVoirSaison: () => undefined, surMarquage: () => undefined, avis: { texte, finie: true }, surCreerSaison: () => creations++ } as unknown as ProprietesTemps3d;
    act(() => {
      racine.render(createElement(Temps3d, props));
    });
    expect(conteneur.querySelector('[data-testid="saison-absente-3d"] span')?.textContent).toBe(texte);
    expect(conteneur.querySelector('[data-testid="temps-3d"]')?.textContent).toContain('2026');
    act(() => {
      conteneur.querySelector<HTMLElement>('[data-testid="creer-saison-3d"]')?.click();
    });
    expect(creations).toBe(1);
    act(() => {
      racine.unmount();
    });
  });
});
