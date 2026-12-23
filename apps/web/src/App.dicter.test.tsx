// @vitest-environment happy-dom
/**
 * T105 — câblage de l'appli : « Dicter ici » (fiche d'une planche de la 3D) ouvre l'onglet Dicter avec
 * cette planche ; « Voir dans la 3D » (après une dictée) ouvre Planches avec la planche à montrer.
 * Changer d'onglet à la main oublie les deux. Banc d'App.rangement-3d.test.tsx, écrans en doubles.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLE_SESSION } from './connexion/session.ts';
import type { EtatDonnees, PoigneeDonnees } from './donnees/etat-appli.ts';

const banc = vi.hoisted((): { surEtat: ((e: EtatDonnees) => void) | null; premier: EtatDonnees | null } => ({ surEtat: null, premier: null }));

vi.mock('./donnees/appli.ts', () => ({
  ouvrirDonneesAppli(_utilisateurId: string, surEtat: (e: EtatDonnees) => void): PoigneeDonnees {
    banc.surEtat = surEtat;
    const premier = banc.premier;
    if (premier !== null) {
      setTimeout(() => {
        surEtat(premier);
      }, 0);
    }
    return { compterEnAttente: () => Promise.resolve(0), fermer: () => Promise.resolve() };
  },
}));

interface ProprietesDouble {
  readonly surDicter?: (ici: { id: string; nom: string }) => void;
  readonly aMontrer?: { emplacementId: string; date: string } | null;
  readonly surFermerRangement?: () => void;
  readonly ici?: { id: string; nom: string } | null;
  readonly surVoir3d?: (p: { emplacementId: string; date: string }) => void;
}

vi.mock('./ecrans/plan/index.ts', () => {
  function EcranPlanDouble(p: ProprietesDouble) {
    return (
      <section data-testid="planches-double" data-a-montrer={JSON.stringify(p.aMontrer ?? null)}>
        <button type="button" data-testid="dicter-ici-double" onClick={() => p.surDicter?.({ id: 'planche-1', nom: 'E1 P1' })}>
          Dicter ici
        </button>
        <button type="button" data-testid="retour-double" onClick={() => p.surFermerRangement?.()}>
          Plan
        </button>
      </section>
    );
  }
  return { default: EcranPlanDouble, EcranPlan: EcranPlanDouble, MARQUE_PLAN_AFFICHE: 'planif:plan-affiche', jourDuTelephone: () => '2026-10-16', prechargerPlan: () => Promise.resolve() };
});

vi.mock('./ecrans/aujourdhui/index.ts', () => ({ default: () => <section data-testid="aujourdhui-double" /> }));

vi.mock('./ecrans/dicter/appli.tsx', () => {
  function DicterDouble(p: ProprietesDouble) {
    return (
      <section data-testid="dicter-double" data-ici={JSON.stringify(p.ici ?? null)}>
        <button type="button" data-testid="voir-3d-double" onClick={() => p.surVoir3d?.({ emplacementId: 'planche-1', date: '2026-10-16' })}>
          Voir dans la 3D
        </button>
      </section>
    );
  }
  return { default: DicterDouble };
});

vi.mock('./ecrans/ferme/EcranFerme.tsx', () => {
  function EcranFermeDouble() {
    return <h2 data-testid="ferme-double">Ferme (double)</h2>;
  }
  return { default: EcranFermeDouble, EcranFerme: EcranFermeDouble };
});

vi.mock('./donnees/precharger.ts', () => ({ prechargerFerme: () => Promise.resolve() }));

vi.mock('./donnees/effacer.ts', async (original) => {
  const reel = await original<typeof import('./donnees/effacer.ts')>();
  return { ...reel, baseLocaleExiste: () => Promise.resolve(false), effacerDonneesLocales: () => Promise.resolve() };
});

const { App } = await import('./App.tsx');

const MOI = '0192f0c1-13f1-7000-8000-0000000000a1';
const PRETE: EtatDonnees = { base: 'prete', ferme: null, synchro: 'synchronise', enAttente: 0 };

let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(() => {
  localStorage.setItem(CLE_SESSION, JSON.stringify({ utilisateurId: MOI, email: 'theophane@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) }));
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
});

afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  localStorage.clear();
  banc.surEtat = null;
  banc.premier = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function unTour(): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

async function attendre(condition: () => boolean, message: string, delaiMs = 3_000): Promise<void> {
  const fin = performance.now() + delaiMs;
  while (!condition() && performance.now() < fin) await unTour();
  expect(condition(), message).toBe(true);
}

const un = (testid: string): HTMLElement | null => conteneur.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const lu = (testid: string, attribut: string): unknown => JSON.parse(un(testid)?.getAttribute(attribut) ?? 'null');
async function toucher(cible: HTMLElement | null, attendu: string): Promise<void> {
  act(() => {
    cible?.click();
  });
  await attendre(() => un(attendu) !== null, `${attendu} affiché`);
}

function onglet(libelle: string): HTMLButtonElement {
  const b = [...conteneur.querySelectorAll<HTMLButtonElement>('nav button')].find((x) => x.textContent.includes(libelle));
  if (b === undefined) throw new Error(`onglet « ${libelle} » absent`);
  return b;
}

async function demarrer(): Promise<void> {
  banc.premier = { ...PRETE, base: 'ouverture' };
  act(() => {
    racine.render(<App />);
  });
  await attendre(() => un('aujourdhui-double') !== null, 'Aujourd’hui affiché');
}

describe('T105 : de la 3D à la dictée, et retour', () => {
  it('« Dicter ici » ouvre Dicter avec la planche ; rouvert à la main, Dicter ne la garde pas', async () => {
    await demarrer();
    await toucher(onglet('Planches'), 'planches-double');
    await toucher(un('dicter-ici-double'), 'dicter-double');
    expect(onglet('Dicter').getAttribute('aria-current')).toBe('page');
    expect(lu('dicter-double', 'data-ici')).toEqual({ id: 'planche-1', nom: 'E1 P1' });
    await toucher(onglet('Ferme'), 'ferme-double');
    await toucher(onglet('Dicter'), 'dicter-double');
    expect(lu('dicter-double', 'data-ici')).toBeNull();
  });

  it('« Voir dans la 3D » ouvre Planches avec la planche ; fermer la 3D ou quitter l’onglet l’oublie', async () => {
    await demarrer();
    await toucher(onglet('Dicter'), 'dicter-double');
    await toucher(un('voir-3d-double'), 'planches-double');
    expect(lu('planches-double', 'data-a-montrer')).toEqual({ emplacementId: 'planche-1', date: '2026-10-16' });
    act(() => {
      un('retour-double')?.click();
    });
    expect(lu('planches-double', 'data-a-montrer')).toBeNull();
    await toucher(onglet('Dicter'), 'dicter-double');
    await toucher(un('voir-3d-double'), 'planches-double');
    await toucher(onglet('Ferme'), 'ferme-double');
    await toucher(onglet('Planches'), 'planches-double');
    expect(lu('planches-double', 'data-a-montrer')).toBeNull();
  });
});
