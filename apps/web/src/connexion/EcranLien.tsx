/**
 * Ouvrir un lien d'accès (T124) : souvent le tout premier contact d'un salarié avec l'appli. Une
 * seule chose à faire, son mot de passe. Contrat : apps/api/src/auth/test/contrat-lien.ts.
 *
 * Le jeton ne vit qu'en mémoire, le temps de l'écran : jamais rangé sur le téléphone, jamais dans
 * un chemin d'URL. Habillage de la carte de connexion (./connexion.css).
 */
import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { BoutonPrincipal, BoutonSecondaire } from '../ui/elements.tsx';
import { lireObjet, messageTropDEssais, poster, type Appeler } from './lien.ts';
import { borner } from './reponse.ts';
import { sessionValide, type SessionConnexion } from './session.ts';

interface LienOuvert {
  readonly remise: boolean;
  readonly nomFerme: string;
  readonly email: string;
  readonly compteExistant: boolean;
}

export interface ProprietesEcranLien {
  readonly jeton: string;
  readonly appeler: Appeler;
  /** Rend un message si la session ne peut pas être rangée (T124b : autre compte connecté entre-temps). */
  readonly surConnexion: (session: SessionConnexion) => unknown;
  /** Raison de ne pas envoyer (autre compte connecté entre-temps), ou null : le lien n'est pas consommé pour rien. */
  readonly avantEnvoi?: ((email: string) => string | null) | undefined;
  /** Adresse déjà connectée sur ce téléphone : un lien pour une autre adresse n'y touche pas. */
  readonly dejaConnecte?: string | undefined;
  /** Quitter le lien (écran de connexion, ou retour à l'appli). */
  readonly surQuitter?: (() => void) | undefined;
  /** Nom de la ferme du lien, dès qu'il est connu. */
  readonly surFerme?: ((nom: string) => void) | undefined;
}

const LIEN_MORT = 'Ce lien n’est plus valable. Demandez-en un nouveau au gérant.';
const HORS_LIGNE = 'Pas de réseau : il en faut pour ouvrir ce lien. Réessayez quand le téléphone capte.';
const ERREUR = 'Le serveur ne répond pas correctement. Réessayez dans un instant.';

/** `mort` : rien à réessayer. */
type Etat = { readonly etape: 'lecture' } | { readonly etape: 'echec'; readonly message: string; readonly mort: boolean; readonly essaye?: boolean } | { readonly etape: 'ouvert'; readonly lien: LienOuvert };

/** POST borné dans le temps, corps lu. */
const demander = (appeler: Appeler, chemin: string, corps: unknown): Promise<[Response, Readonly<Record<string, unknown>>]> =>
  borner(async (signal) => {
    const res = await appeler(chemin, { ...poster(corps), signal });
    return [res, await lireObjet(res)];
  });

async function voir(appeler: Appeler, jeton: string): Promise<Etat> {
  const echec = (message: string, mort = false): Etat => ({ etape: 'echec', message, mort });
  let res: Response;
  let c: Readonly<Record<string, unknown>>;
  try {
    [res, c] = await demander(appeler, '/liens/voir', { jeton });
  } catch {
    return echec(HORS_LIGNE);
  }
  if (res.status === 410) return echec(LIEN_MORT, true);
  if (res.status === 429) return echec(messageTropDEssais(res));
  if (res.status !== 200 || typeof c.nomFerme !== 'string' || typeof c.email !== 'string') return echec(ERREUR);
  return { etape: 'ouvert', lien: { remise: c.sorte === 'remise_a_zero', nomFerme: c.nomFerme, email: c.email, compteExistant: c.compteExistant === true } };
}

export function EcranLien({ jeton, appeler, surConnexion, avantEnvoi, dejaConnecte, surQuitter, surFerme }: ProprietesEcranLien) {
  const [etat, setEtat] = useState<Etat>({ etape: 'lecture' });
  const [essai, setEssai] = useState(0);
  const derniers = useRef({ appeler, surFerme });
  useEffect(() => {
    derniers.current = { appeler, surFerme };
  });

  useEffect(() => {
    let actif = true;
    void voir(derniers.current.appeler, jeton).then((e) => {
      if (!actif) return;
      setEtat(e);
      if (e.etape === 'ouvert') derniers.current.surFerme?.(e.lien.nomFerme);
    });
    return () => {
      actif = false;
    };
  }, [jeton, essai]);

  const quitter = surQuitter !== undefined && (
    <BoutonSecondaire onClick={surQuitter}>{dejaConnecte === undefined ? 'Aller à la connexion' : 'Retour à l’appli'}</BoutonSecondaire>
  );
  return (
    <div data-testid="ecran-lien" className="carte-connexion">
      {etat.etape === 'lecture' && (
        <p role="status" className="carte-connexion-premiere">
          Ouverture du lien…
        </p>
      )}
      {etat.etape === 'echec' && (
        <>
          <p role="alert" className="message-connexion">
            {etat.message}
          </p>
          {etat.mort && (dejaConnecte === undefined || etat.essaye === true) && (
            // Réponse perdue au champ : le lien a servi sans que ce téléphone le sache.
            <p className="carte-connexion-premiere">Si vous avez déjà choisi votre mot de passe, connectez-vous.</p>
          )}
          {!etat.mort && (
            <BoutonPrincipal
              onClick={() => {
                setEtat({ etape: 'lecture' });
                setEssai((n) => n + 1);
              }}
            >
              Réessayer
            </BoutonPrincipal>
          )}
          {quitter}
        </>
      )}
      {etat.etape === 'ouvert' &&
        (dejaConnecte !== undefined && dejaConnecte !== etat.lien.email ? (
          <>
            <p role="alert" className="message-connexion">
              Ce lien est pour {etat.lien.email}, mais ce téléphone est connecté avec {dejaConnecte}.
            </p>
            <p className="carte-connexion-premiere">Déconnectez-vous d’abord (onglet Ferme, tout en bas), puis rouvrez le lien.</p>
            {quitter}
          </>
        ) : (
          <Formulaire
            lien={etat.lien}
            jeton={jeton}
            appeler={appeler}
            surConnexion={surConnexion}
            avantEnvoi={avantEnvoi}
            surMort={(essaye) => {
              setEtat({ etape: 'echec', message: LIEN_MORT, mort: true, essaye });
            }}
          />
        ))}
    </div>
  );
}

interface ProprietesFormulaire {
  readonly lien: LienOuvert;
  readonly jeton: string;
  readonly appeler: Appeler;
  readonly surConnexion: ProprietesEcranLien['surConnexion'];
  readonly avantEnvoi: ProprietesEcranLien['avantEnvoi'];
  /** `essaye` : une demande est déjà partie d'ici sans réponse, elle a pu servir le lien. */
  readonly surMort: (essaye: boolean) => void;
}

function Formulaire({ lien, jeton, appeler, surConnexion, avantEnvoi, surMort }: ProprietesFormulaire) {
  const [motDePasse, setMotDePasse] = useState('');
  const [visible, setVisible] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  // Garde synchrone du double tap : l'état React n'est relu qu'au rendu suivant.
  const envoi = useRef(false);
  const sansReponse = useRef(false);
  const monte = useRef(false);
  useEffect(() => {
    monte.current = true;
    return () => {
      monte.current = false;
    };
  }, []);
  const actuel = lien.compteExistant && !lien.remise;

  function echouer(m: string): void {
    envoi.current = false;
    setEnCours(false);
    setMessage(m);
  }

  async function accepter(e: SyntheticEvent): Promise<void> {
    e.preventDefault();
    if (envoi.current) return;
    if (motDePasse === '') {
      setMessage('Tapez votre mot de passe.');
      return;
    }
    const refusAvant = avantEnvoi?.(lien.email) ?? null;
    if (refusAvant !== null) {
      setMessage(refusAvant);
      return;
    }
    envoi.current = true;
    setEnCours(true);
    setMessage(null);
    let res: Response;
    let corps: Readonly<Record<string, unknown>>;
    try {
      [res, corps] = await demander(appeler, '/liens/accepter', { jeton, motDePasse });
    } catch {
      sansReponse.current = true;
      echouer(
        `Pas de réponse, le réseau est trop faible. Réessayez ; si le lien n’est alors plus valable, connectez-vous avec ${actuel ? 'votre mot de passe' : 'le mot de passe que vous venez de choisir'}.`,
      );
      return;
    }
    // T124b : écran quitté entre-temps, la réponse ne connecte plus personne.
    if (!monte.current) return;
    if (res.status === 410) {
      surMort(sansReponse.current);
      return;
    }
    if (res.status === 429) {
      echouer(messageTropDEssais(res));
      return;
    }
    if (res.status === 401) {
      echouer('Mot de passe incorrect.');
      return;
    }
    if (res.status === 400) {
      echouer(
        corps.erreur === 'mot_de_passe_trop_court'
          ? 'Mot de passe trop court : 10 caractères au moins.'
          : corps.erreur === 'mot_de_passe_trop_long'
            ? 'Mot de passe trop long : 200 caractères au plus.'
            : ERREUR,
      );
      return;
    }
    const session = res.status === 200 ? sessionValide({ ...corps, email: lien.email }) : null;
    if (session === null) {
      echouer(ERREUR);
      return;
    }
    // Le bouton reste éteint : l'appli s'ouvre.
    const refus = surConnexion(session);
    if (typeof refus === 'string') echouer(refus);
  }

  return (
    <form onSubmit={(e) => void accepter(e)} noValidate>
      <h2 className="carte-connexion-titre">{lien.remise ? 'Nouveau mot de passe' : `Rejoindre ${lien.nomFerme}`}</h2>
      <p className="carte-connexion-aide">
        {lien.remise ? `${lien.nomFerme}, compte ` : 'Votre adresse : '}
        <strong>{lien.email}</strong>
      </p>
      {/* Pour le gestionnaire de mots de passe du téléphone : l'adresse du compte. */}
      <input type="email" name="email" autoComplete="username" value={lien.email} readOnly hidden />
      <div className="champ-libelle">
        <label htmlFor="lien-mot-de-passe">{lien.remise ? 'Nouveau mot de passe' : actuel ? 'Votre mot de passe actuel' : 'Choisissez un mot de passe'}</label>
        <span className="saisie-mot-de-passe">
          <input
            id="lien-mot-de-passe"
            className="champ"
            type={visible ? 'text' : 'password'}
            name="motDePasse"
            autoComplete={actuel ? 'current-password' : 'new-password'}
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby="lien-aide"
            value={motDePasse}
            onChange={(e) => {
              setMotDePasse(e.target.value);
            }}
          />
          <button
            type="button"
            className="bouton-afficher"
            aria-pressed={visible}
            aria-controls="lien-mot-de-passe"
            onClick={() => {
              setVisible((v) => !v);
            }}
          >
            {visible ? 'Masquer' : 'Afficher'}
          </button>
        </span>
      </div>
      <p id="lien-aide" className="carte-connexion-aide">
        {actuel
          ? 'Vous avez déjà un compte. Mot de passe inconnu ? Demandez au gérant de vous inviter avec une autre adresse.'
          : '10 caractères au moins. Retenez-le : il sert à chaque connexion.'}
      </p>
      {actuel && (
        <p className="carte-connexion-aide">
          Vos autres téléphones devront se reconnecter ; leurs saisies sont gardées. Quelqu’un d’autre connaît ce mot de passe ? Avant de continuer,
          choisissez-en un nouveau dans l’appli : onglet Ferme, « Changer mon mot de passe ».
        </p>
      )}
      {message !== null && (
        <p role="alert" className="message-connexion">
          {message}
        </p>
      )}
      <BoutonPrincipal type="submit" disabled={enCours}>
        {lien.remise ? 'Changer mon mot de passe' : 'Rejoindre la ferme'}
      </BoutonPrincipal>
    </form>
  );
}
