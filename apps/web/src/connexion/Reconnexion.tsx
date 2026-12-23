/**
 * Session expirée ou fermée ailleurs (T124) : le même compte se reconnecte depuis l'onglet Ferme,
 * sans déconnexion. Rien n'est effacé ; la session neuve est rangée, puis la synchro repart et
 * envoie les saisies en attente. Styles : ./connexion.css (chargée au démarrage).
 */
import { useEffect, useRef, useState, type CSSProperties, type SyntheticEvent } from 'react';
import { BoutonPrincipal, BoutonSecondaire, CARTE } from '../ui/elements.tsx';
import { creerClientConnexion, urlApi } from './client.ts';
import { AUTRE_COMPTE, surveillerCompte } from './reponse.ts';
import { enregistrerSession, stockageNavigateur, type SessionConnexion } from './session.ts';

const client = creerClientConnexion({ baseUrl: urlApi(), fetch: (entree, init) => fetch(entree, init) });

const MESSAGES = {
  identifiants_invalides: 'Mot de passe incorrect.',
  mot_de_passe_trop_court: 'Mot de passe incorrect.',
  mot_de_passe_trop_long: 'Mot de passe incorrect.',
  email_invalide: 'Le serveur ne répond pas correctement. Réessayez dans un instant.',
  erreur: 'Le serveur ne répond pas correctement. Réessayez dans un instant.',
  hors_ligne: 'Pas de réseau. Réessayez quand le téléphone capte.',
} as const;

export interface ProprietesReconnexion {
  readonly session: SessionConnexion;
  readonly surReconnecte: (session: SessionConnexion) => void;
}

/** Demande partie d'une carte démontée avant la réponse (sous-écran ouvert, autre onglet) : à dire ensuite. */
let interrompue: string | null = null;
const INTERROMPUE = 'La reconnexion a été interrompue : retapez votre mot de passe.';

export function Reconnexion({ session, surReconnecte }: ProprietesReconnexion) {
  const [motDePasse, setMotDePasse] = useState('');
  const [message, setMessage] = useState<string | null>(() => (interrompue === session.utilisateurId ? INTERROMPUE : null));
  const [enCours, setEnCours] = useState(false);
  const envoi = useRef(false);
  const monte = useRef(false);
  useEffect(() => {
    monte.current = true;
    interrompue = null;
    return () => {
      monte.current = false;
      if (envoi.current) interrompue = session.utilisateurId;
    };
  }, [session.utilisateurId]);

  async function reconnecter(e: SyntheticEvent): Promise<void> {
    e.preventDefault();
    if (envoi.current) return;
    if (motDePasse === '') {
      setMessage('Tapez votre mot de passe.');
      return;
    }
    envoi.current = true;
    setEnCours(true);
    setMessage(null);
    const peutRanger = surveillerCompte(stockageNavigateur());
    const r = await client.seConnecter(session.email, motDePasse);
    // T124b : carte partie (déconnexion décidée, onglet changé) : une réponse tardive ne range rien.
    if (!monte.current) return;
    envoi.current = false;
    setEnCours(false);
    if (!r.ok) {
      setMessage(r.raison === 'trop_d_essais' ? `Trop d’essais. Réessayez dans ${String(Math.max(1, Math.ceil(r.attenteS / 60)))} min.` : MESSAGES[r.raison]);
      return;
    }
    // Jamais un autre compte ici : sa base et ses saisies ne sont pas celles de l'écran.
    if (r.session.utilisateurId !== session.utilisateurId) {
      setMessage(MESSAGES.erreur);
      return;
    }
    // T124b : déconnecté, ou autre compte connecté depuis un autre onglet.
    if (!peutRanger(r.session.utilisateurId)) {
      setMessage(AUTRE_COMPTE);
      return;
    }
    enregistrerSession(stockageNavigateur(), r.session);
    surReconnecte(r.session);
  }

  return (
    <section data-testid="reconnexion" aria-label="Se reconnecter" style={{ ...CARTE, borderLeft: '8px solid var(--couleur-orange)', padding: 16 }}>
      <form onSubmit={(e) => void reconnecter(e)} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p style={{ fontSize: 17 }}>
          <strong>Votre session a expiré.</strong> Reconnectez-vous avec {session.email} : vos saisies en attente sont gardées et partiront ensuite.
        </p>
        <input type="email" name="email" autoComplete="username" value={session.email} readOnly hidden />
        <label className="champ-libelle">
          Mot de passe
          <input
            className="champ"
            type="password"
            name="motDePasse"
            autoComplete="current-password"
            value={motDePasse}
            onChange={(e) => {
              setMotDePasse(e.target.value);
            }}
          />
        </label>
        {message !== null && (
          <p role="alert" className="message-connexion">
            {message}
          </p>
        )}
        <BoutonPrincipal type="submit" disabled={enCours}>
          Se reconnecter
        </BoutonPrincipal>
      </form>
    </section>
  );
}

/** Au-dessus des sous-écrans de Ferme et de leurs feuilles de saisie (z-index 40 au plus). */
const FLOTTANT: CSSProperties = {
  position: 'fixed',
  zIndex: 45,
  left: 12,
  right: 12,
  bottom: 'calc(12px + env(safe-area-inset-bottom))',
  maxWidth: 560,
  minHeight: 56,
  margin: '0 auto',
  padding: '0 16px',
  border: '2px solid var(--couleur-orange)',
  borderRadius: 'var(--rayon-bouton)',
  background: 'var(--couleur-surface)',
  color: 'var(--couleur-encre)',
  boxShadow: 'var(--ombre-carte)',
  fontSize: 16,
  fontWeight: 700,
};
const VOILE: CSSProperties = {
  position: 'fixed',
  zIndex: 46,
  inset: 0,
  overflowY: 'auto',
  padding: 'max(18px, env(safe-area-inset-top)) 12px 18px',
  background: 'color-mix(in srgb, var(--couleur-ombre) 60%, transparent)',
};

/** T124b : la même carte, par-dessus un sous-écran ouvert qui, lui, ne bouge pas. */
export function ReconnexionFlottante(props: ProprietesReconnexion) {
  const [ouverte, setOuverte] = useState(false);
  const fermer = () => {
    setOuverte(false);
  };
  if (!ouverte) {
    return (
      <button
        type="button"
        data-testid="reconnexion-flottante"
        style={FLOTTANT}
        onClick={() => {
          setOuverte(true);
        }}
      >
        Session expirée · Se reconnecter
      </button>
    );
  }
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Se reconnecter"
      style={VOILE}
      onKeyDown={(e) => {
        if (e.key === 'Escape') fermer();
      }}
    >
      <div style={{ maxWidth: 560, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Reconnexion {...props} />
        <BoutonSecondaire onClick={fermer}>Plus tard</BoutonSecondaire>
      </div>
    </div>
  );
}
