// @vitest-environment happy-dom
/**
 * T125, règle 4 — un téléphone qui avait une ferme et n'en a plus le dit, au lieu de seulement
 * proposer « Créer ma ferme ». Contrat : apps/api/src/auth/test/contrat-membres.ts. Banc repris
 * d'App.creer-ferme.test.tsx ; le rechargement est couvert par e2e-synchro/membre.e2e.ts.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PorteDonnees } from '@planif/sync';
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

vi.mock('./ecrans/plan/index.ts', () => {
  function EcranPlanDouble() {
    return <h2 data-testid="planches-double">Plan des planches (double)</h2>;
  }
  return { default: EcranPlanDouble, EcranPlan: EcranPlanDouble, MARQUE_PLAN_AFFICHE: 'planif:plan-affiche', jourDuTelephone: () => '2026-10-16', prechargerPlan: () => Promise.resolve() };
});

vi.mock('./ecrans/aujourdhui/index.ts', () => {
  function EcranAujourdhuiDouble() {
    return <h2 data-testid="aujourdhui-double">Aujourd’hui (double)</h2>;
  }
  return { default: EcranAujourdhuiDouble };
});

vi.mock('./donnees/precharger.ts', () => ({ prechargerFerme: () => Promise.resolve() }));

vi.mock('./donnees/effacer.ts', async (original) => {
  const reel = await original<typeof import('./donnees/effacer.ts')>();
  return { ...reel, baseLocaleExiste: () => Promise.resolve(false), effacerDonneesLocales: () => Promise.resolve() };
});

const { App } = await import('./App.tsx');

const MOI = '0192f0c1-13f1-7000-8000-0000000000a1';
const FERME = '0192f0c1-13f1-7000-8000-0000000000f9';
const SANS_FERME: EtatDonnees = { base: 'sans-ferme', ferme: null, synchro: 'synchronise', enAttente: 0 };

let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(() => {
  localStorage.setItem(CLE_SESSION, JSON.stringify({ utilisateurId: MOI, email: 'theophane@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) }));
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
  );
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

async function laisserPasser(ms = 200): Promise<void> {
  const fin = performance.now() + ms;
  while (performance.now() < fin) await unTour();
}

const creation = () => conteneur.querySelector<HTMLElement>('[data-testid="creer-ferme"]');
const boutonCreer = () => [...conteneur.querySelectorAll('button')].find((b) => b.textContent.includes('Créer ma ferme')) ?? null;

async function demarrer(premier: EtatDonnees): Promise<void> {
  banc.premier = premier;
  act(() => {
    racine.render(<App />);
  });
  await attendre(() => conteneur.querySelector('[data-testid="app"]')?.getAttribute('data-base') === premier.base, `base ${premier.base}`);
}

const RETIRE = /Vous n[’']avez plus accès à cette ferme/;

describe('T125 : accès retiré', () => {
  it('la ferme disparaît du téléphone : « Vous n’avez plus accès à cette ferme »', async () => {
    const porte = { surveillerRefus: () => () => undefined } as unknown as PorteDonnees;
    await demarrer({ base: 'prete', ferme: { porte, fermeId: FERME }, synchro: 'synchronise', enAttente: 0 });
    expect(conteneur.textContent).not.toMatch(RETIRE);
    act(() => {
      banc.surEtat?.(SANS_FERME);
    });
    await attendre(() => RETIRE.test(conteneur.textContent), 'le message s’affiche');
  });

  it('un compte qui n’a jamais eu de ferme ne le voit pas', async () => {
    await demarrer(SANS_FERME);
    await attendre(() => boutonCreer() !== null, '« Créer ma ferme »');
    await laisserPasser();
    expect(creation()).not.toBeNull();
    expect(conteneur.textContent).not.toMatch(RETIRE);
  });
});
