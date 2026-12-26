/**
 * Écran Ferme (T16, maquette « Ferme ») : l'export de toute la ferme (T15, branché en T16b) et la
 * déconnexion (T09b). Chargé à la demande par App : hors du JavaScript de démarrage.
 *
 * Export (T16b) : un seul bouton, actif quand la base du téléphone est prête et la ferme connue
 * (ContexteFerme). Un tap charge l'export (`import('../export/index.ts')`, jamais un import
 * statique : ni l'entrée ni ce morceau ne portent l'export), lit la base par la porte du contexte
 * et télécharge l'archive. Barre d'avancement et bouton « Annuler » pendant l'export.
 * T15e : l'export vit dans le morceau de l'export (exportEnFond), pas dans l'écran ; l'écran en
 * montre l'état. Avec `surExport` (App), l'appli héberge l'export : quitter l'onglet ne l'arrête
 * plus, son bandeau le montre ailleurs. Sans hôte, quitter l'écran l'annule, comme avant.
 *
 * Déconnexion (T11) : la base ouverte par l'appli compte les saisies en attente et se ferme avant
 * l'effacement. Dès que la déconnexion est décidée, le bouton d'export est désactivé et un export
 * en cours est annulé (téléphone partagé : aucune archive ne sort après). L'annulation rejette
 * tout de suite côté export, mais une lecture de page déjà partie dans la porte continue : la
 * base n'est fermée qu'une fois toutes les lectures de l'export terminées (relecture T16b), ou
 * au plus tard après DELAI_FERMETURE_MS : une lecture qui ne revient jamais (worker planté,
 * verrou d'un autre onglet) ne doit pas empêcher d'effacer le téléphone.
 *
 * Mes itinéraires (T24) : une ligne, active quand la base est prête et la ferme connue. Un tap
 * charge l'écran (`import('../itineraires/index.ts')`, jamais un import statique : ni l'entrée
 * ni ce morceau ne le portent ; préchargé au repos) et le montre avec la porte du contexte.
 *
 * Importer un tableur (T14b) : une ligne de la carte « Mes données », active comme « Mes
 * itinéraires ». Un tap charge l'écran (`import('../import/index.ts')`, jamais un import statique)
 * et le montre avec la porte et la ferme du contexte.
 *
 * Placer sur la photo aérienne (T28b) : une ligne de la carte « Plan de la ferme », active comme
 * « Mes itinéraires ». Un tap charge l'éditeur (`import('../placement/index.ts')`, jamais un
 * import statique : ni l'entrée ni ce morceau ne le portent) et le montre avec la porte, la ferme
 * et l'utilisateur de la session. Lecture seule pour un équipier ou sur téléphone.
 *
 * Ma ferme : saisons, zones, planches (T49) : une ligne en tête de l'écran, active comme « Mes
 * itinéraires ». Un tap charge l'écran (`import('../parcellaire/index.ts')`, jamais un import
 * statique) et le montre avec la porte du contexte ; « Importer un tableur » y mène à l'import.
 * Le parcours guidé (Aujourd'hui, Planches) arrive ici par une demande (../demarrer/etapes.ts),
 * prise à l'ouverture de l'écran : elle ouvre « Ma ferme », « Mes itinéraires » ou l'import.
 *
 * Traitements phyto (T52) : carte « Traitements phyto », lignes « Produits phyto » et « Registre
 * phyto », actives comme « Mes itinéraires ». Un tap charge les écrans (`import('./phyto/index.ts')`,
 * jamais un import statique : ni l'entrée ni ce morceau ne les portent) et montre celui demandé
 * avec la porte du contexte.
 *
 * Fertilisation (T54) : carte « Fertilisation », lignes « Produits fertilisants » et « Cahier de
 * fertilisation », comme « Traitements phyto » : un tap charge les écrans
 * (`import('./fertilisation/index.ts')`, jamais un import statique).
 *
 * Équipe (T60) : carte « Équipe », ligne « Équipe de la ferme », active comme « Mes itinéraires ».
 * Un tap charge l'écran (`import('./equipe/index.ts')`, jamais un import statique).
 *
 * Accès à la ferme (T124) : ligne de la même carte, pour le gérant seul (rôle lu dans la base du
 * téléphone ; le serveur le revérifie). Un tap charge l'écran (`import('./acces/index.ts')`).
 *
 * Changer mon mot de passe (T125) : au-dessus de « Se déconnecter » (`import('./compte/index.ts')`).
 *
 * Saisies refusées (T10i) : les refus de synchro de l'utilisateur (porte.surveillerRefus), en
 * tête de l'écran quand il y en a (./Refus.tsx). Marque MARQUE_REFUS_AFFICHES une fois par
 * ouverture, quand la liste est lue et dessinée (même vide).
 */
import { startTransition, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { urlApi } from '../../connexion/client.ts';
import { deconnecterAvecConfirmation, effacementsEnAttente } from '../../connexion/deconnexion.ts';
import { Reconnexion, ReconnexionFlottante } from '../../connexion/Reconnexion.tsx';
import { compteRange } from '../../connexion/reponse.ts';
import { enregistrerSession, stockageNavigateur, type SessionConnexion } from '../../connexion/session.ts';
import { ContexteFerme } from '../../donnees/contexte.ts';
import { baseLocaleExiste, effacerDonneesLocales } from '../../donnees/effacer.ts';
import type { RefusSynchro } from '@planif/sync';
import type { EtatBase, PoigneeDonnees, PorteRefus } from '../../donnees/etat-appli.ts';
import type * as ModuleExportType from '../export/index.ts';
import type { EtatExport, InstantExport } from '../export/index.ts';
import { AlerteOrange, BoutonSecondaire, CARTE } from '../../ui/elements.tsx';
import { Confirmation } from '../../ui/confirmation.tsx';
import { CarteInstallation } from '../../installation/index.ts';
import { Apparence } from './Apparence.tsx';
import { SaisiesRefusees, type VidangeArchivage } from './Refus.tsx';
import { demandeEnAttente, prendreDemande } from '../demarrer/etapes.ts';

/** Marque de performance : les refus de synchro sont lus et dessinés (T10i, e2e/refus.e2e.ts). */
export const MARQUE_REFUS_AFFICHES = 'planif:refus-affiches';

const AUCUN_REFUS: readonly RefusSynchro[] = [];

/** Confirmation de déconnexion en attente de réponse (vrai : se déconnecter quand même). */
interface ConfirmationEnAttente {
  readonly message: string;
  readonly repondre: (quandMeme: boolean) => void;
}

export interface ProprietesEcranFerme {
  readonly session: SessionConnexion;
  /**
   * Base locale ouverte par l'appli (T11) : elle compte les saisies en attente, et se ferme avant
   * l'effacement (une base ouverte bloquerait la suppression).
   */
  readonly baseLocale: PoigneeDonnees;
  /** Déconnecté : retour à l'écran de connexion, avec le message d'échec éventuel. */
  readonly surDeconnecte: (erreur: string | null) => void;
  /** État de la base locale (T11) : l'export n'est possible que base 'prete'. */
  readonly etatBase: EtatBase;
  /** Démo (T25b) : pas de bouton « Se déconnecter ». */
  readonly sansDeconnexion?: boolean;
  /**
   * T15e : l'appli héberge l'export (bandeau sur les autres onglets) ; reçoit le morceau de
   * l'export dès qu'il est chargé. Sans hôte, quitter l'écran annule l'export.
   */
  readonly surExport?: (module: ModuleExport) => void;
  /** T124 : session expirée ; se reconnecter ici, sans rien effacer. */
  readonly expiree?: boolean;
  readonly surReconnecte?: (session: SessionConnexion) => void;
}

/** Morceau de l'export (T15e) : App en tire le bandeau. */
export type ModuleExport = typeof ModuleExportType;

/** Morceau de l'export une fois chargé : il porte l'export en cours, qui survit à l'écran. */
let exportCharge: ModuleExport | null = null;

/** L'écran d'export, chargé à la demande (morceau à part). */
const chargerExport = () =>
  import('../export/index.ts').then((m) => {
    exportCharge = m;
    return m;
  });

/** Aucun export chargé : rien à montrer. */
const SANS_EXPORT: InstantExport = { id: 0, porte: null, fermeId: null, etat: { etape: 'repos' }, actif: false };

/** L'écran des itinéraires (T24), chargé à la demande (morceau à part). */
const chargerItineraires = () => import('../itineraires/index.ts');
type ModuleItineraires = Awaited<ReturnType<typeof chargerItineraires>>;

/** « Ma ferme : saisons, zones, planches » (T49), chargé à la demande (morceau à part). */
const chargerParcellaire = () => import('../parcellaire/index.ts');
type EcranParcellaireCharge = Awaited<ReturnType<typeof chargerParcellaire>>['EcranParcellaire'];

/** Produits fertilisants et cahier de fertilisation (T54), chargés à la demande (morceau à part). */
const chargerFertilisation = () => import('./fertilisation/index.ts');
type ModuleFertilisation = Awaited<ReturnType<typeof chargerFertilisation>>;

/** Produits phyto et registre (T52), chargés à la demande (morceau à part). */
const chargerPhyto = () => import('./phyto/index.ts');
type ModulePhyto = Awaited<ReturnType<typeof chargerPhyto>>;

/** L'équipe de la ferme (T60), chargée à la demande (morceau à part). */
const chargerEquipe = () => import('./equipe/index.ts');
type EcranEquipeCharge = Awaited<ReturnType<typeof chargerEquipe>>['EcranEquipe'];

/** « Récolté sur prévu » (T168), chargé à la demande (morceau à part). */
const chargerRecoltes = () => import('./recoltes/index.ts');
type EcranRecoltesCharge = Awaited<ReturnType<typeof chargerRecoltes>>['EcranRecoltes'];

/** Accès à la ferme (T124), chargé à la demande (morceau à part). */
const chargerAcces = () => import('./acces/index.ts');
interface AccesCharge {
  readonly Ecran: Awaited<ReturnType<typeof chargerAcces>>['EcranAcces'];
  readonly appeler: ReturnType<Awaited<ReturnType<typeof chargerAcces>>['appelerAvecSession']>;
}

/** Changer mon mot de passe (T125), chargé à la demande (morceau à part). */
const chargerCompte = () => import('./compte/index.ts');
interface MotDePasseCharge {
  readonly Ecran: Awaited<ReturnType<typeof chargerCompte>>['EcranMotDePasse'];
  readonly appeler: AccesCharge['appeler'];
}

/** L'écran d'import d'un tableur (T14b), chargé à la demande (morceau à part). */
const chargerImport = () => import('../import/index.ts');
type EcranImportCharge = Awaited<ReturnType<typeof chargerImport>>['EcranImport'];

/**
 * L'éditeur de placement sur la photo aérienne (T28b), chargé à la demande (morceau à part).
 * T28f : la seule façon de l'ouvrir dans le code. La vue 3D (EcranPlan) réutilise ce chargeur
 * par un import dynamique d'EcranFerme au tap : ni l'éditeur ni l'écran Ferme ne sont chargés avant.
 */
export const chargerPlacement = () => import('../placement/index.ts');
/** T28i : build de la démo en ligne (constante du build, éliminée en production) : l'éditeur et la 3D y invitent à essayer. */
const DEMO = import.meta.env.MODE === 'demo';

export type EditeurPlacementCharge = Awaited<ReturnType<typeof chargerPlacement>>['EditeurPlacement'];

/** Pourquoi le bouton d'export est désactivé, dit en clair. */
const EXPLICATION_EXPORT: Readonly<Record<Exclude<EtatBase, 'prete'>, string>> = {
  ouverture: 'Ouverture des données de ce téléphone… L’export sera possible dans un instant.',
  'sans-ferme': 'Aucune ferme sur ce téléphone pour l’instant : rien à exporter avant la première synchronisation.',
  echec: 'Les données de ce téléphone n’ont pas pu s’ouvrir : export impossible. Rechargez l’appli ; si cela recommence, signalez-le.',
};

/** Texte de la zone d'annonce (role="status") de la carte « Mes données », selon l'étape. */
const ANNONCE: Readonly<Partial<Record<EtatExport['etape'], string>>> = { en_cours: 'Export en cours…', annule: 'Export annulé.' };
const BARRE: CSSProperties = { display: 'block', width: '100%', height: 16, accentColor: 'var(--couleur-foret)' };
const PIED_CARTE: CSSProperties = { display: 'grid', gap: 12, padding: '0 16px 16px' };

/** Ligne d'une carte (maquette) : toute la ligne est la cible, 64 px au moins. */
const LIGNE: CSSProperties = {
  width: '100%',
  minHeight: 64,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  padding: '14px 16px',
  border: 0,
  background: 'var(--couleur-surface)',
  textAlign: 'left',
  overflowWrap: 'anywhere',
};

const SOUS_TITRE: CSSProperties = { display: 'block', fontSize: 14, color: 'var(--couleur-secondaire)' };

interface ProprietesLigne {
  readonly nom: string;
  readonly detail: string;
  readonly signe: string;
  readonly couleur: string;
  readonly desactivee: boolean;
  readonly surTap: () => void;
}

/** Nom accessible = le nom seul (aria-label) : le détail reste un complément visuel. */
function Ligne({ nom, detail, signe, couleur, desactivee, surTap }: ProprietesLigne) {
  return (
    <button type="button" className="ligne-carte" aria-label={nom} disabled={desactivee} onClick={surTap} style={LIGNE}>
      <span>
        <span style={{ display: 'block', fontSize: 17, fontWeight: 700, color: couleur }}>{nom}</span>
        <span style={SOUS_TITRE}>{detail}</span>
      </span>
      <span aria-hidden="true" style={{ fontSize: 22, color: 'var(--couleur-tertiaire)' }}>
        {signe}
      </span>
    </button>
  );
}

function Carte({ titre, idTitre, children }: { readonly titre: string; readonly idTitre?: string; readonly children: ReactNode }) {
  return (
    <section aria-label={titre} style={CARTE}>
      <h2
        id={idTitre}
        style={{
          padding: '12px 16px 6px',
          fontFamily: 'var(--police-texte)',
          fontWeight: 700,
          fontSize: 13,
          letterSpacing: '.08em',
          textTransform: 'uppercase',
          color: 'var(--couleur-secondaire)',
        }}
      >
        {titre}
      </h2>
      <div style={{ borderTop: '1px solid var(--couleur-fond)' }}>{children}</div>
    </section>
  );
}

/** Effacement d'un ancien compte resté en attente (T09b) : le dire, jusqu'à ce qu'il aboutisse. */
const ALERTE_EFFACEMENT = 'Les données d’un ancien compte n’ont pas encore été effacées de ce téléphone : fermez les autres onglets.';

export default function EcranFerme({ session, baseLocale, surDeconnecte, etatBase, sansDeconnexion = false, surExport, expiree = false, surReconnecte }: ProprietesEcranFerme) {
  const idApparence = useId();
  // Lu à l'ouverture de l'écran : l'effacement n'est repris que sur l'écran de connexion.
  const [effacementEnAttente] = useState(() => effacementsEnAttente(stockageNavigateur()).length > 0);
  const ouverte = useContext(ContexteFerme);
  // T15e : l'export vit dans son morceau (exportEnFond) ; l'écran en suit l'état, par tranches
  // (startTransition, T15d : chaque avancée de la barre redessine l'écran).
  const [moduleExport, setModuleExport] = useState(exportCharge);
  // Dernier état notifié ; avant la première notification, l'état est lu au rendu.
  const [notifie, setNotifie] = useState<{ readonly module: ModuleExport; readonly instant: InstantExport } | null>(null);
  const instant =
    moduleExport === null ? SANS_EXPORT : notifie?.module === moduleExport ? notifie.instant : moduleExport.exportEnFond.lire();
  const instantDessine = useRef(instant);
  useLayoutEffect(() => {
    instantDessine.current = instant;
  });
  useEffect(() => {
    if (moduleExport === null) return undefined;
    surExport?.(moduleExport);
    const { exportEnFond } = moduleExport;
    const suivre = () => {
      startTransition(() => {
        setNotifie({ module: moduleExport, instant: exportEnFond.lire() });
      });
    };
    const fin = exportEnFond.abonner(suivre);
    // Changé entre le rendu et l'abonnement : rattrapé.
    if (exportEnFond.lire() !== instantDessine.current) suivre();
    return fin;
  }, [moduleExport, surExport]);
  // Sans hôte (surExport), écran quitté (onglet changé, déconnexion) : l'export est annulé, rien ne sort après.
  const heberge = surExport !== undefined;
  const demonte = useRef(false);
  useEffect(() => {
    demonte.current = false;
    return () => {
      demonte.current = true;
      if (!heberge) void exportCharge?.exportEnFond.arreter();
    };
  }, [heberge]);
  // L'export d'une autre ferme ouverte ne concerne pas cet écran.
  const exportDeCetteFerme = ouverte !== null && moduleExport?.exportDe(instant, ouverte.porte, ouverte.fermeId) === true;
  const etatExport: EtatExport = exportDeCetteFerme ? instant.etat : SANS_EXPORT.etat;
  const [deconnexionEnCours, setDeconnexionEnCours] = useState(false);
  /** Déconnexion décidée : lu par `exporter` au moment du tap, sans attendre un nouveau rendu. */
  const deconnexionDecidee = useRef(false);
  /** Vrai du lancement jusqu'à la fin de l'export, lectures en vol comprises (annulé : un peu après « Export annulé »). */
  const exportActif = exportDeCetteFerme && instant.actif;
  /** Le morceau de l'export n'a pas pu se charger au tap : même alerte qu'un export en échec. */
  const [echecChargement, setEchecChargement] = useState(false);
  /** Export lancé depuis cet écran : le focus passe sur « Annuler » (pas au retour sur l'onglet). */
  const focusAnnuler = useRef(false);
  const pied = useRef<HTMLDivElement>(null);
  const enCours = etatExport.etape === 'en_cours';

  // Refus de synchro de l'utilisateur, tenus à jour (un refus qui arrive s'ajoute). Sans ferme
  // ouverte, rien à lire : la liste est vide.
  // T125 : plus de ferme (accès retiré) : les refus des dernières saisies se lisent quand même.
  const porteRefus = ouverte?.porte ?? (etatBase === 'sans-ferme' ? (baseLocale.refus ?? null) : null);
  const [refusLus, setRefusLus] = useState<{ readonly porte: PorteRefus; readonly refus: readonly RefusSynchro[] } | null>(null);
  useEffect(() => {
    if (porteRefus === null) return undefined;
    return porteRefus.surveillerRefus((r) => {
      setRefusLus({ porte: porteRefus, refus: r });
    });
  }, [porteRefus]);
  const refus = porteRefus === null ? AUCUN_REFUS : refusLus?.porte === porteRefus ? refusLus.refus : null;
  // T10l : archiver un refus vu (il sort de la liste ; la ligne reste).
  const archiverRefus = porteRefus === null ? undefined : (ids: readonly string[]) => porteRefus.archiverRefus(ids);
  // T10n : l'archivage différé (bandeau « Annuler ») est écrit et terminé avant la déconnexion.
  const vidangeRefus = useRef<VidangeArchivage | null>(null);

  // Une marque par ouverture de l'écran, quand les refus (ou leur absence) sont dessinés.
  const refusMarques = useRef(false);
  useEffect(() => {
    if (refus === null || refusMarques.current) return;
    refusMarques.current = true;
    performance.mark(MARQUE_REFUS_AFFICHES);
  }, [refus]);

  // Au lancement, le focus clavier passe sur « Annuler » (le bouton tapé devient désactivé).
  useEffect(() => {
    if (!enCours || !focusAnnuler.current) return;
    focusAnnuler.current = false;
    pied.current?.querySelector('button')?.focus();
  }, [enCours]);

  const exportPossible = etatBase === 'prete' && ouverte !== null && !deconnexionEnCours;
  const itinerairesPossibles = etatBase === 'prete' && ouverte !== null && !deconnexionEnCours;
  const [itineraires, setItineraires] = useState<ModuleItineraires | null>(null);
  const [itinerairesOuverts, setItinerairesOuverts] = useState(false);

  // Écran des itinéraires : son code est chargé au repos, pour que le tap ne paie que le rendu.
  useEffect(() => {
    if (!itinerairesPossibles) return;
    let actif = true;
    const g = globalThis as { requestIdleCallback?: (f: () => void) => number; cancelIdleCallback?: (id: number) => void };
    const precharger = () => {
      chargerItineraires().then(
        (m) => {
          if (actif) setItineraires(m);
        },
        () => undefined,
      );
    };
    if (g.requestIdleCallback === undefined || g.cancelIdleCallback === undefined) {
      const minuterie = setTimeout(precharger, 300);
      return () => {
        actif = false;
        clearTimeout(minuterie);
      };
    }
    const id = g.requestIdleCallback(precharger);
    const annuler = g.cancelIdleCallback;
    return () => {
      actif = false;
      annuler(id);
    };
  }, [itinerairesPossibles]);

  // Import d'un tableur (T14b) : chargé au tap, montré avec la porte du contexte.
  const [EcranImport, setEcranImport] = useState<EcranImportCharge | null>(null);
  function ouvrirImport(): void {
    if (!itinerairesPossibles) return;
    // Le composant seul (pas le module entier) : le morceau de l'écran n'a pas d'objet module à construire.
    chargerImport().then(
      ({ EcranImport: composant }) => {
        setEcranImport(() => composant);
      },
      (e: unknown) => {
        console.error('Écran d’import introuvable', e);
      },
    );
  }

  // Ma ferme (T49) : chargé au tap (ou à la demande du parcours guidé), montré avec la porte du contexte.
  const [parcellaire, setParcellaire] = useState<{ readonly Ecran: EcranParcellaireCharge; readonly section: 'saisons' | 'zones' } | null>(null);
  function ouvrirParcellaire(section: 'saisons' | 'zones'): void {
    if (!itinerairesPossibles) return;
    chargerParcellaire().then(
      ({ EcranParcellaire: Ecran }) => {
        setParcellaire({ Ecran, section });
      },
      (e: unknown) => {
        console.error('Écran « Ma ferme » introuvable', e);
      },
    );
  }

  // T49 : demande du parcours guidé, lue à l'ouverture de l'écran et prise aussitôt (une fois).
  // Base pas encore prête à ce moment-là : on le dit, et rien ne s'ouvrira plus tard par surprise.
  const [demandeInitiale] = useState(() => {
    const d = demandeEnAttente();
    return d === 'saisons' || d === 'zones' || d === 'itineraires' || d === 'import' ? { cible: d, possible: itinerairesPossibles } : null;
  });
  useEffect(() => {
    if (demandeInitiale === null) return;
    prendreDemande(demandeInitiale.cible);
    if (!demandeInitiale.possible) return;
    const c = demandeInitiale.cible;
    if (c === 'saisons' || c === 'zones') ouvrirParcellaire(c);
    else if (c === 'itineraires') ouvrirItineraires();
    else ouvrirImport();
    // Une fois, à l'ouverture de l'écran.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Récolté sur prévu (T168) : chargé au tap, montré avec la porte du contexte.
  const [EcranRecoltes, setEcranRecoltes] = useState<EcranRecoltesCharge | null>(null);
  function ouvrirRecoltes(): void {
    if (!itinerairesPossibles) return;
    chargerRecoltes().then(
      (m) => {
        setEcranRecoltes(() => m.EcranRecoltes);
      },
      (e: unknown) => {
        console.error('Écran des récoltes non chargé', e);
      },
    );
  }

  // Équipe (T60) : chargée au tap, montrée avec la porte du contexte.
  const [EcranEquipe, setEcranEquipe] = useState<EcranEquipeCharge | null>(null);
  function ouvrirEquipe(): void {
    if (!itinerairesPossibles) return;
    chargerEquipe().then(
      (m) => {
        setEcranEquipe(() => m.EcranEquipe);
      },
      (e: unknown) => {
        console.error('Écran de l’équipe introuvable', e);
      },
    );
  }

  // Accès à la ferme (T124) : gérant seul, jamais dans la démo (sans serveur).
  // T125 : suivi en direct, un changement de rôle fait par un autre gérant se voit tout de suite.
  const fermeOuverte = itinerairesPossibles ? ouverte.fermeId : null;
  const [gerantDe, setGerantDe] = useState<string | null>(null);
  useEffect(() => {
    if (DEMO || fermeOuverte === null) return undefined;
    return baseLocale.surveillerGerant?.(fermeOuverte, (gerant) => {
      setGerantDe(gerant ? fermeOuverte : null);
    });
  }, [baseLocale, fermeOuverte]);
  const [acces, setAcces] = useState<AccesCharge | null>(null);
  function ouvrirAcces(): void {
    if (!itinerairesPossibles) return;
    chargerAcces().then(
      (m) => {
        setAcces({ Ecran: m.EcranAcces, appeler: m.appelerAvecSession(session) });
      },
      (e: unknown) => {
        console.error('Écran des accès introuvable', e);
      },
    );
  }

  // Changer mon mot de passe (T125) : tous les rôles, même sans ferme ; jamais dans la démo.
  const [motDePasse, setMotDePasse] = useState<MotDePasseCharge | null>(null);
  function ouvrirMotDePasse(): void {
    Promise.all([chargerCompte(), chargerAcces()]).then(
      ([m, a]) => {
        setMotDePasse({ Ecran: m.EcranMotDePasse, appeler: a.appelerAvecSession(session) });
      },
      (e: unknown) => {
        console.error('Écran du mot de passe introuvable', e);
      },
    );
  }
  function surSessionNeuve(jetons: { readonly jetonAcces: string; readonly jetonRenouvellement: string }): void {
    // Déconnecté, ou autre compte connecté depuis un autre onglet (T124b) : rien n'est rangé.
    if (compteRange(stockageNavigateur()) !== session.utilisateurId) return;
    const { utilisateurId, email } = session;
    const neuve: SessionConnexion = { utilisateurId, email, ...jetons };
    enregistrerSession(stockageNavigateur(), neuve);
    surReconnecte?.(neuve);
  }

  // Traitements phyto (T52) : chargés au tap, montrés avec la porte du contexte.
  const [phyto, setPhyto] = useState<{ readonly module: ModulePhyto; readonly ecran: 'produits' | 'registre' } | null>(null);
  function ouvrirPhyto(ecran: 'produits' | 'registre'): void {
    if (!itinerairesPossibles) return;
    chargerPhyto().then(
      (module) => {
        setPhyto({ module, ecran });
      },
      (e: unknown) => {
        console.error('Écrans phyto introuvables', e);
      },
    );
  }

  // Fertilisation (T54) : chargés au tap, montrés avec la porte du contexte.
  const [fertilisation, setFertilisation] = useState<{ readonly module: ModuleFertilisation; readonly ecran: 'produits' | 'cahier' | 'recettes' } | null>(null);
  function ouvrirFertilisation(ecran: 'produits' | 'cahier' | 'recettes'): void {
    if (!itinerairesPossibles) return;
    chargerFertilisation().then(
      (module) => {
        setFertilisation({ module, ecran });
      },
      (e: unknown) => {
        console.error('Écrans de fertilisation introuvables', e);
      },
    );
  }

  // Éditeur de placement (T28b) : chargé au tap, montré avec la porte du contexte.
  const [EditeurPlacement, setEditeurPlacement] = useState<EditeurPlacementCharge | null>(null);
  // Focus rendu au bouton d'ouverture une fois l'éditeur retiré (T28g).
  const boutonPlacement = useRef<HTMLDivElement>(null);
  const rendreFocus = useRef(false);
  useLayoutEffect(() => {
    if (EditeurPlacement !== null || !rendreFocus.current) return;
    rendreFocus.current = false;
    boutonPlacement.current?.querySelector('button')?.focus();
  }, [EditeurPlacement]);
  function ouvrirPlacement(): void {
    if (!itinerairesPossibles) return;
    chargerPlacement().then(
      ({ EditeurPlacement: composant }) => {
        setEditeurPlacement(() => composant);
      },
      (e: unknown) => {
        console.error('Éditeur de placement introuvable', e);
      },
    );
  }

  function ouvrirItineraires(): void {
    if (!itinerairesPossibles) return;
    setItinerairesOuverts(true);
    if (itineraires !== null) return;
    chargerItineraires().then(setItineraires, (e: unknown) => {
      console.error('Écran des itinéraires introuvable', e);
      setItinerairesOuverts(false);
    });
  }

  // Export possible : son code est chargé au repos, après l'affichage de l'écran, pour que le tap
  // ne paie pas l'évaluation du morceau (observé : une tâche d'≈ 50 ms, CPU ×4, juste après le tap).
  useEffect(() => {
    if (!exportPossible) return;
    const g = globalThis as { requestIdleCallback?: (f: () => void) => number; cancelIdleCallback?: (id: number) => void };
    const precharger = () => {
      chargerExport().then(setModuleExport, () => undefined);
    };
    if (g.requestIdleCallback === undefined || g.cancelIdleCallback === undefined) {
      const minuterie = setTimeout(precharger, 500);
      return () => {
        clearTimeout(minuterie);
      };
    }
    const id = g.requestIdleCallback(precharger);
    const annuler = g.cancelIdleCallback;
    return () => {
      annuler(id);
    };
  }, [exportPossible]);

  const annonce = ANNONCE[etatExport.etape] ?? (etatExport.etape === 'fini' ? etatExport.message : '');
  const explication =
    etatBase === 'prete' && ouverte !== null ? null : EXPLICATION_EXPORT[etatBase === 'prete' ? 'ouverture' : etatBase];

  function exporter(): void {
    if (ouverte === null || exportActif || deconnexionDecidee.current) return;
    const { porte, fermeId } = ouverte;
    if (echecChargement) setEchecChargement(false);
    const lancer = (m: ModuleExport) => {
      // Écran quitté pendant le chargement, sans hôte : rien ne part.
      if (deconnexionDecidee.current || (!heberge && demonte.current)) return;
      // L'appli reçoit le morceau ici aussi : écran déjà quitté (tap avant le préchargement),
      // l'effet qui le lui donne ne s'exécutera plus ; sans lui, ni bandeau ni arrêt en fin de session.
      surExport?.(m);
      // Le rendu du tap (barre, « Annuler ») passe par l'abonnement, en transition (T15d).
      if (m.exportEnFond.lancer(porte, fermeId)) focusAnnuler.current = true;
    };
    if (exportCharge !== null) {
      lancer(exportCharge);
      return;
    }
    // Tap avant le préchargement au repos : le morceau se charge (quelques ms depuis le précache).
    chargerExport().then(
      (m) => {
        setModuleExport(m);
        lancer(m);
      },
      (e: unknown) => {
        console.error('Export de la ferme impossible', e);
        setEchecChargement(true);
      },
    );
  }

  /** Annule l'export en cours (s'il y en a un) ; résout quand il est bien arrêté, lectures en vol comprises. */
  function arreterExport(): Promise<void> {
    return exportCharge?.exportEnFond.arreter() ?? Promise.resolve();
  }

  // Appel détaché : fetch ne doit pas être invoqué comme méthode d'un autre objet. Premier geste
  // de la déconnexion une fois décidée (confirmée s'il le fallait) : l'export s'arrête là, pas
  // 5 s plus tard quand l'API hors d'atteinte a fini de ne pas répondre.
  const envoyer: typeof fetch = (entree, init) => {
    void arreterExport();
    return fetch(entree, init);
  };
  const [confirmation, setConfirmation] = useState<ConfirmationEnAttente | null>(null);

  /** Montre la confirmation ; résout à la réponse (vrai : se déconnecter quand même). */
  function confirmer(message: string): Promise<boolean> {
    return new Promise((resoudre) => {
      setConfirmation({
        message,
        repondre: (quandMeme) => {
          setConfirmation(null);
          resoudre(quandMeme);
        },
      });
    });
  }

  async function seDeconnecter(): Promise<void> {
    if (deconnexionEnCours) return;
    deconnexionDecidee.current = true;
    setDeconnexionEnCours(true);
    let erreur: string | null = null;
    try {
      // T10n : un archivage de refus encore annulable part maintenant, avant de compter la file
      // d'envoi et de fermer la base (sinon il serait écrit dans une base fermée, ou perdu).
      await vidangeRefus.current?.();
      // Base ouverte par l'appli (T11) : elle compte la file d'envoi. Pas encore lisible (en cours
      // d'ouverture, ou bloquée par un autre onglet) : si la base locale existe, confirmation
      // générique d'abord (null) ; sans base, rien à perdre (0). Effacement : la base est fermée
      // d'abord, puis supprimée sans PowerSync (quelques lignes, aussi hors ligne).
      const issue = await deconnecterAvecConfirmation(session, {
        urlApi: urlApi(),
        fetch: envoyer,
        stockage: stockageNavigateur(),
        effacerBaseLocale: async (utilisateurId) => {
          // Export arrêté AVANT la fermeture : il ne lit plus une base qui se ferme.
          await arreterExport();
          await baseLocale.fermer();
          await effacerDonneesLocales(utilisateurId);
        },
        compterEnAttente: async () => (await baseLocale.compterEnAttente()) ?? ((await baseLocaleExiste(session.utilisateurId)) ? null : 0),
        confirmer,
      });
      if (issue === 'annule') {
        deconnexionDecidee.current = false;
        setDeconnexionEnCours(false);
        return;
      }
    } catch (e) {
      // La session est effacée quand même : on revient à la connexion, en le disant. Effacement
      // noté en attente : repris tout seul par l'écran de connexion, dont le message dit quoi faire.
      if (!effacementsEnAttente(stockageNavigateur()).includes(session.utilisateurId)) {
        erreur = `Données de ce téléphone non effacées : ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    surDeconnecte(erreur);
  }

  // T124b : un sous-écran plein écran couvre la carte de reconnexion ; un bouton posé par-dessus
  // l'ouvre dans une fenêtre, sans fermer le sous-écran ni perdre sa saisie.
  const sousEcran =
    ouverte !== null &&
    (parcellaire !== null ||
      (itinerairesOuverts && itineraires !== null) ||
      EcranEquipe !== null ||
      acces !== null ||
      phyto !== null ||
      fertilisation !== null ||
      EditeurPlacement !== null ||
      EcranImport !== null ||
      motDePasse !== null);
  return (
    <>
      {expiree && surReconnecte !== undefined && !deconnexionEnCours && sousEcran && (
        <ReconnexionFlottante session={session} surReconnecte={surReconnecte} />
      )}
      {expiree && surReconnecte !== undefined && !deconnexionEnCours && !sousEcran && <Reconnexion session={session} surReconnecte={surReconnecte} />}
      {effacementEnAttente && <AlerteOrange>{ALERTE_EFFACEMENT}</AlerteOrange>}
      {refus !== null && <SaisiesRefusees refus={refus} archiver={archiverRefus} vidangeRef={vidangeRefus} />}
      {demandeInitiale !== null && !demandeInitiale.possible && (
        <AlerteOrange>Les données de ce téléphone ne sont pas encore prêtes : touchez l’étape voulue ci-dessous dans un instant.</AlerteOrange>
      )}
      <Carte titre="Ma ferme">
        <Ligne
          nom="Saisons, zones et planches"
          detail="Créer la saison, les tunnels, serres et planches, à la main."
          signe="›"
          couleur="var(--couleur-foret)"
          desactivee={!itinerairesPossibles}
          surTap={() => {
            ouvrirParcellaire('saisons');
          }}
        />
      </Carte>
      {parcellaire !== null && ouverte !== null && (
        <parcellaire.Ecran
          key={ouverte.fermeId}
          porte={ouverte.porte}
          fermeId={ouverte.fermeId}
          section={parcellaire.section}
          gerant={DEMO || gerantDe === ouverte.fermeId}
          surFermer={() => {
            setParcellaire(null);
          }}
          surImporter={() => {
            setParcellaire(null);
            ouvrirImport();
          }}
        />
      )}
      <Carte titre="Récoltes">
        <Ligne
          nom="Récolté sur prévu"
          detail="Par culture, pour la saison"
          signe="›"
          couleur="var(--couleur-foret)"
          desactivee={!itinerairesPossibles}
          surTap={ouvrirRecoltes}
        />
      </Carte>
      {EcranRecoltes !== null && ouverte !== null && (
        <EcranRecoltes
          key={ouverte.fermeId}
          porte={ouverte.porte}
          fermeId={ouverte.fermeId}
          aujourdhui={new Date().toLocaleDateString('sv-SE')}
          surFermer={() => {
            setEcranRecoltes(null);
          }}
        />
      )}
      <Carte titre="Ma façon de cultiver">
        <Ligne
          nom="Mes itinéraires"
          detail="Itinéraires par culture, travaux prévus, types d’intervention"
          signe="›"
          couleur="var(--couleur-foret)"
          desactivee={!itinerairesPossibles}
          surTap={ouvrirItineraires}
        />
      </Carte>
      {itinerairesOuverts && itineraires !== null && ouverte !== null && (
        <itineraires.EcranItineraires
          porte={ouverte.porte}
          fermeId={ouverte.fermeId}
          utilisateurId={session.utilisateurId}
          surFermer={() => {
            setItinerairesOuverts(false);
          }}
        />
      )}
      <Carte titre="Équipe">
        <Ligne
          nom="Équipe de la ferme"
          detail="Les prénoms, avec ou sans compte : à qui attribuer les travaux du jour."
          signe="›"
          couleur="var(--couleur-foret)"
          desactivee={!itinerairesPossibles}
          surTap={ouvrirEquipe}
        />
        {gerantDe !== null && gerantDe === ouverte?.fermeId && (
          <Ligne
            nom="Accès à la ferme"
            detail="Inviter un salarié par un lien, ou lui redonner un mot de passe."
            signe="›"
            couleur="var(--couleur-foret)"
            desactivee={!itinerairesPossibles}
            surTap={ouvrirAcces}
          />
        )}
      </Carte>
      {acces !== null && ouverte !== null && (
        <acces.Ecran
          key={`acces-${ouverte.fermeId}`}
          fermeId={ouverte.fermeId}
          appeler={acces.appeler}
          origine={location.origin}
          surFermer={() => {
            setAcces(null);
          }}
        />
      )}
      {EcranEquipe !== null && ouverte !== null && (
        <EcranEquipe
          key={ouverte.fermeId}
          porte={ouverte.porte}
          fermeId={ouverte.fermeId}
          utilisateurId={session.utilisateurId}
          surFermer={() => {
            setEcranEquipe(null);
          }}
        />
      )}
      <Carte titre="Traitements phyto">
        <Ligne
          nom="Produits phyto"
          detail="Vos produits, leur n° AMM et leur délai avant récolte."
          signe="›"
          couleur="var(--couleur-foret)"
          desactivee={!itinerairesPossibles}
          surTap={() => {
            ouvrirPhyto('produits');
          }}
        />
        <Ligne
          nom="Registre phyto"
          detail="Les traitements de la saison, pour le contrôle. Aussi dans l’export."
          signe="›"
          couleur="var(--couleur-foret)"
          desactivee={!itinerairesPossibles}
          surTap={() => {
            ouvrirPhyto('registre');
          }}
        />
      </Carte>
      {phyto !== null && ouverte !== null && (phyto.ecran === 'produits' ? (
        <phyto.module.EcranProduitsPhyto
          key={ouverte.fermeId}
          porte={ouverte.porte}
          fermeId={ouverte.fermeId}
          surFermer={() => {
            setPhyto(null);
          }}
        />
      ) : (
        <phyto.module.EcranRegistrePhyto
          key={ouverte.fermeId}
          porte={ouverte.porte}
          fermeId={ouverte.fermeId}
          surFermer={() => {
            setPhyto(null);
          }}
        />
      ))}
      <Carte titre="Fertilisation">
        <Ligne
          nom="Produits fertilisants"
          detail="Composts, fumiers, engrais et leur teneur en N, P₂O₅, K₂O."
          signe="›"
          couleur="var(--couleur-foret)"
          desactivee={!itinerairesPossibles}
          surTap={() => {
            ouvrirFertilisation('produits');
          }}
        />
        <Ligne
          nom="Cahier de fertilisation"
          detail="Les unités apportées par planche dans la saison. Aussi dans l’export."
          signe="›"
          couleur="var(--couleur-foret)"
          desactivee={!itinerairesPossibles}
          surTap={() => {
            ouvrirFertilisation('cahier');
          }}
        />
        <Ligne
          nom="Recettes de fertirrigation"
          detail="La solution nutritive des vannes : engrais, taux d’injection, EC et pH."
          signe="›"
          couleur="var(--couleur-foret)"
          desactivee={!itinerairesPossibles}
          surTap={() => {
            ouvrirFertilisation('recettes');
          }}
        />
      </Carte>
      {fertilisation !== null && ouverte !== null && (fertilisation.ecran === 'produits' ? (
        <fertilisation.module.EcranProduitsFertilisants
          key={ouverte.fermeId}
          porte={ouverte.porte}
          fermeId={ouverte.fermeId}
          surFermer={() => {
            setFertilisation(null);
          }}
        />
      ) : fertilisation.ecran === 'recettes' ? (
        <fertilisation.module.EcranRecettesFertirrigation
          key={ouverte.fermeId}
          porte={ouverte.porte}
          fermeId={ouverte.fermeId}
          surFermer={() => {
            setFertilisation(null);
          }}
        />
      ) : (
        <fertilisation.module.EcranCahierFertilisation
          key={ouverte.fermeId}
          porte={ouverte.porte}
          fermeId={ouverte.fermeId}
          surFermer={() => {
            setFertilisation(null);
          }}
        />
      ))}
      <Carte titre="Plan de la ferme">
        <div ref={boutonPlacement}>
          <Ligne
            nom="Placer sur la photo aérienne"
            detail="Serres, bâtiments et planches à leur vraie place, sur la photo IGN. Aussi depuis la vue 3D, « Modifier le plan »."
            signe="›"
            couleur="var(--couleur-foret)"
            desactivee={!itinerairesPossibles}
            surTap={ouvrirPlacement}
          />
        </div>
      </Carte>
      {EditeurPlacement !== null && ouverte !== null && (
        <EditeurPlacement
          key={ouverte.fermeId}
          porte={ouverte.porte}
          fermeId={ouverte.fermeId}
          utilisateurId={session.utilisateurId}
          invitationDemo={DEMO}
          surFermer={() => {
            rendreFocus.current = true;
            setEditeurPlacement(null);
          }}
        />
      )}
      <Carte titre="Mes données">
        <Ligne
          nom="Importer un tableur"
          detail="Parcellaire, cultures, séries ou assolement : CSV ou Excel, même hors ligne."
          signe="↑"
          couleur="var(--couleur-foret)"
          desactivee={!itinerairesPossibles}
          surTap={ouvrirImport}
        />
        <Ligne
          nom="Exporter toute ma ferme"
          detail="Archive ZIP : tout en JSON, et un CSV par table. Sans réseau."
          signe="↓"
          couleur="var(--couleur-encre)"
          desactivee={!exportPossible || enCours || exportActif}
          surTap={exporter}
        />
        {explication !== null && (
          <p style={{ ...PIED_CARTE, fontSize: 15, color: 'var(--couleur-secondaire)' }}>{explication}</p>
        )}
        {etatExport.etape === 'en_cours' && (
          <div ref={pied} style={PIED_CARTE}>
            {etatExport.total > 0 ? (
              <progress style={BARRE} max={etatExport.total} value={etatExport.fait} aria-label="Avancement de l’export" />
            ) : (
              <progress style={BARRE} aria-label="Avancement de l’export" />
            )}
            <BoutonSecondaire onClick={() => void arreterExport()}>
              Annuler
            </BoutonSecondaire>
          </div>
        )}
        {/* Une seule zone d'annonce, toujours présente : seul son texte change (lecteurs d'écran). */}
        <p role="status" style={annonce === '' ? undefined : { ...PIED_CARTE, overflowWrap: 'anywhere' }}>
          {annonce}
        </p>
      </Carte>
      {EcranImport !== null && ouverte !== null && (
        <EcranImport
          porte={ouverte.porte}
          fermeId={ouverte.fermeId}
          surFermer={() => {
            setEcranImport(null);
          }}
        />
      )}
      {(etatExport.etape === 'echec' || echecChargement) && <AlerteOrange>L’export n’a pas pu se faire. Réessayez ; si cela recommence, signalez-le.</AlerteOrange>}

      {/* T40 : installer l'appli sur ce téléphone (rien si elle l'est déjà, ou si c'est impossible). */}
      <CarteInstallation />

      <Carte titre="Apparence" idTitre={idApparence}>
        <Apparence idTitre={idApparence} />
      </Carte>

      {!sansDeconnexion && (
        <div style={CARTE}>
          <Ligne
            nom="Changer mon mot de passe"
            detail="Vos autres téléphones devront se reconnecter."
            signe="›"
            couleur="var(--couleur-foret)"
            desactivee={deconnexionEnCours || expiree}
            surTap={ouvrirMotDePasse}
          />
          <Ligne
            nom="Se déconnecter"
            detail={`${session.email} · efface les données de ce téléphone`}
            signe=""
            couleur="var(--couleur-texte-orange)"
            desactivee={deconnexionEnCours}
            surTap={() => void seDeconnecter()}
          />
        </div>
      )}
      {motDePasse !== null && (
        <motDePasse.Ecran
          appeler={motDePasse.appeler}
          surSession={surSessionNeuve}
          surFermer={() => {
            setMotDePasse(null);
          }}
        />
      )}
      {confirmation !== null && (
        <Confirmation
          testId="confirmation-deconnexion"
          titre="Se déconnecter ?"
          message={confirmation.message}
          libelleConfirmer="Se déconnecter quand même"
          surConfirmer={() => {
            confirmation.repondre(true);
          }}
          surAnnuler={() => {
            confirmation.repondre(false);
          }}
        />
      )}
    </>
  );
}
