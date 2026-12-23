/**
 * Appli (T16 : habillage des maquettes validées). Le JavaScript de démarrage ne porte que ce qui
 * sert à chaque ouverture : la session gardée sur le téléphone, la coquille (en-tête, barre de
 * navigation) et le bandeau de l'écran de connexion. Les écrans secondaires se chargent à la
 * demande (budget de poids, apps/web/budget.json) :
 *   - la carte de connexion (utile une fois par téléphone) et la reprise des effacements en
 *     attente : ecrans/accueil/Accueil.tsx ;
 *   - l'écran Ferme (export, déconnexion) : ecrans/ferme/EcranFerme.tsx ;
 *   - l'écran Planches (T11) : ecrans/plan/ ;
 *   - l'écran Aujourd'hui (T13) : ecrans/aujourdhui/ ;
 *   - l'écran Dicter (T105) : ecrans/dicter/ ;
 *   - l'écran « Créer ma ferme » (T39), base ouverte sans ferme : ecrans/creer-ferme/.
 * Tous sont dans le précache du service worker : ils s'ouvrent aussi hors ligne.
 *
 * T66 : ces imports passent par le morceau d'aiguillage (./aiguillage.ts, demandé avant le premier
 * rendu, ./vers-aiguillage.ts) ; la table des fichiers que Vite précharge avec chaque écran est
 * dans ce morceau, plus dans le JavaScript de démarrage.
 *
 * T11 : connecté, l'appli ouvre la base locale (src/donnees/appli.ts, chargé à la demande, puis
 * PowerSync s'il y a une base à ouvrir), la garde ouverte pour les écrans et la ferme à la
 * déconnexion, avant l'effacement. Les écrans reçoivent la ferme par ContexteFerme.
 *
 * T15e : l'export de toute la ferme continue quand on quitte l'onglet Ferme. L'appli n'en garde
 * que le morceau de l'export, reçu de l'écran Ferme une fois chargé (rien de plus au démarrage) ;
 * son bandeau « Export en cours » s'affiche en tête des autres onglets, et son démontage (fin de
 * la session connectée) arrête l'export.
 */
import { startTransition, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { lireSession, stockageNavigateur, surveillerSession, type SessionConnexion } from './connexion/session.ts';
import './connexion/connexion.css';
import { ContexteFerme } from './donnees/contexte.ts';
import { ETAT_DONNEES_INITIAL, type EtatDonnees, type FermeOuverte, type PoigneeDonnees } from './donnees/etat-appli.ts';
import { noterFermeEue } from './donnees/ferme-eue.ts';
import { libelleSynchro } from './donnees/libelle-synchro.ts';
import { lireRefusVus, noterRefusVus, refusNonVus } from './donnees/refus-vus.ts';
import { marquerAppPrete } from './perf.ts';
import { BarreNavigation, EnTete, ONGLETS, type Onglet } from './ui/composants.tsx';
import type { ModuleExport } from './ecrans/ferme/EcranFerme.tsx';
import { chargerAiguillage, vers } from './vers-aiguillage.ts';

/**
 * Écran chargé à la demande, sans <Suspense> : React retient l'affichage d'un contenu suspendu
 * jusqu'à 300 ms pour éviter les clignotements, ce qui ferait perdre le budget de 300 ms. Rien
 * ne s'affiche à sa place pendant le chargement (quelques millisecondes depuis le précache).
 */
export function differe<P extends object>(charger: () => Promise<{ default: ComponentType<P> }>): {
  readonly Composant: ComponentType<P>;
  /** Lance le chargement ; la promesse est tenue quand l'écran est prêt (ou a échoué). */
  readonly precharger: () => Promise<unknown>;
} {
  let charge: ComponentType<P> | null = null;
  let enCours: Promise<ComponentType<P>> | null = null;
  const demarrer = () =>
    (enCours ??= charger().then(
      (m) => {
        charge = m.default;
        return m.default;
      },
      (erreur: unknown) => {
        // Échec (fichier absent du cache, hors ligne) : un prochain affichage réessaiera.
        enCours = null;
        throw erreur;
      },
    ));
  function Composant(props: P) {
    const [C, setC] = useState<ComponentType<P> | null>(() => charge);
    const [echec, setEchec] = useState(false);
    useEffect(() => {
      if (C !== null) return undefined;
      let actif = true;
      demarrer().then(
        (c) => {
          if (actif) setC(() => c);
        },
        (erreur: unknown) => {
          console.error('Écran impossible à charger', erreur);
          if (actif) setEchec(true);
        },
      );
      return () => {
        actif = false;
      };
    }, [C]);
    if (C !== null) return <C {...props} />;
    return echec ? (
      <p role="alert" className="attente">
        Cet écran n’a pas pu s’ouvrir. Rechargez l’appli ; si cela recommence, signalez-le.
      </p>
    ) : null;
  }
  return {
    Composant,
    precharger: () => demarrer().catch(() => undefined),
  };
}

const accueil = differe(() => vers('accueil'));
const ferme = differe(() => vers('ferme'));
const planches = differe(() => vers('planches'));
const aujourdhui = differe(() => vers('aujourdhui'));
const creerFerme = differe(() => vers('creerFerme'));
const dicter = differe(() => vers('dicter'));
/**
 * À attendre avant le premier rendu (main.tsx) : sans session, la carte de connexion est le
 * premier écran, son chargement part tout de suite et l'appli s'affiche d'un coup, carte
 * comprise, au lieu de deux rendus successifs.
 */
export function avantPremierRendu(): Promise<unknown> {
  // L'aiguillage part tout de suite, avant le premier rendu : les écrans n'attendent pas sa venue.
  void chargerAiguillage().catch(() => undefined);
  return lireSession(stockageNavigateur()) === null ? accueil.precharger() : Promise.resolve();
}

/**
 * Date de l'en-tête d'Aujourd'hui : « MAR. 29 SEPTEMBRE ». Formatée à l'affichage : créer un
 * formateur Intl au chargement du module coûte au démarrage, même sans session.
 */
function jourAffiche(): string {
  return new Date().toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long' }).toUpperCase();
}


/**
 * Refus de synchro (T10i) : la coquille ne les lit qu'après ce délai, une fois la journée et le
 * plan lancés (même raison que l'attente bornée de donnees/precharger.ts : ne pas disputer la base aux écrans au
 * lancement). Onglet Ferme ouvert : tout de suite.
 */
const ATTENTE_REFUS_MS = 1_000;

/**
 * Pastille des refus de synchro (T10i) : vrai si un refus de l'utilisateur n'a pas encore été vu.
 * Onglet Ferme ouvert : les refus lus (y compris ceux qui arrivent) sont notés vus, sur le
 * téléphone (./donnees/refus-vus.ts). La porte vient de l'état des données : rien de
 * @planif/sync dans le JavaScript de démarrage.
 */
function useRefusNonVus(ferme: FermeOuverte | null, utilisateurId: string | undefined, fermeOuvert: boolean): boolean {
  const porte = ferme?.porte ?? null;
  const [eveil, setEveil] = useState(false);
  const actif = eveil || fermeOuvert;
  const [lus, setLus] = useState<{ readonly porte: FermeOuverte['porte']; readonly ids: readonly string[] } | null>(null);

  useEffect(() => {
    if (porte === null) return undefined;
    const minuterie = setTimeout(() => {
      setEveil(true);
    }, ATTENTE_REFUS_MS);
    return () => {
      clearTimeout(minuterie);
    };
  }, [porte]);

  useEffect(() => {
    if (!actif || porte === null) return undefined;
    return porte.surveillerRefus((refus) => {
      setLus({ porte, ids: refus.map((r) => r.id) });
    });
  }, [actif, porte]);

  const ids = porte !== null && lus?.porte === porte ? lus.ids : null;

  // Onglet Ferme ouvert : ce qui est lu (refus arrivés pendant l'ouverture compris) est vu.
  useEffect(() => {
    if (utilisateurId !== undefined && fermeOuvert && ids !== null) noterRefusVus(stockageNavigateur(), utilisateurId, ids);
  }, [utilisateurId, fermeOuvert, ids]);

  // Relu en quittant l'onglet Ferme : les refus notés vus pendant l'ouverture comptent.
  const vus = useMemo(
    () => (fermeOuvert || utilisateurId === undefined ? null : lireRefusVus(stockageNavigateur(), utilisateurId)),
    [fermeOuvert, utilisateurId],
  );
  return ids !== null && vus !== null && refusNonVus(ids, vus);
}

/** Démo en ligne (T25b) : constante du build, éliminée en production. */
const demo = import.meta.env.MODE === 'demo';

export function App() {
  // Session gardée sur le téléphone : lue une fois, sans réseau.
  const [session, setSession] = useState<SessionConnexion | null>(() => lireSession(stockageNavigateur()));
  /** Échec de la dernière déconnexion, montré sur l'écran de connexion. */
  const [erreur, setErreur] = useState<string | null>(null);
  const [onglet, setOnglet] = useState<Onglet>('aujourdhui');
  /** T61 : outil et planche d'une consigne à montrer dans la 3D (tap dans la fiche du jour) ; nul en quittant Planches. */
  const [rangement, setRangement] = useState<{ readonly outilId: string; readonly plancheId: string | null } | null>(null);
  /** T105 : planche dite par « Dicter ici » dans la 3D, et planche à montrer dans la 3D après une dictée. */
  const [ici, setIci] = useState<{ readonly id: string; readonly nom: string } | null>(null);
  const [aMontrer, setAMontrer] = useState<{ readonly emplacementId: string; readonly date: string } | null>(null);
  /** Changement d'onglet demandé par un écran (bandeau « Démarrer »…) : la cible du rangement s'efface aussi. */
  const allerA = (o: Onglet): void => {
    setRangement(null);
    setAMontrer(null);
    setIci(null);
    setOnglet(o);
  };
  /** Morceau de l'export (T15e), donné par l'écran Ferme une fois chargé : il porte le bandeau. */
  const [exportCharge, setExportCharge] = useState<ModuleExport | null>(null);

  // T124 : lien d'accès (« #lien=… ») à l'ouverture, ou tapé alors que l'appli est déjà ouverte.
  // Accueil le retire de la barre d'adresse ; il ne reste qu'en mémoire, jusqu'à la fin.
  const [lien, setLien] = useState(() => (typeof location === 'undefined' ? '' : location.hash));
  useEffect(() => {
    const suivre = () => {
      setLien(location.hash);
    };
    addEventListener('hashchange', suivre);
    return () => {
      removeEventListener('hashchange', suivre);
    };
  }, []);

  // Connecté : la coquille est le premier écran. Sinon, la carte de connexion pose la marque.
  const connecte = session !== null;
  useEffect(() => {
    if (connecte) marquerAppPrete();
  }, [connecte]);

  /** Session ouverte ou renouvelée (T124) : même compte déjà ouvert, sa synchro repart, saisies gardées. */
  function connecter(nouvelle: SessionConnexion): void {
    setSession(nouvelle);
    poignee.current?.reprendreSynchro?.();
  }

  /** Retour à l'écran de connexion (déconnexion ici ou dans un autre onglet). */
  function finDeSession(message: string | null): void {
    // Démo : session disparue (« Réinitialiser » dans un autre onglet) → on recharge, pas de connexion.
    if (demo) {
      location.reload();
      return;
    }
    setErreur(message);
    setOnglet('aujourdhui');
    setRangement(null);
    setSession(null);
  }

  // Base locale de l'utilisateur connecté : ouverte à la demande, gardée pour les écrans,
  // fermée à la déconnexion (EcranFerme l'attend avant d'effacer) ou au changement de compte.
  const utilisateurId = session?.utilisateurId;
  const [donnees, setDonnees] = useState<EtatDonnees>(ETAT_DONNEES_INITIAL);
  const poignee = useRef<PoigneeDonnees | null>(null);
  useEffect(() => {
    if (utilisateurId === undefined) return undefined;
    let fermee = false;
    let ouverte: PoigneeDonnees | null = null;
    const p: PoigneeDonnees = {
      compterEnAttente: () => ouverte?.compterEnAttente() ?? Promise.resolve(null),
      surveillerGerant: (f, rappel) => ouverte?.surveillerGerant?.(f, rappel) ?? (() => undefined),
      get refus() {
        return ouverte?.refus;
      },
      reprendreSynchro: () => ouverte?.reprendreSynchro?.(),
      async fermer() {
        fermee = true;
        await ouverte?.fermer();
      },
    };
    poignee.current = p;
    // Les écrans Planches et Aujourd'hui se chargent pendant que la base s'ouvre : chargés par
    // `precharger`, ils (et leur instantané : T13d, T11g) se dessinent dès le premier rendu qui
    // les montre. Dès la ferme connue, le début du plan et la journée se préparent (avant même le
    // rendu), par donnees/precharger.ts, chargé à la demande.
    void planches.precharger();
    void aujourdhui.precharger();
    const prechargement = vers('precharger').catch(() => null);
    let prechargee: FermeOuverte | null = null;
    const surEtat = (e: EtatDonnees) => {
      if (fermee) return;
      setDonnees(e);
      const f = e.ferme;
      // T125 : retenu pour dire « Vous n'avez plus accès » si la ferme disparaît, même après rechargement.
      if (f !== null) noterFermeEue(stockageNavigateur(), utilisateurId);
      if (f !== null && f !== prechargee) {
        prechargee = f;
        void prechargement.then((m) => m?.prechargerFerme(f));
      }
    };
    vers('donneesAppli').then(
      (m) => {
        if (!fermee) ouverte = m.ouvrirDonneesAppli(utilisateurId, surEtat);
      },
      (erreur: unknown) => {
        console.error('Données impossibles à charger', erreur);
        if (!fermee) setDonnees({ ...ETAT_DONNEES_INITIAL, base: 'echec' });
      },
    );
    return () => {
      void p.fermer();
      setDonnees(ETAT_DONNEES_INITIAL);
    };
  }, [utilisateurId]);
  const pastilleRefus = useRefusNonVus(donnees.ferme, utilisateurId, onglet === 'ferme');
  const baseLocale = useMemo<PoigneeDonnees>(
    () => ({
      compterEnAttente: () => poignee.current?.compterEnAttente() ?? Promise.resolve(null),
      fermer: () => poignee.current?.fermer() ?? Promise.resolve(),
      surveillerGerant: (f, rappel) => poignee.current?.surveillerGerant?.(f, rappel) ?? (() => undefined),
      get refus() {
        return poignee.current?.refus;
      },
    }),
    [],
  );

  // Déconnexion, ou autre compte, dans un autre onglet : écran de connexion, sans rechargement.
  useEffect(() => {
    if (utilisateurId === undefined) return undefined;
    return surveillerSession({
      cible: window,
      stockage: stockageNavigateur(),
      utilisateurId,
      surFin: () => {
        finDeSession(null);
      },
    });
  }, [utilisateurId]);

  if (session === null || (!demo && lien.startsWith('#lien='))) {
    // Maquette « Connexion » : bandeau vert, carte claire en bas. Le motif des planches est dessiné
    // par Accueil (T11b : hors du JavaScript de démarrage ; Accueil est chargé avant le premier rendu sans session).
    return (
      <main data-testid="app" className="connexion">
        <div className="connexion-titre zone-entete">
          <h1>Planifications</h1>
          <p>Votre ferme dans la poche, même sans réseau.</p>
        </div>
        <accueil.Composant
          erreur={erreur}
          surConnexion={connecter}
          lien={lien}
          dejaConnecte={session?.email}
          surFinLien={() => {
            setLien('');
          }}
        />
      </main>
    );
  }

  const titre = ONGLETS.find((o) => o.id === onglet)?.libelle ?? '';
  // T39 : base ouverte, aucune ferme → « Créer ma ferme » (en tête de l'onglet Ferme).
  const creation = donnees.base === 'sans-ferme' && <creerFerme.Composant session={session} synchro={donnees.synchro} />;
  return (
    <main data-testid="app" data-base={donnees.base} className={onglet === 'planches' ? 'coquille coquille-plan' : 'coquille'}>
      <EnTete titre={titre} {...(onglet === 'aujourdhui' ? { surtitre: jourAffiche() } : {})}>
        <span data-testid="etat-synchro" role="status" className="etat-synchro">
          {demo ? 'Démo' : libelleSynchro(donnees.synchro, donnees.enAttente)}
        </span>
        {donnees.synchro === 'session-expiree' && onglet !== 'ferme' && (
          <button
            type="button"
            className="bouton-afficher"
            onClick={() => {
              allerA('ferme');
            }}
          >
            Se reconnecter
          </button>
        )}
      </EnTete>
      <div className="coquille-contenu">
        {exportCharge && <exportCharge.BandeauExport onglet={onglet} fermeId={donnees.ferme?.fermeId} />}
        <ContexteFerme value={donnees.ferme}>
          {onglet === 'ferme' ? (
            <>
              {creation}
              <ferme.Composant session={session} baseLocale={baseLocale} surDeconnecte={finDeSession} sansDeconnexion={demo} etatBase={donnees.base} expiree={donnees.synchro === 'session-expiree'} surReconnecte={connecter} surExport={setExportCharge} />
            </>
          ) : onglet === 'planches' || onglet === 'aujourdhui' ? (
            // T13g (Aujourd'hui), T11g (Planches) : dessinés dès l'ouverture de la base, sans
            // attendre la ferme : l'écran montre en lecture seule l'instantané de la dernière ferme
            // montrée, puis reçoit la porte (un écran par utilisateur et par ferme, clé posée par
            // l'écran). L'utilisateur de la session, pour l'instantané.
            donnees.ferme !== null || donnees.base === 'ouverture' ? (
              onglet === 'planches' ? (
                <planches.Composant
                  porte={donnees.ferme?.porte ?? null}
                  fermeId={donnees.ferme?.fermeId ?? null}
                  utilisateurId={session.utilisateurId}
                  surOnglet={allerA}
                  rangement={rangement}
                  surFermerRangement={() => {
                    setRangement(null);
                    setAMontrer(null);
                  }}
                  aMontrer={aMontrer}
                  surDicter={(planche) => {
                    allerA('dicter');
                    setIci(planche);
                  }}
                />
              ) : (
                <aujourdhui.Composant
                  porte={donnees.ferme?.porte ?? null}
                  fermeId={donnees.ferme?.fermeId ?? null}
                  utilisateurId={session.utilisateurId}
                  surOnglet={allerA}
                  surMontrerRangement={(c) => {
                    setRangement({ outilId: c.outilId, plancheId: c.plancheId });
                    setOnglet('planches');
                  }}
                />
              )
            ) : (
              // Sans ferme : « Créer ma ferme » (T39) ; sinon la base n'a pas pu s'ouvrir.
              creation || <p className="attente">Les données de ce téléphone n’ont pas pu s’ouvrir. Rechargez l’appli ; si cela recommence, signalez-le.</p>
            )
          ) : (
            // T105 : sans ferme sur ce téléphone, l'écran le dit.
            <dicter.Composant
              session={session}
              ferme={donnees.ferme}
              ici={ici}
              surVoir3d={(planche) => {
                allerA('planches');
                setAMontrer(planche);
              }}
            />
          )}
        </ContexteFerme>
      </div>
      <BarreNavigation
        actif={onglet}
        // T47 : l'écran du nouvel onglet se dessine en transition, par tranches, et plus d'un bloc
        // dans le tap (mesuré : 55 à 57 ms, CPU ×4, au retour sur Ferme pendant un export).
        surChoix={(o) => {
          startTransition(() => {
            if (o !== 'planches') allerA(o);
            else setOnglet(o);
          });
        }}
        pastilleFerme={pastilleRefus}
      />
    </main>
  );
}
