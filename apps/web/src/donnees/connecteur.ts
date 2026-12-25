/**
 * Connecteur PowerSync de l'appli (T10) : donne au service PowerSync le jeton d'accès de l'API
 * (renouvelé quand il expire) et envoie la file d'écritures à POST /sync/upload par
 * @planif/sync. Avec ouvrir.ts, c'est le seul code de l'appli qui touche PowerSync ; ce module
 * n'en importe que des types (il se teste sous Node, sans navigateur).
 *
 * `brancherSynchro` branche le connecteur sur la base et suit l'état de la synchro. Session
 * expirée ou révoquée (renouvellement refusé) : l'état passe à 'session-expiree' et y reste, la
 * base est déconnectée (plus d'appel en boucle à /auth/renouveler), les écritures restent dans
 * la file locale et partiront après reconnexion : `reprendre()` (T124), une fois la session neuve
 * du même compte rangée, rebranche la synchro sans fermer la base ni toucher à la file.
 */
import type { CommonPowerSyncDatabase, PowerSyncBackendConnector, PowerSyncCredentials, SyncOptions, SyncStatus } from '@powersync/web';
import { envoyerEcritures, SessionExpiree, type FileEcritures } from '@planif/sync';
import type { GestionJetons } from './jeton.ts';

/** État de la synchro montré à l'écran. */
export type EtatSynchro = 'connexion' | 'synchronise' | 'hors-ligne' | 'session-expiree';

type StatutSynchro = Pick<SyncStatus, 'connected' | 'hasSynced'> & { readonly downloading?: boolean; readonly lastSyncedAt?: Date | undefined };

/** T143 : les données de ce téléphone sont-elles celles du serveur, et de quand datent-elles ? */
export interface Fraicheur {
  readonly aJour: boolean;
  /** Instant ISO de la dernière synchro complète, ou null. */
  readonly le: string | null;
}

/** Rebranché depuis ce délai sans rien recevoir : il n'y avait rien à recevoir. */
export const DELAI_RATTRAPAGE_MS = 30_000;

export function etatDepuisStatut(statut: StatutSynchro, enLigne: boolean): Exclude<EtatSynchro, 'session-expiree'> {
  if (!enLigne) return 'hors-ligne';
  if (statut.connected && statut.hasSynced === true) return 'synchronise';
  return statut.hasSynced === true ? 'hors-ligne' : 'connexion';
}

export interface OptionsConnecteur {
  readonly urlApi: string;
  readonly urlPowerSync: string;
  readonly jetons: GestionJetons;
  readonly fetch: typeof fetch;
}

/** Délai entre deux essais (connexion au service, envoi de la file) après une erreur : celui du SDK. */
export const DELAI_ESSAI_MS = 5_000;

/**
 * Connecteur complet : `invalidateCredentials` est appelé par les versions de PowerSync qui
 * le connaissent quand le service refuse le jeton (401) ; @powersync/common 2.3.0 ne le déclare
 * pas encore, d'où l'intersection.
 */
export type ConnecteurPlanif = PowerSyncBackendConnector & {
  /** Le service a refusé le jeton : le prochain `fetchCredentials()` le renouvelle. */
  invalidateCredentials(): void;
};

export function creerConnecteur(o: OptionsConnecteur): ConnecteurPlanif {
  const jetonAcces = () => o.jetons.jetonValide();
  const invaliderJeton = () => {
    o.jetons.invalider();
  };
  return {
    async fetchCredentials(): Promise<PowerSyncCredentials> {
      return { endpoint: o.urlPowerSync, token: await jetonAcces() };
    },
    async uploadData(base: CommonPowerSyncDatabase): Promise<void> {
      await envoyerEcritures(base, { urlApi: o.urlApi, fetch: o.fetch, jetonAcces, invaliderJeton });
    },
    invalidateCredentials: invaliderJeton,
  };
}

/** Sous-ensemble de PowerSyncDatabase utilisé par brancherSynchro. */
export interface BaseSynchronisable extends FileEcritures {
  connect(connecteur: PowerSyncBackendConnector, options?: SyncOptions): Promise<void>;
  disconnect(): Promise<void>;
  readonly currentStatus: StatutSynchro;
  registerListener(ecouteur: { statusChanged?: (statut: SyncStatus) => void }): () => void;
}

export interface OptionsBranchement extends OptionsConnecteur {
  /** navigator.onLine dans l'appli. */
  readonly enLigne: () => boolean;
  /** Options de connexion du SDK (méthode…) ; délai entre essais par défaut : DELAI_ESSAI_MS. */
  readonly connexion?: SyncOptions;
}

export interface SynchroBranchee {
  etat(): EtatSynchro;
  /**
   * T143 : « connecté » ne dit pas « à jour » : au retour du réseau, ce que le serveur a de neuf n'est pas
   * encore là. À jour : une synchro complète depuis la connexion, et rien en cours de réception.
   */
  fraicheur(): Fraicheur;
  /** Appelle `rappel` avec l'état tout de suite, puis à chaque changement ; rend le désabonnement. */
  surveillerEtat(rappel: (etat: EtatSynchro) => void): () => void;
  /**
   * T124 : une session neuve du même compte vient d'être rangée (lien accepté, reconnexion).
   * Synchro arrêtée par une session expirée : elle repart. Sinon, rien ne change.
   */
  reprendre(): void;
}

export function brancherSynchro(base: BaseSynchronisable, options: OptionsBranchement): SynchroBranchee {
  let expiree = false;
  /** Change à chaque reprise : un refus de l'ancienne session arrivé après elle ne compte plus. */
  let reprise = 0;
  let deconnexion: Promise<void> = Promise.resolve();
  const abonnes = new Set<(etat: EtatSynchro) => void>();
  const etat = (): EtatSynchro => (expiree ? 'session-expiree' : etatDepuisStatut(base.currentStatus, options.enLigne()));
  const signaler = () => {
    const e = etat();
    for (const rappel of abonnes) rappel(e);
  };

  /** Session expirée : on arrête la synchro, sans attendre (on est peut-être dans un rappel du SDK). */
  function surveillerExpiration<T>(action: () => Promise<T>): Promise<T> {
    const depart = reprise;
    return action().catch((erreur: unknown) => {
      if (erreur instanceof SessionExpiree && !expiree && depart === reprise) {
        expiree = true;
        signaler();
        deconnexion = base.disconnect();
      }
      throw erreur;
    });
  }

  const connecteur = creerConnecteur(options);
  const surveille: ConnecteurPlanif = {
    fetchCredentials: () => surveillerExpiration(() => connecteur.fetchCredentials()),
    uploadData: (b) => surveillerExpiration(() => connecteur.uploadData(b)),
    invalidateCredentials: () => {
      connecteur.invalidateCredentials();
    },
  };
  /** L'état à la dernière connexion : l'instant, et la dernière synchro complète d'avant. */
  let connexion: { readonly le: number; readonly synchro: number | undefined } | null = null;
  const noterConnexion = (): void => {
    const { connected, lastSyncedAt } = base.currentStatus;
    if (!connected) connexion = null;
    else connexion ??= { le: Date.now(), synchro: lastSyncedAt?.getTime() };
  };
  noterConnexion();
  base.registerListener({
    statusChanged: () => {
      noterConnexion();
      signaler();
    },
  });
  const connecter = () =>
    base.connect(surveille, {
      retryDelayMs: DELAI_ESSAI_MS,
      // Une écriture faite au champ part vite quand le réseau est là.
      crudUploadThrottleMs: 200,
      ...options.connexion,
    });
  void connecter();

  return {
    etat,
    fraicheur() {
      const { downloading, lastSyncedAt } = base.currentStatus;
      const recue = connexion !== null && (lastSyncedAt?.getTime() !== connexion.synchro || Date.now() - connexion.le >= DELAI_RATTRAPAGE_MS);
      return { aJour: etat() === 'synchronise' && downloading !== true && recue, le: lastSyncedAt?.toISOString() ?? null };
    },
    surveillerEtat(rappel) {
      abonnes.add(rappel);
      rappel(etat());
      return () => {
        abonnes.delete(rappel);
      };
    },
    reprendre() {
      reprise++;
      if (!expiree) return;
      expiree = false;
      signaler();
      // Déconnexion finie, réussie ou non : la connexion suivante part d'un état net.
      void deconnexion.catch(() => undefined).then(connecter);
    },
  };
}
