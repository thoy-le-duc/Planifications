// @vitest-environment happy-dom
/**
 * T122b (règle 2) — la qualité côté React : rien n'est jugé tant que la scène n'est pas prête, l'écran bridé à 30 images par seconde
 * (économie d'énergie) garde « Belle », l'ancien verdict est remesuré, le choix manuel est respecté.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useQualite3d, type Qualite3d } from './qualite-hook.ts';
import { CLE_QUALITE_AUTO, CLE_REGLAGE_QUALITE } from './qualite-3d.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let vus: Qualite3d[] = [];
let racine: Root;
/** Images demandées par la mesure, pas encore dessinées. */
let demandee = false;
function Sonde({ prete }: { readonly prete: boolean }) {
  vus.push(useQualite3d(prete));
  return null;
}
const etat = (): Qualite3d => {
  const vu = vus[vus.length - 1];
  if (vu === undefined) throw new Error('hook non rendu');
  return vu;
};
const rendre = (prete: boolean): void => {
  act(() => {
    racine.render(createElement(Sonde, { prete }));
  });
};
const demander = (): void => {
  demandee = true;
};
/** L'écran : une image tous les `pasMs` ; la vue ne dessine que ce qui est demandé (ou chaque image si `geste`). */
let pasEcran = 1000 / 60;
let enAttente: FrameRequestCallback[] = [];
function ecran(dureeMs: number, o: { readonly dessinMs?: number; readonly geste?: boolean; /** Une image sur cinq est réclamée par une animation, en même temps que la mesure. */ readonly animation?: boolean } = {}): void {
  const fin = performance.now() + dureeMs;
  let n = 0;
  act(() => {
    while (performance.now() < fin) {
      const dessine = demandee || o.geste === true;
      vi.advanceTimersByTime(dessine ? Math.max(pasEcran, o.dessinMs ?? 0) : pasEcran);
      const rappels = enAttente;
      enAttente = [];
      for (const r of rappels) r(performance.now());
      if (dessine) {
        demandee = false;
        n += 1;
        etat().noterImage(demander, o.animation !== true || n % 5 !== 0);
      }
    }
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  vi.stubGlobal('requestAnimationFrame', (r: FrameRequestCallback) => enAttente.push(r));
  vi.stubGlobal('cancelAnimationFrame', () => {
    enAttente = [];
  });
  Object.defineProperty(navigator, 'webdriver', { value: false, configurable: true });
  localStorage.clear();
  pasEcran = 1000 / 60;
  // L'ouverture dessine toujours au moins une image.
  demandee = true;
  enAttente = [];
  vus = [];
  racine = createRoot(document.createElement('div'));
});
afterEach(() => {
  act(() => {
    racine.unmount();
  });
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('useQualite3d', () => {
  it('chargement lent puis images rapides : « Belle », du début à la fin', () => {
    rendre(false);
    ecran(8000, { geste: true, dessinMs: 150 });
    expect(etat()).toMatchObject({ qualite: 'belle', mesure: 'attente' });
    rendre(true);
    ecran(4000);
    expect(etat()).toMatchObject({ qualite: 'belle', mesure: 'faite', message: null });
    expect(localStorage.getItem(CLE_QUALITE_AUTO)).toBe('belle');
  });

  it('les plants qui se balancent pendant la mesure ne l’arrêtent pas', () => {
    rendre(true);
    ecran(4000, { animation: true });
    expect(etat()).toMatchObject({ qualite: 'belle', mesure: 'faite' });
  });

  it('scène prête mais images à 20 par seconde : « Champ »', () => {
    rendre(true);
    ecran(10_000, { dessinMs: 50 });
    expect(etat()).toMatchObject({ qualite: 'champ', mesure: 'faite' });
  });

  it('écran bridé à 30 images par seconde : « Belle » à la mesure, et toujours après 6 s de geste', () => {
    pasEcran = 1000 / 30;
    rendre(true);
    ecran(6000);
    expect(etat()).toMatchObject({ qualite: 'belle', mesure: 'faite' });
    ecran(6000, { geste: true });
    ecran(3000);
    expect(etat()).toMatchObject({ qualite: 'belle', message: null });
  });

  it('écran bridé après l’ouverture : la cadence est relue avant tout repli', () => {
    localStorage.setItem(CLE_QUALITE_AUTO, 'belle');
    rendre(true);
    pasEcran = 1000 / 29;
    ecran(6000, { geste: true });
    ecran(3000);
    expect(etat().qualite).toBe('belle');
  });

  it('un vrai manque de fluidité (15 images par seconde pendant 6 s) replie sur « Champ », le geste fini', () => {
    localStorage.setItem(CLE_QUALITE_AUTO, 'belle');
    rendre(true);
    ecran(6000, { geste: true, dessinMs: 66 });
    ecran(3000);
    expect(etat().qualite).toBe('champ');
    expect(etat().message).not.toBeNull();
  });

  it('un ancien verdict « Champ » est remesuré', () => {
    localStorage.setItem('planif.vue3d.qualite-auto', 'champ');
    rendre(true);
    ecran(4000);
    expect(etat()).toMatchObject({ qualite: 'belle', mesure: 'faite' });
  });

  it('un choix manuel n’est ni mesuré ni changé', () => {
    localStorage.setItem(CLE_REGLAGE_QUALITE, 'champ');
    rendre(true);
    ecran(4000);
    expect(etat()).toMatchObject({ qualite: 'champ', reglage: 'champ', mesure: 'sans' });
    act(() => {
      etat().choisir('belle');
    });
    ecran(6000, { geste: true, dessinMs: 66 });
    ecran(3000);
    expect(etat()).toMatchObject({ qualite: 'belle', reglage: 'belle', message: null });
  });

  it('un geste qui rame baisse la définition, l’arrêt la rend ; au repos, plus aucune image demandée', () => {
    localStorage.setItem(CLE_REGLAGE_QUALITE, 'belle');
    rendre(true);
    expect(etat().allege.current).toBe(false);
    ecran(1500, { geste: true, dessinMs: 40 });
    expect(etat().allege.current).toBe(true);
    ecran(1000);
    expect(etat().allege.current).toBe(false);
    ecran(1000);
    expect(demandee).toBe(false);
  });
});
