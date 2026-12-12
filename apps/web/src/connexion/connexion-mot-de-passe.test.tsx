// @vitest-environment happy-dom
/**
 * Tests d'acceptation T94 — écran et client de connexion par adresse et mot de passe, sans mail.
 * Le parcours au doigt (cibles de 48 px, focus) reste dans e2e/connexion.e2e.ts, que le
 * développeur adapte (le parcours par code disparaît de l'écran).
 *
 * ── API attendue (apps/web/src/connexion/index.ts) ──────────────────────────────────────────
 *
 * type ResultatMotDePasse =
 *   | { ok: true; session: SessionConnexion }
 *   | { ok: false; raison: 'identifiants_invalides' | 'mot_de_passe_trop_court' | 'mot_de_passe_trop_long'
 *                        | 'email_invalide' | 'hors_ligne' | 'erreur' }
 *   | { ok: false; raison: 'trop_d_essais'; attenteS: number };
 * ClientConnexion gagne : seConnecter(email: string, motDePasse: string): Promise<ResultatMotDePasse>
 *   (demanderCode et verifierCode restent : la route /auth/code reste côté API).
 *
 * creerClientConnexion(...).seConnecter : POST `${baseUrl}/auth/mot-de-passe`
 *   { email, motDePasse } ; l'adresse est normalisée (espaces, minuscules, NFC), le mot de passe
 *   part tel que saisi (espaces et casse comptent : jamais rogné, jamais changé).
 *   200 → { ok: true, session } (session = utilisateurId, jetons, e-mail normalisé, comme
 *   verifierCode : sessionValide) ; 401 → identifiants_invalides ; 429 → trop_d_essais avec
 *   attenteS = en-tête retry-after en secondes (entier positif, 60 si l'en-tête manque ou est
 *   illisible) ; 400 { erreur: 'mot_de_passe_trop_court' | 'mot_de_passe_trop_long' } → la raison
 *   du même nom, autre 400 → email_invalide ; fetch qui lève → hors_ligne ; autre statut, ou 200
 *   sans session complète → erreur.
 *
 * EcranConnexion(props: { client: ClientConnexion; surConnexion: (session) => void; children?: ReactNode })
 *   Une seule étape (plus d'etapeInitiale) : champ « Adresse e-mail » (type email, autocomplete
 *   "email", inputmode "email"), champ « Mot de passe » (type "password", autocomplete
 *   "current-password"), bouton « Afficher » (type="button", aria-pressed) qui montre le mot de
 *   passe (type "text") puis « Masquer », bouton « Se connecter » (type submit). Sous le bouton,
 *   exactement : « Première fois ? Tapez votre adresse et choisissez un mot de passe (10 caractères
 *   au moins). » Aucun parcours par code : ni « Recevoir un code », ni « Renvoyer », ni champ
 *   numérique ou one-time-code. Messages (role="alert") :
 *     identifiants_invalides   « Adresse ou mot de passe incorrect. »
 *     trop_d_essais            « Trop d'essais. Réessayez dans N min. » (N = ceil(attenteS / 60), au moins 1)
 *     hors_ligne               contient « réseau » (hors ligne)
 *     mot_de_passe_trop_court  contient « 10 caractères »
 *     mot_de_passe_trop_long   contient « 200 caractères »
 *     email_invalide           contient « adresse »
 *     erreur                   contient « serveur »
 *   Le mot de passe saisi est effacé du champ après un refus d'identifiants (l'adresse reste).
 *   Pas d'appel réseau avec un mot de passe vide ou une adresse vide (message, pas de requête).
 *   Succès : surConnexion(session) appelé une fois, avec la session du client.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EcranConnexion, creerClientConnexion, type ClientConnexion, type SessionConnexion } from './index.ts';

type RaisonEchec = 'identifiants_invalides' | 'mot_de_passe_trop_court' | 'mot_de_passe_trop_long' | 'email_invalide' | 'hors_ligne' | 'erreur';
type ResultatMotDePasse =
  | { ok: true; session: SessionConnexion }
  | { ok: false; raison: RaisonEchec }
  | { ok: false; raison: 'trop_d_essais'; attenteS: number };

interface ClientMotDePasse {
  seConnecter: (email: string, motDePasse: string) => Promise<ResultatMotDePasse>;
}

const SESSION: SessionConnexion = {
  utilisateurId: '0192f0c1-7a6e-7cc3-9b1e-3f6a2d4c5b10',
  email: 'theophane@ferme.fr',
  jetonAcces: 'aaa.bbb.ccc',
  jetonRenouvellement: 'r'.repeat(43),
};

function sur(client: ClientMotDePasse): ClientConnexion {
  // Les anciennes méthodes (code) existent peut-être encore ; ce test n'en dépend pas.
  return client as unknown as ClientConnexion;
}

function balises(html: string, nom: string): string[] {
  return [...html.matchAll(new RegExp(`<${nom}\\b[^>]*>`, 'gi'))].map((m) => m[0]);
}

function attribut(balise: string, nom: string): string | undefined {
  return new RegExp(`\\s${nom}="([^"]*)"`, 'i').exec(balise)?.[1];
}

function texte(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

const inerte: ClientMotDePasse = { seConnecter: () => Promise.resolve({ ok: false, raison: 'identifiants_invalides' }) };

function rendu(): string {
  return renderToString(<EcranConnexion client={sur(inerte)} surConnexion={() => undefined} />);
}

describe('T94 : écran de connexion, rendu', () => {
  it('une seule étape : un champ e-mail et un champ mot de passe masqué, rien d’autre à saisir', () => {
    const html = rendu();
    const champs = balises(html, 'input');
    expect(champs).toHaveLength(2);
    const courriel = champs.find((c) => attribut(c, 'type') === 'email') ?? '';
    const secret = champs.find((c) => attribut(c, 'type') === 'password') ?? '';
    expect(courriel, 'champ e-mail').not.toBe('');
    expect(attribut(courriel, 'autocomplete')).toBe('email');
    expect(attribut(courriel, 'inputmode')).toBe('email');
    expect(secret, 'champ mot de passe, masqué').not.toBe('');
    expect(attribut(secret, 'autocomplete')).toBe('current-password');
    expect(html).toMatch(/Adresse e-mail/);
    expect(html).toMatch(/Mot de passe/);
    expect(balises(html, 'textarea')).toHaveLength(0);
  });

  it('boutons : « Afficher » (sans envoi du formulaire) et « Se connecter » (envoi)', () => {
    const html = rendu();
    const boutons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)].map((m) => ({ attributs: m[1] ?? '', texte: texte(m[2] ?? '') }));
    const afficher = boutons.filter((b) => b.texte === 'Afficher');
    expect(afficher, 'un bouton « Afficher »').toHaveLength(1);
    expect(afficher[0]?.attributs).toMatch(/type="button"/);
    const seConnecter = boutons.filter((b) => b.texte === 'Se connecter');
    expect(seConnecter, 'un bouton « Se connecter »').toHaveLength(1);
    expect(seConnecter[0]?.attributs).toMatch(/type="submit"/);
  });

  it('sous le bouton : l’aide « Première fois ? … (10 caractères au moins). »', () => {
    const html = rendu();
    const phrase = 'Première fois ? Tapez votre adresse et choisissez un mot de passe (10 caractères au moins).';
    expect(texte(html)).toContain(phrase);
    expect(html.indexOf('Se connecter'), 'l’aide vient après le bouton').toBeLessThan(html.indexOf('Première fois'));
  });

  it('le parcours par code a disparu de l’écran', () => {
    const html = rendu();
    expect(texte(html)).not.toMatch(/Recevoir un code|Renvoyer un code|Changer d.adresse|Pas de mot de passe|valable 10 minutes/);
    expect(html).not.toMatch(/one-time-code/);
    expect(html).not.toMatch(/inputmode="numeric"/);
    expect(html).not.toMatch(/data-testid="(case|curseur)-code"/);
  });

  it('les fichiers de l’écran ne parlent plus de code reçu par e-mail', () => {
    const source = readFileSync(join(import.meta.dirname, 'EcranConnexion.tsx'), 'utf8');
    expect(source).not.toMatch(/Recevoir un code|Renvoyer un code|demanderCode|verifierCode/);
  });
});

describe('T94 : client de connexion, seConnecter', () => {
  interface Appel {
    readonly url: string;
    readonly methode: string;
    readonly corps: unknown;
  }

  function fauxFetch(reponses: readonly (Response | Error)[]): { fetch: typeof fetch; appels: Appel[] } {
    const appels: Appel[] = [];
    let i = 0;
    const f = (entree: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = typeof entree === 'string' ? entree : entree instanceof URL ? entree.toString() : entree.url;
      appels.push({ url, methode: init?.method ?? 'GET', corps: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined });
      const r = reponses[i++];
      if (r === undefined) return Promise.reject(new Error('appel inattendu'));
      return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
    };
    return { fetch: f, appels };
  }

  const json = (statut: number, corps: unknown, entetes: Record<string, string> = {}): Response =>
    new Response(JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json', ...entetes } });

  const client = (reponses: readonly (Response | Error)[]) => {
    const { fetch, appels } = fauxFetch(reponses);
    return { appels, client: creerClientConnexion({ baseUrl: 'https://api.test', fetch }) as unknown as ClientMotDePasse };
  };

  it('POST /auth/mot-de-passe avec l’adresse normalisée et le mot de passe tel que saisi', async () => {
    const { client: c, appels } = client([json(200, { utilisateurId: SESSION.utilisateurId, jetonAcces: SESSION.jetonAcces, jetonRenouvellement: SESSION.jetonRenouvellement })]);
    const r = await c.seConnecter('  Theophane@Ferme.FR ', '  Cheval de Labour 42 ');
    expect(appels).toEqual([{ url: 'https://api.test/auth/mot-de-passe', methode: 'POST', corps: { email: 'theophane@ferme.fr', motDePasse: '  Cheval de Labour 42 ' } }]);
    expect(r).toEqual({ ok: true, session: SESSION });
  });

  it('« é » décomposé dans l’adresse part précomposé (NFC)', async () => {
    const { client: c, appels } = client([json(401, { erreur: 'identifiants_invalides' })]);
    await c.seConnecter('theophane.rémy@ferme.fr', 'cheval-de-labour-42');
    expect((appels[0]?.corps as { email: string }).email).toBe('theophane.rémy@ferme.fr');
  });

  it('401 : identifiants_invalides', async () => {
    const { client: c } = client([json(401, { erreur: 'identifiants_invalides' })]);
    expect(await c.seConnecter('a@ferme.fr', 'cheval-de-labour-42')).toEqual({ ok: false, raison: 'identifiants_invalides' });
  });

  it('429 : trop_d_essais avec le délai du retry-after (en secondes)', async () => {
    const { client: c } = client([json(429, { erreur: 'trop_de_demandes' }, { 'retry-after': '3600' })]);
    expect(await c.seConnecter('a@ferme.fr', 'cheval-de-labour-42')).toEqual({ ok: false, raison: 'trop_d_essais', attenteS: 3600 });
  });

  it('429 sans retry-after lisible : trop_d_essais avec un délai entier positif', async () => {
    for (const entetes of [{}, { 'retry-after': 'bientôt' }, { 'retry-after': '0' }]) {
      const { client: c } = client([json(429, { erreur: 'trop_de_demandes' }, entetes)]);
      const r = await c.seConnecter('a@ferme.fr', 'cheval-de-labour-42');
      expect(r.ok).toBe(false);
      if (!r.ok && r.raison === 'trop_d_essais') {
        expect(Number.isInteger(r.attenteS)).toBe(true);
        expect(r.attenteS).toBeGreaterThan(0);
      } else {
        throw new Error(`trop_d_essais attendu, reçu ${JSON.stringify(r)}`);
      }
    }
  });

  it('400 : mot de passe trop court, trop long, ou adresse invalide', async () => {
    const { client: c } = client([
      json(400, { erreur: 'mot_de_passe_trop_court' }),
      json(400, { erreur: 'mot_de_passe_trop_long' }),
      json(400, { erreur: 'email_invalide' }),
      json(400, { erreur: 'requete_invalide' }),
    ]);
    expect(await c.seConnecter('a@ferme.fr', 'court')).toEqual({ ok: false, raison: 'mot_de_passe_trop_court' });
    expect(await c.seConnecter('a@ferme.fr', 'long')).toEqual({ ok: false, raison: 'mot_de_passe_trop_long' });
    expect(await c.seConnecter('pas-une-adresse', 'cheval-de-labour-42')).toEqual({ ok: false, raison: 'email_invalide' });
    expect(await c.seConnecter('a@ferme.fr,b@ferme.fr', 'cheval-de-labour-42')).toEqual({ ok: false, raison: 'email_invalide' });
  });

  it('pas de réseau : hors_ligne ; statut inattendu ou réponse sans session : erreur', async () => {
    const { client: c } = client([new TypeError('Failed to fetch'), json(500, {}), json(200, { utilisateurId: 'x' }), new Response('pas du json', { status: 200 })]);
    expect(await c.seConnecter('a@ferme.fr', 'cheval-de-labour-42')).toEqual({ ok: false, raison: 'hors_ligne' });
    expect(await c.seConnecter('a@ferme.fr', 'cheval-de-labour-42')).toEqual({ ok: false, raison: 'erreur' });
    expect(await c.seConnecter('a@ferme.fr', 'cheval-de-labour-42')).toEqual({ ok: false, raison: 'erreur' });
    expect(await c.seConnecter('a@ferme.fr', 'cheval-de-labour-42')).toEqual({ ok: false, raison: 'erreur' });
  });
});

describe('T94 : écran de connexion, parcours', () => {
  let conteneur: HTMLElement;
  let racine: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    conteneur = document.createElement('div');
    document.body.appendChild(conteneur);
    racine = createRoot(conteneur);
  });

  afterEach(() => {
    act(() => {
      racine.unmount();
    });
    conteneur.remove();
  });

  async function monter(element: ReactElement): Promise<void> {
    await act(async () => {
      racine.render(element);
      await Promise.resolve();
    });
  }

  function champ(type: string): HTMLInputElement {
    const el = [...conteneur.querySelectorAll('input')].find((i) => i.type === type);
    if (el === undefined) throw new Error(`aucun champ ${type}`);
    return el;
  }

  async function saisir(el: HTMLInputElement, valeur: string): Promise<void> {
    await act(async () => {
      // Le champ est contrôlé par React : on passe par le setter natif pour que onChange parte.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, valeur);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
  }

  function bouton(libelle: string): HTMLButtonElement {
    const b = [...conteneur.querySelectorAll('button')].find((x) => x.textContent.trim() === libelle);
    if (b === undefined) throw new Error(`aucun bouton « ${libelle} »`);
    return b;
  }

  async function envoyer(): Promise<void> {
    await act(async () => {
      const f = conteneur.querySelector('form');
      f?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((fin) => setTimeout(fin, 0));
    });
  }

  function alerte(): string {
    return (conteneur.querySelector('[role="alert"]')?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  async function essayer(resultat: ResultatMotDePasse, adresse = 'theophane@ferme.fr', secret = 'cheval-de-labour-42') {
    const seConnecter = vi.fn<ClientMotDePasse['seConnecter']>(() => Promise.resolve(resultat));
    const surConnexion = vi.fn<(s: SessionConnexion) => void>();
    await monter(<EcranConnexion client={sur({ seConnecter })} surConnexion={surConnexion} />);
    await saisir(champ('email'), adresse);
    await saisir(champ('password'), secret);
    await envoyer();
    return { seConnecter, surConnexion };
  }

  it('connexion réussie : le client reçoit l’adresse et le mot de passe saisis, surConnexion reçoit la session', async () => {
    const { seConnecter, surConnexion } = await essayer({ ok: true, session: SESSION });
    expect(seConnecter).toHaveBeenCalledTimes(1);
    expect(seConnecter).toHaveBeenCalledWith('theophane@ferme.fr', 'cheval-de-labour-42');
    expect(surConnexion).toHaveBeenCalledTimes(1);
    expect(surConnexion).toHaveBeenCalledWith(SESSION);
    expect(alerte()).toBe('');
  });

  it('première fois : même chemin, l’adresse inconnue est inscrite côté serveur, l’écran n’a rien de plus à faire', async () => {
    const { seConnecter, surConnexion } = await essayer({ ok: true, session: { ...SESSION, email: 'nouvelle@ferme.fr' } }, 'nouvelle@ferme.fr', 'mon-premier-mot-de-passe');
    expect(seConnecter).toHaveBeenCalledWith('nouvelle@ferme.fr', 'mon-premier-mot-de-passe');
    expect(surConnexion).toHaveBeenCalledTimes(1);
  });

  it('identifiants refusés : « Adresse ou mot de passe incorrect. », mot de passe effacé, adresse gardée, pas de connexion', async () => {
    const { surConnexion } = await essayer({ ok: false, raison: 'identifiants_invalides' });
    expect(alerte()).toBe('Adresse ou mot de passe incorrect.');
    expect(champ('password').value).toBe('');
    expect(champ('email').value).toBe('theophane@ferme.fr');
    expect(surConnexion).not.toHaveBeenCalled();
  });

  it('trop d’essais : « Trop d’essais. Réessayez dans N min. », N arrondi au-dessus, au moins 1', async () => {
    const cas: readonly [number, string][] = [
      [3600, '60'],
      [90, '2'],
      [61, '2'],
      [60, '1'],
      [5, '1'],
      [86_400, '1440'],
    ];
    for (const [attenteS, minutes] of cas) {
      act(() => {
        racine.unmount();
      });
      racine = createRoot(conteneur);
      await essayer({ ok: false, raison: 'trop_d_essais', attenteS });
      expect(alerte().replace(/’/g, "'"), `attenteS ${String(attenteS)}`).toBe(`Trop d'essais. Réessayez dans ${minutes} min.`);
    }
  });

  it('hors ligne, trop court, trop long, adresse invalide, erreur serveur : un message français chacun', async () => {
    const attendus: readonly [RaisonEchec, RegExp][] = [
      ['hors_ligne', /réseau/i],
      ['mot_de_passe_trop_court', /10 caractères/],
      ['mot_de_passe_trop_long', /200 caractères/],
      ['email_invalide', /adresse/i],
      ['erreur', /serveur/i],
    ];
    for (const [raison, motif] of attendus) {
      act(() => {
        racine.unmount();
      });
      racine = createRoot(conteneur);
      const { surConnexion } = await essayer({ ok: false, raison });
      expect(alerte(), raison).toMatch(motif);
      expect(alerte(), raison).not.toMatch(/undefined|\[object|_/);
      expect(surConnexion).not.toHaveBeenCalled();
    }
  });

  it('« Afficher » montre le mot de passe (type text, bouton « Masquer »), un second tap le remasque', async () => {
    await monter(<EcranConnexion client={sur(inerte)} surConnexion={() => undefined} />);
    expect(champ('password').type).toBe('password');
    await act(async () => {
      bouton('Afficher').click();
      await Promise.resolve();
    });
    expect([...conteneur.querySelectorAll('input')].map((i) => i.type)).not.toContain('password');
    expect(bouton('Masquer').getAttribute('aria-pressed')).toBe('true');
    await act(async () => {
      bouton('Masquer').click();
      await Promise.resolve();
    });
    expect(champ('password').type).toBe('password');
    expect(bouton('Afficher').getAttribute('aria-pressed')).toBe('false');
  });

  it('adresse ou mot de passe vide : aucun appel au serveur', async () => {
    const seConnecter = vi.fn<ClientMotDePasse['seConnecter']>(() => Promise.resolve({ ok: false, raison: 'erreur' }));
    await monter(<EcranConnexion client={sur({ seConnecter })} surConnexion={() => undefined} />);
    await envoyer();
    await saisir(champ('email'), 'theophane@ferme.fr');
    await envoyer();
    expect(seConnecter).not.toHaveBeenCalled();
  });

  it('un seul envoi à la fois : un second « Se connecter » pendant l’attente n’appelle pas le serveur deux fois', async () => {
    let fin: (r: ResultatMotDePasse) => void = () => undefined;
    const seConnecter = vi.fn<ClientMotDePasse['seConnecter']>(() => new Promise<ResultatMotDePasse>((resolve) => (fin = resolve)));
    const surConnexion = vi.fn<(s: SessionConnexion) => void>();
    await monter(<EcranConnexion client={sur({ seConnecter })} surConnexion={surConnexion} />);
    await saisir(champ('email'), 'theophane@ferme.fr');
    await saisir(champ('password'), 'cheval-de-labour-42');
    await envoyer();
    await envoyer();
    expect(seConnecter).toHaveBeenCalledTimes(1);
    await act(async () => {
      fin({ ok: true, session: SESSION });
      await Promise.resolve();
    });
    expect(surConnexion).toHaveBeenCalledTimes(1);
  });
});
