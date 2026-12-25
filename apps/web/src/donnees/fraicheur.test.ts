/** T143 — « à jour » : seulement après une synchro complète depuis la connexion (le délai avant récolte en dépend). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { brancherSynchro, DELAI_RATTRAPAGE_MS, type BaseSynchronisable } from './connecteur.ts';

type Statut = BaseSynchronisable['currentStatus'];

function banc(depart: Statut) {
  let statut = depart;
  let enLigne = true;
  const ecouteurs: (() => void)[] = [];
  const base = {
    get currentStatus() {
      return statut;
    },
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    registerListener: (e: { statusChanged?: (s: never) => void }) => {
      ecouteurs.push(() => e.statusChanged?.(statut as never));
      return () => undefined;
    },
    getNextCrudTransaction: () => Promise.resolve(null),
  } satisfies BaseSynchronisable;
  const synchro = brancherSynchro(base, { urlApi: '', urlPowerSync: '', jetons: { jetonValide: () => Promise.resolve(''), invalider: () => undefined, session: () => ({ utilisateurId: '', email: '', jetonAcces: '', jetonRenouvellement: '' }) }, fetch, enLigne: () => enLigne });
  return {
    fraicheur: () => synchro.fraicheur(),
    devient: (s: Statut) => {
      statut = s;
      for (const e of ecouteurs) e();
    },
    reseau: (v: boolean) => {
      enLigne = v;
    },
  };
}

const HIER = new Date('2026-06-09T08:00:00.000Z');
const NEUVE = new Date('2026-06-10T08:00:00.000Z');

beforeEach(() => {
  vi.useFakeTimers({ now: NEUVE });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('T143 : fraîcheur des données', () => {
  it('jamais synchronisé, ou hors ligne : pas à jour, avec la date de la dernière synchro', () => {
    const b = banc({ connected: false, hasSynced: false });
    expect(b.fraicheur()).toEqual({ aJour: false, le: null });
    b.devient({ connected: false, hasSynced: true, lastSyncedAt: HIER });
    expect(b.fraicheur()).toEqual({ aJour: false, le: HIER.toISOString() });
  });

  it('réseau revenu, rien encore reçu : pas à jour ; synchro complète : à jour ; réseau perdu : plus à jour', () => {
    const b = banc({ connected: false, hasSynced: true, lastSyncedAt: HIER });
    b.devient({ connected: true, hasSynced: true, lastSyncedAt: HIER });
    expect(b.fraicheur().aJour).toBe(false);
    b.devient({ connected: true, hasSynced: true, downloading: true, lastSyncedAt: HIER });
    expect(b.fraicheur().aJour).toBe(false);
    b.devient({ connected: true, hasSynced: true, downloading: false, lastSyncedAt: NEUVE });
    expect(b.fraicheur()).toEqual({ aJour: true, le: NEUVE.toISOString() });
    b.reseau(false);
    expect(b.fraicheur().aJour).toBe(false);
  });

  it('second onglet, déjà branché et calme : à jour après le délai, sauf pendant une réception', () => {
    const b = banc({ connected: true, hasSynced: true, lastSyncedAt: HIER });
    expect(b.fraicheur().aJour).toBe(false);
    vi.advanceTimersByTime(DELAI_RATTRAPAGE_MS);
    expect(b.fraicheur().aJour).toBe(true);
    b.devient({ connected: true, hasSynced: true, downloading: true, lastSyncedAt: HIER });
    expect(b.fraicheur().aJour).toBe(false);
  });
});
