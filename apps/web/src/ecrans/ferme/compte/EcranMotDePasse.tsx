/**
 * Changer son mot de passe (T125), pour tous les rôles. Le serveur ferme toutes les sessions du
 * compte et en rend une neuve pour ce téléphone : `surSession` la range, saisies en attente gardées.
 * Contrat : apps/api/src/auth/test/contrat-membres.ts et ../mot-de-passe.test.tsx.
 */
import { useId, useRef, useState, type ReactElement, type SyntheticEvent } from 'react';
import { lireObjet, messageTropDEssais, poster, type Appeler } from '../../../connexion/lien.ts';
import { borner } from '../../../connexion/reponse.ts';
import '../../parcellaire/parcellaire.css';
import { Feuille } from '../phyto/Feuille.tsx';

export interface JetonsNeufs {
  readonly jetonAcces: string;
  readonly jetonRenouvellement: string;
}
export interface ProprietesEcranMotDePasse {
  readonly appeler: Appeler;
  readonly surSession: (jetons: JetonsNeufs) => void;
  readonly surFermer?: (() => void) | undefined;
}

const ERREUR = 'Le serveur ne répond pas correctement. Réessayez dans un instant.';

function messageRefus(res: Response, erreur: unknown): string {
  if (res.status === 429) return messageTropDEssais(res);
  if (res.status === 401) return 'Votre session a expiré : fermez cet écran et reconnectez-vous en haut de l’onglet Ferme.';
  switch (erreur) {
    case 'mot_de_passe_actuel_incorrect':
      return 'Mot de passe actuel incorrect.';
    case 'mot_de_passe_trop_court':
      return 'Nouveau mot de passe trop court : 10 caractères au moins.';
    case 'mot_de_passe_trop_long':
      return 'Nouveau mot de passe trop long : 200 caractères au plus.';
    default:
      return ERREUR;
  }
}

export function EcranMotDePasse({ appeler, surSession, surFermer }: ProprietesEcranMotDePasse): ReactElement {
  const [actuel, setActuel] = useState('');
  const [nouveau, setNouveau] = useState('');
  const [visible, setVisible] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [change, setChange] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const envoi = useRef(false);
  const ids = { actuel: useId(), nouveau: useId() };
  const type = visible ? 'text' : 'password';

  async function changer(e: SyntheticEvent): Promise<void> {
    e.preventDefault();
    if (envoi.current) return;
    envoi.current = true;
    setEnCours(true);
    setErreur(null);
    setChange(false);
    let message: string | null = null;
    try {
      const { res, corps } = await borner(async (signal) => {
        const r = await appeler('/auth/changer-mot-de-passe', { ...poster({ motDePasseActuel: actuel, nouveauMotDePasse: nouveau }), signal });
        return { res: r, corps: await lireObjet(r) };
      });
      if (res.status !== 200) message = messageRefus(res, corps.erreur);
      else if (typeof corps.jetonAcces !== 'string' || typeof corps.jetonRenouvellement !== 'string') message = ERREUR;
      else {
        // Même écran fermé entre-temps : sans cette session, le téléphone serait déconnecté.
        surSession({ jetonAcces: corps.jetonAcces, jetonRenouvellement: corps.jetonRenouvellement });
        setActuel('');
        setNouveau('');
        setChange(true);
      }
    } catch {
      message = 'Pas de réponse : il faut du réseau. Réessayez ; si le mot de passe actuel est alors refusé, c’est que le nouveau est déjà enregistré.';
    }
    envoi.current = false;
    setEnCours(false);
    setErreur(message);
  }

  return (
    <Feuille titre="Mon mot de passe" surtitre="Mon compte" surFermer={surFermer ?? (() => undefined)}>
      <form className="parc-section" noValidate onSubmit={(e) => void changer(e)}>
        <div className="parc-champ-bloc">
          <label className="parc-etiquette" htmlFor={ids.actuel}>
            Mot de passe actuel
          </label>
          <input
            id={ids.actuel}
            className="parc-champ"
            type={type}
            autoComplete="current-password"
            autoCapitalize="none"
            spellCheck={false}
            value={actuel}
            onChange={(e) => {
              setActuel(e.target.value);
            }}
          />
        </div>
        <div className="parc-champ-bloc">
          <label className="parc-etiquette" htmlFor={ids.nouveau}>
            Nouveau mot de passe
          </label>
          <input
            id={ids.nouveau}
            className="parc-champ"
            type={type}
            autoComplete="new-password"
            autoCapitalize="none"
            spellCheck={false}
            value={nouveau}
            onChange={(e) => {
              setNouveau(e.target.value);
            }}
          />
        </div>
        <button
          type="button"
          className="parc-bouton-secondaire"
          aria-pressed={visible}
          onClick={() => {
            setVisible((v) => !v);
          }}
        >
          {visible ? 'Masquer' : 'Afficher'} ce que je tape
        </button>
        <p className="parc-aide">10 caractères au moins. Vos autres téléphones devront se reconnecter ; leurs saisies sont gardées.</p>
        {erreur !== null && (
          <p role="alert" className="parc-erreur">
            {erreur}
          </p>
        )}
        <p role="status" className="parc-aide" style={{ color: 'var(--couleur-foret)', fontWeight: 700 }}>
          {change ? 'Mot de passe changé. Ce téléphone reste connecté.' : ''}
        </p>
        <button type="submit" className="parc-bouton-principal" disabled={enCours || actuel === '' || nouveau === ''}>
          Changer mon mot de passe
        </button>
      </form>
    </Feuille>
  );
}
