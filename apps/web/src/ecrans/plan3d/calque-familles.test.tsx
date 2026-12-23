// @vitest-environment happy-dom
/**
 * Tests d'acceptation T122a (règle 5) : la couleur par famille reste disponible dans « Afficher », décochée par défaut, retenue sur
 * l'appareil ; cochée, elle teinte les planches comme avant T122a. Décochée, une planche a la couleur de sa terre, sauf si un
 * filtre (estompée, irrigation, délai avant récolte…) lui en donne une.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Calques3d } from './Calques3d.tsx';
import { CALQUES_VIDES, ecrireCalques, lireCalques, type Calques } from './calques.ts';
import { couleurDePlanche } from './couleurs-planches.ts';

const racines: Root[] = [];
afterEach(() => {
  for (const r of racines.splice(0)) act(() => { r.unmount(); });
  document.body.innerHTML = '';
});

function monter(calques: Calques) {
  const surChange = vi.fn();
  const div = document.createElement('div');
  document.body.append(div);
  const racine = createRoot(div);
  racines.push(racine);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  act(() => { racine.render(createElement(Calques3d, { calques, surChange })); });
  act(() => { document.querySelector<HTMLElement>('[data-testid="afficher-3d"]')?.click(); });
  const familles = [...document.querySelectorAll('label')].find((l) => l.textContent.trim() === 'Familles')?.querySelector('input');
  return { surChange, familles };
}

describe('T122a : « Familles » dans « Afficher »', () => {
  it('décochée par défaut ; la cocher rend les autres calques inchangés', () => {
    const { familles, surChange } = monter({ ...CALQUES_VIDES, familles: false });
    expect(familles?.checked).toBe(false);
    act(() => { familles?.click(); });
    expect(surChange).toHaveBeenLastCalledWith({ ...CALQUES_VIDES, familles: true });
  });

  it('jamais cochée sans choix, retenue une fois choisie', () => {
    const contenu = new Map<string, string>();
    const s = { getItem: (c: string) => contenu.get(c) ?? null, setItem: (c: string, v: string) => void contenu.set(c, v) };
    expect(lireCalques(s).familles ?? false).toBe(false);
    ecrireCalques({ ...CALQUES_VIDES, familles: true }, s);
    expect(lireCalques(s).familles).toBe(true);
    s.setItem('planif.plan3d.calques', '{"familles":"oui"}');
    expect(lireCalques(s).familles ?? false).toBe(false);
  });
});

describe('T122a : la couleur d’une planche', () => {
  const FAMILLE = '#2F80C9';
  const plein = { couleur: FAMILLE, occupationId: 'o1' };
  const vide = { couleur: '#8A6544', occupationId: null };

  it('décochée : la terre, jamais la couleur de la famille ; plus claire sur une planche vide', () => {
    const terre = couleurDePlanche(plein, { couleur: FAMILLE, estompe: false }, false);
    expect(terre).not.toBe(FAMILLE);
    expect(couleurDePlanche(vide, { couleur: vide.couleur, estompe: false }, false)).not.toBe(terre);
  });

  it('cochée : la couleur de la famille, comme avant', () => {
    expect(couleurDePlanche(plein, { couleur: FAMILLE, estompe: false }, true)).toBe(FAMILLE);
  });

  it('un filtre garde sa couleur, calque coché ou non', () => {
    for (const familles of [true, false]) {
      expect(couleurDePlanche(plein, { couleur: '#D5D9D3', estompe: true }, familles)).toBe('#D5D9D3');
      expect(couleurDePlanche(plein, { couleur: '#1F6FB2', estompe: false }, familles)).toBe('#1F6FB2');
    }
  });

  it('un bac hors-sol est clair, et suit lui aussi la couleur d’un filtre', () => {
    const bac = couleurDePlanche(plein, { couleur: FAMILLE, estompe: false }, false, true);
    expect(bac).not.toBe(couleurDePlanche(plein, { couleur: FAMILLE, estompe: false }, false));
    expect(couleurDePlanche(plein, { couleur: '#1F6FB2', estompe: false }, false, true)).toBe('#1F6FB2');
    expect(couleurDePlanche(plein, { couleur: '#D5D9D3', estompe: true }, false, true)).toBe('#D5D9D3');
  });
});
