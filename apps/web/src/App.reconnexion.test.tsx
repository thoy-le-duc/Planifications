// @vitest-environment happy-dom
/**
 * T124, relecture — « Session expirée » : le même compte se reconnecte dans l'appli, sans
 * déconnexion. La base n'est ni fermée ni effacée, la synchro reprend avec la session neuve.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CLE_SESSION } from './connexion/session.ts';
import type { EtatDonnees, PoigneeDonnees } from './donnees/etat-appli.ts';

const MOI = '0192f0c1-7a6e-7cc3-9b1e-3f6a2d4c5b10';
const banc = vi.hoisted(() => ({ reprises: 0, fermetures: 0 }));

vi.mock('./donnees/appli.ts', () => ({
  ouvrirDonneesAppli(_utilisateurId: string, surEtat: (e: EtatDonnees) => void): PoigneeDonnees {
    setTimeout(() => {
      surEtat({ base: 'sans-ferme', ferme: null, synchro: 'session-expiree', enAttente: 3 });
    }, 0);
    return {
      compterEnAttente: () => Promise.resolve(3),
      fermer: () => {
        banc.fermetures++;
        return Promise.resolve();
      },
      reprendreSynchro: () => {
        banc.reprises++;
      },
    };
  },
}));
const { App } = await import('./App.tsx');

let conteneur: HTMLDivElement;
let racine: Root;
let demandes: { url: string; corps: unknown }[];

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  banc.reprises = 0;
  banc.fermetures = 0;
  demandes = [];
  localStorage.clear();
  localStorage.setItem(CLE_SESSION, JSON.stringify({ utilisateurId: MOI, email: 'paul@ferme.fr', jetonAcces: 'a.b.c', jetonRenouvellement: 'vieux' }));
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    demandes.push({ url, corps: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined });
    return Promise.resolve(new Response(JSON.stringify({ utilisateurId: MOI, jetonAcces: 'd.e.f', jetonRenouvellement: 'neuf' }), { status: 200 }));
  });
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
});

afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  vi.unstubAllGlobals();
});

const bouton = (nom: string) => [...conteneur.querySelectorAll('button')].find((b) => b.textContent.trim() === nom);
async function attendre(condition: () => boolean, quoi: string): Promise<void> {
  for (let i = 0; i < 300 && !condition(); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  expect(condition(), quoi).toBe(true);
}

it('session expirée : « Se reconnecter », mot de passe, et la synchro reprend sans fermer la base', async () => {
  act(() => {
    racine.render(<App />);
  });
  await attendre(() => bouton('Se reconnecter') !== undefined, 'bouton « Se reconnecter » dès Aujourd’hui');
  act(() => {
    bouton('Se reconnecter')?.click();
  });
  await attendre(() => conteneur.querySelector('[data-testid="reconnexion"] input[type="password"]') !== null, 'formulaire de reconnexion');
  const carte = conteneur.querySelector('[data-testid="reconnexion"]');
  expect(carte?.textContent).toContain('paul@ferme.fr');
  expect(carte?.textContent).toContain('saisies');
  const champ = carte?.querySelector<HTMLInputElement>('input[type="password"]');
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(champ, 'bottes-vertes-2027');
    champ?.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => {
    carte?.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
  });
  await attendre(() => banc.reprises === 1, 'la synchro reprend');
  expect(demandes.map((d) => d.url)).toEqual(['/api/auth/mot-de-passe']);
  expect(demandes[0]?.corps).toEqual({ email: 'paul@ferme.fr', motDePasse: 'bottes-vertes-2027' });
  expect(localStorage.getItem(CLE_SESSION)).toContain('neuf');
  expect(banc.fermetures, 'base jamais fermée').toBe(0);
});

it('T124b, règle 5 : un sous-écran de Ferme ouvert, « Se reconnecter » reste accessible par-dessus et ne le ferme pas', async () => {
  const { default: EcranFerme } = await import('./ecrans/ferme/EcranFerme.tsx');
  const { ContexteFerme } = await import('./donnees/contexte.ts');
  const { creerBaseMemoire } = await import('../../../packages/sync/src/test/base-memoire.ts');
  const { creerPorte, SCHEMA_LOCAL } = await import('@planif/sync');
  const FERME = '0192f0c1-1111-7000-8000-000000000001';
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  const porte = creerPorte(base, { utilisateurId: MOI as never, fermeId: FERME as never });
  const surReconnecte = vi.fn();
  const ecran = (expiree: boolean) => (
    <ContexteFerme value={{ porte, fermeId: FERME }}>
      <EcranFerme
        session={{ utilisateurId: MOI, email: 'paul@ferme.fr', jetonAcces: 'a.b.c', jetonRenouvellement: 'vieux' }}
        baseLocale={{ compterEnAttente: () => Promise.resolve(0), fermer: () => Promise.resolve() }}
        surDeconnecte={() => undefined}
        etatBase="prete"
        expiree={expiree}
        surReconnecte={surReconnecte}
      />
    </ContexteFerme>
  );
  act(() => {
    racine.render(ecran(false));
  });
  act(() => {
    conteneur.querySelector<HTMLButtonElement>('button[aria-label="Équipe de la ferme"]')?.click();
  });
  const equipe = () => [...conteneur.querySelectorAll('[role="dialog"]')].find((d) => d.querySelector('h2')?.textContent.trim() === 'Équipe');
  await attendre(() => equipe() !== undefined, 'sous-écran « Équipe » ouvert');
  act(() => {
    racine.render(ecran(true));
  });
  const flottant = () => conteneur.querySelector<HTMLButtonElement>('[data-testid="reconnexion-flottante"]');
  await attendre(() => flottant() !== null, 'bouton au-dessus du sous-écran');
  act(() => {
    flottant()?.click();
  });
  await attendre(() => conteneur.querySelector('[role="dialog"] [data-testid="reconnexion"]') !== null, 'formulaire par-dessus');
  expect(equipe(), 'le sous-écran reste ouvert dessous').toBeDefined();
  // La ferme disparaît (accès retiré) alors que le sous-écran était noté ouvert : la carte revient.
  act(() => {
    racine.render(
      <ContexteFerme value={null}>
        <EcranFerme
          session={{ utilisateurId: MOI, email: 'paul@ferme.fr', jetonAcces: 'a.b.c', jetonRenouvellement: 'vieux' }}
          baseLocale={{ compterEnAttente: () => Promise.resolve(0), fermer: () => Promise.resolve() }}
          surDeconnecte={() => undefined}
          etatBase="sans-ferme"
          expiree
          surReconnecte={surReconnecte}
        />
      </ContexteFerme>,
    );
  });
  await attendre(() => flottant() === null && conteneur.querySelector('[data-testid="reconnexion"]') !== null, 'carte de reconnexion sans ferme');
  base.fermer();
});
