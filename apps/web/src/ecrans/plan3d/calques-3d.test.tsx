// @vitest-environment happy-dom
/**
 * Tests d'acceptation T117 (règle 2) : un seul bouton « Afficher », petit, qui ouvre une liste à cocher
 * (Noms, Travaux, Vannes, Arrosage et chauffage ; T118 : Circulation, cochée par défaut). Composant `Calques3d.tsx` (export `Calques3d`), présentation seule :
 * la vue donne les calques et reçoit chaque changement.
 *
 * Contrat :
 *   props   { calques, surChange(calques), surEmplacements?(e) } ; `calques` : { noms, travaux, vannes, arrosage, circulation } ;
 *   bouton  `afficher-3d` : texte « Afficher », aria-expanded (« false » à l'ouverture), aria-controls = id de la liste ;
 *   liste   `calques-3d` : absente du DOM tant que le bouton n'est pas pressé ; cinq cases (role checkbox) nommées
 *           « Noms », « Travaux », « Vannes », « Arrosage et chauffage », « Circulation », cochées selon `calques` ;
 *           une case cochée ou décochée appelle `surChange` avec les cinq calques, la seule case changée différente ;
 *   « Échap » ferme la liste (le focus revient au bouton) ; un second appui sur « Afficher » la ferme aussi ;
 *   emplacements : la liste ouverte offre deux éléments `emplacement-vannes-3d` et `emplacement-etat-3d` (le bouton
 *           « Irrigation » et le filtre « Serres » s'y rangent) ; `surEmplacements({ vannes, etat })` les reçoit
 *           (éléments, puis `null` quand la liste se ferme).
 */
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

interface Calques {
  readonly noms: boolean;
  readonly travaux: boolean;
  readonly vannes: boolean;
  readonly arrosage: boolean;
  readonly circulation: boolean;
}
interface Proprietes {
  readonly calques: Calques;
  readonly surChange: (c: Calques) => void;
  readonly surEmplacements?: (e: { readonly vannes: HTMLElement | null; readonly etat: HTMLElement | null }) => void;
}

let Calques3d: ComponentType<Proprietes>;
beforeAll(async () => {
  const chemin = './Calques3d.tsx';
  Calques3d = ((await import(/* @vite-ignore */ chemin)) as { Calques3d: ComponentType<Proprietes> }).Calques3d;
});

const racines: Root[] = [];
afterEach(() => {
  for (const r of racines.splice(0)) act(() => { r.unmount(); });
  document.body.innerHTML = '';
});

const VIDES: Calques = { noms: false, travaux: false, vannes: false, arrosage: false, circulation: true };

function monter(calques: Calques = VIDES) {
  const surChange = vi.fn();
  const surEmplacements = vi.fn();
  const div = document.createElement('div');
  document.body.append(div);
  const racine = createRoot(div);
  racines.push(racine);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  act(() => { racine.render(createElement(Calques3d, { calques, surChange, surEmplacements })); });
  const id = (t: string): HTMLElement | null => document.querySelector(`[data-testid="${t}"]`);
  const bouton = (): HTMLElement => {
    const b = id('afficher-3d');
    if (b === null) throw new Error('bouton Afficher absent');
    return b;
  };
  const cases = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('[data-testid="calques-3d"] input[type="checkbox"]')];
  return { surChange, surEmplacements, id, bouton, cases };
}

describe('T117 : le bouton « Afficher » et sa liste à cocher', () => {
  it('à l’ouverture : un bouton « Afficher » fermé, aucune liste dans le DOM', () => {
    const { bouton, id } = monter();
    expect(bouton().textContent).toContain('Afficher');
    expect(bouton().getAttribute('aria-expanded')).toBe('false');
    expect(id('calques-3d')).toBeNull();
  });

  it('pressé, il ouvre une liste de cinq cases : Noms, Travaux, Vannes, Arrosage et chauffage, Circulation', () => {
    const { bouton, id, cases } = monter();
    act(() => { bouton().click(); });
    expect(bouton().getAttribute('aria-expanded')).toBe('true');
    expect(bouton().getAttribute('aria-controls')).toBe(id('calques-3d')?.id);
    expect(cases().length).toBe(5);
    const libelles = cases().map((c) => c.closest('label')?.textContent.trim());
    expect(libelles).toEqual(['Noms', 'Travaux', 'Vannes', 'Arrosage et chauffage', 'Circulation']);
    // T118 : la circulation est cochée par défaut, tout le reste est éteint.
    expect(cases().map((c) => c.checked)).toEqual([false, false, false, false, true]);
  });

  it('les cases suivent les calques reçus', () => {
    const { bouton, cases } = monter({ noms: true, travaux: false, vannes: true, arrosage: false, circulation: false });
    act(() => { bouton().click(); });
    expect(cases().map((c) => c.checked)).toEqual([true, false, true, false, false]);
  });

  it('cocher une case appelle surChange avec les cinq calques, la seule case changée différente', () => {
    const { bouton, cases, surChange } = monter({ noms: true, travaux: false, vannes: false, arrosage: true, circulation: true });
    act(() => { bouton().click(); });
    act(() => { cases()[1]?.click(); });
    expect(surChange).toHaveBeenLastCalledWith({ noms: true, travaux: true, vannes: false, arrosage: true, circulation: true });
    act(() => { cases()[0]?.click(); });
    expect(surChange).toHaveBeenLastCalledWith({ noms: false, travaux: false, vannes: false, arrosage: true, circulation: true });
  });

  it('T118 : décocher « Circulation » la renvoie éteinte, les autres calques inchangés', () => {
    const { bouton, cases, surChange } = monter({ noms: true, travaux: false, vannes: false, arrosage: false, circulation: true });
    act(() => { bouton().click(); });
    act(() => { cases()[4]?.click(); });
    expect(surChange).toHaveBeenLastCalledWith({ noms: true, travaux: false, vannes: false, arrosage: false, circulation: false });
  });

  it('chaque case a une cible de 44 px au moins (la ligne entière répond)', () => {
    const { bouton, cases } = monter();
    act(() => { bouton().click(); });
    for (const c of cases()) expect(c.closest('label')?.className, 'ligne cliquable').toContain('plan3d-calque');
  });

  it('un second appui sur « Afficher » referme la liste', () => {
    const { bouton, id } = monter();
    act(() => { bouton().click(); });
    act(() => { bouton().click(); });
    expect(id('calques-3d')).toBeNull();
    expect(bouton().getAttribute('aria-expanded')).toBe('false');
  });

  it('« Échap » referme la liste et rend le focus au bouton', () => {
    const { bouton, id } = monter();
    act(() => { bouton().click(); });
    act(() => { id('calques-3d')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(id('calques-3d')).toBeNull();
    expect(document.activeElement).toBe(bouton());
  });

  it('les emplacements des filtres « Irrigation » et « Serres » existent dans la liste ouverte, et se retirent à sa fermeture', () => {
    const { bouton, id, surEmplacements } = monter();
    expect(id('emplacement-vannes-3d')).toBeNull();
    act(() => { bouton().click(); });
    expect(id('emplacement-vannes-3d')).not.toBeNull();
    expect(id('emplacement-etat-3d')).not.toBeNull();
    const ouvert = surEmplacements.mock.calls.at(-1)?.[0] as { vannes: HTMLElement | null; etat: HTMLElement | null };
    expect(ouvert.vannes).toBe(id('emplacement-vannes-3d'));
    expect(ouvert.etat).toBe(id('emplacement-etat-3d'));
    act(() => { bouton().click(); });
    expect(surEmplacements.mock.calls.at(-1)?.[0]).toEqual({ vannes: null, etat: null });
  });
});
