// @vitest-environment happy-dom
/**
 * T124 — ouvrir un lien d'accès : fragment de l'adresse et écran EcranLien.
 * Contrat : apps/api/src/auth/test/contrat-lien.ts (section « Appli »).
 */
import { act, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface ModuleLien {
  jetonDuFragment: (hash: string) => string | null;
  lienAPartager: (origine: string, jeton: string) => string;
}
type Appeler = (chemin: string, init?: RequestInit) => Promise<Response>;
interface ModuleEcran {
  EcranLien: ComponentType<{ jeton: string; appeler: Appeler; surConnexion: (s: unknown) => void }>;
}

// Par glob : module absent = échec explicite, pas une erreur d'import.
const modules = import.meta.glob(['./lien.ts', './EcranLien.tsx']);
async function charger<T>(chemin: string): Promise<T> {
  const m = modules[chemin];
  expect(m, `T124 : apps/web/src/connexion/${chemin.slice(2)} à écrire`).toBeDefined();
  return (await m?.()) as T;
}

const JETON = 'J'.repeat(43);
const SESSION = { utilisateurId: '0192f0c1-7a6e-7cc3-9b1e-3f6a2d4c5b10', jetonAcces: 'a.b.c', jetonRenouvellement: 'r'.repeat(43) };
const vu = (sorte = 'invitation', compteExistant = false) => ({
  sorte,
  nomFerme: 'Ferme des Peupliers',
  email: 'paul@ferme.fr',
  role: 'equipier',
  compteExistant,
  expireLe: '2026-12-29T06:00:00.000Z',
});
const json = (statut: number, corps: unknown): Response => new Response(JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json' } });

let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(() => {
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
});

async function monter(appeler: Appeler, surConnexion: (s: unknown) => void = () => undefined): Promise<void> {
  const { EcranLien } = await charger<ModuleEcran>('./EcranLien.tsx');
  await act(async () => {
    racine.render(<EcranLien jeton={JETON} appeler={appeler} surConnexion={surConnexion} />);
    await Promise.resolve();
  });
}

const texte = (): string => conteneur.textContent;
const alerte = (): string => conteneur.querySelector('[role="alert"]')?.textContent ?? '';
const bouton = (nom: string): HTMLButtonElement | undefined => [...conteneur.querySelectorAll('button')].find((b) => b.textContent.trim() === nom);
function champ(libelle: string): HTMLInputElement | null {
  const l = [...conteneur.querySelectorAll('label')].find((e) => e.textContent.trim().startsWith(libelle));
  return l?.querySelector('input') ?? (l === undefined ? null : conteneur.querySelector<HTMLInputElement>(`#${CSS.escape(l.htmlFor)}`));
}

async function saisirEtValider(libelle: string, valeur: string, nom: string): Promise<void> {
  const c = champ(libelle);
  expect(c, `champ « ${libelle} »`).not.toBeNull();
  expect(c?.type).toBe('password');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(c, valeur);
    c?.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
  });
  await act(async () => {
    bouton(nom)?.click();
    await new Promise((fin) => setTimeout(fin, 0));
  });
}

describe('T124 : le jeton est dans le fragment de l’adresse', () => {
  it('jetonDuFragment ne lit que « #lien=<jeton> »', async () => {
    const { jetonDuFragment, lienAPartager } = await charger<ModuleLien>('./lien.ts');
    expect(jetonDuFragment(`#lien=${JETON}`)).toBe(JETON);
    for (const h of ['', '#', '#lien=', '#autre=1', `?lien=${JETON}`, '#lien=a b']) expect(jetonDuFragment(h), h).toBeNull();
    const url = new URL(lienAPartager('https://appli.test', JETON));
    expect(url.hash).toBe(`#lien=${JETON}`);
    expect(`${url.pathname}${url.search}`).toBe('/');
  });
});

describe('T124 : écran du lien', () => {
  it('invitation : ferme, adresse, mot de passe à choisir, puis connecté ; le jeton jamais dans un chemin', async () => {
    const appels: { chemin: string; corps: unknown }[] = [];
    const surConnexion = vi.fn();
    await monter((chemin, init) => {
      appels.push({ chemin, corps: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined });
      return Promise.resolve(chemin === '/liens/voir' ? json(200, vu()) : json(200, SESSION));
    }, surConnexion);
    expect(conteneur.querySelector('[data-testid="ecran-lien"]')).not.toBeNull();
    expect(texte()).toContain('Ferme des Peupliers');
    expect(texte()).toContain('paul@ferme.fr');
    await saisirEtValider('Choisissez un mot de passe', 'bottes-vertes-2027', 'Rejoindre la ferme');
    expect(appels).toEqual([
      { chemin: '/liens/voir', corps: { jeton: JETON } },
      { chemin: '/liens/accepter', corps: { jeton: JETON, motDePasse: 'bottes-vertes-2027' } },
    ]);
    expect(surConnexion).toHaveBeenCalledTimes(1);
    expect(surConnexion).toHaveBeenCalledWith({ ...SESSION, email: 'paul@ferme.fr' });
  });

  it('compte existant : « mot de passe actuel » ; refus : « incorrect », pas de connexion', async () => {
    const surConnexion = vi.fn();
    await monter(
      (chemin) => Promise.resolve(chemin === '/liens/voir' ? json(200, vu('invitation', true)) : json(401, { erreur: 'identifiants_invalides' })),
      surConnexion,
    );
    expect(champ('Choisissez un mot de passe')).toBeNull();
    await saisirEtValider('Votre mot de passe actuel', 'pas-le-bon-mot', 'Rejoindre la ferme');
    expect(alerte()).toContain('incorrect');
    expect(surConnexion).not.toHaveBeenCalled();
  });

  it('remise à zéro : « Nouveau mot de passe »', async () => {
    const surConnexion = vi.fn();
    await monter((chemin) => Promise.resolve(chemin === '/liens/voir' ? json(200, vu('remise_a_zero', true)) : json(200, SESSION)), surConnexion);
    await saisirEtValider('Nouveau mot de passe', 'nouveau-mot-de-passe', 'Changer mon mot de passe');
    expect(surConnexion).toHaveBeenCalledTimes(1);
  });

  it('lien mort : message unique, aucun champ de mot de passe', async () => {
    await monter(() => Promise.resolve(json(410, { erreur: 'lien_invalide' })));
    expect(alerte()).toBe('Ce lien n’est plus valable. Demandez-en un nouveau au gérant.');
    expect(conteneur.querySelector('input[type="password"]')).toBeNull();
  });

  it('hors ligne à l’ouverture : il faut du réseau (et pas « lien plus valable »)', async () => {
    await monter(() => Promise.reject(new TypeError('hors ligne')));
    expect(alerte()).toContain('réseau');
    expect(alerte()).not.toContain('plus valable');
  });

  it('réseau perdu au moment d’accepter : il faut du réseau, on peut réessayer', async () => {
    const surConnexion = vi.fn();
    await monter((chemin) => (chemin === '/liens/voir' ? Promise.resolve(json(200, vu())) : Promise.reject(new TypeError('coupé'))), surConnexion);
    await saisirEtValider('Choisissez un mot de passe', 'bottes-vertes-2027', 'Rejoindre la ferme');
    expect(alerte()).toContain('réseau');
    expect(bouton('Rejoindre la ferme')?.disabled).toBe(false);
    expect(surConnexion).not.toHaveBeenCalled();
  });
});
