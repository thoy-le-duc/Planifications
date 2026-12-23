/**
 * « Accès à la ferme » (T124), pour le gérant : inviter un salarié par un lien qu'il envoie
 * lui-même, révoquer un lien, donner un nouveau mot de passe à un équipier. Demande du réseau.
 * Contrat : apps/api/src/auth/test/contrat-lien.ts et ../acces.test.tsx.
 *
 * T125 : retirer un membre, changer son rôle, après confirmation. Le créateur de la ferme n'est touché
 * que par lui-même, et désigne alors son remplaçant. Contrat : contrat-membres.ts, ../membres.test.tsx.
 *
 * Le jeton n'arrive qu'une fois, à la création : il reste dans l'état de l'écran, jamais rangé sur
 * le téléphone ; l'écran fermé, il faut créer un autre lien.
 */
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { lienAPartager, lireObjet, messageTropDEssais, poster, type Appeler } from '../../../connexion/lien.ts';
import '../../parcellaire/parcellaire.css';
import { Feuille } from '../phyto/Feuille.tsx';

export interface ProprietesEcranAcces {
  readonly fermeId: string;
  readonly appeler: Appeler;
  /** Origine de l'appli (https://…), pour l'adresse à partager. */
  readonly origine: string;
  readonly surFermer?: (() => void) | undefined;
}

type Role = 'gerant' | 'equipier';
interface LienEnAttente {
  readonly id: string;
  readonly sorte: string;
  readonly email: string;
  readonly role: Role;
  readonly expireLe: string;
}
interface Membre {
  readonly membreId: string;
  readonly email: string;
  readonly role: Role;
  readonly moi: boolean;
  readonly createur?: boolean;
}
/** Geste à confirmer sur un membre : retrait (`role` nul) ou nouveau rôle. */
interface Geste {
  readonly membre: Membre;
  readonly role: Role | null;
}
interface LienNeuf {
  readonly id: string;
  readonly remise: boolean;
  readonly email: string;
  readonly adresse: string;
  readonly expireLe: string;
}

const SANS_RESEAU = 'Pas de réseau : il en faut pour gérer les accès. Réessayez quand le téléphone capte.';
const ROLES: Readonly<Record<Role, string>> = { equipier: 'Équipier', gerant: 'Gérant' };

/** Le bouton passe sous une longue adresse au lieu de la couper lettre par lettre. */
const TEXTES: CSSProperties = { flexBasis: 170 };

/** Sur iPhone, l'appli installée a son propre stockage : un lien s'ouvre dans Safari, pas chez elle. */
const AVERTISSEMENT_IPHONE = 'Sur iPhone, le lien s’ouvre dans Safari : dans l’appli installée, il faudra se reconnecter (onglet Ferme), sans se déconnecter, pour garder les saisies pas encore envoyées.';

const ACTIONS: CSSProperties = { flexBasis: '100%', display: 'flex', flexWrap: 'wrap', gap: 10 };
const CONFIRMATION: CSSProperties = {
  flexBasis: '100%',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  padding: 14,
  border: '2px solid var(--couleur-orange)',
  borderRadius: 'var(--rayon-case)',
};

const jour = (iso: string): string => new Date(iso).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** Message d'un refus du serveur. */
async function messageRefus(res: Response): Promise<string> {
  if (res.status === 429) return messageTropDEssais(res).replace('d’essais', 'de liens créés');
  if (res.status === 401) return 'Votre session a expiré : fermez cet écran et reconnectez-vous en haut de l’onglet Ferme.';
  switch ((await lireObjet(res)).erreur) {
    case 'email_invalide':
      return 'Cette adresse ne semble pas valide.';
    case 'remise_a_zero_refusee':
      return 'Impossible pour ce compte : il est gérant, ou membre d’une autre ferme. Vous pouvez inviter cette personne avec une autre adresse.';
    case 'reserve_au_gerant':
    case 'ferme_introuvable':
      return 'Seul un gérant de la ferme gère les accès.';
    case 'dernier_gerant':
      return 'Impossible : il faut au moins un gérant dans la ferme. Passez d’abord quelqu’un d’autre gérant.';
    case 'createur_protege':
      return 'Impossible : seul le créateur de la ferme peut se retirer ou changer son rôle.';
    case 'successeur_requis':
    case 'successeur_invalide':
      return 'Choisissez un autre gérant de la ferme comme nouveau créateur.';
    case 'membre_introuvable':
      return 'Cette personne ne fait plus partie de la ferme.';
    default:
      return 'Le serveur ne répond pas correctement. Réessayez dans un instant.';
  }
}

export function EcranAcces({ fermeId, appeler, origine, surFermer }: ProprietesEcranAcces): ReactElement {
  const [membres, setMembres] = useState<readonly Membre[] | null>(null);
  const [liens, setLiens] = useState<readonly LienEnAttente[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('equipier');
  const [neuf, setNeuf] = useState<LienNeuf | null>(null);
  const [geste, setGeste] = useState<Geste | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const envoi = useRef(false);
  const ids = { email: useId(), role: useId() };
  const base = `/fermes/${fermeId}`;
  const dernierAppel = useRef(appeler);
  useEffect(() => {
    dernierAppel.current = appeler;
  });

  /** Relit membres et liens en attente ; rend le message d'échec, ou null. */
  const relire = useCallback(async (): Promise<string | null> => {
    try {
      const [m, l] = await Promise.all([dernierAppel.current(`${base}/membres`), dernierAppel.current(`${base}/liens`)]);
      if (m.status !== 200) return await messageRefus(m);
      if (l.status !== 200) return await messageRefus(l);
      setMembres((await lireObjet(m)).membres as readonly Membre[]);
      setLiens((await lireObjet(l)).liens as readonly LienEnAttente[]);
      return null;
    } catch {
      return SANS_RESEAU;
    }
  }, [base]);

  useEffect(() => {
    let actif = true;
    void relire().then((message) => {
      if (actif && message !== null) setErreur(message);
    });
    return () => {
      actif = false;
    };
  }, [relire]);

  /** Une demande à la fois ; `action` rend le message d'échec, ou null. */
  async function faire(action: () => Promise<string | null>): Promise<void> {
    if (envoi.current) return;
    envoi.current = true;
    setOccupe(true);
    setErreur(null);
    let message: string | null;
    try {
      message = await action();
    } catch {
      message = SANS_RESEAU;
    }
    envoi.current = false;
    setOccupe(false);
    setErreur(message);
  }

  async function creer(chemin: string, init: RequestInit): Promise<string | null> {
    setNeuf(null);
    const res = await appeler(chemin, init);
    if (res.status !== 201) return messageRefus(res);
    const c = await lireObjet(res);
    if (typeof c.jeton !== 'string' || typeof c.id !== 'string' || typeof c.email !== 'string' || typeof c.expireLe !== 'string') {
      return 'Le serveur ne répond pas correctement. Réessayez dans un instant.';
    }
    setNeuf({ id: c.id, remise: c.sorte === 'remise_a_zero', email: c.email, adresse: lienAPartager(origine, c.jeton), expireLe: c.expireLe });
    // Le lien est là : une liste illisible ne le cache pas.
    await relire();
    return null;
  }

  const revoquer = (id: string) =>
    faire(async () => {
      const res = await appeler(`${base}/liens/${id}`, { method: 'DELETE' });
      if (res.status !== 204 && res.status !== 404) return messageRefus(res);
      setLiens((l) => l.filter((x) => x.id !== id));
      if (neuf?.id === id) setNeuf(null);
      return relire();
    });

  const confirmer = (g: Geste, successeur: string | null) =>
    faire(async () => {
      const chemin = `${base}/membres/${g.membre.membreId}`;
      const res =
        g.role === null
          ? await appeler(`${chemin}${successeur === null ? '' : `?successeur=${encodeURIComponent(successeur)}`}`, { method: 'DELETE' })
          : await appeler(chemin, { ...poster({ role: g.role, ...(successeur === null ? {} : { successeur }) }), method: 'PATCH' });
      if (!res.ok) return messageRefus(res);
      setGeste(null);
      // Plus gérant, ou plus membre : cet écran n'est plus pour moi.
      if (g.membre.moi && g.role !== 'gerant') {
        surFermer?.();
        return null;
      }
      return relire();
    });
  const autresGerants = (m: Membre): readonly Membre[] => (membres ?? []).filter((x) => x.role === 'gerant' && x.membreId !== m.membreId);
  /** Le créateur ne se touche que lui-même ; se retirer ou se rétrograder demande un autre gérant. */
  const modifiable = (m: Membre): boolean => (m.moi ? autresGerants(m).length > 0 : m.createur !== true);

  return (
    <Feuille titre="Accès à la ferme" surtitre="Ferme" surFermer={surFermer ?? (() => undefined)}>
      {erreur !== null && (
        <p role="alert" className="parc-erreur">
          {erreur}
        </p>
      )}
      {neuf !== null && <LienAPartager key={neuf.id} lien={neuf} />}
      <form
        className="parc-section"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void faire(async () => {
            const echec = await creer(`${base}/liens`, poster({ email: email.trim(), role }));
            if (echec === null) {
              setEmail('');
              setRole('equipier');
            }
            return echec;
          });
        }}
      >
        <h3>Inviter un salarié</h3>
        <div className="parc-champ-bloc">
          <label className="parc-etiquette" htmlFor={ids.email}>
            Adresse e-mail
          </label>
          <input
            id={ids.email}
            className="parc-champ"
            type="email"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
            }}
          />
        </div>
        <div className="parc-champ-bloc">
          <label className="parc-etiquette" htmlFor={ids.role}>
            Rôle
          </label>
          <select
            id={ids.role}
            className="parc-champ"
            value={role}
            onChange={(e) => {
              setRole(e.target.value === 'gerant' ? 'gerant' : 'equipier');
            }}
          >
            <option value="equipier">Équipier : voit et saisit le travail</option>
            <option value="gerant">Gérant : invite, retire, modifie le plan</option>
          </select>
        </div>
        <button type="submit" className="parc-bouton-principal" disabled={occupe || email.trim() === ''}>
          Créer le lien
        </button>
        <p className="parc-aide">Vous envoyez le lien vous-même, par message. Il sert une fois, pendant 7 jours.</p>
      </form>
      {liens.length > 0 && (
        <section className="parc-section" aria-label="Liens en attente">
          <h3>Liens en attente</h3>
          <ul className="parc-liste">
            {liens.map((l) => (
              <li key={l.id} className="parc-ligne" style={{ flexWrap: 'wrap' }}>
                <span className="parc-ligne-textes" style={TEXTES}>
                  <strong>{l.email}</strong>
                  <span>
                    {l.sorte === 'remise_a_zero' ? 'Nouveau mot de passe' : `Invitation, ${ROLES[l.role].toLowerCase()}`} · jusqu’au {jour(l.expireLe)}
                  </span>
                </span>
                <button type="button" aria-label={`Révoquer le lien de ${l.email}`} className="parc-bouton-secondaire" style={{ flexShrink: 0 }} disabled={occupe} onClick={() => void revoquer(l.id)}>
                  Révoquer
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {membres !== null && (
        <section className="parc-section" aria-label="Qui a accès">
          <h3>Qui a accès</h3>
          <ul className="parc-liste">
            {membres.map((m) => (
              <li key={m.membreId} className="parc-ligne" style={{ flexWrap: 'wrap' }}>
                <span className="parc-ligne-textes" style={TEXTES}>
                  <strong>{m.email}</strong>
                  <span>
                    {ROLES[m.role]}
                    {m.createur === true ? ' · Créateur de la ferme' : ''}
                    {m.moi ? ' · vous' : ''}
                  </span>
                </span>
                {m.role === 'equipier' && !m.moi && geste?.membre.membreId !== m.membreId && (
                  <button
                    type="button"
                    aria-label={`Nouveau mot de passe pour ${m.email}`}
                    className="parc-bouton-secondaire"
                    disabled={occupe}
                    onClick={() => void faire(() => creer(`${base}/membres/${m.membreId}/lien`, { method: 'POST' }))}
                  >
                    Nouveau mot de passe
                  </button>
                )}
                {modifiable(m) && geste?.membre.membreId !== m.membreId && (
                  <span style={ACTIONS}>
                    <button
                      type="button"
                      aria-label={`Passer ${m.email} ${m.role === 'gerant' ? 'équipier' : 'gérant'}`}
                      className="parc-bouton-secondaire"
                      style={{ flex: '1 1 auto' }}
                      disabled={occupe}
                      onClick={() => {
                        setErreur(null);
                        setGeste({ membre: m, role: m.role === 'gerant' ? 'equipier' : 'gerant' });
                      }}
                    >
                      {m.role === 'gerant' ? 'Passer équipier' : 'Passer gérant'}
                    </button>
                    <button
                      type="button"
                      aria-label={m.moi ? 'Quitter la ferme' : `Retirer ${m.email}`}
                      className="parc-bouton-danger"
                      style={{ flex: '1 1 auto' }}
                      disabled={occupe}
                      onClick={() => {
                        setErreur(null);
                        setGeste({ membre: m, role: null });
                      }}
                    >
                      {m.moi ? 'Quitter la ferme' : 'Retirer'}
                    </button>
                  </span>
                )}
                {geste?.membre.membreId === m.membreId && (
                  <ConfirmationAcces
                    key={`${m.membreId}-${geste.role ?? 'retrait'}`}
                    geste={geste}
                    successeurs={m.moi && m.createur === true && geste.role !== 'gerant' ? autresGerants(m) : null}
                    occupe={occupe}
                    surConfirmer={(successeur) => void confirmer(geste, successeur)}
                    surAnnuler={() => {
                      setGeste(null);
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
          {membres.some((m) => m.role === 'equipier' && !m.moi) && (
            <p className="parc-aide">
              <strong>Avant « Nouveau mot de passe »</strong> : si l’appli de cette personne s’ouvre encore, demandez-lui d’attendre « À jour » en haut de
              l’écran. {AVERTISSEMENT_IPHONE}
            </p>
          )}
          <p className="parc-aide">
            Mot de passe oublié : « Nouveau mot de passe » crée un lien valable 24 h. Une fois utilisé, il déconnecte les autres téléphones du compte ; un
            téléphone déjà ouvert peut encore recevoir les données pendant 1 h au plus.
          </p>
        </section>
      )}
    </Feuille>
  );
}

/** Ce qui va se passer, dit avant d'agir. */
function explication({ membre: m, role }: Geste): string {
  if (role === 'gerant') return `${m.email} pourra inviter et modifier le plan, et retirer n’importe qui, sauf le créateur de la ferme.`;
  if (role === 'equipier') {
    return m.moi
      ? 'Vous perdrez les droits de gérant : inviter, retirer quelqu’un, modifier le plan. Seul un autre gérant pourra vous les rendre.'
      : `${m.email} gardera l’accès pour voir et saisir le travail, sans les droits de gérant. Les liens que cette personne a créés seront annulés.`;
  }
  return m.moi
    ? 'Vous perdrez l’accès à la ferme, et ses données s’effaceront de vos téléphones. Vos saisies passées restent, à votre nom. Seul un gérant pourra vous réinviter.'
    : `${m.email} perd l’accès tout de suite ; les données de la ferme s’effacent de son téléphone à la prochaine connexion. Ses saisies passées restent, à son nom ; celles pas encore envoyées seront refusées. Sa fiche et ses travaux restent dans « Équipe » : retirez-les à part.`;
}

interface ProprietesConfirmationAcces {
  readonly geste: Geste;
  /** Le créateur part : les gérants parmi lesquels il choisit le suivant ; null sinon. */
  readonly successeurs: readonly Membre[] | null;
  readonly occupe: boolean;
  readonly surConfirmer: (successeur: string | null) => void;
  readonly surAnnuler: () => void;
}

function ConfirmationAcces({ geste, successeurs, occupe, surConfirmer, surAnnuler }: ProprietesConfirmationAcces): ReactElement {
  const [successeur, setSuccesseur] = useState('');
  const bloc = useRef<HTMLDivElement>(null);
  const [titre, choix] = [useId(), useId()];
  useEffect(() => {
    bloc.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  const { membre: m, role } = geste;
  return (
    <div ref={bloc} role="alertdialog" aria-labelledby={titre} data-testid="confirmation-acces" style={CONFIRMATION}>
      <strong id={titre} style={{ fontSize: 18, overflowWrap: 'anywhere' }}>
        {role === null ? (m.moi ? 'Quitter la ferme' : `Retirer ${m.email}`) : `Passer ${m.email} ${role === 'gerant' ? 'gérant' : 'équipier'}`} ?
      </strong>
      <p style={{ margin: 0, fontSize: 16 }}>{explication(geste)}</p>
      {successeurs !== null && (
        <div className="parc-champ-bloc">
          <label className="parc-etiquette" htmlFor={choix}>
            Nouveau créateur
          </label>
          <select
            id={choix}
            className="parc-champ"
            value={successeur}
            onChange={(e) => {
              setSuccesseur(e.target.value);
            }}
          >
            <option value="">Choisir un gérant…</option>
            {successeurs.map((g) => (
              <option key={g.membreId} value={g.membreId}>
                {g.email}
              </option>
            ))}
          </select>
          <p className="parc-aide">Les autres gérants ne peuvent pas retirer le créateur de la ferme.</p>
        </div>
      )}
      <button
        type="button"
        className={role === 'gerant' ? 'parc-bouton-principal' : 'parc-bouton-danger'}
        disabled={occupe || (successeurs !== null && successeur === '')}
        onClick={() => {
          surConfirmer(successeurs === null ? null : successeur);
        }}
      >
        {role === null ? (m.moi ? 'Quitter la ferme' : `Retirer ${m.email.split('@')[0] ?? m.email}`) : role === 'gerant' ? 'Passer gérant' : 'Passer équipier'}
      </button>
      <button type="button" className="parc-bouton-secondaire" onClick={surAnnuler}>
        Annuler
      </button>
    </div>
  );
}

/** Le lien qui vient d'être créé : partage du téléphone, ou copie. */
function LienAPartager({ lien }: { readonly lien: LienNeuf }): ReactElement {
  const champ = useRef<HTMLInputElement>(null);
  const bloc = useRef<HTMLElement>(null);
  const [copie, setCopie] = useState<string | null>(null);
  const partagePossible = typeof navigator.share === 'function';
  useEffect(() => {
    bloc.current?.scrollIntoView({ block: 'nearest' });
  }, []);

  async function copier(): Promise<void> {
    try {
      await navigator.clipboard.writeText(lien.adresse);
      setCopie('Lien copié : collez-le dans un message.');
    } catch {
      champ.current?.focus();
      champ.current?.select();
      setCopie('Copie refusée par le téléphone : le lien est sélectionné, copiez-le à la main.');
    }
  }
  async function partager(): Promise<void> {
    try {
      await navigator.share({ text: lien.remise ? 'Votre lien pour choisir un nouveau mot de passe :' : 'Votre lien pour rejoindre la ferme :', url: lien.adresse });
    } catch (e) {
      // Fenêtre de partage refermée : rien à dire.
      if (!(e instanceof Error && e.name === 'AbortError')) setCopie('Le partage n’a pas marché : copiez le lien.');
    }
  }

  return (
    <section ref={bloc} className="parc-carte" aria-label="Lien à envoyer">
      <strong style={{ fontSize: 18, overflowWrap: 'anywhere' }}>Lien prêt pour {lien.email}</strong>
      <input
        ref={champ}
        data-testid="lien-a-partager"
        className="parc-champ"
        aria-label="Lien à envoyer"
        readOnly
        value={lien.adresse}
        onFocus={(e) => {
          e.target.select();
        }}
      />
      {partagePossible && (
        <button type="button" className="parc-bouton-principal" onClick={() => void partager()}>
          Partager
        </button>
      )}
      <button type="button" className={partagePossible ? 'parc-bouton-secondaire' : 'parc-bouton-principal'} onClick={() => void copier()}>
        Copier le lien
      </button>
      <p role="status" className="parc-aide">
        {copie}
      </p>
      <p className="parc-aide">
        Envoyez-le à cette personne seulement : qui a le lien peut s’en servir. Valable jusqu’au {jour(lien.expireLe)}. Il ne sera plus affiché une fois cet
        écran fermé.
      </p>
      {lien.remise && (
        <p className="parc-aide">
          Avant de l’envoyer, demandez à cette personne d’attendre « À jour » si son appli s’ouvre encore. {AVERTISSEMENT_IPHONE}
        </p>
      )}
      {!lien.remise && (
        <p className="parc-aide">Si cette adresse a déjà un compte, la personne tape son mot de passe habituel, et ses autres téléphones devront se reconnecter. Si elle ne l’a plus, invitez-la avec une autre adresse.</p>
      )}
    </section>
  );
}
