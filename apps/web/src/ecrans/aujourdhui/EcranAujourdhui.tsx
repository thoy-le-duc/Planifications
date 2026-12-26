/**
 * Écran « Aujourd'hui » (T13, maquettes Main et Saisie) : le semainier de la semaine, en retard
 * d'abord ; « Fait » en un geste ; une récolte en trois gestes ; « Annuler » 10 s, puis depuis
 * l'historique. Contrat : ./test/contrat.ts (section « Écran (DOM) »).
 *
 * Chargé à la demande par App ; reçoit la porte (jamais PowerSync). Tout marche hors ligne : les
 * saisies vont dans la base du téléphone et partent avec la synchro. L'écran suit la base : une
 * saisie arrivée d'un autre téléphone s'y voit.
 *
 * T13d : au lancement, l'instantané de la dernière journée dessinée (./instantane.ts) s'affiche
 * tout de suite, puis la journée relue le remplace et devient le nouvel instantané. Rien n'est
 * écrit depuis l'instantané : « Fait » y passe par une lecture ciblée de la tâche dans la base.
 *
 * T13g : l'instantané s'affiche AVANT l'ouverture de la base (porte encore absente), en lecture
 * seule (boutons des cartes inactifs), s'il est de la dernière ferme montrée à cet utilisateur,
 * notée par la ferme active (src/donnees/ferme-memorisee.ts). La ferme connue, l'écran reste le
 * même si c'est celle-là, sinon il repart de zéro sur la vraie ferme (l'instantané de l'autre n'est plus montré). Les
 * « Fait » tapés à la suite passent en file : chacun masqué au tap, écrit dans l'ordre, chacun
 * avec sa vérification.
 *
 * T13l : aucun geste n'est ignoré en silence pendant la file. Le bandeau « Annuler » d'un « Fait »
 * en file paraît dès le tap ; « Annuler » (bandeau ou historique) passe dans la file, derrière la
 * saisie qu'il annule. « Enregistrer » (changer la date) et « Valider » (récolte) sont inactifs tant que
 * la file tourne, puis se réactivent : le dialogue reste ouvert, rien de tapé n'est perdu.
 *
 * T13k (Q26) : « Fait » est actif dès l'instantané, avant la base. La carte part au tap, le « Fait »
 * entre dans la file, qui attend la porte ; la porte venue, chacun à son tour : lecture ciblée,
 * puis écriture vérifiée (DejaFait), comme sur l'instantané base ouverte. « Peser » et l'historique
 * restent inactifs avant la base. Un écran par utilisateur et par ferme (`key`) : si la vraie ferme
 * ou l'utilisateur n'est pas celui de l'instantané, l'écran est remplacé, les « Fait » en attente
 * sont abandonnés (rien n'est écrit, sur aucune ferme) et un message, gardé par EcranAujourdhui (il
 * survit au remplacement), dit combien n'ont pas été enregistrés, sans nommer de culture. Appli
 * fermée (ou onglet quitté) avant la base : le nombre en attente est noté avec l'instantané
 * (`noterFaitsEnAttente`), le lancement suivant le dit de la même façon.
 *
 * T52 : « Traitement » ouvre la saisie d'un traitement phyto (./traitement/, chargée au tap). Une
 * fois la journée relue (jamais avant : le premier affichage garde son budget), les traitements
 * qui peuvent interdire une récolte sont suivis (./dar.ts) : une carte de début de récolte ou une
 * récolte sur un emplacement sous délai avant récolte montre l'alerte, et la récolte demande une
 * confirmation (Recolte.tsx).
 *
 * T60 : consignes par ouvrier (./equipe/, chargées une fois la journée relue, comme ./dar.ts) :
 * « Mes travaux » / « Tous » (équipier : « Mes travaux » d'abord), prénoms sur les cartes
 * attribuées, « Attribuer » et appui long sur une carte (gérant), « Fiche du jour ».
 */
import { useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { chargeSemaine, type EtapeRealisee, type UniteRecolte } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';
import { commencerEcriture } from '../../donnees/ecritures-en-cours.ts';
import { allerVers, Bandeau as BandeauDemarrer, BOUTON_ETAPE, EtatVide, useDemarrage } from '../demarrer/BandeauDemarrer.tsx';
import { lireFermeMontree } from '../../donnees/ferme-memorisee.ts';
import './aujourdhui.css';
import { useAppuiLong } from './appui-long.ts';
import { changerModeEquipe, modeEquipeDe, type ModeEquipe } from './cache.ts';
import type { Equipe } from './equipe/donnees.ts';
import { changerMasques, deplierTout, estMasquee as estMasqueeDans, journeeEnCache, marquerEcriture, masquesDe, retenirRelecture, suivreJournee, suivreMasques, toutVoirDe, type Masque, type Masques } from './cache.ts';
import {
  capitale,
  ETAPES_FAITES,
  lireTacheCiblee,
  nomCulture,
  quantiteAvecUnite,
  seriesProposees,
  texteCharge,
  texteDuree,
  type Culture,
  type CultureRecoltee,
  type EntreeHistorique,
  type EvenementLu,
  type Journee,
  type TacheJour,
} from './calculs.ts';
import { useFocusDuDialogue } from './dialogue.ts';
import { lireEnPlace } from './en-place.ts';
import { jourDuTelephone } from './jour.ts';
import { BoutonIrrigation } from './BoutonIrrigation.tsx';
import { BoutonFertilisation } from './BoutonFertilisation.tsx';
import { BoutonSerres } from './BoutonSerres.tsx';
import type { ProprietesBandeauInstallation } from '../../installation/BandeauInstallation.tsx';
import { annulerSaisie, changerDate, DejaFait, marquerFait, marquerTravailFait, noterRecolte, SaisiePlusEnVigueur, type ContexteEcriture } from './ecritures.ts';
import { garderInstantane, lireFaitsEnAttente, lireInstantane, noterFaitsEnAttente, remettreDansInstantane, retirerDeInstantane, stockageParDefaut, type CarteRetiree, type StockageInstantane, type VueJournee } from './instantane.ts';
import { IconeCoche, IconePanier, Recolte } from './Recolte.tsx';
import type { TraitementsDar } from './dar.ts';
import type { ProprietesSaisieTraitement } from './traitement/index.ts';

/** T52 : le suivi des délais avant récolte, chargé une fois la journée relue (morceau à part). */
const chargerDar = () => import('./dar.ts');
/** T162 : la question sur une quantité étonnante, chargée avec la culture du pavé. */
const chargerQuantite = () => import('./quantite.ts');
type AlerteDar = Awaited<ReturnType<typeof chargerDar>>['alerteRecolte'];

/** T52 : la saisie d'un traitement, chargée au tap (morceau à part). */
const chargerTraitement = () => import('./traitement/index.ts');
type SaisieTraitementChargee = (p: ProprietesSaisieTraitement) => ReactNode;

/** T60 : les consignes de l'équipe, chargées une fois la journée relue (morceau à part). */
const chargerConsignes = () => import('./equipe/index.ts');
type ModuleConsignes = Awaited<ReturnType<typeof chargerConsignes>>;
import { libelleEvenement, nomDeLaCulture, tachesDeLEcran, travauxVus, vueCarte, vuesHistorique, type CarteVue, type SaisieVue } from './vues.ts';

export interface ProprietesEcranAujourdhui {
  /**
   * T13g : null tant que la base s'ouvre ; l'écran montre alors, en lecture seule, l'instantané
   * de la dernière ferme montrée (avec `utilisateurId`), ou dit que la base s'ouvre.
   */
  readonly porte: PorteDonnees | null;
  /** Ferme ouverte ; null tant que la base s'ouvre. */
  readonly fermeId: string | null;
  /** Jour du téléphone, 'AAAA-MM-JJ' ; par défaut celui de l'horloge du téléphone. */
  readonly aujourdhui?: () => string;
  /** T58 : instant présent (rappel du soir des serres, état des serres) ; par défaut l'horloge du téléphone. */
  readonly maintenant?: () => Date;
  /** T13d : utilisateur connecté (session) ; sans lui, aucun instantané n'est lu ni gardé. */
  readonly utilisateurId?: string;
  /** T13d : où garder l'instantané de la journée (défaut : localStorage). */
  readonly stockage?: StockageInstantane;
  /**
   * T49 : change d'onglet (App). Avec lui, une ferme sans série voit le bandeau « Démarrer votre
   * ferme » et un état vide qui mène à la prochaine étape ; sans lui, comme avant.
   */
  readonly surOnglet?: (onglet: 'ferme' | 'planches') => void;
  /**
   * T61 : un tap sur l'outil d'une consigne (« Grelinette — hangar, mur nord », fiche du jour) :
   * l'appli ouvre la 3D, le lieu de rangement et la planche surlignés. Sans elle, rien ne se passe.
   */
  readonly surMontrerRangement?: (cible: { readonly outilId: string; readonly cle: string; readonly plancheId: string | null }) => void;
}

/** Marque de performance posée quand les tâches (ou « rien à faire ») sont dessinées. */
export const MARQUE_AUJOURDHUI_AFFICHE = 'planif:aujourdhui-affiche';

/**
 * Tâches dessinées par groupe avant « Voir les autres » : l'écran s'affiche vite même quand des
 * séries anciennes, jamais marquées faites, traînent en retard par centaines.
 */
export const TACHES_PAR_GROUPE = 25;

/**
 * T13d : cartes du premier dessin à l'ouverture de l'écran (un écran de téléphone et un peu plus) ;
 * les autres suivent aussitôt, en tâche de fond (interruptible). Au lancement à froid, les tâches
 * du haut de l'écran se montrent sans attendre la mise en page de toute la liste.
 */
const CARTES_PREMIER_DESSIN = 8;

/** Saisies de l'historique dessinées avant « Voir les autres » (une grosse journée de récolte). */
const SAISIES_HISTORIQUE = 20;
const AUCUNE_SAISIE: readonly EntreeHistorique[] = [];
const AUCUNE_VUE: readonly SaisieVue[] = [];

/** Durée d'affichage du bouton « Annuler » après une saisie. */
export const DELAI_ANNULATION_MS = 10_000;

/**
 * Saisie de l'historique dont la série ou la campagne est supprimée : le serveur refuserait sa
 * correction ou son annulation (culture supprimée), le téléphone ne les propose pas.
 */
export const TEXTE_CULTURE_RETIREE = 'Culture retirée : correction impossible depuis le téléphone';

/** T13l : pourquoi « Enregistrer » ou « Valider » attend (file des saisies). */
const TEXTE_FILE = 'Saisies précédentes en cours d’enregistrement…';

/** T13l : refus de la garde des remplacements (SaisiePlusEnVigueur), dit comme un « déjà fait ». */
const AVIS_PLUS_EN_VIGUEUR = 'Saisie déjà annulée ou corrigée ailleurs : rien de plus n’est enregistré.';

/**
 * T13k : « Fait » tapés avant la base sans écriture sûre (autre ferme, autre compte, appli fermée
 * avant la fin de leur tour : « peut-être »). Sans nom de culture : un autre compte peut le lire.
 */
export function texteFaitsAbandonnes(n: number): string {
  return `${n === 1 ? '1 « Fait » tapé' : `${String(n)} « Fait » tapés`} avant l’ouverture ${n === 1 ? 'n’a' : 'n’ont'} peut-être pas été ${n === 1 ? 'enregistré' : 'enregistrés'} : vérifiez la liste.`;
}

/** Jour du téléphone, 'AAAA-MM-JJ' (heure locale, pas UTC) : ./jour.ts, partagé avec la saisie d'un traitement. */
export { jourDuTelephone };

/** Saisie que le bandeau permet d'annuler. */
interface Annulable {
  /** T13l : null tant que la saisie attend son tour dans la file (bandeau montré dès le tap). */
  readonly evenement: EvenementLu | null;
  /** T13l : l'événement une fois écrit (null : rien d'écrit) ; « Annuler » l'attend à son tour. */
  readonly ecrite: Promise<EvenementLu | null>;
  /** T13l : « Annuler » touché, l'annulation attend son tour dans la file (bouton inactif). */
  readonly demandee: boolean;
  readonly titre: string;
  readonly texte: string;
  /** Distingue deux saisies successives (le compte à rebours repart). */
  readonly numero: number;
}

type Dialogue =
  /** `cle` : tâche de début de récolte touchée sur l'instantané (sa culture vient de la journée relue). */
  | { readonly sorte: 'recolte'; readonly culture: Culture | null; readonly cle: string | null }
  | { readonly sorte: 'date'; readonly entree: EntreeHistorique; readonly max: string }
  | null;

function texteRetard(jours: number): string {
  return jours === 1 ? '1 jour de retard' : `${String(jours)} jours de retard`;
}

// ── Carte de tâche (maquette Main) ───────────────────────────────────────────────────────────

interface ProprietesCarte {
  readonly carte: CarteVue;
  /** T13g : base pas encore ouverte : « Peser » inactif (T13k : « Fait » reste actif, en file). */
  readonly inactive: boolean;
  readonly surFait: (cle: string) => void;
  readonly surPeser: (cle: string) => void;
  /** T52 : alerte de délai avant récolte d'une carte de début de récolte, ou null. */
  readonly alerte?: string | null;
  /** T60 : prénoms des personnes à qui le travail est attribué, ou null. */
  readonly qui?: string | null;
}

/** Petite horloge du temps estimé et de la charge de la semaine. */
function IconeHorloge() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function CarteTache({ carte: c, inactive, surFait, surPeser, alerte = null, qui = null }: ProprietesCarte) {
  return (
    <li data-testid="tache" data-cle={c.cle} data-retard={c.retard ? 'oui' : 'non'} className={c.travail ? 'auj-tache auj-tache-travail' : 'auj-tache'}>
      <span data-testid="bande-famille" aria-hidden="true" className={`auj-bande auj-bande-${c.bande}`} />
      <div className="auj-tache-corps">
        <span data-testid="surtitre" className="auj-tache-verbe">
          {c.surtitre}
        </span>
        <span className="auj-tache-titre">{c.titre}</span>
        <span className="auj-tache-detail">{c.detail}</span>
        {alerte !== null && (
          <span data-testid="alerte-dar" className="auj-alerte-dar">
            {alerte}
          </span>
        )}
        {qui !== null && (
          <span data-testid="attribue-a" className="auj-attribue-a">
            {qui}
          </span>
        )}
        {(c.codes !== null || c.retard || c.minutes !== null) && (
          <span className="auj-tache-pied">
            {c.codes !== null && <span className="auj-code">{c.codes}</span>}
            {c.minutes !== null && (
              <span className="auj-temps">
                <IconeHorloge />
                <span data-testid="temps-estime">{texteDuree(c.minutes)}</span>
              </span>
            )}
            {c.retard && <span className="auj-retard">{texteRetard(c.joursRetard)}</span>}
          </span>
        )}
      </div>
      {c.peser ? (
        <button
          type="button"
          aria-label={c.action}
          className="auj-action auj-action-peser"
          disabled={inactive}
          onClick={() => {
            surPeser(c.cle);
          }}
        >
          <IconePanier />
          Peser
        </button>
      ) : (
        <button
          type="button"
          aria-label={c.action}
          className="auj-action auj-action-fait"
          onClick={() => {
            surFait(c.cle);
          }}
        >
          <IconeCoche taille={28} />
          Fait
        </button>
      )}
    </li>
  );
}

// ── Historique ───────────────────────────────────────────────────────────────────────────────

interface ProprietesHistorique {
  readonly id: string;
  readonly entrees: readonly EntreeHistorique[];
  /**
   * T13d : saisies de l'instantané, montrées tant que la journée relue n'est pas là (`entrees`
   * vide) ; leurs boutons attendent la journée relue (rien n'est écrit depuis l'instantané).
   */
  readonly instantane: { readonly vues: readonly SaisieVue[]; readonly total: number } | null;
  /**
   * T13t, T13u : « Fait » écrits depuis l'instantané (lignes provisoires), en tête, boutons
   * inactifs, jusqu'à ce que l'historique dessiné les contienne : jamais retirés avant, même si
   * une journée relue arrive sans eux (lue avant leur écriture). `surContenues` : ceux que
   * l'historique dessiné contient désormais (ils ne servent plus).
   */
  readonly provisoires: readonly EntreeHistorique[];
  readonly surContenues: (ids: readonly string[]) => void;
  /**
   * Saisie qui doit recevoir le focus (T13c, après « Changer la date ») : sa correction, une fois
   * la journée relue. Absente de l'historique, le focus va au titre de l'historique.
   */
  readonly focus: string | null;
  /** Le focus a été placé : il ne sera plus jamais repris (une seule fois, T13c). */
  readonly surFocusPlace: () => void;
  readonly aujourdhui: string;
  /** T13l : saisies dont l'annulation est en file ou écrite (« Annuler », « Changer la date » inactifs). */
  readonly enAnnulation: ReadonlySet<string>;
  readonly surAnnuler: (e: EntreeHistorique) => void;
  readonly surChangerDate: (e: EntreeHistorique) => void;
}

function Historique({ id, entrees, instantane, provisoires, surContenues, focus, surFocusPlace, aujourdhui, enAnnulation, surAnnuler, surChangerDate }: ProprietesHistorique) {
  const idTitre = useId();
  const [tout, setTout] = useState(false);
  // Dessinées en tâche de fond (interruptible) : l'historique, en bas de l'écran, ne retarde ni
  // l'affichage des tâches ni un tap sur un autre onglet.
  const differees = useDeferredValue(entrees, AUCUNE_SAISIE);
  const vuesInstantane = useDeferredValue(instantane?.vues ?? AUCUNE_VUE, AUCUNE_VUE);
  const montrees = useMemo(() => (tout ? differees : differees.slice(0, SAISIES_HISTORIQUE)), [tout, differees]);
  // Lignes provisoires : celles que l'historique dessiné (instantané, ou journée relue différée)
  // ne contient pas encore.
  const dessinees = useMemo(() => (instantane !== null ? null : new Set(differees.map((h) => h.evenement.id))), [instantane, differees]);
  const enTete = useMemo(() => provisoires.filter((h) => dessinees?.has(h.evenement.id) !== true), [provisoires, dessinees]);
  const contenues = provisoires.length - enTete.length;
  useEffect(() => {
    if (contenues > 0 && dessinees !== null) surContenues(provisoires.filter((h) => dessinees.has(h.evenement.id)).map((h) => h.evenement.id));
  }, [contenues, dessinees, provisoires, surContenues]);
  const lignes = useMemo(
    () => [
      ...vuesHistorique(enTete, aujourdhui).map((vue) => ({ vue, entree: null })),
      ...(instantane !== null
        ? vuesInstantane.map((vue) => ({ vue, entree: null }))
        : vuesHistorique(montrees, aujourdhui).map((vue, i) => ({ vue, entree: montrees[i] ?? null }))),
    ],
    [enTete, instantane, vuesInstantane, montrees, aujourdhui],
  );
  const idsEntrees = useMemo(() => new Set(entrees.map((h) => h.evenement.id)), [entrees]);
  const total = instantane !== null ? instantane.total + enTete.length : entrees.length + provisoires.filter((h) => !idsEntrees.has(h.evenement.id)).length;
  const autres = (instantane !== null ? instantane.total + enTete.length : differees.length + enTete.length) - lignes.length;
  const section = useRef<HTMLElement>(null);
  const titre = useRef<HTMLHeadingElement>(null);
  // Focus placé UNE fois, à la première journée relue après la correction, puis oublié
  // (`surFocusPlace`) : une relecture suivante (synchro) ne le reprend jamais, la page ne saute
  // pas sous le pouce.
  useEffect(() => {
    if (focus === null) return;
    const s = section.current;
    if (s === null) return;
    const actif = document.activeElement;
    // Le focus est déjà ailleurs, hors de l'historique (autre geste) : on le laisse.
    if (actif !== null && actif !== document.body && !s.contains(actif)) {
      surFocusPlace();
      return;
    }
    const entree = [...s.querySelectorAll<HTMLElement>('[data-testid="saisie-historique"]')].find((li) => li.dataset.evenement === focus);
    if (entree === undefined && differees !== entrees && entrees.some((h) => h.evenement.id === focus)) return; // pas encore dessinée
    if (entree?.contains(actif) !== true) (entree?.querySelector<HTMLElement>('button') ?? titre.current)?.focus();
    surFocusPlace();
  }, [focus, entrees, differees, lignes, surFocusPlace]);
  return (
    <section ref={section} id={id} aria-labelledby={idTitre} className="auj-historique">
      <div className="auj-historique-tete">
        <h2 ref={titre} id={idTitre} tabIndex={-1} className="auj-groupe">
          Historique
        </h2>
        <span className="auj-historique-compte">
          {total} {total > 1 ? 'saisies' : 'saisie'} · 7 jours
        </span>
      </div>
      {total === 0 ? (
        <p className="auj-historique-vide">Aucune saisie ces 7 derniers jours.</p>
      ) : (
        <ul>
          {lignes.map(({ vue: v, entree: h }) => (
            <li key={v.id} data-testid="saisie-historique" data-evenement={v.id} data-type={v.type} className="auj-entree">
              <div className="auj-entree-texte">
                <span className="auj-entree-quoi">{v.quoi}</span>
                <span className="auj-entree-culture">{v.culture}</span>
                <span className="auj-entree-quand">{v.quand}</span>
              </div>
              {v.retiree ? (
                <p className="auj-entree-retiree">{TEXTE_CULTURE_RETIREE}</p>
              ) : (
                <div className="auj-entree-actions">
                  <button
                    type="button"
                    aria-label={`Changer la date : ${v.nom}`}
                    className="auj-bouton-secondaire"
                    // T13l : saisie en annulation : sa date ne change plus (la chaîne revivrait).
                    disabled={h === null || enAnnulation.has(v.id)}
                    onClick={() => {
                      if (h !== null) surChangerDate(h);
                    }}
                  >
                    Changer la date
                  </button>
                  <button
                    type="button"
                    aria-label={`Annuler : ${v.nom}`}
                    className="auj-bouton-secondaire"
                    disabled={h === null || enAnnulation.has(v.id)}
                    onClick={() => {
                      if (h !== null) surAnnuler(h);
                    }}
                  >
                    Annuler
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {autres > 0 && (
        <button
          type="button"
          className="auj-bouton-secondaire"
          onClick={() => {
            setTout(true);
          }}
        >
          Voir les {autres} autres saisies
        </button>
      )}
    </section>
  );
}

// ── Changer la date ──────────────────────────────────────────────────────────────────────────

interface ProprietesChangerDate {
  readonly entree: EntreeHistorique;
  readonly aujourdhui: string;
  /** T13l : des saisies s'écrivent encore : « Enregistrer » attend, inactif, et dit pourquoi. */
  readonly occupe: boolean;
  /** T13l : la saisie est en annulation (ou annulée) : sa date ne change plus. */
  readonly enAnnulation: boolean;
  readonly surEnregistrer: (date: string) => void;
  readonly surFermer: () => void;
}

function ChangerDate({ entree, aujourdhui, occupe, enAnnulation, surEnregistrer, surFermer }: ProprietesChangerDate) {
  const [date, setDate] = useState(entree.evenement.date);
  const idChamp = useId();
  const idRaison = useId();
  const raison = enAnnulation ? 'Cette saisie est en cours d’annulation : sa date ne peut plus changer.' : occupe ? TEXTE_FILE : null;
  const champ = useRef<HTMLInputElement>(null);
  const garderFocus = useFocusDuDialogue();
  useEffect(() => {
    champ.current?.focus();
  }, []);
  const valide = /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= aujourdhui;
  return (
    <div
      className="auj-voile"
      onKeyDown={(e) => {
        if (e.key === 'Escape') surFermer();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Changer la date" className="auj-feuille" onKeyDown={garderFocus}>
        <h2 className="auj-feuille-titre">Changer la date</h2>
        <p className="auj-feuille-texte">
          {libelleEvenement(entree.evenement)} · {nomDeLaCulture(entree)}
        </p>
        <label htmlFor={idChamp} className="auj-champ-libelle">
          Date
        </label>
        <input
          ref={champ}
          id={idChamp}
          type="date"
          className="auj-champ"
          value={date}
          max={aujourdhui}
          onChange={(e) => {
            setDate(e.target.value);
          }}
        />
        <button
          type="button"
          className="auj-bouton-principal"
          disabled={!valide || raison !== null}
          aria-describedby={raison === null ? undefined : idRaison}
          onClick={() => {
            if (!valide || raison !== null) return;
            if (date === entree.evenement.date) surFermer();
            else surEnregistrer(date);
          }}
        >
          Enregistrer
        </button>
        {raison !== null && (
          <p id={idRaison} className="auj-feuille-texte">
            {raison}
          </p>
        )}
        <button type="button" className="auj-bouton-secondaire" onClick={surFermer}>
          Retour
        </button>
      </div>
    </div>
  );
}

// ── Écran ────────────────────────────────────────────────────────────────────────────────────

/** Événement tel qu'il vient d'être écrit (pour « Annuler » sans relire la base). */
function evenementEcrit(id: string, culture: CultureRecoltee, date: string, detail: EvenementLu['detail']): EvenementLu {
  return {
    id,
    date,
    horodatage: new Date().toISOString(),
    serieId: culture.cible?.sorte === 'serie' ? culture.cible.serieId : null,
    campagneId: culture.cible?.sorte === 'campagne' ? culture.cible.campagneId : null,
    remplaceSorte: null,
    remplaceEvenementId: null,
    detail,
  };
}

/** Ce que dit le bandeau « Annuler » d'un « Fait » (étape ou travail prévu) ; null : rien à écrire. */
function bandeauFait(t: TacheJour): { readonly titre: string; readonly texte: string } | null {
  const tache = t.tache;
  if (tache.etape === 'debut_recolte') return null;
  return { titre: `Fait · ${tache.etape === 'travail' ? capitale(tache.travail.type) : ETAPES_FAITES[tache.etape]}`, texte: nomCulture(t.culture) };
}

/** « Fait » écrit : l'événement et ce qu'en dit le bandeau. */
interface FaitEcrit {
  readonly evenement: EvenementLu;
  readonly titre: string;
  readonly texte: string;
}

/*
 * Tâche masquée (cache.ts) : écriture en cours, ou journée affichée qui n'a pas relu la culture
 * depuis la fin de l'écriture (elle n'a pas pu voir le réalisé, T13e, T13f). T13c : une journée
 * qui l'a relue lève le masque ; une tâche revenue (réalisé annulé depuis un autre téléphone) se
 * marque faite de nouveau. Sur l'instantané (aucune journée lue), le masque tient. Les masques
 * vivent dans le cache, pas dans l'écran : ils tiennent à un changement d'onglet (T13f).
 */

/** Ce que l'écran dessine de la journée relue (tâches masquées retirées) : c'est aussi l'instantané gardé. */
/** `garder` (T60, « Mes travaux ») : seules les tâches qu'il garde ; absent, toutes. */
function vueDeJournee(journee: Journee, masquees: Masques, toutVoir: boolean, garder?: (cle: string) => boolean): VueJournee {
  const taches = tachesDeLEcran(journee.taches.filter((t) => !estMasqueeDans(masquees, journee, t.cle) && (garder === undefined || garder(t.cle))));
  const enRetard = taches.filter((t) => t.tache.enRetard);
  const semaine = taches.filter((t) => !t.tache.enRetard);
  const groupe = (liste: readonly TacheJour[]) => (toutVoir ? liste : liste.slice(0, TACHES_PAR_GROUPE));
  return {
    semaine: journee.semaine,
    taches: [...groupe(enRetard), ...groupe(semaine)].map((t) => vueCarte(t, journee.aujourdhui)),
    retard: enRetard.length,
    cetteSemaine: semaine.length,
    recoltes: journee.recoltesEnCours.length,
    // Charge de la semaine (T22) : le cœur additionne les temps estimés des tâches affichées.
    charge: chargeSemaine(taches.map((t) => t.tache)),
    historique: vuesHistorique(journee.historique.slice(0, SAISIES_HISTORIQUE), journee.aujourdhui),
    saisies: journee.historique.length,
  };
}

/** L'instantané, moins les tâches marquées faites depuis son affichage. */
function vueDeInstantane(instantane: VueJournee, masquees: Masques): VueJournee {
  if (masquees.size === 0) return instantane;
  const faites = instantane.taches.filter((c) => estMasqueeDans(masquees, null, c.cle));
  if (faites.length === 0) return instantane;
  return {
    ...instantane,
    taches: instantane.taches.filter((c) => !faites.includes(c)),
    retard: Math.max(0, instantane.retard - faites.filter((c) => c.retard).length),
    cetteSemaine: Math.max(0, instantane.cetteSemaine - faites.filter((c) => !c.retard).length),
    charge: Math.max(0, instantane.charge - faites.reduce((n, c) => n + (c.travail ? (c.minutes ?? 0) : 0), 0)),
  };
}

/** Délai avant de garder l'instantané d'une journée relue : les relectures en rafale n'en gardent qu'un. */
const DELAI_INSTANTANE_MS = 300;

const AUCUN_MASQUE: Masques = new Map();
const sansMasques = () => () => undefined;

/**
 * T40 : le bandeau « Installer l'appli », dans le morceau de l'installation chargé à la demande
 * (src/installation/index.ts) : ni ce morceau ni ses dépendances statiques ne s'alourdissent.
 */
function BandeauInstallation(p: ProprietesBandeauInstallation) {
  const [Bandeau, setBandeau] = useState<((p: ProprietesBandeauInstallation) => ReactNode) | null>(null);
  useEffect(() => {
    let actif = true;
    import('../../installation/index.ts').then(
      (m) => {
        if (actif) setBandeau(() => m.BandeauInstallation);
      },
      () => undefined,
    );
    return () => {
      actif = false;
    };
  }, []);
  return Bandeau === null ? null : <Bandeau {...p} />;
}

/** T13k : message des « Fait » d'avant la base abandonnés (0 : rien). */
function MessageAbandon({ nombre }: { readonly nombre: number }) {
  return nombre > 0 ? (
    <p role="status" className="auj-avis">
      {texteFaitsAbandonnes(nombre)}
    </p>
  ) : null;
}

type EtapesDemarrage = NonNullable<ReturnType<typeof useDemarrage>>['etapes'];
/** T49 : l'étape où mène l'état vide : la saison, les planches, puis la série (les itinéraires sont facultatifs). */
function etapeVide(etapes: EtapesDemarrage): 'saison' | 'planches' | 'serie' {
  const e = etapes.find((x) => !x.faite && x.cle !== 'itineraires');
  return e === undefined || e.cle === 'itineraires' ? 'serie' : e.cle;
}
const cibleVide = (etapes: EtapesDemarrage) => ({ saison: 'saisons', planches: 'zones', serie: 'serie' } as const)[etapeVide(etapes)];

/** Ce qu'on dit tant que la base s'ouvre et qu'aucun instantané n'est à montrer. */
function Ouverture({ abandonnes }: { readonly abandonnes: number }) {
  return (
    <div data-testid="aujourdhui" className="auj">
      <MessageAbandon nombre={abandonnes} />
      <p className="attente">Ouverture des données de ce téléphone…</p>
    </div>
  );
}

/**
 * T13g : l'écran sur la ferme ouverte ; tant que la base s'ouvre (`porte` null), sur la dernière
 * ferme montrée à cet utilisateur sur ce téléphone (sans elle, rien n'est montré). Un écran par
 * utilisateur et par ferme (`key`) : ni masques ni instantané ne passent de l'une à l'autre.
 */
export function EcranAujourdhui(p: ProprietesEcranAujourdhui) {
  const { porte, utilisateurId } = p;
  // T13d : où l'instantané est gardé ; sans utilisateur, aucun instantané n'est lu ni gardé.
  const [stockageDonne] = useState(() => p.stockage ?? stockageParDefaut());
  const stockage = utilisateurId === undefined ? null : stockageDonne;
  // T13k : « Fait » d'avant la base abandonnés ; gardé ici, le message survit au remplacement de
  // l'écran (autre ferme, autre utilisateur).
  const [abandonnes, setAbandonnes] = useState(0);
  // Le plus grand nombre, pas la somme : un même abandon peut être dit deux fois, par l'écran
  // remplacé (au démontage) et par le nouvel écran du même utilisateur (note de l'instantané).
  const surAbandon = useCallback((n: number) => {
    setAbandonnes((a) => Math.max(a, n));
  }, []);
  const oublierAbandon = useCallback(() => {
    setAbandonnes(0);
  }, []);
  const fermeId = porte !== null ? p.fermeId : utilisateurId === undefined || stockage === null ? null : lireFermeMontree(stockage, utilisateurId);
  if (fermeId === null) return <Ouverture abandonnes={abandonnes} />;
  return (
    <Ecran
      key={`${utilisateurId ?? ''}|${fermeId}`}
      {...p}
      porte={porte}
      fermeId={fermeId}
      stockage={stockage}
      abandonnes={abandonnes}
      surAbandon={surAbandon}
      oublierAbandon={oublierAbandon}
    />
  );
}

interface ProprietesEcran extends Omit<ProprietesEcranAujourdhui, 'fermeId' | 'stockage'> {
  readonly fermeId: string;
  readonly stockage: StockageInstantane | null;
  /** T13k : « Fait » d'avant la base abandonnés, à dire (0 : rien). */
  readonly abandonnes: number;
  /** T13k : `n` « Fait » d'avant la base ne seront jamais écrits. */
  readonly surAbandon: (n: number) => void;
  /** T13k : le message d'abandon a été vu (nouveau geste). */
  readonly oublierAbandon: () => void;
}

/** Attente de la porte par la file (T13k) : rendue avec la porte, ou null si l'écran est remplacé. */
interface AttentePorte {
  readonly promesse: Promise<PorteDonnees | null>;
  readonly rendre: (porte: PorteDonnees | null) => void;
}

function nouvelleAttente(): AttentePorte {
  let rendre: (porte: PorteDonnees | null) => void = () => undefined;
  const promesse = new Promise<PorteDonnees | null>((r) => {
    rendre = r;
  });
  return { promesse, rendre };
}

/** T58 : l'horloge du téléphone, une seule fonction (le rappel des serres ne se réabonne pas à chaque rendu). */
const horlogeDuTelephone = (): Date => new Date();

function Ecran({ porte, fermeId, aujourdhui: jourDonne, maintenant = horlogeDuTelephone, utilisateurId, stockage, abandonnes, surAbandon, oublierAbandon, surOnglet, surMontrerRangement }: ProprietesEcran) {
  // T49 : parcours guidé d'une ferme qui démarre (lu après l'affichage, seulement si l'appli sait changer d'onglet).
  const demarrage = useDemarrage(porte, fermeId, surOnglet !== undefined);
  /** Jour du téléphone maintenant (relu à chaque écriture : l'écran peut rester ouvert à minuit). */
  const jourCourant = () => (jourDonne ?? jourDuTelephone)();
  const [jour, setJour] = useState(jourCourant);
  const [lue, setLue] = useState<Journee | null>(() => (porte === null ? null : journeeEnCache(porte, fermeId, jour)));
  // Journée du jour affiché : celle lue, sinon celle du cache (changement de jour). Base pas
  // encore ouverte (T13g) : aucune.
  const journee = porte === null ? null : lue !== null && lue.aujourdhui === jour ? lue : journeeEnCache(porte, fermeId, jour);
  // T13d : l'instantané, lu au premier rendu (synchrone).
  const [instantane] = useState(() => (utilisateurId === undefined || stockage === null ? null : lireInstantane(stockage, { utilisateurId, fermeId, jour })));
  /** L'instantané n'est montré que tant qu'aucune journée relue n'est là, et pour le jour affiché. */
  const surInstantane = journee === null && instantane !== null && instantane.jour === jour;
  const [echecLecture, setEchecLecture] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  /** T13d : « Fait » touché sur l'instantané et rien écrit (tâche faite ailleurs, ou changée) : dit pourquoi. */
  const [avis, setAvis] = useState<string | null>(null);
  const [annulable, setAnnulable] = useState<Annulable | null>(null);
  /** T13l : des écritures tournent (file non vide) : « Enregistrer » et « Valider » attendent. */
  const [occupe, setOccupe] = useState(false);
  /** T13l : saisies dont l'annulation est en file ou écrite : une seule annulation par saisie. */
  const annulations = useRef(new Set<string>());
  /** T64 (relecture) : cartes retirées de l'instantané rangé par un « Fait » écrit, par saisie : son annulation les remet. */
  const retireesDeInstantane = useRef(new Map<string, CarteRetiree>());
  const [enAnnulation, setEnAnnulation] = useState<ReadonlySet<string>>(() => new Set());
  /**
   * T13t : « Fait » écrits depuis l'instantané, la plus récente d'abord. Ils sont écrits dans la
   * base : l'historique de l'instantané les montre dès l'écriture, sans attendre la journée relue
   * (qui les contient, et remplace l'instantané). T13u : montrés en tête jusqu'à ce que
   * l'historique dessiné les contienne, même si une journée relue arrive sans eux (lue avant
   * leur écriture), puis oubliés.
   */
  const [ecritsSurInstantane, setEcritsSurInstantane] = useState<readonly EntreeHistorique[]>(AUCUNE_SAISIE);
  const [dialogue, setDialogue] = useState<Dialogue>(null);
  // Déplié (« Voir les autres ») : gardé dans le cache avec les masques, la 3D le suit (T37c) ; local tant que la base s'ouvre.
  const [toutVoir, setToutVoir] = useState(() => porte !== null && toutVoirDe(porte, fermeId));
  /**
   * Tâches marquées faites et masquées dès le tap (un second tap n'écrit rien) : 'attente'
   * pendant l'écriture, puis le numéro pris à la fin de l'écriture. Gardées dans le cache, par
   * porte et ferme (T13f).
   */
  const masquees: Masques = useSyncExternalStore(
    useCallback((rappel: () => void) => (porte === null ? sansMasques() : suivreMasques(porte, fermeId, rappel)), [porte, fermeId]),
    () => (porte === null ? AUCUN_MASQUE : masquesDe(porte, fermeId)),
  );
  /**
   * T13k : tâches touchées avant la base, masquées ici (le cache des masques suit la porte) jusqu'à
   * la fin de leur tour dans la file ; ensuite, le masque du cache prend le relais.
   */
  const [masquesAvantBase, setMasquesAvantBase] = useState<ReadonlySet<string>>(() => new Set());
  const masquesVus: Masques = useMemo(
    () => (masquesAvantBase.size === 0 ? masquees : new Map<string, Masque>([...masquees, ...[...masquesAvantBase].map((c): [string, Masque] => [c, 'attente'])])),
    [masquees, masquesAvantBase],
  );
  const estMasquee = (cle: string): boolean => estMasqueeDans(masquesVus, journee, cle);
  const journeeActuelle = useRef<Journee | null>(journee);
  useEffect(() => {
    journeeActuelle.current = journee;
  }, [journee]);
  // T52 : traitements sous délai avant récolte, suivis une fois la journée relue (pas avant : le
  // premier affichage n'attend rien de plus).
  const journeeLue = journee !== null;
  // ./dar.ts est chargé à la demande (morceau à part, avec la règle du cœur) : rien de plus dans
  // le morceau d'Aujourd'hui ni dans ses dépendances préchargées.
  const [traitementsDar, setTraitementsDar] = useState<{ readonly porte: PorteDonnees; readonly t: TraitementsDar; readonly alerte: AlerteDar } | null>(null);
  const [suiviDar, setSuiviDar] = useState(false);
  /** Relit les traitements tout de suite (traitement saisi ou annulé sur ce téléphone). */
  const relireDar = useRef<(() => void) | null>(null);
  // Une fois lancé, le suivi reste (état dérivé, posé pendant le rendu).
  if (journeeLue && !suiviDar) setSuiviDar(true);
  useEffect(() => {
    if (!suiviDar || porte === null) return undefined;
    let suivi: { readonly relire: () => void; readonly arreter: () => void } | null = null;
    let actif = true;
    chargerDar().then(
      (m) => {
        if (!actif) return;
        suivi = m.suivreTraitements(porte, fermeId, jour, (t) => {
          setTraitementsDar({ porte, t, alerte: m.alerteRecolte });
        });
        relireDar.current = suivi.relire;
      },
      (e: unknown) => {
        // Sans le morceau (hors ligne, cache vidé) : pas d'alerte, l'écran reste utilisable.
        console.error('Suivi des délais avant récolte impossible', e);
      },
    );
    return () => {
      actif = false;
      relireDar.current = null;
      suivi?.arreter();
    };
  }, [suiviDar, porte, fermeId, jour]);
  const dar = traitementsDar !== null && traitementsDar.porte === porte ? traitementsDar : null;
  const interdiction = useCallback(
    (c: CultureRecoltee): string | null => (dar === null ? null : dar.alerte(dar.t, c.emplacements, jour, c.cibleId)),
    [dar, jour],
  );
  // Le morceau prêt d'avance : au pavé, seule la lecture reste à faire.
  useEffect(() => {
    if (suiviDar) void chargerQuantite().catch(() => undefined);
  }, [suiviDar]);
  const lireQuantite = useCallback(
    async (c: CultureRecoltee) => {
      if (porte === null) throw new Error('base pas encore ouverte');
      return (await chargerQuantite()).lireQuantite(porte, fermeId, c, jour);
    },
    [porte, fermeId, jour],
  );
  /**
   * T52 (règle 4) : suivi pas encore prêt (morceau en chargement, première lecture en cours) :
   * la récolte validée attend ./dar.ts et une lecture des traitements avant d'écrire. Jamais
   * appelé au démarrage ni à la relecture de la journée : seulement à « Valider ».
   */
  const verifierInterdiction = useCallback(
    async (c: CultureRecoltee): Promise<string | null> => {
      if (porte === null) return null;
      const m = await chargerDar();
      return m.alerteRecolte(await m.lireTraitements(porte, fermeId, jour), c.emplacements, jour, c.cibleId);
    },
    [porte, fermeId, jour],
  );
  /** T161 : « Autre culture » : les cultures en place, lues à l'ouverture de la liste seulement. */
  const enPlace = useCallback(
    async () => (porte === null || journee === null ? [] : lireEnPlace(porte, fermeId, journee)),
    [porte, fermeId, journee],
  );
  const compterAnciennes = useCallback(() => (journee === null ? 0 : seriesProposees(journee).oubliees.length), [journee]);
  /** T52 : la saisie d'un traitement, une fois chargée ; ouverte ou non. */
  const [SaisieTraitement, setSaisieTraitement] = useState<SaisieTraitementChargee | null>(null);
  const [traitementOuvert, setTraitementOuvert] = useState(false);
  function ouvrirTraitement(): void {
    setTraitementOuvert(true);
    if (SaisieTraitement !== null) return;
    chargerTraitement().then(
      (m) => {
        setSaisieTraitement(() => m.SaisieTraitement);
      },
      (e: unknown) => {
        console.error('Saisie du traitement introuvable', e);
        setTraitementOuvert(false);
        setErreur('La saisie du traitement n’a pas pu s’ouvrir. Rechargez l’appli ; si cela recommence, signalez-le.');
      },
    );
  }
  // T60 : l'équipe, suivie une fois la journée relue (comme les délais avant récolte) ; ./equipe/ à part.
  const [consignes, setConsignes] = useState<{ readonly porte: PorteDonnees; readonly m: ModuleConsignes; readonly equipe: Equipe } | null>(null);
  useEffect(() => {
    if (!suiviDar || porte === null) return undefined;
    let actif = true;
    let arreter = (): void => undefined;
    chargerConsignes().then(
      (m) => {
        if (actif) arreter = m.suivreEquipe(porte, fermeId, utilisateurId, (equipe) => {
          setConsignes({ porte, m, equipe });
        });
      },
      (e: unknown) => {
        // Sans le morceau (hors ligne, cache vidé) : tous les travaux, sans attribution ; l'écran reste utilisable.
        console.error('Consignes de l’équipe impossibles', e);
      },
    );
    return () => {
      actif = false;
      arreter();
    };
  }, [suiviDar, porte, fermeId, utilisateurId]);
  const equipe = consignes !== null && consignes.porte === porte ? consignes.equipe : null;
  /** « Mes travaux » ou « Tous » : le choix de l'écran (gardé avec les masques, la 3D le suit), sinon le rôle. */
  const [modeChoisi, setModeChoisi] = useState<ModeEquipe | null>(() => (porte === null ? null : modeEquipeDe(porte, fermeId)));
  const mode: ModeEquipe = modeChoisi ?? (equipe?.gerant === true ? 'tous' : 'mes');
  const pourMoi = equipe !== null && equipe.moi !== null && mode === 'mes' ? equipe.moi : null;
  const estPour = consignes?.m.estPourPersonne;
  const garder = useMemo(() => (equipe === null || pourMoi === null || estPour === undefined ? undefined : (cle: string) => estPour(equipe.parTache, cle, pourMoi)), [equipe, pourMoi, estPour]);
  /** Appui long sur une carte (gérant) : la consigne s'ouvre sur ce travail. */
  const [demandeAttribution, setDemandeAttribution] = useState<{ readonly cle: string; readonly n: number } | null>(null);
  const appuiLong = useAppuiLong(
    equipe?.gerant === true
      ? (cle) => {
          setDemandeAttribution((d) => ({ cle, n: (d?.n ?? 0) + 1 }));
        }
      : null,
  );
  /**
   * T13c : saisie à qui rendre le focus après « Changer la date » (sa correction), et la journée
   * affichée au moment de l'écriture : le focus attend une journée relue.
   */
  const [focusSaisie, setFocusSaisie] = useState<{ readonly evenementId: string; readonly avant: Journee | null } | null>(null);
  const oublierFocus = useCallback(() => {
    setFocusSaisie(null);
  }, []);
  /**
   * Écritures en cours ou en file (T13g). Une à la fois, dans l'ordre : les « Fait » et les
   * « Annuler » (T13l) tapés pendant une écriture (ou la lecture ciblée qui la précède) attendent
   * leur tour ; « Enregistrer » et « Valider » sont inactifs pendant ce temps (`occupe`).
   */
  const ecritures = useRef(0);
  const file = useRef<Promise<unknown>>(Promise.resolve());
  const numero = useRef(0);
  const idHistorique = useId();
  /**
   * T13k : la porte, pour les écritures en file (un « Fait » tapé avant la base s'écrit après).
   * `attentePorte` : la file attend la porte (créée au premier « Fait » d'avant la base).
   * `avantBase` : « Fait » d'avant la base dont le tour n'est pas fini (noté avec l'instantané) ;
   * chacun quitte le compte à la fin de son tour, jamais avant : au pire, un message de trop.
   * `demonte` : écran remplacé ou quitté ; plus aucun « Fait » ne reçoit la porte.
   */
  const porteActuelle = useRef(porte);
  const attentePorte = useRef<AttentePorte | null>(null);
  const avantBase = useRef(0);
  const demonte = useRef(false);

  /** T13k : note avec l'instantané le nombre de « Fait » d'avant la base pas encore traités. */
  const noterEnAttente = useCallback(() => {
    if (utilisateurId !== undefined && stockage !== null) noterFaitsEnAttente(stockage, utilisateurId, avantBase.current);
  }, [utilisateurId, stockage]);

  /** T13k : la porte, tout de suite si la base est ouverte ; sinon à son arrivée (null : abandon). */
  function porteVenue(): Promise<PorteDonnees | null> {
    if (demonte.current) return Promise.resolve(null);
    if (porteActuelle.current !== null) return Promise.resolve(porteActuelle.current);
    attentePorte.current ??= nouvelleAttente();
    return attentePorte.current.promesse;
  }

  // T13k : la porte arrive (même utilisateur, même ferme : sinon l'écran est remplacé, `key`) :
  // la file des « Fait » d'avant la base repart, dans l'ordre.
  useLayoutEffect(() => {
    porteActuelle.current = porte;
    if (porte === null || attentePorte.current === null) return;
    attentePorte.current.rendre(porte);
    attentePorte.current = null;
  }, [porte]);

  // T13k : écran remplacé (autre ferme, autre utilisateur) ou quitté avant la base : les « Fait »
  // en attente sont abandonnés, rien n'est écrit ; le nombre reste noté avec l'instantané (le
  // prochain écran de cet utilisateur le dit) et EcranAujourdhui le dit tout de suite.
  useEffect(() => {
    demonte.current = false;
    // Le compteur lui-même (pas sa valeur) : lu au démontage, ce qui attend encore la porte.
    const compte = avantBase;
    return () => {
      demonte.current = true;
      const attente = attentePorte.current;
      if (attente === null) return;
      attentePorte.current = null;
      attente.rendre(null);
      if (compte.current > 0) surAbandon(compte.current);
    };
  }, [surAbandon]);

  // T13k : « Fait » tapés avant la base à un lancement précédent, jamais écrits (appli fermée ou
  // écran quitté avant la base) : on le dit, une fois.
  useEffect(() => {
    if (utilisateurId === undefined || stockage === null || avantBase.current > 0) return;
    const n = lireFaitsEnAttente(stockage, utilisateurId);
    if (n === 0) return;
    noterFaitsEnAttente(stockage, utilisateurId, 0);
    surAbandon(n);
  }, [utilisateurId, stockage, surAbandon]);

  useEffect(
    () =>
      porte === null
        ? undefined
        : suivreJournee(porte, fermeId, jour, setLue, (e: unknown) => {
            console.error('Journée illisible', e);
            setEchecLecture(true);
          }),
    [porte, fermeId, jour],
  );

  // Retour au premier plan (téléphone rallumé le lendemain) : l'écran passe au jour courant.
  useEffect(() => {
    const surVisibilite = () => {
      if (document.visibilityState === 'visible') setJour((jourDonne ?? jourDuTelephone)());
    };
    document.addEventListener('visibilitychange', surVisibilite);
    return () => {
      document.removeEventListener('visibilitychange', surVisibilite);
    };
  }, [jourDonne]);

  // Premier dessin : les CARTES_PREMIER_DESSIN premières cartes ; toutes au rendu suivant, différé.
  // T13g : avant la base, seulement elles, sans l'historique : un écran de téléphone, et la page
  // laisse la main à l'ouverture de la base ; le reste suit, différé, la base ouverte.
  const complet = useDeferredValue(porte !== null, false);

  // T13d : historique de l'instantané, tant qu'aucune journée relue n'est là.
  const historiqueInstantane = useMemo(
    () => (journee !== null || !surInstantane ? null : { vues: instantane.historique, total: instantane.saisies }),
    [journee, surInstantane, instantane],
  );
  // T13t, T13u : les « Fait » écrits depuis l'instantané, en tête de l'historique (sauf annulés)
  // jusqu'à ce qu'il les contienne.
  const provisoires = useMemo(() => ecritsSurInstantane.filter((h) => !enAnnulation.has(h.evenement.id)), [ecritsSurInstantane, enAnnulation]);
  const oublierProvisoires = useCallback((ids: readonly string[]) => {
    setEcritsSurInstantane((l) => {
      const reste = l.filter((h) => !ids.includes(h.evenement.id));
      return reste.length === l.length ? l : reste;
    });
  }, []);

  // Une marque par ouverture de l'écran, quand les tâches (ou « rien à faire ») sont dessinées,
  // celles de l'instantané comprises (T13d).
  const dessinee = journee !== null || surInstantane;
  const marquee = useRef(false);
  useEffect(() => {
    if (!dessinee || marquee.current) return;
    marquee.current = true;
    performance.mark(MARQUE_AUJOURDHUI_AFFICHE);
  }, [dessinee]);

  // T13d : chaque journée relue affichée devient l'instantané du prochain lancement (ce qui est
  // dessiné, tâches marquées faites retirées), un peu plus tard : rien ne retarde l'affichage.
  useEffect(() => {
    if (journee === null || utilisateurId === undefined || stockage === null) return undefined;
    const minuterie = setTimeout(() => {
      garderInstantane(stockage, { utilisateurId, fermeId, jour: journee.aujourdhui }, vueDeJournee(journee, masquees, false, garder));
      // T13k : l'instantané réécrit garde le nombre de « Fait » d'avant la base encore en file.
      if (avantBase.current > 0) noterEnAttente();
    }, DELAI_INSTANTANE_MS);
    return () => {
      clearTimeout(minuterie);
    };
  }, [journee, masquees, utilisateurId, fermeId, stockage, noterEnAttente, garder]);

  // « Annuler » : 10 s après l'écriture de la saisie (T13l : pas pendant son attente en file), puis
  // l'historique.
  // Annulation demandée : le bandeau reste jusqu'à son écriture (il part alors).
  const decompte = annulable?.demandee === false && annulable.evenement !== null ? annulable.numero : null;
  useEffect(() => {
    if (decompte === null) return undefined;
    const minuterie = setTimeout(() => {
      setAnnulable((a) => (a?.numero === decompte ? null : a));
    }, DELAI_ANNULATION_MS);
    return () => {
      clearTimeout(minuterie);
    };
  }, [decompte]);

  /** Contexte d'une écriture, au jour du téléphone à l'instant de l'écriture. */
  const contexte = (): ContexteEcriture => {
    // T13k : la porte du moment (un « Fait » d'avant la base s'écrit après son arrivée). Aucune
    // écriture ne part sans elle : filet seulement.
    const p = porteActuelle.current;
    if (p === null) throw new Error('les données de ce téléphone sont encore en cours d’ouverture');
    return { porte: p, fermeId, aujourdhui: jourCourant() };
  };

  /**
   * Écrit `action` à son tour (T13g). `enFile` : « Fait » et « Annuler », qui attendent la fin des
   * écritures en cours ; sinon (récolte, date : boutons inactifs tant que `occupe`), filet contre
   * un double appui, ignoré s'il y en a une (rend false). Les messages sont effacés au premier
   * geste d'une série, jamais par une écriture en file : un refus (« déjà ») reste lisible.
   */
  const ecrire = useCallback((action: () => Promise<void>, enFile = false): Promise<boolean> => {
    if (ecritures.current > 0 && !enFile) return Promise.resolve(false);
    if (ecritures.current === 0) {
      setErreur(null);
      setAvis(null);
      oublierAbandon();
      setFocusSaisie(null);
      setOccupe(true);
    }
    ecritures.current++;
    // T11f : compte dans le compteur global dès le tap, jusqu'à la fin de l'écriture, même si
    // l'écran est démonté entre-temps (changement d'onglet) : pas de rechargement automatique.
    const finir = commencerEcriture();
    const tour = file.current.then(async () => {
      try {
        await action();
        return true;
      } catch (e) {
        console.error('Saisie impossible', e);
        setErreur(`La saisie n’a pas pu s’enregistrer sur ce téléphone${e instanceof Error && e.message !== '' ? ` : ${e.message}` : ''}. Réessayez ; si cela recommence, signalez-le.`);
        return false;
      } finally {
        finir();
        ecritures.current--;
        if (ecritures.current === 0) setOccupe(false);
      }
    });
    file.current = tour;
    return tour;
  }, [oublierAbandon]);

  /** Montre le bandeau « Annuler » ; `ecrite` : l'événement, attendu s'il est en file (T13l). Rend son numéro. */
  function montrerAnnulable(evenement: EvenementLu | null, ecrite: Promise<EvenementLu | null>, titre: string, texte: string): number {
    numero.current++;
    setAnnulable({ evenement, ecrite, demandee: false, titre, texte, numero: numero.current });
    return numero.current;
  }

  /** Note (ou retire, après un échec) l'annulation de `id` : son « Annuler » est inactif. */
  function noterAnnulation(id: string, enCours: boolean): void {
    if (enCours) annulations.current.add(id);
    else annulations.current.delete(id);
    setEnAnnulation(new Set(annulations.current));
  }

  /** Pose ou retire le masque de `cle` (dans le cache : l'écran peut être quitté entre temps). */
  function masquer(cle: string, valeur: number | 'attente' | undefined): void {
    const p = porteActuelle.current;
    if (p === null) return;
    changerMasques(p, fermeId, journeeActuelle.current, (m) => {
      if (valeur === undefined) m.delete(cle);
      else m.set(cle, valeur);
    });
  }

  /**
   * Écrit le « Fait » de la tâche `t` (étape ou travail prévu, T22) ; rend ce qu'en dit le bandeau.
   * T13h : déjà noté (autre onglet, autre source, pas encore relu ici) → rien d'écrit (null), la
   * tâche reste masquée, un avis le dit, sans bandeau « Annuler » ni erreur.
   */
  async function ecrireFait(t: TacheJour): Promise<FaitEcrit | null> {
    try {
      return await ecrireFaitSansAvis(t);
    } catch (e) {
      if (!(e instanceof DejaFait)) throw e;
      setAvis('Déjà notée : rien de plus n’est enregistré.');
      return null;
    }
  }

  async function ecrireFaitSansAvis(t: TacheJour): Promise<FaitEcrit | null> {
    const tache = t.tache;
    const bandeau = bandeauFait(t);
    if (tache.etape === 'debut_recolte' || bandeau === null) return null;
    const ctx = contexte();
    if (tache.etape === 'travail') {
      const travail = tache.travail;
      const id = await marquerTravailFait(ctx, t.culture, travail, tache.datePrevue);
      const detail = { type: 'intervention' as const, categorie: travail.categorie, libelle: travail.type };
      return { evenement: evenementEcrit(id, t.culture, ctx.aujourdhui, detail), ...bandeau };
    }
    const etape = tache.etape;
    const id = await marquerFait(ctx, t.culture, etape);
    const detail = { type: 'realise' as const, etape: etape satisfies EtapeRealisee, quantiteReelle: null };
    return { evenement: evenementEcrit(id, t.culture, ctx.aujourdhui, detail), ...bandeau };
  }

  /**
   * « Fait » : la tâche est masquée dès le tap. Sur la journée relue, la saisie s'écrit tout de
   * suite. Sur l'instantané (T13d), rien n'est écrit depuis lui : une lecture ciblée de la tâche
   * dans la base (`lireTacheCiblee`) donne ce qu'écrirait la journée relue (emplacements relus,
   * B2) ; si la tâche n'y est plus (faite ailleurs entre temps), rien n'est écrit. T13g : tapé
   * pendant une autre écriture, il passe en file ; la lecture ciblée et la vérification « déjà
   * fait » se font à son tour, après les écritures d'avant. T13l : le bandeau « Annuler » paraît
   * dès le tap quand le « Fait » attend son tour derrière d'autres écritures (sur l'instantané, avec
   * le titre de la carte, précisé une fois écrit) ; rien d'écrit, il s'en va.
   * T13k : avant la base, le « Fait » attend la porte dans la file (bandeau dès le tap) ; écran
   * remplacé avant elle (autre ferme, autre utilisateur) : abandonné, rien n'est lu ni écrit.
   */
  function surFait(cle: string): void {
    if (estMasquee(cle)) return;
    const avantLaBase = porte === null;
    let tache: () => Promise<TacheJour | null>;
    let provisoire: { readonly titre: string; readonly texte: string } | null;
    /** Lecture ciblée : la tâche a changé, la carte revient (pas de masque). */
    let changee = false;
    /** T13k : écran remplacé avant la base : rien d'écrit, rien à démasquer ni à compter. */
    let abandonne = false;
    /** T13t : lève la retenue de la relecture complète (lecture ciblée, puis écriture). */
    let lever: () => void = () => undefined;
    if (journee !== null) {
      const t = journee.taches.find((x) => x.cle === cle);
      if (t === undefined || t.tache.etape === 'debut_recolte') return;
      tache = () => Promise.resolve(t);
      provisoire = bandeauFait(t);
    } else {
      const carte = surInstantane ? instantane.taches.find((c) => c.cle === cle) : undefined;
      if (carte === undefined || carte.peser) return;
      const affichee = carte.action;
      provisoire = { titre: 'Fait', texte: carte.titre };
      tache = async () => {
        const venue = await porteVenue();
        if (venue === null) {
          abandonne = true;
          return null;
        }
        // T13t : la relecture complète en cours cède la place à ce « Fait » (lecture ciblée et
        // écriture), au lieu de partager la base avec lui jusqu'au bout.
        lever = retenirRelecture(venue, fermeId);
        const t = await lireTacheCiblee(venue, fermeId, jourCourant(), cle);
        if (t === null) {
          setAvis('Déjà notée depuis un autre téléphone : rien de plus n’est enregistré.');
          return null;
        }
        // La base ne décrit plus la tâche comme la carte touchée (itinéraire changé depuis le
        // bureau) : rien n'est écrit, la carte revient telle que la base la décrit.
        if (vueCarte(t, jour).action !== affichee) {
          setAvis('Cette tâche a changé depuis le bureau : rien n’est enregistré, vérifiez-la puis touchez « Fait » de nouveau.');
          changee = true;
          return null;
        }
        return t;
      };
    }
    if (avantLaBase) {
      setMasquesAvantBase((m) => new Set(m).add(cle));
      avantBase.current++;
      noterEnAttente();
    } else masquer(cle, 'attente');
    let rendre: (e: EvenementLu | null) => void = () => undefined;
    const ecrite = new Promise<EvenementLu | null>((r) => {
      rendre = r;
    });
    // En file derrière d'autres écritures (ou derrière la porte, T13k) : le bandeau paraît dès le
    // tap. Seul, il paraît une fois écrit (quelques millisecondes), comme avant : le bandeau dit
    // alors que la saisie est écrite.
    const n = (ecritures.current > 0 || avantLaBase) && provisoire !== null ? montrerAnnulable(null, ecrite, provisoire.titre, provisoire.texte) : null;
    const avant = numero.current;
    /** T64 : la saisie écrite, pour l'historique de l'instantané rangé. */
    let entree: EntreeHistorique | null = null;
    void ecrire(async () => {
      let fait: FaitEcrit | null = null;
      try {
        const t = await tache();
        if (t !== null) fait = await ecrireFait(t);
        const ecrit = fait?.evenement;
        if (t !== null && ecrit !== undefined) entree = { evenement: ecrit, culture: t.culture };
        const e = entree;
        if (e !== null && journee === null) setEcritsSurInstantane((l) => [e, ...l]);
      } finally {
        lever();
        // Avant le tour de l'annulation éventuelle, rangée derrière dans la file.
        rendre(fait?.evenement ?? null);
        const f = fait;
        if (n !== null) setAnnulable((a) => (a?.numero !== n ? a : f === null ? null : { ...a, ...f }));
        // Pas de bandeau au tap : le sien, sauf si une saisie tapée depuis a déjà le sien.
        else if (f !== null && numero.current === avant) montrerAnnulable(f.evenement, Promise.resolve(f.evenement), f.titre, f.texte);
      }
    }, true).then((ok) => {
      if (abandonne) return;
      // T64 : faite (écrite ou déjà notée) : l'instantané rangé ne la montre plus, même si l'appli
      // est fermée avant la journée relue (seule à réécrire l'instantané).
      if (ok && !changee && utilisateurId !== undefined && stockage !== null) {
        const e: EntreeHistorique | null = entree;
        const retiree = retirerDeInstantane(stockage, { utilisateurId, fermeId }, cle, e === null ? null : (vuesHistorique([e], jour)[0] ?? null), SAISIES_HISTORIQUE);
        if (retiree !== null && e !== null) retireesDeInstantane.current.set(e.evenement.id, retiree);
      }
      masquer(cle, ok && !changee ? marquerEcriture() : undefined);
      if (!avantLaBase) return;
      // Le masque du cache a pris le relais (ou la carte revient : tâche changée, échec).
      setMasquesAvantBase((m) => {
        const reste = new Set(m);
        reste.delete(cle);
        return reste;
      });
      // Quitte le compte noté une fois son tour fini (écrit, déjà fait, changé ou en erreur dite) :
      // appli fermée avant, le lancement suivant le signale.
      avantBase.current--;
      noterEnAttente();
    });
  }

  function surValiderRecolte(culture: CultureRecoltee, quantite: number, unite: UniteRecolte, note: string | null): void {
    void ecrire(async () => {
      const ctx = contexte();
      const id = await noterRecolte(ctx, culture, quantite, unite, note);
      setDialogue(null);
      const detail = { type: 'recolte' as const, quantite, unite, categorie: null };
      const ev = evenementEcrit(id, culture, ctx.aujourdhui, detail);
      montrerAnnulable(ev, Promise.resolve(ev), 'Récolte notée', `${nomCulture(culture)} · ${quantiteAvecUnite(quantite, unite)}`);
    });
  }

  /**
   * « Annuler » (T13l) : passe dans la file, derrière la saisie qu'il annule (`evenement` : connu,
   * ou attendu tant qu'elle est en file). Une seule annulation par saisie ; rien d'écrit pour elle
   * (refusée, déjà notée), rien à annuler. `bandeau` : numéro du bandeau d'où il vient.
   */
  function annuler(evenement: EvenementLu | Promise<EvenementLu | null>, bandeau: number | null): void {
    let vise: string | null = null;
    if (!(evenement instanceof Promise)) {
      if (annulations.current.has(evenement.id)) return;
      vise = evenement.id;
      noterAnnulation(vise, true);
    }
    if (bandeau !== null) setAnnulable((a) => (a?.numero === bandeau ? { ...a, demandee: true } : a));
    void ecrire(async () => {
      const ev = await evenement;
      if (ev === null) return;
      if (vise === null) {
        if (annulations.current.has(ev.id)) return;
        vise = ev.id;
        noterAnnulation(vise, true);
      }
      try {
        await annulerSaisie(contexte(), ev);
      } catch (e) {
        if (!(e instanceof SaisiePlusEnVigueur)) throw e;
        // Comme DejaFait : un avis, le bandeau part, la saisie reste en annulation (rien à refaire).
        setAvis(AVIS_PLUS_EN_VIGUEUR);
        setAnnulable((a) => (a?.evenement?.id === ev.id || (bandeau !== null && a?.numero === bandeau) ? null : a));
        return;
      }
      setAnnulable((a) => (a?.evenement?.id === ev.id ? null : a));
      // T64 (relecture) : la carte que son « Fait » avait retirée de l'instantané rangé y revient
      // (appli fermée avant la journée relue : la tâche annulée est de nouveau à faire).
      const retiree = retireesDeInstantane.current.get(ev.id);
      if (retiree !== undefined) {
        retireesDeInstantane.current.delete(ev.id);
        if (utilisateurId !== undefined && stockage !== null) remettreDansInstantane(stockage, { utilisateurId, fermeId }, retiree, ev.id);
      }
      // Aucun masque n'est retiré (T13f) : l'annulation provoque une relecture de sa culture, plus
      // récente que les masques, qui fait revenir la tâche annulée ; les autres tâches masquées
      // tiennent tant que leur culture n'a pas été relue.
    }, true).then((ok) => {
      if (ok) return;
      // Échec : l'erreur est dite, « Annuler » redevient possible.
      if (vise !== null) noterAnnulation(vise, false);
      if (bandeau !== null) setAnnulable((a) => (a?.numero === bandeau ? { ...a, demandee: false } : a));
    });
  }

  function surChangerDate(entree: EntreeHistorique, date: string): void {
    const avant = journeeActuelle.current;
    void ecrire(async () => {
      let id: string;
      try {
        id = await changerDate(contexte(), entree.evenement, date);
      } catch (e) {
        if (!(e instanceof SaisiePlusEnVigueur)) throw e;
        setAvis(AVIS_PLUS_EN_VIGUEUR);
        setDialogue(null);
        return;
      }
      // La saisie d'origine quitte l'historique à la relecture : le focus ira à sa correction.
      setFocusSaisie({ evenementId: id, avant });
      setDialogue(null);
    });
  }

  // T13g : base pas encore ouverte, rien à montrer de cette ferme.
  if (porte === null && !surInstantane) return <Ouverture abandonnes={abandonnes} />;

  if (echecLecture && journee === null) {
    return (
      <div data-testid="aujourdhui" data-saisie-en-cours={occupe ? 'oui' : undefined} className="auj">
        <p role="alert" className="attente">
          Les tâches n’ont pas pu se lire sur ce téléphone. Rechargez l’appli ; si cela recommence, signalez-le.
        </p>
      </div>
    );
  }

  // Ce qui est dessiné : la journée relue, sinon l'instantané (T13d), sinon rien encore.
  const vue = journee !== null ? vueDeJournee(journee, masquesVus, toutVoir, garder) : surInstantane ? vueDeInstantane(instantane, masquesVus) : null;
  const toutes = vue?.taches ?? [];
  const dessinees = complet ? toutes : toutes.slice(0, CARTES_PREMIER_DESSIN);
  const enRetard = dessinees.filter((c) => c.retard);
  const semaine = dessinees.filter((c) => !c.retard);
  const cachees = vue === null || !complet || (toutVoir && journee !== null) ? 0 : vue.retard - enRetard.length + (vue.cetteSemaine - semaine.length);
  /** T52 : alerte de délai avant récolte des cartes de début de récolte (« Peser »). */
  const alerteCarte = (c: CarteVue): string | null => {
    if (!c.peser || dar === null || dar.t.traitements.length === 0) return null;
    const culture = journee?.taches.find((t) => t.cle === c.cle)?.culture;
    return culture === undefined ? null : interdiction(culture);
  };
  const peser = (cle: string) => {
    const t = journee?.taches.find((x) => x.cle === cle);
    setDialogue({ sorte: 'recolte', culture: t?.culture ?? null, cle: t === undefined ? cle : null });
  };
  // Récolte ouverte depuis une carte de l'instantané : sa culture vient de la journée relue.
  const cultureDialogue =
    dialogue?.sorte !== 'recolte' ? null : (dialogue.culture ?? (dialogue.cle === null ? null : (journee?.taches.find((t) => t.cle === dialogue.cle)?.culture ?? null)));

  /** « Annuler » du bandeau inactif : demandé ici, ou la saisie est déjà en annulation (historique). */
  const bandeauEnAnnulation = annulable !== null && (annulable.demandee || (annulable.evenement !== null && enAnnulation.has(annulable.evenement.id)));
  /** T60 : à qui le travail est attribué (prénoms), une fois l'équipe lue. */
  const quiDe = (cle: string): string | null => (equipe === null || consignes === null ? null : consignes.m.prenomsDe(equipe, cle));

  return (
    // T11b : écriture en cours ou en attente de la base : pas de rechargement après une mise à jour.
    <div data-testid="aujourdhui" data-saisie-en-cours={occupe ? 'oui' : undefined} className={annulable === null ? 'auj' : 'auj auj-avec-bandeau'}>
      {demarrage !== null && surOnglet !== undefined && (
        <BandeauDemarrer
          etat={demarrage}
          fermeId={fermeId}
          surAller={(c) => {
            allerVers(c, surOnglet);
          }}
        />
      )}
      {vue !== null && (
        <div className="auj-resume">
          <span className="auj-semaine">Semaine {vue.semaine}</span>
          {vue.retard > 0 && <span className="auj-pastille auj-pastille-urgente">{vue.retard} en retard</span>}
          <span className="auj-pastille">{vue.cetteSemaine} cette semaine</span>
          <span className="auj-pastille">
            {vue.recoltes} {vue.recoltes > 1 ? 'récoltes' : 'récolte'} en cours
          </span>
          {vue.charge > 0 && (
            <span className="auj-pastille auj-pastille-charge">
              <IconeHorloge />
              <span data-testid="charge-semaine">{texteCharge(vue.charge)}</span>
            </span>
          )}
        </div>
      )}

      <div className="auj-actions">
        <button
          type="button"
          className="auj-bouton-principal auj-noter"
          onClick={() => {
            setDialogue({ sorte: 'recolte', culture: null, cle: null });
          }}
        >
          <IconePanier />
          Noter une récolte
        </button>
        {/* T52 : saisir un traitement phyto (chargé au tap). */}
        <button type="button" className="auj-traitement" disabled={porte === null} onClick={ouvrirTraitement}>
          Traitement
        </button>
        {/* T57 : seul point d'entrée de la saisie d'irrigation (fichier à part, chargé au premier tap). */}
        <BoutonIrrigation porte={porte} fermeId={fermeId} aujourdhui={jour} />
        {/* T54 : saisir un apport (fertilisation, amendement), fichier à part chargé au premier tap. */}
        <BoutonFertilisation porte={porte} fermeId={fermeId} aujourdhui={jour} />
        {/* T58 : état des serres (panneau chargé au tap) et rappel du soir, à partir de 18 h. */}
        <BoutonSerres porte={porte} fermeId={fermeId} aujourdhui={jour} maintenant={maintenant} />
        {/* L'historique est en bas de l'écran : ce bouton y mène d'un geste. */}
        <button
          type="button"
          aria-label="Historique"
          className="auj-vers-historique"
          // T13g : rien vers quoi défiler tant que l'historique n'est pas dessiné (avant la base).
          disabled={!complet}
          onClick={() => {
            document.getElementById(idHistorique)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
        >
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
            <path d="M3 3v5h5M12 7v5l3 2" />
          </svg>
          Historique
        </button>
      </div>

      {/* T60 : « Mes travaux » / « Tous », « Attribuer », « Fiche du jour » (./equipe/, chargé à part). */}
      {equipe !== null && consignes !== null && porte !== null && journee !== null && (
        <consignes.m.Consignes
          porte={porte}
          fermeId={fermeId}
          utilisateurId={utilisateurId}
          equipe={equipe}
          travaux={travauxVus(journee.taches.filter((t) => !estMasquee(t.cle)))}
          mode={mode}
          surMode={(m) => {
            setModeChoisi(m);
            changerModeEquipe(porte, fermeId, m);
          }}
          demande={demandeAttribution}
          surMontrerRangement={surMontrerRangement}
        />
      )}
      {erreur !== null && (
        <p role="alert" className="auj-erreur">
          {erreur}
        </p>
      )}
      {avis !== null && (
        <p role="status" className="auj-avis">
          {avis}
        </p>
      )}
      <MessageAbandon nombre={abandonnes} />

      {vue === null ? (
        <p className="auj-chargement">Lecture des tâches…</p>
      ) : vue.retard + vue.cetteSemaine === 0 ? (
        demarrage?.visible === true && surOnglet !== undefined ? (
          // T49 : aucune série dans la ferme : dire quoi faire, et y mener (saison, planches, puis la série).
          <EtatVide
            texte="Aucune série dans cette ferme pour l’instant : planifiez la première, ses semis, plantations et récoltes s’afficheront ici."
            bouton={BOUTON_ETAPE[etapeVide(demarrage.etapes)]}
            surTap={() => {
              allerVers(cibleVide(demarrage.etapes), surOnglet);
            }}
          />
        ) : (
          <p className="auj-vide">Rien de prévu cette semaine. Les semis, plantations et récoltes du plan s’afficheront ici.</p>
        )
      ) : (
        <>
          {enRetard.length > 0 && (
            <>
              <h2 className="auj-groupe auj-groupe-retard">En retard</h2>
              <ul className="auj-taches" {...appuiLong}>
                {enRetard.map((c) => (
                  <CarteTache key={c.cle} carte={c} inactive={porte === null} surFait={surFait} surPeser={peser} alerte={alerteCarte(c)} qui={quiDe(c.cle)} />
                ))}
              </ul>
            </>
          )}
          {semaine.length > 0 && (
            <>
              <h2 className="auj-groupe">Cette semaine</h2>
              <ul className="auj-taches" {...appuiLong}>
                {semaine.map((c) => (
                  <CarteTache key={c.cle} carte={c} inactive={porte === null} surFait={surFait} surPeser={peser} alerte={alerteCarte(c)} qui={quiDe(c.cle)} />
                ))}
              </ul>
            </>
          )}
          {cachees > 0 && (
            <button
              type="button"
              className="auj-bouton-secondaire"
              onClick={() => {
                setToutVoir(true);
                if (porte !== null) deplierTout(porte, fermeId);
              }}
            >
              Voir les {cachees} autres tâches
            </button>
          )}
        </>
      )}

      {vue !== null && complet && (
        <Historique
          id={idHistorique}
          entrees={journee?.historique ?? AUCUNE_SAISIE}
          instantane={historiqueInstantane}
          provisoires={provisoires}
          surContenues={oublierProvisoires}
          focus={focusSaisie !== null && focusSaisie.avant !== journee ? focusSaisie.evenementId : null}
          surFocusPlace={oublierFocus}
          aujourdhui={jour}
          enAnnulation={enAnnulation}
          surAnnuler={(h) => {
            annuler(h.evenement, null);
          }}
          surChangerDate={(h) => {
            setFocusSaisie(null);
            setDialogue({ sorte: 'date', entree: h, max: jourCourant() });
          }}
        />
      )}

      {/* T40 : proposer d'installer l'appli, une fois, jamais pendant une saisie. */}
      <BandeauInstallation enSaisie={occupe || annulable !== null || dialogue !== null} />

      {annulable !== null && (
        <div key={annulable.numero} data-testid="saisie-annulable" data-saisie-en-cours="oui" role="status" className="auj-bandeau">
          <span className="auj-bandeau-icone">
            <IconeCoche taille={24} />
          </span>
          <span className="auj-bandeau-texte">
            <strong>{annulable.titre}</strong>
            <span>{annulable.texte}</span>
          </span>
          <button
            type="button"
            className="auj-bandeau-annuler"
            disabled={bandeauEnAnnulation}
            onClick={() => {
              if (!bandeauEnAnnulation) annuler(annulable.evenement ?? annulable.ecrite, annulable.numero);
            }}
          >
            Annuler
          </button>
          {/* Le compte à rebours part quand la saisie est écrite (T13l). */}
          {annulable.evenement !== null && <span aria-hidden="true" className="auj-bandeau-temps" />}
        </div>
      )}

      {dialogue?.sorte === 'recolte' && (
        <Recolte
          key={journee === null ? 'attente' : 'lue'}
          culture={cultureDialogue}
          recoltesEnCours={journee?.recoltesEnCours ?? []}
          enAttente={journee === null}
          occupe={occupe}
          texteOccupe={TEXTE_FILE}
          dernieres={journee?.dernieresRecoltes ?? new Map()}
          erreur={erreur}
          enPlace={enPlace}
          compterAnciennes={compterAnciennes}
          interdiction={interdiction}
          verifierInterdiction={dar === null ? verifierInterdiction : undefined}
          surValider={surValiderRecolte}
          lireQuantite={lireQuantite}
          surFermer={() => {
            setDialogue(null);
          }}
        />
      )}
      {traitementOuvert && SaisieTraitement !== null && porte !== null && (
        <SaisieTraitement
          porte={porte}
          fermeId={fermeId}
          aujourdhui={jourCourant()}
          surEcrit={() => {
            relireDar.current?.();
          }}
          surFermer={() => {
            setTraitementOuvert(false);
          }}
        />
      )}
      {dialogue?.sorte === 'date' && (
        <ChangerDate
          entree={dialogue.entree}
          aujourdhui={dialogue.max}
          occupe={occupe}
          enAnnulation={enAnnulation.has(dialogue.entree.evenement.id)}
          surEnregistrer={(date) => {
            surChangerDate(dialogue.entree, date);
          }}
          surFermer={() => {
            setDialogue(null);
          }}
        />
      )}
    </div>
  );
}
