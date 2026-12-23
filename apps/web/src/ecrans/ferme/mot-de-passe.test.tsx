// @vitest-environment happy-dom
/**
 * T125 — écran « Changer mon mot de passe ». Contrat : apps/api/src/auth/test/contrat-membres.ts.
 */
import { act, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

type Appeler = (chemin: string, init?: RequestInit) => Promise<Response>;
interface Module {
  EcranMotDePasse: ComponentType<{ appeler: Appeler; surSession: (s: unknown) => void }>;
}
const modules = import.meta.glob(['./compte/index.ts']);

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

const attendre = (): Promise<void> =>
  act(async () => {
    await new Promise((fin) => setTimeout(fin, 0));
  });
function saisir(libelle: string, valeur: string): void {
  const l = [...conteneur.querySelectorAll('label')].find((e) => e.textContent.trim().startsWith(libelle));
  const c = l?.querySelector('input') ?? (l === undefined ? null : conteneur.querySelector<HTMLInputElement>(`#${CSS.escape(l.htmlFor)}`));
  expect(c, `champ « ${libelle} »`).toBeTruthy();
  expect(c?.type).toBe('password');
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(c, valeur);
    c?.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function essayer(reponse: () => Promise<Response>) {
  const appels: [string, unknown][] = [];
  const sessions: unknown[] = [];
  const m = modules['./compte/index.ts'];
  expect(m, 'T125 : apps/web/src/ecrans/ferme/compte/index.ts à écrire').toBeDefined();
  const { EcranMotDePasse } = (await m?.()) as Module;
  act(() => {
    racine.render(
      <EcranMotDePasse
        appeler={(chemin, init) => {
          appels.push([chemin, typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined]);
          return reponse();
        }}
        surSession={(s) => sessions.push(s)}
      />,
    );
  });
  await attendre();
  saisir('Mot de passe actuel', 'cheval-de-labour-42');
  saisir('Nouveau mot de passe', 'bottes-vertes-2027');
  const bouton = [...conteneur.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Changer mon mot de passe');
  act(() => {
    bouton?.click();
  });
  await attendre();
  return { appels, sessions };
}
const texteDe = (role: string): string => conteneur.querySelector(`[role="${role}"]`)?.textContent ?? '';

describe('T125 : changer mon mot de passe', () => {
  it('envoie les deux mots de passe et rend la session neuve', async () => {
    const neuve = { jetonAcces: 'a.b.c', jetonRenouvellement: 'n'.repeat(43) };
    const r = await essayer(() => Promise.resolve(new Response(JSON.stringify(neuve), { status: 200 })));
    expect(r.appels).toEqual([['/auth/changer-mot-de-passe', { motDePasseActuel: 'cheval-de-labour-42', nouveauMotDePasse: 'bottes-vertes-2027' }]]);
    expect(r.sessions).toEqual([neuve]);
    expect(texteDe('status')).toContain('Mot de passe changé');
  });

  it('actuel faux : « incorrect », session inchangée', async () => {
    const r = await essayer(() => Promise.resolve(new Response(JSON.stringify({ erreur: 'mot_de_passe_actuel_incorrect' }), { status: 403 })));
    expect(texteDe('alert')).toContain('incorrect');
    expect(r.sessions).toEqual([]);
  });

  it('hors ligne : il faut du réseau', async () => {
    const r = await essayer(() => Promise.reject(new TypeError('hors ligne')));
    expect(texteDe('alert')).toContain('réseau');
    expect(r.sessions).toEqual([]);
  });
});
