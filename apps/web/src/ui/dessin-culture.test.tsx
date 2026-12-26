// @vitest-environment happy-dom
/**
 * Tests d'acceptation T172 — le dessin à l'écran : taille réservée, ignoré du lecteur d'écran, le
 * nom toujours écrit ; visible dans la liste de récolte d'Aujourd'hui.
 *
 * ui/DessinCulture.tsx : DessinCulture({ espece, famille?, taille? })
 */
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { noterFamille, type Culture } from '../ecrans/aujourdhui/calculs.ts';
import { Recolte } from '../ecrans/aujourdhui/Recolte.tsx';
import { DessinCulture } from './DessinCulture.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let racine: Root | null = null;
function monter(element: ReactElement): HTMLElement {
  const hote = document.createElement('div');
  document.body.append(hote);
  racine = createRoot(hote);
  act(() => {
    racine?.render(element);
  });
  return hote;
}
afterEach(() => {
  act(() => {
    racine?.unmount();
  });
  document.body.innerHTML = '';
});

describe('T172 — DessinCulture', () => {
  it('une image muette, à la taille réservée', () => {
    const img = monter(<DessinCulture espece="Tomate" taille={40} />).querySelector('img');
    expect(img?.getAttribute('src')).toBe('/cultures/tomate.svg');
    expect(img?.getAttribute('alt')).toBe('');
    expect(img?.getAttribute('aria-hidden')).toBe('true');
    expect(img?.getAttribute('width')).toBe('40');
    expect(img?.getAttribute('height')).toBe('40');
  });
});

describe('T172 — liste de récolte', () => {
  const culture = (cibleId: string, espece: string, nomFamille: string | null): Culture =>
    noterFamille({
    cible: { type: 'serie', id: cibleId } as unknown as Culture['cible'],
    cibleId,
    especeId: cibleId,
    varieteId: null,
    espece,
    variete: null,
    unite: 'kg',
    famille: null,
    emplacements: [],
  }, nomFamille);

  it('chaque culture a son dessin, ou celui de sa famille, et son nom écrit', () => {
    const hote = monter(<Recolte culture={null} recoltesEnCours={[culture('a', 'Courgette', 'Cucurbitacées'), culture('b', 'Pâtisson', 'Cucurbitacées')]} dernieres={new Map()} enPlace={() => Promise.resolve([])} surValider={() => undefined} surFermer={() => undefined} />);
    const choix = [...hote.querySelectorAll('[data-testid="choix-recolte"]')];
    expect(choix.map((c) => c.querySelector('img')?.getAttribute('src'))).toEqual(['/cultures/courgette.svg', '/cultures/famille-cucurbitacees.svg']);
    expect(choix.map((c) => c.textContent)).toEqual(['Courgette', 'Pâtisson']);
  });
});
