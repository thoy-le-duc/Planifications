// @vitest-environment happy-dom
/**
 * T124 — écran du gérant « Accès à la ferme » : créer, partager, révoquer un lien ; remise à
 * zéro. Contrat : apps/api/src/auth/test/contrat-lien.ts (section « Appli »).
 */
import { act, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

type Appeler = (chemin: string, init?: RequestInit) => Promise<Response>;
interface Module {
  EcranAcces: ComponentType<{ fermeId: string; appeler: Appeler; origine: string }>;
}

const modules = import.meta.glob(['./acces/index.ts']);
async function charger(): Promise<Module> {
  const m = modules['./acces/index.ts'];
  expect(m, 'T124 : apps/web/src/ecrans/ferme/acces/index.ts à écrire').toBeDefined();
  return (await m?.()) as Module;
}

const FERME = '0192f0c1-1111-7000-8000-000000000001';
const ORIGINE = 'https://appli.test';
const JETON = 'J'.repeat(43);
const json = (statut: number, corps: unknown): Response =>
  statut === 204 ? new Response(null, { status: 204 }) : new Response(JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json' } });

const MEMBRES = [
  { membreId: 'm-moi', email: 'theophane@ferme.fr', role: 'gerant', moi: true },
  { membreId: 'm-paul', email: 'paul@ferme.fr', role: 'equipier', moi: false },
  { membreId: 'm-marie', email: 'marie@ferme.fr', role: 'gerant', moi: false },
];

interface Appel {
  readonly methode: string;
  readonly chemin: string;
  readonly corps: unknown;
}

/** API simulée : un lien en attente pour lea@ferme.fr. */
function api(appels: Appel[], remiseRefusee = false): Appeler {
  let liens = [{ id: 'l1', sorte: 'invitation', email: 'lea@ferme.fr', role: 'equipier', expireLe: '2026-12-29T06:00:00.000Z' }];
  return (chemin, init) => {
    const methode = init?.method ?? 'GET';
    appels.push({ methode, chemin, corps: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined });
    const cree = (sorte: string, email: string) => json(201, { id: 'l2', sorte, jeton: JETON, email, role: 'equipier', expireLe: '2026-12-23T06:00:00.000Z' });
    if (methode === 'GET' && chemin === `/fermes/${FERME}/membres`) return Promise.resolve(json(200, { membres: MEMBRES }));
    if (methode === 'GET' && chemin === `/fermes/${FERME}/liens`) return Promise.resolve(json(200, { liens }));
    if (methode === 'DELETE' && chemin === `/fermes/${FERME}/liens/l1`) {
      liens = [];
      return Promise.resolve(json(204, null));
    }
    if (methode === 'POST' && chemin === `/fermes/${FERME}/liens`) return Promise.resolve(cree('invitation', 'paul2@ferme.fr'));
    if (methode === 'POST' && chemin === `/fermes/${FERME}/membres/m-paul/lien`) {
      return Promise.resolve(remiseRefusee ? json(403, { erreur: 'remise_a_zero_refusee' }) : cree('remise_a_zero', 'paul@ferme.fr'));
    }
    return Promise.resolve(json(404, { erreur: 'inconnu' }));
  };
}

let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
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

const attendre = (): Promise<void> => act(async () => {
  await new Promise((fin) => setTimeout(fin, 0));
});

async function monter(appeler: Appeler): Promise<void> {
  const { EcranAcces } = await charger();
  act(() => {
    racine.render(<EcranAcces fermeId={FERME} appeler={appeler} origine={ORIGINE} />);
  });
  await attendre();
}

const boutons = (nom: string): HTMLButtonElement[] => [...conteneur.querySelectorAll('button')].filter((b) => b.textContent.trim() === nom);
const alerte = (): string => conteneur.querySelector('[role="alert"]')?.textContent ?? '';
const lienAffiche = (): string | undefined => conteneur.querySelector<HTMLInputElement>('[data-testid="lien-a-partager"]')?.value;
async function cliquer(b: HTMLButtonElement | undefined): Promise<void> {
  expect(b, 'bouton présent').toBeDefined();
  act(() => {
    b?.click();
  });
  await attendre();
}
function controle(libelle: string): HTMLInputElement | HTMLSelectElement {
  const l = [...conteneur.querySelectorAll('label')].find((e) => e.textContent.trim().startsWith(libelle));
  const c = l?.querySelector('input, select') ?? (l === undefined ? null : conteneur.querySelector(`#${CSS.escape(l.htmlFor)}`));
  expect(c, `champ « ${libelle} »`).not.toBeNull();
  return c as HTMLInputElement | HTMLSelectElement;
}
async function saisirAdresse(valeur: string): Promise<void> {
  const c = controle('Adresse e-mail');
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(c, valeur);
    c.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await attendre();
}

describe('T124 : écran « Accès à la ferme »', () => {
  it('créer un lien : adresse et rôle envoyés, lien à partager avec le jeton dans le fragment, rien de rangé sur le téléphone', async () => {
    const appels: Appel[] = [];
    await monter(api(appels));
    expect(controle('Rôle').value).toBe('equipier');
    await saisirAdresse('paul2@ferme.fr');
    await cliquer(boutons('Créer le lien')[0]);
    expect(appels.filter((a) => a.methode === 'POST')).toEqual([{ methode: 'POST', chemin: `/fermes/${FERME}/liens`, corps: { email: 'paul2@ferme.fr', role: 'equipier' } }]);
    expect(lienAffiche()).toBe(`${ORIGINE}/#lien=${JETON}`);
    expect(JSON.stringify(Object.keys(localStorage).map((c) => localStorage.getItem(c)))).not.toContain(JETON);
  });

  it('révoquer un lien en attente', async () => {
    const appels: Appel[] = [];
    await monter(api(appels));
    expect(conteneur.textContent).toContain('lea@ferme.fr');
    await cliquer(boutons('Révoquer')[0]);
    expect(appels.some((a) => a.methode === 'DELETE' && a.chemin === `/fermes/${FERME}/liens/l1`)).toBe(true);
    expect(conteneur.textContent).not.toContain('lea@ferme.fr');
  });

  it('« Nouveau mot de passe » seulement pour les équipiers autres que soi ; il affiche un lien', async () => {
    await monter(api([]));
    expect(boutons('Nouveau mot de passe')).toHaveLength(1);
    await cliquer(boutons('Nouveau mot de passe')[0]);
    expect(lienAffiche()).toBe(`${ORIGINE}/#lien=${JETON}`);
  });

  it('remise à zéro refusée par le serveur : « Impossible », aucun lien', async () => {
    await monter(api([], true));
    await cliquer(boutons('Nouveau mot de passe')[0]);
    expect(alerte()).toContain('Impossible');
    expect(lienAffiche()).toBeUndefined();
  });

  it('hors ligne : créer un lien dit qu’il faut du réseau', async () => {
    const enLigne = api([]);
    let coupe = false;
    await monter((chemin, init) => (coupe ? Promise.reject(new TypeError('hors ligne')) : enLigne(chemin, init)));
    coupe = true;
    await saisirAdresse('paul2@ferme.fr');
    await cliquer(boutons('Créer le lien')[0]);
    expect(alerte()).toContain('réseau');
    expect(lienAffiche()).toBeUndefined();
  });
});
