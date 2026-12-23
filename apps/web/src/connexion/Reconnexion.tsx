/**
 * Session expirée ou fermée ailleurs (T124) : le même compte se reconnecte depuis l'onglet Ferme,
 * sans déconnexion. Rien n'est effacé ; la session neuve est rangée, puis la synchro repart et
 * envoie les saisies en attente. Styles : ./connexion.css (chargée au démarrage).
 */
import { useRef, useState, type SyntheticEvent } from 'react';
import { BoutonPrincipal, CARTE } from '../ui/elements.tsx';
import { creerClientConnexion, urlApi } from './client.ts';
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

export function Reconnexion({ session, surReconnecte }: ProprietesReconnexion) {
  const [motDePasse, setMotDePasse] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const envoi = useRef(false);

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
    const r = await client.seConnecter(session.email, motDePasse);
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
