// @vitest-environment happy-dom
/**
 * T124 — un lien d'accès ouvert dans l'appli (Accueil) : le jeton quitte l'adresse, n'est rangé nulle
 * part, la ferme rejointe est choisie, et un téléphone déjà connecté n'est jamais changé de compte.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLE_SESSION } from '../../connexion/session.ts';
import { lireFermeMemorisee } from '../../donnees/ferme-memorisee.ts';
import Accueil from './Accueil.tsx';

const JETON = 'J'.repeat(43);
const SESSION = { utilisateurId: '0192f0c1-7a6e-7cc3-9b1e-3f6a2d4c5b10', jetonAcces: 'a.b.c', jetonRenouvellement: 'r'.repeat(43) };
const vu = { sorte: 'invitation', nomFerme: 'Peupliers', email: 'paul@ferme.fr', role: 'equipier', compteExistant: false, expireLe: '2026-12-29T06:00:00.000Z' };
const json = (statut: number, corps: unknown): Response => new Response(JSON.stringify(corps), { status: statut });

let conteneur: HTMLDivElement;
let racine: Root;
let chemins: string[];
let fermes: { id: string; nom: string }[];

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  chemins = [];
  fermes = [{ id: 'f-autre', nom: 'Ancienne' }, { id: 'f-1', nom: 'Peupliers' }];
  vi.stubGlobal('fetch', (url: string) => {
    chemins.push(url);
    return Promise.resolve(url.endsWith('/liens/voir') ? json(200, vu) : url.endsWith('/liens/accepter') ? json(200, SESSION) : json(200, { fermes }));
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
  location.hash = '';
});

const laisserFiler = () => act(async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
});

async function ouvrir(o: { dejaConnecte?: string; surConnexion?: () => void; surFinLien?: () => void } = {}): Promise<void> {
  location.hash = `#lien=${JETON}`;
  act(() => {
    racine.render(<Accueil erreur={null} surConnexion={o.surConnexion ?? (() => undefined)} lien={location.hash} dejaConnecte={o.dejaConnecte} surFinLien={o.surFinLien ?? (() => undefined)} />);
  });
  await laisserFiler();
}

async function accepter(): Promise<void> {
  const champ = conteneur.querySelector<HTMLInputElement>('input[type="password"]');
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(champ, 'bottes-vertes-2027');
    champ?.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => {
    conteneur.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
  });
  await laisserFiler();
}

describe('T124 : ouvrir un lien dans l’appli', () => {
  it('retire le jeton de l’adresse, ne le range nulle part, choisit la ferme rejointe', async () => {
    const surConnexion = vi.fn();
    const surFinLien = vi.fn();
    await ouvrir({ surConnexion, surFinLien });
    expect(location.href).not.toContain(JETON);
    expect(conteneur.textContent).toContain('Peupliers');
    await accepter();
    expect(surConnexion).toHaveBeenCalledTimes(1);
    expect(surFinLien).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(CLE_SESSION)).toContain('paul@ferme.fr');
    expect(lireFermeMemorisee(localStorage, SESSION.utilisateurId)).toBe('f-1');
    expect(JSON.stringify(Object.keys(localStorage).map((c) => localStorage.getItem(c)))).not.toContain(JETON);
    for (const c of chemins) expect(c).not.toContain(JETON);
  });

  it('deux fermes du même nom : aucune n’est choisie au hasard, on entre quand même', async () => {
    fermes = [{ id: 'f-1', nom: 'Peupliers' }, { id: 'f-2', nom: 'Peupliers' }];
    const surConnexion = vi.fn();
    await ouvrir({ surConnexion });
    await accepter();
    expect(surConnexion).toHaveBeenCalledTimes(1);
    expect(lireFermeMemorisee(localStorage, SESSION.utilisateurId)).toBeNull();
  });

  it('téléphone connecté avec une autre adresse : rien à saisir, la session reste', async () => {
    localStorage.setItem(CLE_SESSION, 'session-du-gerant');
    await ouvrir({ dejaConnecte: 'gerant@ferme.fr' });
    expect(conteneur.textContent).toContain('gerant@ferme.fr');
    expect(conteneur.querySelector('input[type="password"]')).toBeNull();
    expect(localStorage.getItem(CLE_SESSION)).toBe('session-du-gerant');
  });

  it('lien mort : dit aussi quoi faire si le mot de passe est déjà choisi (réponse perdue au champ)', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(json(410, { erreur: 'lien_invalide' })));
    await ouvrir();
    expect(conteneur.textContent).toContain('Si vous avez déjà choisi votre mot de passe, connectez-vous.');
  });

  it('compte existant : prévenu que ses autres téléphones devront se reconnecter, et du mot de passe connu d’un autre', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(json(200, { ...vu, compteExistant: true })));
    await ouvrir();
    expect(conteneur.textContent).toContain('autres téléphones');
    expect(conteneur.textContent).toContain('choisissez-en un nouveau');
  });
});
