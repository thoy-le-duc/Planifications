// @vitest-environment happy-dom
/**
 * T125 — « Qui a accès » : retirer, changer un rôle, confirmation, créateur. Contrat :
 * apps/api/src/auth/test/contrat-membres.ts (section « Appli »).
 */
import { act, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

type Appeler = (chemin: string, init?: RequestInit) => Promise<Response>;
interface Module {
  EcranAcces: ComponentType<{ fermeId: string; appeler: Appeler; origine: string; surFermer?: () => void }>;
}
const modules = import.meta.glob(['./acces/index.ts']);

const FERME = '0192f0c1-1111-7000-8000-000000000001';
const MOI = 'm-moi';
interface Membre {
  membreId: string;
  email: string;
  role: 'gerant' | 'equipier';
  moi: boolean;
  createur: boolean;
}
const membre = (membreId: string, email: string, role: Membre['role'], moi = false, createur = false): Membre => ({ membreId, email, role, moi, createur });
/** Je suis le créateur ; Marie est gérante, Paul équipier. */
const JE_SUIS_CREATEUR = [membre(MOI, 'theo@ferme.fr', 'gerant', true, true), membre('m-marie', 'marie@ferme.fr', 'gerant'), membre('m-paul', 'paul@ferme.fr', 'equipier')];
/** Marie est la créatrice ; je suis gérant. */
const MARIE_CREATRICE = [membre(MOI, 'theo@ferme.fr', 'gerant', true), membre('m-marie', 'marie@ferme.fr', 'gerant', false, true), membre('m-paul', 'paul@ferme.fr', 'equipier')];

const json = (statut: number, corps: unknown): Response =>
  statut === 204 ? new Response(null, { status: 204 }) : new Response(JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json' } });

interface Appel {
  readonly methode: string;
  readonly chemin: string;
  readonly corps: unknown;
}
function api(liste: readonly Membre[], refus?: readonly [number, string]) {
  const ecrits: Appel[] = [];
  let coupe = false;
  const appeler: Appeler = (chemin, init) => {
    const methode = init?.method ?? 'GET';
    if (methode === 'GET') return Promise.resolve(json(200, chemin.endsWith('/membres') ? { membres: liste } : { liens: [] }));
    if (coupe) return Promise.reject(new TypeError('hors ligne'));
    ecrits.push({ methode, chemin, corps: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined });
    if (refus !== undefined) return Promise.resolve(json(refus[0], { erreur: refus[1] }));
    return Promise.resolve(methode === 'DELETE' ? json(204, null) : json(200, {}));
  };
  return { appeler, ecrits, couper: () => (coupe = true) };
}

let conteneur: HTMLDivElement;
let racine: Root;
let fermetures = 0;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  fermetures = 0;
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

const attendre = (): Promise<void> =>
  act(async () => {
    await new Promise((fin) => setTimeout(fin, 0));
  });
async function monter(appeler: Appeler): Promise<void> {
  const { EcranAcces } = (await modules['./acces/index.ts']?.()) as Module;
  act(() => {
    racine.render(<EcranAcces fermeId={FERME} appeler={appeler} origine="https://appli.test" surFermer={() => fermetures++} />);
  });
  await attendre();
}
const bouton = (nom: string, dans: Element = conteneur): HTMLButtonElement | undefined =>
  [...dans.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent.trim()) === nom);
async function cliquer(b: HTMLButtonElement | undefined): Promise<void> {
  expect(b, 'bouton présent').toBeDefined();
  act(() => {
    b?.click();
  });
  await attendre();
}
const confirmation = (): HTMLElement | null => conteneur.querySelector('[data-testid="confirmation-acces"]');
/** Le bouton dit ce qu'il fait : « Retirer paul », « Quitter la ferme », « Passer gérant ». */
async function confirmer(nom: string): Promise<void> {
  const c = confirmation();
  expect(c, 'confirmation affichée').not.toBeNull();
  await cliquer(bouton(nom, c ?? conteneur));
}
const alerte = (): string => conteneur.querySelector('[role="alert"]')?.textContent ?? '';

describe('T125 : retirer et changer un rôle', () => {
  it('« Retirer » : rien avant la confirmation ; la confirmation dit ce qui reste dans « Équipe » ; puis DELETE', async () => {
    const a = api(JE_SUIS_CREATEUR);
    await monter(a.appeler);
    await cliquer(bouton('Retirer paul@ferme.fr'));
    expect(a.ecrits).toEqual([]);
    expect(confirmation()?.textContent).toContain('paul@ferme.fr');
    expect(confirmation()?.textContent).toContain('Équipe');
    await confirmer('Retirer paul');
    expect(a.ecrits).toEqual([{ methode: 'DELETE', chemin: `/fermes/${FERME}/membres/m-paul`, corps: undefined }]);
    expect(fermetures).toBe(0);
  });

  it('« Annuler » n’envoie rien', async () => {
    const a = api(JE_SUIS_CREATEUR);
    await monter(a.appeler);
    await cliquer(bouton('Retirer paul@ferme.fr'));
    await cliquer(bouton('Annuler', confirmation() ?? conteneur));
    expect(confirmation()).toBeNull();
    expect(a.ecrits).toEqual([]);
  });

  it.each([
    ['Passer paul@ferme.fr gérant', 'm-paul', 'gerant'],
    ['Passer marie@ferme.fr équipier', 'm-marie', 'equipier'],
  ])('« %s » : PATCH après confirmation', async (nom, id, role) => {
    const a = api(JE_SUIS_CREATEUR);
    await monter(a.appeler);
    await cliquer(bouton(nom));
    expect(a.ecrits).toEqual([]);
    await confirmer(role === 'gerant' ? 'Passer gérant' : 'Passer équipier');
    expect(a.ecrits).toEqual([{ methode: 'PATCH', chemin: `/fermes/${FERME}/membres/${id}`, corps: { role } }]);
  });

  it('le créateur est marqué et intouchable pour un autre gérant', async () => {
    await monter(api(MARIE_CREATRICE).appeler);
    expect(conteneur.textContent).toContain('Créateur de la ferme');
    expect(bouton('Retirer marie@ferme.fr')).toBeUndefined();
    expect(bouton('Passer marie@ferme.fr équipier')).toBeUndefined();
    expect(bouton('Retirer paul@ferme.fr')).toBeDefined();
    expect(bouton('Quitter la ferme')).toBeDefined();
  });

  it('seul gérant : aucun bouton pour me retirer ou me rétrograder', async () => {
    await monter(api([membre(MOI, 'theo@ferme.fr', 'gerant', true, true), membre('m-paul', 'paul@ferme.fr', 'equipier')]).appeler);
    expect(bouton('Retirer paul@ferme.fr')).toBeDefined();
    expect(bouton('Quitter la ferme')).toBeUndefined();
    expect(bouton('Passer theo@ferme.fr équipier')).toBeUndefined();
  });

  it('me retirer : confirmation plus nette, puis l’écran se ferme', async () => {
    const a = api(MARIE_CREATRICE);
    await monter(a.appeler);
    await cliquer(bouton('Quitter la ferme'));
    expect(confirmation()?.textContent).toContain('Vous perdrez');
    await confirmer('Quitter la ferme');
    expect(a.ecrits).toEqual([{ methode: 'DELETE', chemin: `/fermes/${FERME}/membres/${MOI}`, corps: undefined }]);
    expect(fermetures).toBe(1);
  });

  it('créateur qui se retire : « Quitter la ferme » attend le choix du nouveau créateur, transmis au serveur', async () => {
    const a = api(JE_SUIS_CREATEUR);
    await monter(a.appeler);
    await cliquer(bouton('Quitter la ferme'));
    const c = confirmation();
    expect(c?.textContent).toContain('Nouveau créateur');
    const choix = c?.querySelector('select');
    expect([...(choix?.options ?? [])].map((o) => o.value).filter((v) => v !== '')).toEqual(['m-marie']);
    expect(bouton('Quitter la ferme', c ?? conteneur)?.disabled).toBe(true);
    act(() => {
      if (choix !== null && choix !== undefined) {
        choix.value = 'm-marie';
        choix.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await confirmer('Quitter la ferme');
    expect(a.ecrits).toEqual([{ methode: 'DELETE', chemin: `/fermes/${FERME}/membres/${MOI}?successeur=m-marie`, corps: undefined }]);
    expect(fermetures).toBe(1);
  });

  it.each([
    [409, 'dernier_gerant', 'au moins un gérant'],
    [403, 'createur_protege', 'créateur'],
  ])('refus %i %s : expliqué', async (statut, code, texte) => {
    await monter(api(JE_SUIS_CREATEUR, [statut, code]).appeler);
    await cliquer(bouton('Retirer paul@ferme.fr'));
    await confirmer('Retirer paul');
    expect(alerte()).toContain(texte);
  });

  it('hors ligne : il faut du réseau', async () => {
    const a = api(JE_SUIS_CREATEUR);
    await monter(a.appeler);
    a.couper();
    await cliquer(bouton('Retirer paul@ferme.fr'));
    await confirmer('Retirer paul');
    expect(alerte()).toContain('réseau');
  });

  it('« gérant » est décrit sans « comme vous » : un gérant ne retire pas le créateur', async () => {
    await monter(api(JE_SUIS_CREATEUR).appeler);
    await cliquer(bouton('Passer paul@ferme.fr gérant'));
    expect(confirmation()?.textContent).toContain('sauf le créateur');
    expect(conteneur.textContent).not.toContain('comme vous');
  });
});
