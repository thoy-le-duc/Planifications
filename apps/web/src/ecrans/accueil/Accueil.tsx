/**
 * Sans session (T16, chargé à la demande par App) : la carte de connexion, ou l'écran d'un lien d'accès (T124), et la reprise des
 * effacements restés en attente (T09b). Utile une fois par téléphone : hors du JavaScript de
 * démarrage. Pose la marque de premier affichage quand la carte est là.
 */
import { useEffect, useRef, useState } from 'react';
import { creerClientConnexion, urlApi, type ClientConnexion } from '../../connexion/client.ts';
import {
  MESSAGE_EFFACEMENT_EN_ATTENTE,
  effacementsEnAttente,
  reprendreEffacements,
  retirerEffacementEnAttente,
} from '../../connexion/deconnexion.ts';
import { EcranConnexion } from '../../connexion/EcranConnexion.tsx';
import { AUTRE_COMPTE, autreCompteRange, compteRange, surveillerCompte } from '../../connexion/reponse.ts';
import { EcranLien } from '../../connexion/EcranLien.tsx';
import { appelerSansSession, jetonDuFragment, lireObjet, type Appeler } from '../../connexion/lien.ts';
import { enregistrerSession, stockageNavigateur, type SessionConnexion } from '../../connexion/session.ts';
import { effacerDonneesLocales } from '../../donnees/effacer.ts';
import { memoriserFerme } from '../../donnees/ferme-memorisee.ts';
import { marquerAppPrete } from '../../perf.ts';
import { AlerteOrange } from '../../ui/elements.tsx';

// Appel détaché : fetch ne doit pas être invoqué comme méthode d'un autre objet.
const envoyer: typeof fetch = (entree, init) => fetch(entree, init);
const clientConnexion = creerClientConnexion({ baseUrl: urlApi(), fetch: envoyer });

/** Intervalle entre deux essais d'un effacement resté en attente. */
const INTERVALLE_REPRISE_MS = 5_000;

/** Pousses du motif de l'écran de connexion (maquette) : centre (x, y), rayon, opacité. */
const POUSSES: readonly (readonly [number, number, number, number])[] = [
  [80, 66, 6, 1],
  [140, 54, 6, 1],
  [200, 50, 6, 1],
  [260, 54, 6, 1],
  [320, 66, 6, 1],
  [110, 120, 5, 0.6],
  [230, 112, 5, 0.6],
  [290, 120, 5, 0.6],
];

/**
 * Motif des planches du bandeau vert (maquette « Connexion »). Dessiné ici plutôt que dans App
 * (T11b) : hors du JavaScript de démarrage. Placé après le titre dans le DOM, il passe dessous
 * grâce au z-index du titre (connexion.css).
 */
function MotifConnexion() {
  return (
    <svg className="connexion-motif zone-entete" width="390" height="360" viewBox="0 0 390 360" aria-hidden="true">
      <path
        d="M-20 90Q195 30 410 90M-20 150Q195 90 410 150M-20 210Q195 150 410 210M-20 270Q195 210 410 270"
        fill="none"
        strokeWidth="18"
        strokeLinecap="round"
        style={{ stroke: 'var(--couleur-foret-clair)' }}
      />
      <g style={{ fill: 'var(--couleur-pousse)' }}>
        {POUSSES.map(([x, y, r, opacite]) => (
          <circle key={`${String(x)}-${String(y)}`} cx={x} cy={y} r={r} opacity={opacite} />
        ))}
      </g>
    </svg>
  );
}

export interface ProprietesAccueil {
  /** Échec de la dernière déconnexion. */
  readonly erreur: string | null;
  readonly surConnexion: (session: SessionConnexion) => void;
  /** Fragment de l'adresse (T124) : « #lien=<jeton> » ouvre l'écran du lien. */
  readonly lien?: string;
  /** Adresse de la session déjà ouverte sur ce téléphone, s'il y en a une. */
  readonly dejaConnecte?: string | undefined;
  /** Le lien a servi, ou on le quitte : l'appli l'oublie. */
  readonly surFinLien?: () => void;
}

/** Au-delà, l'appli s'ouvre sans attendre de savoir quelle ferme montrer. */
const DELAI_FERME_MS = 5_000;

/**
 * T124 : la ferme qu'on vient de rejoindre devient la ferme choisie. Le lien n'en donne que le nom :
 * l'id vient de GET /moi. Sans réponse, ou si deux fermes portent ce nom, le choix habituel vaut.
 */
async function choisirFermeRejointe(session: SessionConnexion, nomFerme: string): Promise<void> {
  const controleur = new AbortController();
  const minuterie = setTimeout(() => {
    controleur.abort();
  }, DELAI_FERME_MS);
  try {
    const res = await appelerSansSession('/moi', { headers: { authorization: `Bearer ${session.jetonAcces}` }, signal: controleur.signal });
    const { fermes } = await lireObjet(res);
    const ids = (Array.isArray(fermes) ? fermes : []).flatMap((f: unknown) =>
      typeof f === 'object' && f !== null && 'id' in f && 'nom' in f && f.nom === nomFerme && typeof f.id === 'string' ? [f.id] : [],
    );
    if (ids.length === 1 && ids[0] !== undefined) memoriserFerme(stockageNavigateur(), session.utilisateurId, ids[0]);
  } catch {
    // Pas de réponse : la première ferme synchronisée s'ouvrira.
  } finally {
    clearTimeout(minuterie);
  }
}

export default function Accueil({ erreur, surConnexion, lien = '', dejaConnecte, surFinLien }: ProprietesAccueil) {
  const surLien = lien.startsWith('#lien=');
  const nomFerme = useRef('');
  // Le jeton quitte la barre d'adresse (et l'historique) dès la lecture : il n'est plus qu'en mémoire.
  useEffect(() => {
    if (surLien && location.hash === lien) history.replaceState(history.state, '', location.pathname + location.search);
  }, [surLien, lien]);

  /**
   * T124b : la question « peut-on ranger cette session ? », posée depuis le départ de la dernière
   * demande. Un autre onglet a pu se connecter, ou se déconnecter, pendant l'attente.
   */
  const peutRanger = useRef<((utilisateurId: string) => boolean) | null>(null);
  const [client] = useState<ClientConnexion>(() => ({
    ...clientConnexion,
    seConnecter: (email, motDePasse) => {
      peutRanger.current = surveillerCompte(stockageNavigateur());
      return clientConnexion.seConnecter(email, motDePasse);
    },
  }));
  const [appeler] = useState<Appeler>(() => (chemin: string, init?: RequestInit) => {
    peutRanger.current = surveillerCompte(stockageNavigateur());
    return appelerSansSession(chemin, init);
  });

  /** Autre compte connecté dans un autre onglet : rien ne part tant qu'il ne s'est pas déconnecté. */
  const avantEnvoi = (email: string): string | null => (autreCompteRange(stockageNavigateur(), email) ? AUTRE_COMPTE : null);

  /** Range la session ; rend le message de refus, ou null. */
  function entrer(nouvelle: SessionConnexion): string | null {
    if (peutRanger.current?.(nouvelle.utilisateurId) === false) return AUTRE_COMPTE;
    // Effacement de cette base resté en attente (déconnexion avec un autre onglet ouvert) :
    // abandonné, l'utilisateur est de retour (2e relecture sécurité, B2).
    retirerEffacementEnAttente(stockageNavigateur(), nouvelle.utilisateurId);
    enregistrerSession(stockageNavigateur(), nouvelle);
    return null;
  }

  /** Bases locales qui restent à effacer (base ouverte dans un autre onglet). */
  const [enAttente, setEnAttente] = useState<readonly string[]>(() => effacementsEnAttente(stockageNavigateur()));

  useEffect(() => {
    marquerAppPrete();
  }, []);

  // Effacement resté en attente : repris sur l'écran de connexion (au démarrage sans session,
  // après une déconnexion) toutes les 5 s jusqu'à réussite (l'autre onglet fermé, la base
  // disparaît sans rien toucher). Jamais une fois connecté (2e relecture sécurité, B2) : cet
  // écran n'existe que sans session.
  useEffect(() => {
    let actif = true;
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    async function essayer(): Promise<void> {
      // Effacement sans PowerSync (quelques lignes) : hors ligne, ses fichiers ne sont pas en cache.
      const restants = await reprendreEffacements({ stockage: stockageNavigateur(), effacerBaseLocale: effacerDonneesLocales });
      if (!actif) return;
      setEnAttente(restants);
      if (restants.length > 0) {
        minuterie = setTimeout(() => void essayer(), INTERVALLE_REPRISE_MS);
      }
    }
    if (effacementsEnAttente(stockageNavigateur()).length > 0) void essayer();
    return () => {
      actif = false;
      clearTimeout(minuterie);
    };
  }, []);

  return (
    <>
      <MotifConnexion />
      {surLien ? (
        // Fragment abîmé (lien coupé en le copiant) : jeton vide, le serveur le dit plus valable.
        <EcranLien
          key={lien}
          jeton={jetonDuFragment(lien) ?? ''}
          appeler={appeler}
          dejaConnecte={dejaConnecte}
          avantEnvoi={avantEnvoi}
          surFerme={(nom) => {
            nomFerme.current = nom;
          }}
          surConnexion={(nouvelle) => {
            const refus = entrer(nouvelle);
            if (refus !== null) return refus;
            // Déconnecté dans un autre onglet pendant l'attente de la ferme : on n'entre plus.
            const range = compteRange(stockageNavigateur());
            void choisirFermeRejointe(nouvelle, nomFerme.current).then(() => {
              surFinLien?.();
              if (compteRange(stockageNavigateur()) === range) surConnexion(nouvelle);
            });
            return null;
          }}
          surQuitter={surFinLien}
        />
      ) : (
        <EcranConnexion
          client={client}
          avantEnvoi={avantEnvoi}
          surConnexion={(nouvelle) => {
            const refus = entrer(nouvelle);
            if (refus === null) surConnexion(nouvelle);
            return refus;
          }}
        >
          {erreur !== null && <AlerteOrange>{erreur}</AlerteOrange>}
          {enAttente.length > 0 && <AlerteOrange>{MESSAGE_EFFACEMENT_EN_ATTENTE}</AlerteOrange>}
        </EcranConnexion>
      )}
    </>
  );
}
