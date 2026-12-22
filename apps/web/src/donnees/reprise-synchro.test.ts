// @vitest-environment happy-dom
/**
 * T124, relecture (bloquant) — session expirée, puis lien accepté ou reconnexion du même compte dans
 * le même navigateur : `reprendre()` rebranche la synchro avec la session rangée ; la file reste.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { enregistrerSession, type SessionConnexion } from '../connexion/session.ts';
import { brancherSynchro, type BaseSynchronisable, type EtatSynchro } from './connecteur.ts';
import { gererJetons } from './jeton.ts';

const API = 'https://api.planif.test';
const jwt = (exp: number): string => `e30.${btoa(JSON.stringify({ sub: 'u', exp: exp / 1000 }))}.x`;
const ACCES_NEUF = jwt(Date.now() + 3_600_000);
const session = (jetonAcces: string, jetonRenouvellement: string): SessionConnexion => ({ utilisateurId: 'u', email: 'u@ferme.fr', jetonAcces, jetonRenouvellement });

type Connecteur = Parameters<BaseSynchronisable['connect']>[0];

function baseSimulee() {
  const connecteurs: Connecteur[] = [];
  const envoyees: string[] = [];
  let file = ['saisie-hors-ligne'];
  const base: BaseSynchronisable = {
    currentStatus: { connected: false, hasSynced: true },
    connect: (c) => {
      connecteurs.push(c);
      return Promise.resolve();
    },
    disconnect: () => Promise.resolve(),
    registerListener: () => () => undefined,
    getNextCrudTransaction: () =>
      Promise.resolve(
        file.length === 0
          ? null
          : {
              crud: [{ op: 'PUT', table: 'evenement', id: file[0] ?? '', opData: {} }],
              complete: () => {
                envoyees.push(...file);
                file = [];
                return Promise.resolve();
              },
            },
      ),
  };
  return { base, connecteurs, envoyees, enAttente: () => file.length };
}

describe('T124 : reprendre la synchro après une nouvelle session', () => {
  const jetonsEnvoyes: string[] = [];
  const retenus: ((r: Response) => void)[] = [];

  beforeEach(() => {
    localStorage.clear();
    jetonsEnvoyes.length = 0;
    retenus.length = 0;
  });

  function brancher(retenir = false) {
    const ancienne = session(jwt(Date.now() - 1000), 'revoque');
    enregistrerSession(localStorage, ancienne);
    const f: typeof fetch = (entree, init) => {
      const url = new Request(entree, init).url;
      if (url.endsWith('/auth/renouveler')) {
        if (retenir) return new Promise((r) => retenus.push(r));
        // Seule la session neuve se renouvelle (sans navigator.locks, l'appli renouvelle toujours).
        const neuve = typeof init?.body === 'string' && init.body.includes('"neuf"');
        return Promise.resolve(neuve ? new Response(JSON.stringify({ jetonAcces: ACCES_NEUF, jetonRenouvellement: 'neuf-2' }), { status: 200 }) : new Response('{}', { status: 401 }));
      }
      jetonsEnvoyes.push(new Headers(init?.headers).get('authorization') ?? '');
      return Promise.resolve(new Response(JSON.stringify({ refus: [] }), { status: 200 }));
    };
    const b = baseSimulee();
    const jetons = gererJetons(ancienne, { urlApi: API, fetch: f, stockage: localStorage });
    const synchro = brancherSynchro(b.base, { urlApi: API, urlPowerSync: 'https://ps.test', jetons, fetch: f, enLigne: () => true });
    const etats: EtatSynchro[] = [];
    synchro.surveillerEtat((e) => etats.push(e));
    return { ...b, synchro, etats };
  }

  it('rebranche avec la session neuve ; la saisie en attente part, sans rien effacer', async () => {
    const t = brancher();
    await expect(t.connecteurs[0]?.fetchCredentials()).rejects.toThrow();
    expect(t.synchro.etat()).toBe('session-expiree');
    expect(t.enAttente()).toBe(1);

    enregistrerSession(localStorage, session(ACCES_NEUF, 'neuf'));
    t.synchro.reprendre();
    await vi.waitFor(() => {
      expect(t.connecteurs).toHaveLength(2);
    });
    expect(t.etats.at(-1)).not.toBe('session-expiree');
    expect((await t.connecteurs[1]?.fetchCredentials())?.token).toBe(ACCES_NEUF);
    await t.connecteurs[1]?.uploadData(t.base as unknown as Parameters<Connecteur['uploadData']>[0]);
    expect(jetonsEnvoyes).toEqual([`Bearer ${ACCES_NEUF}`]);
    expect(t.envoyees).toEqual(['saisie-hors-ligne']);
  });

  it('un refus de l’ancienne session arrivé après la reprise ne l’annule pas', async () => {
    const t = brancher(true);
    const ancien = t.connecteurs[0]?.fetchCredentials();
    await vi.waitFor(() => {
      expect(retenus).toHaveLength(1);
    });
    enregistrerSession(localStorage, session(jwt(Date.now() + 3_600_000), 'neuf'));
    t.synchro.reprendre();
    retenus[0]?.(new Response('{}', { status: 401 }));
    await expect(ancien).rejects.toThrow();
    expect(t.synchro.etat()).not.toBe('session-expiree');
  });

  it('session encore bonne : reprendre ne rebranche rien', () => {
    const t = brancher();
    t.synchro.reprendre();
    expect(t.connecteurs).toHaveLength(1);
  });
});
