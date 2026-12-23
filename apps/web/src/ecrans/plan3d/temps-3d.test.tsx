// @vitest-environment happy-dom
/** T120, relecture — la grille des mois ne se recentre qu'une fois, à l'ouverture. */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { Temps3d, type ProprietesTemps3d } from './Temps3d.tsx';

const plan = { saison: { id: 's', nom: '2027', debut: '2027-01-01', fin: '2027-12-31' }, semaines: [{ lundi: '2027-04-12', libelle: 'S15' }] };

describe('T120 : la grille des mois', () => {
  it('un nouveau rendu ne fait pas défiler de nouveau', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const defiler = vi.fn();
    Element.prototype.scrollIntoView = defiler;
    const conteneur = document.createElement('div');
    const racine = createRoot(conteneur);
    const props = { plan, semaine: 0, saisons: [plan.saison], volumes: [], toileRef: { current: null }, piloteRef: { current: null }, surSemaine: () => undefined, surVoirSaison: () => undefined, surMarquage: () => undefined } as unknown as ProprietesTemps3d;
    act(() => {
      racine.render(createElement(Temps3d, props));
    });
    act(() => {
      conteneur.querySelector<HTMLElement>('[data-testid="temps-3d"]')?.click();
    });
    act(() => {
      racine.render(createElement(Temps3d, { ...props, surSemaine: () => undefined }));
    });
    expect(defiler).toHaveBeenCalledTimes(1);
    act(() => {
      racine.unmount();
    });
  });

  it('une autre saison : l’attente s’affiche tout de suite, la saison n’est demandée qu’après', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    Element.prototype.scrollIntoView = () => undefined;
    const demandees: string[] = [];
    const conteneur = document.createElement('div');
    const racine = createRoot(conteneur);
    const autre = { id: 's28', nom: '2028', debut: '2028-01-01', fin: '2028-12-31' };
    const props = { plan, semaine: 0, saisons: [plan.saison, autre], volumes: [], toileRef: { current: null }, piloteRef: { current: null }, surSemaine: () => undefined, surVoirSaison: (id: string) => demandees.push(id), surMarquage: () => undefined } as unknown as ProprietesTemps3d;
    act(() => {
      racine.render(createElement(Temps3d, props));
    });
    act(() => {
      conteneur.querySelector<HTMLElement>('[data-testid="temps-3d"]')?.click();
    });
    act(() => {
      conteneur.querySelector<HTMLElement>('[data-mois="2028-04"]')?.click();
    });
    expect(conteneur.querySelector('[data-testid="attente-saison-3d"]')?.textContent).toContain('2028');
    expect(demandees).toEqual([]);
    await act(() => new Promise<void>((ok) => setTimeout(ok, 120)));
    expect(demandees).toEqual(['s28']);
    act(() => {
      racine.unmount();
    });
  });
});
