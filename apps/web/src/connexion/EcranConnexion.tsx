/**
 * Écran de connexion (T94) : une seule étape, adresse e-mail et mot de passe, sans aucun mail.
 * Une adresse inconnue du serveur crée le compte avec ce mot de passe (première fois). Pensé pour
 * des gants (Q9) : cibles de 56 px, focus déjà dans le champ de l'adresse.
 * Habillage (T16) : carte claire de la maquette « Connexion » ; le bandeau vert est dans App, les
 * styles dans ./connexion.css (chargée au démarrage par App).
 */
import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { BoutonPrincipal } from '../ui/elements.tsx';
import type { ClientConnexion, ResultatMotDePasse } from './client.ts';
import type { SessionConnexion } from './session.ts';

export interface ProprietesEcranConnexion {
  readonly client: ClientConnexion;
  /** Rend un message si la session ne peut pas être rangée (T124b : autre compte connecté entre-temps). */
  readonly surConnexion: (session: SessionConnexion) => unknown;
  /** Raison de ne pas envoyer (T125 : autre compte connecté dans un autre onglet), ou null. */
  readonly avantEnvoi?: ((email: string) => string | null) | undefined;
  /** Avertissements de l'appli (effacement en attente…), en tête de la carte. */
  readonly children?: ReactNode;
}

type Echec = Exclude<ResultatMotDePasse, { ok: true }>;

const MESSAGES = {
  identifiants_invalides: 'Adresse ou mot de passe incorrect.',
  mot_de_passe_trop_court: 'Mot de passe trop court : 10 caractères au moins.',
  mot_de_passe_trop_long: 'Mot de passe trop long : 200 caractères au plus.',
  email_invalide: 'Cette adresse ne semble pas valide.',
  hors_ligne: 'Pas de réseau. Réessayez quand le téléphone capte.',
  erreur: 'Le serveur ne répond pas correctement. Réessayez dans un instant.',
} as const;

const ADRESSE_VIDE = 'Tapez votre adresse e-mail.';
const MOT_DE_PASSE_VIDE = 'Tapez votre mot de passe.';

function messageEchec(r: Echec): string {
  if (r.raison === 'trop_d_essais') {
    const minutes = Math.max(1, Math.ceil(r.attenteS / 60));
    return `Trop d’essais. Réessayez dans ${String(minutes)} min.`;
  }
  return MESSAGES[r.raison];
}

export function EcranConnexion({ client, surConnexion, avantEnvoi, children }: ProprietesEcranConnexion) {
  const [email, setEmail] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [visible, setVisible] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  // Garde synchrone : deux envois rapprochés partent avant que l'état React ne change.
  const envoiEnCours = useRef(false);
  const monte = useRef(false);
  useEffect(() => {
    monte.current = true;
    return () => {
      monte.current = false;
    };
  }, []);
  const champMotDePasse = useRef<HTMLInputElement>(null);

  async function seConnecter(e: SyntheticEvent) {
    e.preventDefault();
    if (envoiEnCours.current) return;
    if (email.trim() === '') {
      setMessage(ADRESSE_VIDE);
      return;
    }
    if (motDePasse === '') {
      setMessage(MOT_DE_PASSE_VIDE);
      champMotDePasse.current?.focus();
      return;
    }
    const refusAvant = avantEnvoi?.(email) ?? null;
    if (refusAvant !== null) {
      setMessage(refusAvant);
      return;
    }
    envoiEnCours.current = true;
    setEnCours(true);
    setMessage(null);
    const r = await client.seConnecter(email, motDePasse);
    // T124b : écran quitté entre-temps, la réponse ne connecte plus personne.
    if (!monte.current) return;
    envoiEnCours.current = false;
    setEnCours(false);
    if (r.ok) {
      const refus = surConnexion(r.session);
      if (typeof refus === 'string') setMessage(refus);
      return;
    }
    setMessage(messageEchec(r));
    if (r.raison === 'identifiants_invalides') {
      setMotDePasse('');
      champMotDePasse.current?.focus();
    }
  }

  return (
    <div data-testid="carte-connexion" className="carte-connexion">
      {children}
      <form onSubmit={(e) => void seConnecter(e)} noValidate>
        <p className="carte-connexion-titre">Connexion</p>
        <label className="champ-libelle">
          Adresse e-mail
          <input
            className="champ"
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            required
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
            }}
          />
        </label>
        <div className="champ-libelle">
          <label htmlFor="connexion-mot-de-passe">Mot de passe</label>
          <span className="saisie-mot-de-passe">
            <input
              ref={champMotDePasse}
              id="connexion-mot-de-passe"
              className="champ"
              type={visible ? 'text' : 'password'}
              name="motDePasse"
              autoComplete="current-password"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={motDePasse}
              onChange={(e) => {
                setMotDePasse(e.target.value);
              }}
            />
            <button
              type="button"
              className="bouton-afficher"
              aria-pressed={visible}
              aria-controls="connexion-mot-de-passe"
              onClick={() => {
                setVisible((v) => !v);
              }}
            >
              {visible ? 'Masquer' : 'Afficher'}
            </button>
          </span>
        </div>
        {message !== null && (
          <p role="alert" className="message-connexion">
            {message}
          </p>
        )}
        <BoutonPrincipal type="submit" disabled={enCours}>
          Se connecter
        </BoutonPrincipal>
        <p className="carte-connexion-aide carte-connexion-premiere">
          Première fois ? Tapez votre adresse et choisissez un mot de passe (10 caractères au moins).
        </p>
      </form>
    </div>
  );
}
