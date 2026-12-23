// @vitest-environment happy-dom
/**
 * T124b — une réponse du serveur arrivée trop tard ne rouvre pas un compte déconnecté et n'en
 * remplace pas un autre : reconnexion, connexion ordinaire, lien accepté, renouvellement, déconnexion.
 */
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gererJetons } from '../donnees/jeton.ts';
import Accueil from '../ecrans/accueil/Accueil.tsx';
import { creerClientConnexion } from './client.ts';
import { deconnecter } from './deconnexion.ts';
import { Reconnexion } from './Reconnexion.tsx';
import { CLE_SESSION, enregistrerSession, lireSession, type SessionConnexion } from './session.ts';

const A = '0192f0c1-0000-7000-8000-00000000000a';
const B = '0192f0c1-0000-7000-8000-00000000000b';
const session = (utilisateurId: string, jeton: string): SessionConnexion => ({ utilisateurId, email: `${utilisateurId === A ? 'a' : 'b'}@ferme.fr`, jetonAcces: 'x.y.z', jetonRenouvellement: jeton });
const ouverte = (jeton = 'neuf'): Response => new Response(JSON.stringify({ utilisateurId: A, jetonAcces: 'a.b.c', jetonRenouvellement: jeton }), { status: 200 });

let conteneur: HTMLDivElement;
let racine: Root;
let retenus: ((r: Response) => void)[];

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  retenus = [];
  vi.stubGlobal('fetch', (url: string) => {
    if (url.endsWith('/liens/voir')) return Promise.resolve(new Response(JSON.stringify({ sorte: 'invitation', nomFerme: 'F', email: 'a@ferme.fr', compteExistant: false }), { status: 200 }));
    if (url.endsWith('/moi')) return Promise.resolve(new Response(JSON.stringify({ fermes: [] }), { status: 200 }));
    return new Promise<Response>((r) => retenus.push(r));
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
  vi.useRealTimers();
});

const filer = () => act(async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
});
async function monter(noeud: ReactNode): Promise<void> {
  act(() => {
    racine.render(noeud);
  });
  await filer();
}
async function saisir(selecteur: string, valeur: string): Promise<void> {
  const champ = conteneur.querySelector<HTMLInputElement>(selecteur);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(champ, valeur);
    champ?.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await filer();
}
async function envoyer(): Promise<void> {
  await saisir('input[name="motDePasse"]', 'bottes-vertes-2027');
  act(() => {
    conteneur.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
  });
  await filer();
  expect(retenus, 'une demande est partie').toHaveLength(1);
}
async function repondre(): Promise<void> {
  retenus[0]?.(ouverte());
  await filer();
}

describe('T124b, règle 1 : reconnexion', () => {
  const surReconnecte = vi.fn();
  beforeEach(async () => {
    surReconnecte.mockClear();
    enregistrerSession(localStorage, session(A, 'vieux'));
    await monter(<Reconnexion session={session(A, 'vieux')} surReconnecte={surReconnecte} />);
    await envoyer();
  });

  it('témoin : rien n’a changé, la session neuve est rangée', async () => {
    await repondre();
    expect(lireSession(localStorage)?.jetonRenouvellement).toBe('neuf');
    expect(surReconnecte).toHaveBeenCalledTimes(1);
  });

  it('déconnecté entre-temps (session disparue) : rien n’est rangé', async () => {
    localStorage.removeItem(CLE_SESSION);
    await repondre();
    expect(localStorage.getItem(CLE_SESSION)).toBeNull();
    expect(surReconnecte).not.toHaveBeenCalled();
  });

  it('compte B connecté entre-temps : il reste', async () => {
    enregistrerSession(localStorage, session(B, 'de-b'));
    await repondre();
    expect(lireSession(localStorage)?.utilisateurId).toBe(B);
    expect(surReconnecte).not.toHaveBeenCalled();
  });

  it('carte démontée (« Se déconnecter » touché) : rien n’est rangé', async () => {
    await monter(null);
    await repondre();
    expect(lireSession(localStorage)?.jetonRenouvellement).toBe('vieux');
    expect(surReconnecte).not.toHaveBeenCalled();
  });
});

describe('T124b, règle 1 : connexion ordinaire et lien', () => {
  for (const lien of ['', `#lien=${'J'.repeat(43)}`]) {
    const nom = lien === '' ? 'connexion' : 'lien accepté';
    async function ouvrirEtEnvoyer(surConnexion: () => void): Promise<void> {
      await monter(<Accueil erreur={null} surConnexion={surConnexion} lien={lien} surFinLien={() => undefined} />);
      if (lien === '') await saisir('input[name="email"]', 'a@ferme.fr');
      await envoyer();
    }

    it(`${nom} : le compte B, connecté entre-temps dans un autre onglet, reste`, async () => {
      const surConnexion = vi.fn();
      await ouvrirEtEnvoyer(surConnexion);
      enregistrerSession(localStorage, session(B, 'de-b'));
      await repondre();
      expect(lireSession(localStorage)?.utilisateurId).toBe(B);
      expect(surConnexion).not.toHaveBeenCalled();
      expect(conteneur.querySelector('[role="alert"]')?.textContent).toContain('autre compte');
    });

    it(`${nom} : écran quitté, rien n’est rangé`, async () => {
      const surConnexion = vi.fn();
      await ouvrirEtEnvoyer(surConnexion);
      await monter(null);
      await repondre();
      expect(localStorage.getItem(CLE_SESSION)).toBeNull();
      expect(surConnexion).not.toHaveBeenCalled();
    });
  }

  it('sans réponse au bout de 20 s : abandon, dit comme un manque de réseau, et le signal est coupé', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | null | undefined;
    const client = creerClientConnexion({
      baseUrl: '',
      fetch: (_u, init) => {
        signal = init?.signal;
        return new Promise<Response>(() => undefined);
      },
    });
    const r = client.seConnecter('a@ferme.fr', 'bottes-vertes-2027');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await r).toEqual({ ok: false, raison: 'hors_ligne' });
    expect(signal?.aborted).toBe(true);
  });
});

describe('T125 : suites de la relecture de T124b', () => {
  it('carte fermée en pleine reconnexion (sous-écran, autre onglet) : la suivante le dit', async () => {
    enregistrerSession(localStorage, session(A, 'vieux'));
    const carte = <Reconnexion session={session(A, 'vieux')} surReconnecte={() => undefined} />;
    await monter(carte);
    await envoyer();
    await monter(null);
    await repondre();
    await monter(carte);
    expect(conteneur.querySelector('[role="alert"]')?.textContent).toContain('interrompue');
    // Dit une fois : une carte rouverte plus tard, sans demande en cours, ne le répète pas.
    await monter(null);
    await monter(carte);
    expect(conteneur.querySelector('[role="alert"]')).toBeNull();
  });

  it('lien sans réponse puis « plus valable » : « connectez-vous », même sur un téléphone déjà connecté', async () => {
    enregistrerSession(localStorage, session(A, 'vieux'));
    const base = globalThis.fetch;
    let essais = 0;
    vi.stubGlobal('fetch', (url: string) => {
      if (!url.endsWith('/liens/accepter')) return base(url);
      essais++;
      return essais === 1 ? Promise.reject(new TypeError('coupé')) : Promise.resolve(new Response('{}', { status: 410 }));
    });
    await monter(<Accueil erreur={null} surConnexion={() => undefined} lien={`#lien=${'J'.repeat(43)}`} dejaConnecte="a@ferme.fr" surFinLien={() => undefined} />);
    await saisir('input[name="motDePasse"]', 'bottes-vertes-2027');
    const valider = async (): Promise<void> => {
      act(() => {
        conteneur.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
      });
      await filer();
    };
    await valider();
    expect(conteneur.querySelector('[role="alert"]')?.textContent).toContain('connectez-vous');
    await valider();
    expect(conteneur.textContent).toContain('plus valable');
    expect(conteneur.textContent).toContain('Si vous avez déjà choisi votre mot de passe, connectez-vous.');
  });

  for (const lien of ['', `#lien=${'J'.repeat(43)}`]) {
    it(`compte B déjà connecté dans un autre onglet (${lien === '' ? 'connexion' : 'lien'}) : rien ne part, à chaque essai`, async () => {
      await monter(<Accueil erreur={null} surConnexion={() => undefined} lien={lien} surFinLien={() => undefined} />);
      enregistrerSession(localStorage, session(B, 'de-b'));
      if (lien === '') await saisir('input[name="email"]', 'a@ferme.fr');
      await saisir('input[name="motDePasse"]', 'bottes-vertes-2027');
      for (let i = 0; i < 2; i++) {
        act(() => {
          conteneur.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
        });
        await filer();
        expect(retenus).toHaveLength(0);
        expect(conteneur.querySelector('[role="alert"]')?.textContent).toContain('autre compte');
      }
      expect(lireSession(localStorage)?.utilisateurId).toBe(B);
    });
  }
});

describe('T124b, règle 2 : renouvellement parti avant une session neuve', () => {
  const jwt = (exp: number): string => `e30.${btoa(JSON.stringify({ sub: A, exp: exp / 1000 }))}.x`;

  it('sa réponse n’écrase pas la session neuve, qui sert ensuite', async () => {
    const vieille = { ...session(A, 'vieux'), jetonAcces: jwt(Date.now() - 1000) };
    enregistrerSession(localStorage, vieille);
    const g = gererJetons(vieille, { urlApi: '', fetch: (u) => fetch(u), stockage: localStorage });
    const jeton = g.jetonValide();
    await vi.waitFor(() => {
      expect(retenus).toHaveLength(1);
    });
    const accesNeuf = jwt(Date.now() + 3_600_000);
    enregistrerSession(localStorage, { ...session(A, 'du-lien'), jetonAcces: accesNeuf });
    retenus[0]?.(ouverte('revoque-par-le-lien'));
    expect(await jeton).toBe(accesNeuf);
    expect(lireSession(localStorage)?.jetonRenouvellement).toBe('du-lien');
  });

  it('déconnecté entre-temps : la session ne réapparaît pas', async () => {
    const vieille = { ...session(A, 'vieux'), jetonAcces: jwt(Date.now() - 1000) };
    enregistrerSession(localStorage, vieille);
    const g = gererJetons(vieille, { urlApi: '', fetch: (u) => fetch(u), stockage: localStorage });
    const jeton = g.jetonValide().catch(() => null);
    await vi.waitFor(() => {
      expect(retenus).toHaveLength(1);
    });
    localStorage.removeItem(CLE_SESSION);
    retenus[0]?.(ouverte('tardif'));
    await jeton;
    expect(localStorage.getItem(CLE_SESSION)).toBeNull();
  });
});

describe('T124b, règle 4 : déconnexion', () => {
  const demandes: string[] = [];
  const options = (surDemande: () => void = () => undefined) => ({
    urlApi: '',
    stockage: localStorage,
    effacerBaseLocale: () => Promise.resolve(),
    fetch: ((_u: string, init?: RequestInit) => {
      demandes.push(typeof init?.body === 'string' ? init.body : '');
      surDemande();
      return Promise.resolve(new Response(null, { status: 204 }));
    }) as typeof fetch,
  });
  beforeEach(() => {
    demandes.length = 0;
  });

  it('reconnecté dans un autre onglet : c’est la session rangée qui est révoquée', async () => {
    enregistrerSession(localStorage, session(A, 'autre-onglet'));
    await deconnecter(session(A, 'vieux'), options());
    expect(demandes).toEqual([JSON.stringify({ jetonRenouvellement: 'autre-onglet' })]);
    expect(localStorage.getItem(CLE_SESSION)).toBeNull();
  });

  it('reconnecté pendant la révocation : la session apparue est révoquée aussi', async () => {
    enregistrerSession(localStorage, session(A, 'vieux'));
    await deconnecter(session(A, 'vieux'), options(() => {
      if (demandes.length === 1) enregistrerSession(localStorage, session(A, 'pendant'));
    }));
    expect(demandes).toEqual([JSON.stringify({ jetonRenouvellement: 'vieux' }), JSON.stringify({ jetonRenouvellement: 'pendant' })]);
    expect(localStorage.getItem(CLE_SESSION)).toBeNull();
  });

  it('compte B connecté entre-temps : ni révoqué, ni effacé', async () => {
    enregistrerSession(localStorage, session(B, 'de-b'));
    await deconnecter(session(A, 'vieux'), options());
    expect(demandes).toEqual([JSON.stringify({ jetonRenouvellement: 'vieux' })]);
    expect(lireSession(localStorage)?.utilisateurId).toBe(B);
  });
});
