/**
 * Formulaire d'une série (T12, maquette Serie) : créer ou modifier une série du plan de culture.
 * Contrat : ./test/contrat.ts. Chargé à la demande par l'écran Planches ; il reçoit la porte.
 *
 * Aucun bouton « calculer » : dès qu'un champ change, dates (T02), besoins (T05), conflits (T03)
 * et alertes de rotation (T04) sont recalculés par le moteur (./calculs.ts) et affichés. Rien
 * n'est écrit avant « Planifier la série » (ou « Enregistrer ») ; une alerte rouge demande une
 * confirmation, gardée dans la série. Chaque enregistrement s'annule (bandeau de l'écran
 * Planches, puis historique du serveur).
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { ajouterJours, attenduDeSerie, enEnviron, type DateCalendaire, type TypeAncreSerie } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';
import './serie.css';
import {
  ancreParDefaut,
  calculer,
  chercherCultures,
  culturesDe,
  enContenants,
  etapeDeLAncre,
  itinerairePropose,
  itinerairesDe,
  libelleCulture,
  libelleDate,
  lireLongueur,
  lundiDe,
  modeDe,
  nombreLisible,
  objetJson,
  planchesParId,
  semaineDe,
  type AlerteAffichee,
  type Bibliotheque,
  type Calcul,
  type ChoixCulture,
  type PlancheLue,
  type Saisie,
} from './calculs.ts';
import { entreeAnnulable, lireBibliotheque, lireEtatSerie, lireVarieteDeSerie, requeteHistorique, type EtatSerie, type Modification } from './donnees.ts';
import { SelecteurSemaine } from './SelecteurSemaine.tsx';
import { ApercuRemplissage, ChampsDensite, type TexteDensite } from './ApercuRemplissage.tsx';
import { ChoixGroupe } from './ChoixGroupe.tsx';
import { lirePlantsNotes, noterPlants } from '@planif/core/remplissage';
import { densiteManquante, lirePlants, manquantsEnClair, plantsANoter, plantsEnClair } from './remplissage.ts';
import { effacerBrouillon, garderBrouillon, idRange, lireBrouillon, reprendre, stockageDuTelephone, type Brouillon, type StockageBrouillon } from './brouillon.ts';
import { phraseDUnite, type Converti } from '../hors-sol/convertir.ts';
import { annulerEntree, creerSerie, defaireSerie, modifierSerie, SerieRefusee, supprimerSerieCreee, type ContexteEcriture, type PlaceAEcrire, type SerieAEcrire } from './ecritures.ts';
import { DessinCulture } from '../../ui/DessinCulture.tsx';

/** Marque de performance posée quand le formulaire est utilisable (e2e/serie.e2e.ts). */
export const MARQUE_SERIE_AFFICHEE = 'planif:serie-affichee';

/** D'où part le formulaire. `semaine` : 'AAAA-Www' (semaine ISO, comme `data-semaine` du sélecteur). */
export type DepartSerie =
  | {
      readonly sorte: 'creation';
      readonly emplacementId?: string;
      readonly semaine?: string;
      readonly saisonId?: string;
      /** T119 : ce qui reste libre sur la planche (mètres ou pains), quand elle ne l'est qu'en partie. */
      readonly quantite?: number;
      /** T144 : « Planter à la suite » : où commence ce qui reste (m). */
      readonly positionM?: number;
    }
  | { readonly sorte: 'modification'; readonly serieId: string };

/** Saisie enregistrée, que le bandeau de l'écran Planches peut défaire. */
export interface SaisieSerieAnnulable {
  readonly texte: string;
  /**
   * Défait la saisie, en une transaction (N5, règle de T24) : null si tout a été défait, sinon le
   * message à montrer, qui contient « modifié entre-temps » ; ou ce qui a dû être converti (T152).
   */
  annuler(): Promise<string | Converti | null>;
}

export interface ProprietesFormulaireSerie {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  /** T163 : le compte, pour garder le brouillon d'une nouvelle série ; sans lui, rien n'est gardé. */
  readonly utilisateurId?: string | undefined;
  readonly stockage?: StockageBrouillon;
  readonly depart: DepartSerie;
  readonly surFermer: () => void;
  readonly surEnregistree?: (saisie: SaisieSerieAnnulable) => void;
  /** Jour du téléphone, 'AAAA-MM-JJ'. */
  readonly aujourdhui?: () => string;
  /** Horloge des horodatages et des identifiants. */
  readonly maintenant?: () => Date;
}

const deux = (n: number) => String(n).padStart(2, '0');

function jourDuTelephone(): string {
  const d = new Date();
  return `${String(d.getFullYear())}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}

/** T157 : planches nommées dans « peut-être encore occupées » ; le reste est compté. */
const ENCORE_MONTREES = 4;

const maintenantParDefaut = () => new Date();

const ETAPES: readonly { readonly cle: 'semisPepiniere' | 'miseEnPlace' | 'debutRecolte' | 'finRecolte'; readonly libelle: string }[] = [
  { cle: 'semisPepiniere', libelle: 'Semis' },
  { cle: 'miseEnPlace', libelle: 'Plantation' },
  { cle: 'debutRecolte', libelle: 'Récolte' },
  { cle: 'finRecolte', libelle: 'Fin' },
];

const ANCRES: readonly { readonly valeur: TypeAncreSerie; readonly libelle: string }[] = [
  { valeur: 'semis', libelle: 'Semis' },
  { valeur: 'plantation', libelle: 'Plantation' },
  { valeur: 'debut_recolte', libelle: 'Récolte à partir de' },
];

const OPERATIONS: Readonly<Record<Modification['operation'], string>> = { creation: 'Création', modification: 'Modification', suppression: 'Suppression' };

/** Une saisie de la densité manquante : un nombre positif, ou rien. */
const nombreDit = (v: string | undefined): number | null => {
  const n = lireLongueur(v ?? '');
  return n !== null && n > 0 ? n : null;
};
const entierDit = (v: string | undefined): number | null => {
  const n = nombreDit(v);
  return n !== null && Number.isInteger(n) ? n : null;
};

const FOCALISABLES = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** Tab et Maj+Tab restent dans le dialogue. */
function garderLeFocus(e: KeyboardEvent<HTMLElement>): void {
  if (e.key !== 'Tab') return;
  const elements = [...e.currentTarget.querySelectorAll<HTMLElement>(FOCALISABLES)];
  const premier = elements[0];
  const dernier = elements.at(-1);
  if (premier === undefined || dernier === undefined) return;
  const actif = document.activeElement;
  if (e.shiftKey && (actif === premier || !e.currentTarget.contains(actif))) {
    e.preventDefault();
    dernier.focus();
  } else if (!e.shiftKey && (actif === dernier || !e.currentTarget.contains(actif))) {
    e.preventDefault();
    premier.focus();
  }
}

/** Semaine proposée sans `depart.semaine` : celle du jour, ou le début de la saison affichée. */
function semaineParDefaut(bib: Bibliotheque, jour: string, saisonId: string | undefined): string {
  const saison = saisonId === undefined ? undefined : bib.saisons.find((s) => s.id === saisonId);
  const couvre = (s: (typeof bib.saisons)[number], d: string): boolean => s.debut <= d && d <= s.fin;
  if (saison === undefined || couvre(saison, jour)) {
    // T190 : la saison vient de finir et aucune ne la relève : sa semaine à cheval y rangerait la série.
    const lundi = lundiDe(semaineDe(jour));
    const aCheval = lundi !== null && !bib.saisons.some((s) => couvre(s, jour)) && bib.saisons.some((s) => s.fin < jour && couvre(s, lundi));
    return semaineDe(aCheval ? ajouterJours(jour as DateCalendaire, 7) : jour);
  }
  // Le premier lundi de la saison (ou presque) : la semaine qui contient son quatrième jour.
  return semaineDe(ajouterJours(saison.debut as DateCalendaire, 3));
}

/** Série lue et non supprimée. */
const serieActive = (e: EtatSerie | null): e is EtatSerie => e !== null && e.serie.supprime_le === null;

function cultureDe(bib: Bibliotheque, especeId: string, varieteId: string | null): ChoixCulture | null {
  const espece = bib.especes.find((e) => e.id === especeId);
  if (espece === undefined) return null;
  const variete = varieteId === null ? undefined : bib.varietes.find((v) => v.id === varieteId);
  return { especeId, varieteId: variete?.id ?? null, nomEspece: espece.nom, nomVariete: variete?.nom ?? null };
}

/** Ancre d'une série importée qui n'est pas un lundi (T12b, N1), sinon null. */
function ancreHorsLundi(v: unknown): DateCalendaire | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  return lundiDe(semaineDe(v)) === v ? null : (v as DateCalendaire);
}

function saisieInitiale(bib: Bibliotheque, depart: DepartSerie, etat: EtatSerie | null, jour: string): Saisie {
  if (depart.sorte === 'modification' && etat !== null) {
    const s = etat.serie;
    return {
      culture: cultureDe(bib, String(s.espece_id), typeof s.variete_id === 'string' ? s.variete_id : null),
      itineraireId: String(s.itineraire_id),
      parametresTexte: typeof s.parametres === 'string' ? s.parametres : null,
      ancre: s.ancre_type === 'semis' || s.ancre_type === 'debut_recolte' ? s.ancre_type : 'plantation',
      semaine: semaineDe(String(s.ancre_date)),
      ancreGardee: ancreHorsLundi(s.ancre_date),
      // Mètres sur une planche ; pains sur une gouttière (T51).
      emplacements: etat.occupations.filter((o) => o.supprime_le === null).map((o) => ({ id: String(o.emplacement_id), longueur: String(o.longueur_m ?? o.nombre_places ?? ''), positionM: typeof o.position_m === 'number' ? o.position_m : null })),
    };
  }
  const creation: Extract<DepartSerie, { sorte: 'creation' }> = depart.sorte === 'creation' ? depart : { sorte: 'creation' };
  const planche = creation.emplacementId === undefined ? undefined : bib.planches.find((p) => p.id === creation.emplacementId);
  return {
    culture: null,
    itineraireId: null,
    parametresTexte: null,
    ancre: 'plantation',
    semaine: creation.semaine ?? semaineParDefaut(bib, jour, creation.saisonId),
    ancreGardee: null,
    emplacements: planche === undefined ? [] : [{ id: planche.id, longueur: creation.quantite === undefined ? quantiteProposee(planche) : String(creation.quantite), positionM: creation.positionM ?? null }],
  };
}

/** Ce que le champ propose : la longueur d'une planche, les pains d'une gouttière (T51). */
function quantiteProposee(p: PlancheLue): string {
  return String(p.sorte === 'gouttiere' ? (p.nombrePains ?? p.longueurM) : p.longueurM);
}

/** Instant lisible d'une ligne d'historique : « 30 sept. 2026, 10:00 ». */
function quand(m: Modification): string {
  if (Number.isNaN(m.instant)) return 'date inconnue';
  return new Date(m.instant).toLocaleString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** T163 : « de 14 h 05 », ou « du 23 septembre à 14 h 05 » pour un autre jour. */
function momentDe(le: number, maintenant: Date): string {
  const d = new Date(le);
  const heure = `${String(d.getHours())} h ${deux(d.getMinutes())}`;
  return d.toDateString() === maintenant.toDateString() ? `de ${heure}` : `du ${String(d.getDate())} ${MOIS[d.getMonth()] ?? ''} à ${heure}`;
}

/** T163 : ce qu'une modification changerait, pour savoir s'il y a quelque chose à perdre. */
function empreinte(s: Saisie, densite: TexteDensite): string {
  const places = s.emplacements.map((e) => [e.id, e.longueur, e.positionM ?? null]);
  return JSON.stringify([s.culture?.especeId, s.culture?.varieteId, s.itineraireId, s.parametresTexte, s.ancre, s.semaine, s.ancreGardee, places, s.plants ?? '', Object.values(densite).filter((v) => v !== '')]);
}

/** Jour d'une entrée, en heure du téléphone : « 2 mars 2027 » (vide si l'horodatage est illisible). */
function jourLocal(m: Modification): string {
  if (Number.isNaN(m.instant)) return '';
  const d = new Date(m.instant);
  return `${String(d.getDate())} ${MOIS[d.getMonth()] ?? ''} ${String(d.getFullYear())}`;
}

/** Ce qu'une modification a changé, en quelques mots. */
function resume(m: Modification): string | null {
  if (m.operation !== 'modification' || m.avant === null || m.apres === null) return null;
  const morceaux: string[] = [];
  const a = m.avant;
  const b = m.apres;
  if (typeof a.ancre_date === 'string' && typeof b.ancre_date === 'string' && a.ancre_date !== b.ancre_date) {
    morceaux.push(`${libelleDate(a.ancre_date)} → ${libelleDate(b.ancre_date)}`);
  }
  if (typeof a.longueur_m === 'number' && typeof b.longueur_m === 'number' && a.longueur_m !== b.longueur_m) {
    morceaux.push(`${nombreLisible(a.longueur_m)} m → ${nombreLisible(b.longueur_m)} m`);
  }
  if (a.itineraire_id !== b.itineraire_id) morceaux.push('autre itinéraire');
  return morceaux.length === 0 ? null : morceaux.join(' · ');
}

// ── Petits composants ────────────────────────────────────────────────────────────────────────

function Icone({ chemin, taille = 24 }: { readonly chemin: string; readonly taille?: number }) {
  return (
    <svg width={taille} height={taille} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={chemin} />
    </svg>
  );
}

const HAUT = 'M12 19V6M6 12l6-6 6 6';
const CROIX = 'M6 6l12 12M18 6L6 18';
const ALERTE = 'M12 9v4m0 4h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z';

function Etiquette({ htmlFor, id, children }: { readonly htmlFor?: string; readonly id?: string; readonly children: ReactNode }) {
  return htmlFor === undefined ? (
    <span id={id} className="serie-etiquette">
      {children}
    </span>
  ) : (
    <label htmlFor={htmlFor} id={id} className="serie-etiquette">
      {children}
    </label>
  );
}

interface ProprietesConfirmation {
  readonly titre: string;
  readonly children: ReactNode;
  readonly libelleConfirmer: string;
  readonly surConfirmer: () => void;
  readonly surRevenir: () => void;
  readonly occupe: boolean;
}

/** Confirmation en un tap, par-dessus le formulaire : « Revenir » ne fait rien. */
function Confirmation({ titre, children, libelleConfirmer, surConfirmer, surRevenir, occupe }: ProprietesConfirmation) {
  const idTitre = useId();
  const revenir = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    revenir.current?.focus();
  }, []);
  return (
    <div className="serie-voile-confirmation">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={idTitre}
        className="serie-confirmation"
        onKeyDown={(e) => {
          garderLeFocus(e);
          if (e.key === 'Escape') {
            e.stopPropagation();
            surRevenir();
          }
        }}
      >
        <span className="serie-confirmation-icone">
          <Icone chemin={ALERTE} taille={28} />
        </span>
        <h3 id={idTitre}>{titre}</h3>
        {children}
        <div className="serie-confirmation-actions">
          <button ref={revenir} type="button" className="serie-bouton-secondaire" onClick={surRevenir}>
            Revenir
          </button>
          <button type="button" className="serie-bouton-danger" disabled={occupe} onClick={surConfirmer}>
            {libelleConfirmer}
          </button>
        </div>
      </div>
    </div>
  );
}

/** T163 : « Fermer » sur une modification pas enregistrée. */
function GarderChangements({ manque, occupe, surEnregistrer, surAbandonner, surContinuer }: { readonly manque: string | null; readonly occupe: boolean; readonly surEnregistrer: () => void; readonly surAbandonner: () => void; readonly surContinuer: () => void }) {
  const idTitre = useId();
  const continuer = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    continuer.current?.focus();
  }, []);
  return (
    <div className="serie-voile-confirmation">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={idTitre}
        className="serie-confirmation"
        onKeyDown={(e) => {
          garderLeFocus(e);
          if (e.key === 'Escape') {
            e.stopPropagation();
            surContinuer();
          }
        }}
      >
        <h3 id={idTitre}>Garder mes changements ?</h3>
        {manque !== null && <p>{manque}</p>}
        <div className="serie-confirmation-choix">
          <button type="button" className="serie-bouton-principal" disabled={manque !== null || occupe} onClick={surEnregistrer}>
            Enregistrer
          </button>
          <button type="button" className="serie-bouton-danger" onClick={surAbandonner}>
            Abandonner
          </button>
          <button ref={continuer} type="button" className="serie-bouton-secondaire" onClick={surContinuer}>
            Continuer
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Formulaire ───────────────────────────────────────────────────────────────────────────────

type Confirmer =
  /** T144 : des plants qui ne rentrent pas. */
  /** T163 : fermer une modification pas enregistrée. */
  | { readonly sorte: 'fermer' }
  | { readonly sorte: 'manquants'; readonly manquants: number; readonly plantes: number }
  | { readonly sorte: 'rotation'; readonly alerte: AlerteAffichee }
  | { readonly sorte: 'historique'; readonly entree: Modification; readonly plusRecentes: number; readonly changee: boolean };

export function FormulaireSerie({
  porte,
  fermeId,
  utilisateurId,
  stockage: stockageDonne,
  depart,
  surFermer,
  surEnregistree,
  aujourdhui = jourDuTelephone,
  maintenant = maintenantParDefaut,
}: ProprietesFormulaireSerie): ReactElement {
  const creation = depart.sorte === 'creation';
  const serieId = depart.sorte === 'modification' ? depart.serieId : null;
  const [jour] = useState(aujourdhui);
  const [bib, setBib] = useState<Bibliotheque | null>(null);
  const [etat, setEtat] = useState<EtatSerie | null>(null);
  const [introuvable, setIntrouvable] = useState(false);
  const [echecLecture, setEchecLecture] = useState(false);
  const [saisie, setSaisie] = useState<Saisie | null>(null);
  const [recherche, setRecherche] = useState('');
  const [confirmer, setConfirmer] = useState<Confirmer | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [historique, setHistorique] = useState<Modification[]>([]);
  const [varieteGardee, setVarieteGardee] = useState<string | null>(null);
  const [varieteRetiree, setVarieteRetiree] = useState<string | null>(null);
  const [texteDensite, setTexteDensite] = useState<TexteDensite>({});
  /** T144 : les groupes de planches, d'emblée sauf quand on vient d'une planche. */
  const [groupes, setGroupes] = useState(depart.sorte === 'creation' && depart.emplacementId === undefined);
  // T163 : le brouillon d'une nouvelle série (jamais d'une modification).
  const compte = creation ? utilisateurId : undefined;
  const [stockage] = useState(() => stockageDonne ?? stockageDuTelephone());
  /** Saisie gardée reprise d'office : son heure, et ce qui en a été retiré. */
  const [reprise, setReprise] = useState<{ readonly le: number; readonly retires: readonly string[] } | null>(null);
  /** Venu d'une planche : la saisie gardée est seulement proposée. */
  const [proposee, setProposee] = useState<Brouillon | null>(null);
  /** Rien ne s'écrit tant que le maraîcher n'a rien touché. */
  const touchee = useRef(false);
  /** La saisie que ce formulaire range : reprise, ou commencée ici. Null tant qu'il n'a rien à lui. */
  const idSaisie = useRef<string | null>(null);
  const initiale = useRef<string | null>(null);

  const idTitre = useId();
  const idCulture = useId();
  const idItineraire = useId();
  const idAncre = useId();
  const idSemaine = useId();
  const idAjouter = useId();
  const idPlants = useId();
  const idPlanches = useId();
  const idHistorique = useId();
  const champCulture = useRef<HTMLInputElement>(null);
  const titre = useRef<HTMLHeadingElement>(null);
  const racine = useRef<HTMLDivElement>(null);
  const marquee = useRef(false);

  // Lecture à l'ouverture : bibliothèque, et la série en modification.
  useEffect(() => {
    let actif = true;
    const lectures = Promise.all([
      lireBibliotheque(porte, fermeId, jour),
      serieId === null ? Promise.resolve(null) : lireEtatSerie(porte, serieId),
      serieId === null ? Promise.resolve(null) : lireVarieteDeSerie(porte, serieId),
    ]);
    lectures.then(
      ([lue, e, variete]) => {
        if (!actif) return;
        if (serieId !== null && !serieActive(e)) {
          setIntrouvable(true);
          return;
        }
        // Variété de la série supprimée de la bibliothèque depuis : gardée pour cette série
        // (affichée, germination comptée), jamais proposée à la recherche (N2).
        const b = variete === null || lue.varietes.some((v) => v.id === variete.id) ? lue : { ...lue, varietes: [...lue.varietes, variete] };
        setBib(b);
        setVarieteGardee(variete !== null && b !== lue ? variete.id : null);
        setEtat(e);
        const neuve = saisieInitiale(b, depart, e, jour);
        initiale.current = empreinte(neuve, {});
        const garde = compte === undefined ? null : lireBrouillon(stockage, compte, fermeId, maintenant());
        if (garde !== null && depart.sorte === 'creation' && depart.emplacementId === undefined) {
          const r = reprendre(b, garde, neuve, false, false);
          idSaisie.current = garde.id;
          setSaisie(r.saisie);
          setTexteDensite(r.densite);
          setRecherche(r.recherche);
          setReprise({ le: garde.le, retires: r.retires });
        } else {
          setSaisie(neuve);
          setProposee(garde);
        }
      },
      (raison: unknown) => {
        console.error('Formulaire de série illisible', raison);
        if (actif) setEchecLecture(true);
      },
    );
    return () => {
      actif = false;
    };
    // `depart` est lu une fois, à l'ouverture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [porte, fermeId, serieId, jour]);

  // T163 : au fil de la frappe.
  useEffect(() => {
    if (!touchee.current || compte === undefined || bib === null || saisie === null) return;
    const planches = planchesParId(bib);
    // Planifiée, effacée ou remplacée ailleurs (autre onglet) : elle ne se recrée pas ici.
    if (idSaisie.current !== null && idRange(stockage, compte, fermeId) !== idSaisie.current) return;
    const sansCulture = saisie.culture === null && recherche === '' && (saisie.plants ?? '') === '' && Object.values(texteDensite).every((v) => v === '');
    // Brouillon seulement proposé : une semaine ou une planche touchées ne le remplacent pas.
    if (sansCulture && proposee !== null && idSaisie.current === null) return;
    if (sansCulture && saisie.emplacements.length === 0) {
      if (idSaisie.current !== null) effacerBrouillon(stockage, compte, fermeId);
      idSaisie.current = null;
      return;
    }
    const id = idSaisie.current ?? `${String(maintenant().getTime())}-${Math.random().toString(36).slice(2)}`;
    const garde = garderBrouillon(stockage, compte, fermeId, {
      id,
      le: maintenant().getTime(),
      culture: saisie.culture,
      itineraireId: saisie.itineraireId,
      nomItineraire: bib.itineraires.find((i) => i.id === saisie.itineraireId)?.nom ?? null,
      ancre: saisie.ancre,
      semaine: saisie.semaine,
      planches: saisie.emplacements.map((e) => ({ ...e, code: planches.get(e.id)?.code ?? '?' })),
      plants: saisie.plants ?? '',
      densite: texteDensite,
      recherche,
    });
    idSaisie.current = garde ? id : null;
    // Une frappe écrit ; une relecture de la bibliothèque seule n'a rien à garder.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saisie, texteDensite, recherche]);

  // Historique du serveur (modification seulement), tenu à jour par la synchro.
  useEffect(() => {
    if (serieId === null) return undefined;
    return porte.surveiller<Modification>(requeteHistorique(serieId), setHistorique);
  }, [porte, serieId]);

  // Formulaire utilisable : focus dedans, une marque par ouverture.
  const pret = saisie !== null;
  useEffect(() => {
    if (!pret || marquee.current) return;
    marquee.current = true;
    (champCulture.current ?? titre.current)?.focus();
    performance.mark(MARQUE_SERIE_AFFICHEE);
  }, [pret]);
  useEffect(() => {
    if (!pret) racine.current?.focus();
  }, [pret]);

  const exclure = useMemo(() => new Set((etat?.occupations ?? []).map((o) => String(o.id))), [etat]);
  const complete = useMemo(
    (): Saisie | null => (saisie === null ? null : { ...saisie, densite: { rangs: entierDit(texteDensite.rangs), ecartementCm: nombreDit(texteDensite.ecartement), plantsParPain: entierDit(texteDensite.plants_par_pain) } }),
    [saisie, texteDensite],
  );
  const calcul = useMemo(() => (bib === null || complete === null ? null : calculer({ bib, exclure }, complete)), [bib, complete, exclure]);
  const cultures = useMemo(() => (bib === null ? [] : culturesDe(bib).filter((c) => varieteGardee === null || c.varieteId !== varieteGardee)), [bib, varieteGardee]);
  const trouvees = useMemo(() => chercherCultures(cultures, recherche), [cultures, recherche]);
  const cultureChoisie = saisie?.culture ?? null;
  const itineraires = useMemo(() => (bib === null || cultureChoisie === null ? [] : itinerairesDe(bib, cultureChoisie)), [bib, cultureChoisie]);

  const parametresTexte = saisie?.parametresTexte ?? null;
  const parametres = useMemo(() => objetJson(parametresTexte), [parametresTexte]);
  const mode = modeDe(parametres);

  function changer(f: (s: Saisie) => Saisie): void {
    touchee.current = true;
    setErreur(null);
    setSaisie((s) => (s === null ? s : f(s)));
  }

  function reprendreProposee(): void {
    if (bib === null || saisie === null || proposee === null || depart.sorte !== 'creation') return;
    const r = reprendre(bib, proposee, saisie, true, depart.semaine !== undefined);
    idSaisie.current ??= proposee.id;
    changer(() => r.saisie);
    setTexteDensite(r.densite);
    setRecherche(r.recherche);
    setReprise({ le: proposee.le, retires: r.retires });
    setProposee(null);
  }

  function repartirDeZero(): void {
    if (bib === null || compte === undefined) return;
    effacerBrouillon(stockage, compte, fermeId);
    touchee.current = false;
    idSaisie.current = null;
    setSaisie(saisieInitiale(bib, depart, null, jour));
    setTexteDensite({});
    setRecherche('');
    setVarieteRetiree(null);
    setErreur(null);
    setReprise(null);
  }

  /** T163 : une modification pas enregistrée. */
  const estChangee = (): boolean => !creation && saisie !== null && initiale.current !== null && empreinte(saisie, texteDensite) !== initiale.current;

  /** T163 : la nouvelle série est déjà gardée ; la modification demande avant de jeter. */
  function fermer(): void {
    if (estChangee()) setConfirmer({ sorte: 'fermer' });
    else surFermer();
  }

  function choisirCulture(c: ChoixCulture): void {
    if (bib === null) return;
    const itineraire = itinerairePropose(itinerairesDe(bib, c), saisie?.semaine ?? '');
    const ancre = ancreParDefaut(modeDe(objetJson(itineraire?.parametresTexte ?? null)));
    changer((s) => ({
      ...s,
      culture: c,
      itineraireId: itineraire?.id ?? null,
      parametresTexte: itineraire?.parametresTexte ?? null,
      ancre,
      // Une autre sorte d'ancre ne garde pas la date d'origine (N1).
      ancreGardee: ancre === s.ancre ? s.ancreGardee : null,
    }));
    setRecherche('');
    setVarieteRetiree(null);
  }

  function choisirItineraire(id: string): void {
    const it = itineraires.find((i) => i.id === id);
    // En modification, l'itinéraire d'origine garde l'instantané de la série (jamais réécrit).
    const origine = etat !== null && String(etat.serie.itineraire_id) === id && typeof etat.serie.parametres === 'string' ? etat.serie.parametres : null;
    const texte = origine ?? it?.parametresTexte ?? null;
    const nouveauMode = modeDe(objetJson(texte));
    // Variété supprimée de la bibliothèque : le serveur la revérifie si l'itinéraire change. Elle
    // est alors retirée, et le formulaire le dit avant d'écrire ; de retour sur l'itinéraire
    // d'origine, elle revient (décision 8).
    const c = saisie?.culture ?? null;
    const surOrigine = etat !== null && String(etat.serie.itineraire_id) === id;
    let culture = c;
    if (c !== null && varieteGardee !== null && c.varieteId === varieteGardee && !surOrigine) {
      culture = { ...c, varieteId: null, nomVariete: null };
      setVarieteRetiree(c.nomVariete);
    } else if (c !== null && varieteRetiree !== null && surOrigine && c.varieteId === null && c.especeId === etat.serie.espece_id) {
      culture = (bib === null ? null : cultureDe(bib, c.especeId, varieteGardee)) ?? c;
      setVarieteRetiree(null);
    }
    changer((s) => {
      const ancre = s.ancre === 'semis' && nouveauMode === 'plant_achete' ? 'plantation' : s.ancre;
      return { ...s, culture, itineraireId: it?.id ?? null, parametresTexte: texte, ancre, ancreGardee: ancre === s.ancre ? s.ancreGardee : null };
    });
  }

  /** Changer d'ancre garde les dates : la semaine devient celle de l'étape choisie. */
  function choisirAncre(ancre: TypeAncreSerie): void {
    const d = calcul?.dates ?? null;
    const date = d === null ? undefined : d[etapeDeLAncre(ancre, mode)];
    changer((s) => ({ ...s, ancre, semaine: date === undefined ? s.semaine : semaineDe(date), ancreGardee: null }));
  }

  function ajouterPlanche(id: string): void {
    const planche = bib?.planches.find((p) => p.id === id);
    if (planche === undefined) return;
    changer((s) => (s.emplacements.some((e) => e.id === id) ? s : { ...s, emplacements: [...s.emplacements, { id, longueur: quantiteProposee(planche) }] }));
  }

  /** T144 : un groupe s'ajoute dans l'ordre des codes ; un ordre changé à la main reste, le groupe vient à la suite. */
  function ajouterGroupe(ids: readonly string[]): void {
    if (bib === null) return;
    const planches = planchesParId(bib);
    const rangs = new Map(bib.planches.map((p, i) => [p.id, i]));
    const rang = (id: string) => rangs.get(id) ?? Infinity;
    const parCode = (a: { readonly id: string }, b: { readonly id: string }) => rang(a.id) - rang(b.id);
    changer((s) => {
      const deja = new Set(s.emplacements.map((e) => e.id));
      const nouvelles = ids.flatMap((id) => {
        const p = deja.has(id) ? undefined : planches.get(id);
        return p === undefined ? [] : [{ id, longueur: quantiteProposee(p) }];
      });
      const enOrdre = s.emplacements.every((e, i) => i === 0 || rang(s.emplacements[i - 1]?.id ?? '') <= rang(e.id));
      return { ...s, emplacements: enOrdre ? [...s.emplacements, ...nouvelles].sort(parCode) : [...s.emplacements, ...nouvelles.sort(parCode)] };
    });
  }
  const retirerPlanche = (rang: number): void => {
    changer((s) => ({ ...s, emplacements: s.emplacements.filter((_, i) => i !== rang) }));
  };
  const monter = (rang: number): void => {
    changer((s) => {
      const suite = [...s.emplacements];
      const [montee] = suite.splice(rang, 1);
      if (montee !== undefined) suite.splice(rang - 1, 0, montee);
      return { ...s, emplacements: suite };
    });
  };

  // ── Écrire ─────────────────────────────────────────────────────────────────────────────────

  const ctx: ContexteEcriture = { porte, fermeId, maintenant };

  /**
   * Décision de rotation de la série, si elle vaut encore (N3) : même espèce, et une alerte rouge
   * de la famille décidée toujours là. Sinon null : elle est effacée à l'enregistrement.
   */
  function decisionEnCours(): string | null {
    const texte = etat !== null && typeof etat.serie.rotation_acceptee === 'string' ? etat.serie.rotation_acceptee : null;
    const especeId = saisie?.culture?.especeId;
    if (texte === null || especeId === undefined || especeId !== etat?.serie.espece_id) return null;
    const famille = bib?.especes.find((e) => e.id === especeId)?.familleId;
    const rouge = calcul?.alertes.some((a) => a.niveau === 'rouge') ?? false;
    return rouge && famille !== undefined && objetJson(texte)?.famille === famille ? texte : null;
  }

  /** T144 : série rouverte, même itinéraire et mêmes places : ses plants dits valent encore. */
  function placesInchangees(c: Calcul): boolean {
    if (etat === null || String(etat.serie.itineraire_id) !== saisie?.itineraireId) return false;
    const cle = (id: unknown, q: unknown) => `${String(id)}/${String(q)}`;
    const avant = etat.occupations.filter((o) => o.supprime_le === null).map((o) => cle(o.emplacement_id, o.longueur_m ?? o.nombre_places)).sort();
    return JSON.stringify(avant) === JSON.stringify(c.places.map((p) => cle(p.id, p.quantite)).sort());
  }
  /** T144 : les plants dits, ceux sans place et la densité tapée restent avec la série. */
  function parametresAEcrire(texte: string, c: Calcul): string {
    if (c.remplissage !== null && complete !== null) return noterPlants(texte, plantsANoter(c.remplissage, parametres, complete.densite ?? {}));
    const notes = lirePlantsNotes(objetJson(typeof etat?.serie.parametres === 'string' ? etat.serie.parametres : null));
    return notes === null || placesInchangees(c) ? texte : noterPlants(texte, { ...notes, nombre: null, sansPlace: 0 });
  }

  /** T168 : la récolte attendue, sur l'instantané tel qu'il serait écrit ; une phrase, ou null. */
  function recolteAttendueDe(c: Calcul): string | null {
    if (saisie?.culture == null || saisie.parametresTexte === null) return null;
    const sansPlace = saisie.emplacements.length === 0;
    const ecrit = objetJson(sansPlace ? saisie.parametresTexte : parametresAEcrire(saisie.parametresTexte, c));
    const gardes = placesInchangees(c) && typeof etat?.serie.nombre_plants === 'number' ? etat.serie.nombre_plants : null;
    const dits = lirePlants(saisie.plants);
    // Sans planche : les plants dits suffisent à un rendement par plant.
    const nombrePlants = sansPlace
      ? dits === null || Number.isNaN(dits) ? null : dits
      : c.remplissage !== null && c.remplissage.plants > 0 ? c.remplissage.plants : (gardes ?? c.nombrePlants);
    const a = attenduDeSerie({ parametres: ecrit, metres: c.longueurTotale > 0 ? c.longueurTotale : null, nombrePlants });
    if (a.rendement === null) return 'Récolte attendue : rendement à renseigner dans l’itinéraire.';
    const commun = bib?.itineraires.find((i) => i.id === saisie.itineraireId)?.commun === true ? ' Ordre de grandeur de la bibliothèque, à ajuster chez toi.' : '';
    if (a.attendu !== null) return `Récolte attendue : ${enEnviron(a.attendu.quantite, a.attendu.unite)}.${commun}`;
    if (sansPlace) return a.rendement.par === 'plant' ? `Récolte attendue : ${enEnviron(a.rendement.quantite, a.rendement.unite)} par plant.${commun}` : null;
    return `Récolte attendue : ${a.rendement.par === 'plant' ? 'nombre de plants inconnu' : 'longueur inconnue'}.`;
  }

  function aEcrire(rotation: string | null | undefined, calcul: Calcul | null): SerieAEcrire | null {
    if (saisie?.culture == null || calcul?.dates == null || calcul.ancreDate === null) return null;
    if (saisie.itineraireId === null || saisie.parametresTexte === null) return null;
    const existante = etat === null ? null : typeof etat.serie.saison_id === 'string' ? etat.serie.saison_id : null;
    const saisonId = calcul.saisonId ?? (depart.sorte === 'creation' ? depart.saisonId : undefined) ?? existante;
    if (saisonId === null) {
      setErreur('Aucune saison de la ferme ne couvre cette mise en place : ajoute la saison d’abord.');
      return null;
    }
    return {
      saisonId,
      especeId: saisie.culture.especeId,
      varieteId: saisie.culture.varieteId,
      itineraireId: saisie.itineraireId,
      parametresTexte: parametresAEcrire(saisie.parametresTexte, calcul),
      ancre: saisie.ancre,
      ancreDate: calcul.ancreDate,
      dates: calcul.dates,
      emplacements: calcul.places.map((p): PlaceAEcrire => {
        const gouttiere = bib !== null && planchesParId(bib).get(p.id)?.sorte === 'gouttiere';
        return gouttiere ? { id: p.id, unite: 'pains', pains: p.quantite } : { id: p.id, unite: 'longueur', longueurM: p.quantite, positionM: p.positionM };
      }),
      // T51 : une série en contenants porte ses plants calculés, pas de longueur.
      taille: calcul.nombrePlants === null ? { unite: 'longueur', longueurM: calcul.longueurTotale } : { unite: 'plants', nombrePlants: placesInchangees(calcul) && typeof etat?.serie.nombre_plants === 'number' ? etat.serie.nombre_plants : calcul.nombrePlants },
      rotationAcceptee: rotation === undefined ? decisionEnCours() : rotation,
    };
  }

  async function ecrire(rotation: string | null | undefined): Promise<void> {
    const s = aEcrire(rotation, calcul);
    if (s === null || saisie?.culture == null) return;
    const texte = libelleCulture(saisie.culture);
    setOccupe(true);
    try {
      // T144 : une position s'écrit sur le plan d'aujourd'hui, pas sur celui de l'ouverture (synchro, autre onglet).
      if (serieId === null && complete !== null && s.emplacements.some((e) => e.unite === 'longueur' && e.positionM != null)) {
        const relue = await lireBibliotheque(porte, fermeId, jour);
        const places = JSON.stringify(calculer({ bib: relue, exclure }, complete).places);
        if (places !== JSON.stringify(calcul?.places)) {
          setBib(relue);
          setConfirmer(null);
          setErreur('Le plan vient de changer sur ces planches : relis ce qui est prévu, puis enregistre.');
          return;
        }
      }
      if (serieId === null) {
        const id = await creerSerie(ctx, s);
        if (compte !== undefined) effacerBrouillon(stockage, compte, fermeId);
        touchee.current = false;
        surEnregistree?.({ texte, annuler: () => supprimerSerieCreee(ctx, id) });
      } else {
        const ecrit = await modifierSerie(ctx, serieId, s);
        surEnregistree?.({ texte, annuler: () => defaireSerie(ctx, ecrit) });
      }
      surFermer();
    } catch (e) {
      console.error('Série non enregistrée', e);
      setErreur(e instanceof SerieRefusee ? `Rien n’a été enregistré : ${e.message}.` : 'Rien n’a été enregistré : la base du téléphone a refusé l’écriture.');
      setConfirmer(null);
    } finally {
      setOccupe(false);
    }
  }

  function enregistrer(manquantsAcceptes = false): void {
    if (calcul?.manque !== null || occupe) return;
    const r = calcul.remplissage;
    if (r !== null && r.manquants > 0 && !manquantsAcceptes) {
      setConfirmer({ sorte: 'manquants', manquants: r.manquants, plantes: r.plants });
      return;
    }
    setConfirmer(null);
    const rouge = calcul.alertes.find((a) => a.niveau === 'rouge');
    if (rouge === undefined) {
      void ecrire(undefined);
      return;
    }
    // Décision déjà prise pour cette famille (modification) : pas de nouvelle question.
    if (decisionEnCours() !== null) {
      void ecrire(undefined);
      return;
    }
    setConfirmer({ sorte: 'rotation', alerte: rouge });
  }

  function accepterRotation(a: AlerteAffichee): void {
    const famille = bib?.especes.find((e) => e.id === saisie?.culture?.especeId)?.familleId ?? '';
    void ecrire(JSON.stringify({ famille, delai_ans: a.alerte.delais.minimalAns, le: maintenant().toISOString() }));
  }

  async function annulerHistorique(entree: Modification): Promise<void> {
    if (serieId === null || saisie?.culture == null) return;
    const texte = libelleCulture(saisie.culture);
    setOccupe(true);
    try {
      const ecrit = await annulerEntree(ctx, serieId, entree);
      surEnregistree?.({ texte: ecrit.converti === undefined ? texte : `${texte}. ${ecrit.converti}`, annuler: () => defaireSerie(ctx, ecrit) });
      surFermer();
    } catch (e) {
      console.error('Annulation impossible', e);
      setErreur(e instanceof SerieRefusee ? `Rien n’a été annulé : ${e.message}.` : `Rien n’a été annulé : ${phraseDUnite(e) ?? 'la base du téléphone a refusé l’écriture.'}`);
      setConfirmer(null);
    } finally {
      setOccupe(false);
    }
  }

  function demanderAnnulation(entree: Modification, index: number): void {
    const changee = estChangee();
    if (index === 0 && !changee) void annulerHistorique(entree);
    else setConfirmer({ sorte: 'historique', entree, plusRecentes: index, changee });
  }

  // ── Rendu ──────────────────────────────────────────────────────────────────────────────────

  const nom = creation ? 'Nouvelle série' : 'Modifier la série';
  const annee = calcul?.dates?.miseEnPlace.slice(0, 4) ?? saisie?.semaine.slice(0, 4) ?? '';
  const familleDe = (especeId: string | undefined) => bib?.familles.get(bib.especes.find((e) => e.id === especeId)?.familleId ?? '');
  const famille = saisie?.culture == null ? null : familleDe(saisie.culture.especeId);
  const choisies = new Set(saisie?.emplacements.map((e) => e.id) ?? []);
  // T51 : un itinéraire en contenants se pose sur des gouttières ; les autres, sur des planches.
  const contenants = enContenants(objetJson(saisie?.parametresTexte ?? null));
  const sorteProposee = contenants ? 'gouttiere' : 'planche';
  const lieu = contenants ? 'gouttière' : 'planche';
  const proposees = bib?.planches.filter((p) => p.sorte === sorteProposee && p.proposee && !choisies.has(p.id)) ?? [];
  const possibles = useMemo(() => bib?.planches.filter((p) => p.sorte === sorteProposee && p.proposee) ?? [], [bib, sorteProposee]);
  const notesPlants = creation ? null : lirePlantsNotes(parametres);
  const rempli = creation && (calcul?.remplissage?.planches.length ?? 0) > 0 ? (calcul?.remplissage ?? null) : null;
  const manqueDensite = creation && saisie !== null && lirePlants(saisie.plants) !== null && parametres !== null ? densiteManquante(parametres, {}) : [];
  const zonesProposees = [...new Set(proposees.map((p) => p.nomZone))];

  let corps: ReactNode;
  if (echecLecture || introuvable) {
    corps = (
      <p role="alert" className="serie-vide">
        {introuvable ? 'Cette série n’existe plus sur ce téléphone.' : 'La bibliothèque de la ferme n’a pas pu se lire. Ferme puis rouvre le formulaire.'}
      </p>
    );
  } else if (bib === null || saisie === null || calcul === null) {
    corps = <p className="serie-vide">Lecture de la bibliothèque…</p>;
  } else {
    const d = calcul.dates;
    const attendue = recolteAttendueDe(calcul);
    corps = (
      <>
        {/* T163 : la saisie gardée */}
        {proposee !== null && (
          <div className="serie-brouillon">
            <p className="serie-aide">Tu as une saisie {momentDe(proposee.le, maintenant())} pas encore planifiée.</p>
            <button type="button" className="serie-bouton-leger" onClick={reprendreProposee}>
              Reprendre
            </button>
          </div>
        )}
        {reprise !== null && (
          <>
            <div className="serie-brouillon">
              <p className="serie-aide">Reprise de ta saisie {momentDe(reprise.le, maintenant())}</p>
              <button type="button" className="serie-bouton-leger" onClick={repartirDeZero}>
                Repartir de zéro
              </button>
            </div>
            {reprise.retires.length > 0 && (
              <p role="status" data-testid="brouillon-retire" className="serie-retiree">
                Retiré de ta saisie, plus dans la ferme : {reprise.retires.join(', ')}.
              </p>
            )}
          </>
        )}

        {/* Culture */}
        <section className="serie-carte">
          {saisie.culture === null ? (
            <>
              <Etiquette htmlFor={idCulture}>Culture</Etiquette>
              <input
                ref={champCulture}
                id={idCulture}
                type="search"
                className="serie-champ"
                autoComplete="off"
                autoCapitalize="none"
                enterKeyHint="search"
                placeholder="Tape « bat », « chou »…"
                value={recherche}
                onChange={(e) => {
                  touchee.current = true;
                  setRecherche(e.target.value);
                }}
              />
              {recherche.trim() !== '' && (
                <ul className="serie-choix">
                  {trouvees.length === 0 && <li className="serie-aucun">Aucune culture de la bibliothèque ne correspond.</li>}
                  {trouvees.map((c) => (
                    <li key={`${c.especeId}/${c.varieteId ?? ''}`}>
                      <button
                        type="button"
                        data-testid="choix-culture"
                        data-espece={c.especeId}
                        data-variete={c.varieteId ?? ''}
                        className="serie-choix-bouton"
                        onClick={() => {
                          choisirCulture(c);
                        }}
                      >
                        <DessinCulture espece={c.nomEspece} famille={familleDe(c.especeId)?.nom ?? null} />
                        <strong>{c.nomEspece}</strong>
                        {c.nomVariete !== null && <span>{c.nomVariete}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <div className="serie-culture">
              <DessinCulture espece={saisie.culture.nomEspece} famille={famille?.nom ?? null} taille={56} />
              <div className="serie-culture-texte">
                <span className="serie-etiquette">Culture</span>
                <p data-testid="culture-choisie">
                  <strong>{libelleCulture(saisie.culture)}</strong>
                  <span className="serie-separateur"> · </span>
                  <span>{famille?.nom ?? 'famille inconnue'}</span>
                </p>
              </div>
              <button
                type="button"
                className="serie-bouton-leger"
                onClick={() => {
                  setVarieteRetiree(null);
                  changer((s) => ({ ...s, culture: null, itineraireId: null, parametresTexte: null }));
                }}
              >
                Changer
              </button>
            </div>
          )}
        </section>

        {saisie.culture !== null && (
          <section className="serie-carte">
            <Etiquette htmlFor={idItineraire}>Itinéraire</Etiquette>
            <select
              id={idItineraire}
              className="serie-champ"
              value={saisie.itineraireId ?? ''}
              onChange={(e) => {
                choisirItineraire(e.target.value);
              }}
            >
              {saisie.itineraireId === null && <option value="">Aucun itinéraire</option>}
              {itineraires.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.nom}
                </option>
              ))}
            </select>
            {varieteRetiree !== null && (
              <p role="status" className="serie-retiree">
                Variété {varieteRetiree} retirée : supprimée de la bibliothèque, elle ne suit pas un autre itinéraire.
              </p>
            )}
            {itineraires.length === 0 && <p className="serie-aide">Aucun itinéraire pour cette culture : l’import de la bibliothèque les fournit.</p>}
          </section>
        )}

        {/* Ancre et semaine */}
        <section className="serie-carte">
          <Etiquette id={idAncre}>Ancre</Etiquette>
          <div role="radiogroup" aria-labelledby={idAncre} className="serie-ancres">
            {ANCRES.map((a) => {
              const desactivee = a.valeur === 'semis' && mode === 'plant_achete';
              return (
                <label key={a.valeur} className={`serie-ancre${saisie.ancre === a.valeur ? ' serie-ancre-choisie' : ''}${desactivee ? ' serie-ancre-desactivee' : ''}`}>
                  <input
                    type="radio"
                    name={idAncre}
                    value={a.valeur}
                    checked={saisie.ancre === a.valeur}
                    disabled={desactivee}
                    onChange={() => {
                      choisirAncre(a.valeur);
                    }}
                  />
                  <span>{a.libelle}</span>
                </label>
              );
            })}
          </div>
          <Etiquette id={idSemaine}>Semaine</Etiquette>
          <SelecteurSemaine
            semaine={saisie.semaine}
            aujourdhui={jour}
            idEtiquette={idSemaine}
            surChoisir={(semaine) => {
              // Semaine touchée : l'ancre passe au lundi de la semaine choisie (N1).
              changer((s) => ({ ...s, semaine, ancreGardee: null }));
            }}
          />
          {mode === 'plant_achete' && <p className="serie-aide">Plant acheté : pas de semis à la ferme.</p>}
        </section>

        {/* Planches */}
        <section className="serie-carte" aria-labelledby={idPlanches}>
          <span id={idPlanches} className="serie-etiquette">
            {contenants ? 'Gouttières' : 'Planches'}
          </span>
          {creation && saisie.culture !== null && (
            <>
              <Etiquette htmlFor={idPlants}>Nombre de plants</Etiquette>
              <input
                id={idPlants}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                enterKeyHint="done"
                placeholder="Facultatif : 300"
                className="serie-champ serie-plants"
                value={saisie.plants ?? ''}
                onChange={(e) => {
                  const plants = e.target.value;
                  changer((s) => ({ ...s, plants }));
                }}
              />
              {manqueDensite.length > 0 && <ChampsDensite manque={manqueDensite} valeurs={texteDensite} surChange={(t) => {
                touchee.current = true;
                setTexteDensite(t);
              }} />}
              {groupes ? (
                <ChoixGroupe
                  porte={porte}
                  fermeId={fermeId}
                  jour={jour}
                  bib={bib}
                  possibles={possibles}
                  choisies={[...choisies]}
                  surChoisir={ajouterGroupe}
                  surCocher={(id, coche) => {
                    if (coche) ajouterGroupe([id]);
                    else changer((s) => ({ ...s, emplacements: s.emplacements.filter((e) => e.id !== id) }));
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="serie-bouton-leger"
                  onClick={() => {
                    setGroupes(true);
                  }}
                >
                  Prendre un groupe de {lieu}s
                </button>
              )}
            </>
          )}
          {notesPlants?.nombre != null && (
            <p data-testid="plants-notes" className={notesPlants.sansPlace > 0 ? 'apercu-supposees' : 'serie-aide'}>
              {plantsEnClair(notesPlants.nombre)} dits à la plantation{notesPlants.sansPlace > 0 && ` ; ${plantsEnClair(notesPlants.sansPlace)} restés sans place`}.
            </p>
          )}
          {saisie.emplacements.length === 0 && <p className="serie-aide">Aucune {lieu} choisie.</p>}
          {rempli !== null ? (
            <ApercuRemplissage
              remplissage={rempli}
              ligne={(p, rang, apercu) => (
                <li key={p.id} data-testid="emplacement-serie" data-emplacement={p.id} className="serie-planche serie-planche-remplie">
                  {apercu}
                  <span className="serie-ordre">
                    {rang > 0 && (
                      <button
                        type="button"
                        aria-label={`Monter ${p.code}`}
                        className="serie-retirer"
                        onClick={() => {
                          monter(rang);
                        }}
                      >
                        <Icone chemin={HAUT} />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Retirer ${p.code}`}
                      className="serie-retirer"
                      onClick={() => {
                        retirerPlanche(rang);
                      }}
                    >
                      <Icone chemin={CROIX} />
                    </button>
                  </span>
                </li>
              )}
            />
          ) : (
            <ul className="serie-planches">
              {saisie.emplacements.map((e, rang) => {
                const planche = planchesParId(bib).get(e.id);
                const gouttiere = planche?.sorte === 'gouttiere';
                // Deux morceaux de la même planche (T144) : chacun dit où il commence.
                const partagee = e.positionM != null && saisie.emplacements.some((x, i) => i !== rang && x.id === e.id);
                const code = `${planche?.code ?? '?'}${partagee ? ` à ${nombreLisible(e.positionM ?? 0)} m` : ''}`;
                return (
                  <li key={`${e.id}/${String(saisie.emplacements.slice(0, rang).filter((x) => x.id === e.id).length)}`} data-testid="emplacement-serie" data-emplacement={e.id} className="serie-planche">
                    <span className="serie-planche-nom">
                      <strong className="serie-code">{code}</strong>
                      <span>{planche?.nomZone ?? ''}</span>
                    </span>
                    <span className="serie-longueur">
                      <input
                        type="number"
                        inputMode={gouttiere ? 'numeric' : 'decimal'}
                        min={gouttiere ? '1' : '0'}
                        step={gouttiere ? '1' : 'any'}
                        aria-label={gouttiere ? `Pains ${code}` : `Longueur ${code}`}
                        className="serie-champ serie-champ-longueur"
                        value={e.longueur}
                        onChange={(x) => {
                          const longueur = x.target.value;
                          changer((s) => ({ ...s, emplacements: s.emplacements.map((y, i) => (i === rang ? { ...y, longueur } : y)) }));
                        }}
                      />
                      <span aria-hidden="true">{gouttiere ? 'pains' : 'm'}</span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Retirer ${code}`}
                      className="serie-retirer"
                      onClick={() => {
                        retirerPlanche(rang);
                      }}
                    >
                      <Icone chemin={CROIX} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {saisie.emplacements.length > 1 && creation && (
            <button
              type="button"
              className="serie-bouton-leger"
              onClick={() => {
                changer((s) => ({ ...s, emplacements: [] }));
              }}
            >
              Retirer les {saisie.emplacements.length} {lieu}s
            </button>
          )}
          <Etiquette htmlFor={idAjouter}>Ajouter une {lieu}</Etiquette>
          <select
            id={idAjouter}
            className="serie-champ"
            value=""
            onChange={(e) => {
              ajouterPlanche(e.target.value);
            }}
          >
            <option value="">Choisir une {lieu}…</option>
            {zonesProposees.map((z) => (
              <optgroup key={z} label={z === '' ? 'Sans zone' : z}>
                {proposees
                  .filter((p) => p.nomZone === z)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </section>

        {/* Calculé par le moteur */}
        <section className="serie-carte serie-moteur">
          <span className="serie-etiquette">Calculé par le moteur</span>
          {d === null ? (
            <p className="serie-aide">{calcul.manque ?? 'Les dates s’afficheront ici.'}</p>
          ) : (
            <div data-testid="dates-serie" className="serie-dates">
              {ETAPES.map((etape) => {
                const date = d[etape.cle];
                if (date === undefined) return null;
                const libelle = etape.cle === 'miseEnPlace' && mode === 'semis_direct' ? 'Semis en place' : etape.libelle;
                return (
                  <div key={etape.cle} data-testid="date-serie" data-etape={etape.cle} data-date={date} className={`serie-date serie-date-${etape.cle}`}>
                    <i aria-hidden="true" />
                    <span>{libelle}</span>
                    <strong>{libelleDate(date)}</strong>
                  </div>
                );
              })}
            </div>
          )}
          {calcul.besoins.length > 0 && (
            <ul data-testid="besoins-serie" className="serie-besoins">
              {calcul.besoins.map((b) => (
                <li key={b.cle} data-testid="besoin" data-cle={b.cle} data-valeur={b.valeur}>
                  {b.texte}
                </li>
              ))}
            </ul>
          )}
          {attendue !== null && (
            <p data-testid="recolte-attendue" className="serie-aide">
              {attendue}
            </p>
          )}
          {calcul.longueurTotale > 0 && calcul.places.length > 1 && <p className="serie-aide">{nombreLisible(calcul.longueurTotale)} m de planche en tout.</p>}
          {calcul.painsTotal > 0 && saisie.emplacements.length > 1 && <p className="serie-aide">{nombreLisible(calcul.painsTotal)} pains en tout.</p>}
        </section>

        {calcul.conflits.map((c, i) => (
          <div key={`${c.emplacementId}-${c.sorte}-${String(i)}`} data-testid="conflit-serie" data-sorte={c.sorte} data-emplacement={c.emplacementId} className="serie-alerte serie-alerte-rouge">
            <strong>{c.texte}</strong>
            <span>La planche est déjà prise à ces dates. Change la semaine, la longueur ou la planche.</span>
          </div>
        ))}

        {calcul.aVerifier.length > 0 && (
          <div data-testid="encore-occupee" className="serie-alerte">
            <strong>{calcul.aVerifier.length > 1 ? 'Planches' : 'Planche'} peut-être encore {calcul.aVerifier.length > 1 ? 'occupées' : 'occupée'}</strong>
            {calcul.aVerifier.slice(0, ENCORE_MONTREES).map((e) => (
              <span key={e.emplacementId}>{e.texte}</span>
            ))}
            {calcul.aVerifier.length > ENCORE_MONTREES && <span>Et {calcul.aVerifier.length - ENCORE_MONTREES} autres.</span>}
            <span>{'À vérifier sur place. Dans Planches, touche la culture puis «\u00a0Arraché\u00a0?\u00a0».'}</span>
          </div>
        )}

        {calcul.alertes.map((a) => (
          <div key={`${a.emplacementId}-${a.niveau}`} data-testid="alerte-rotation" data-niveau={a.niveau} data-emplacement={a.emplacementId} className={`serie-alerte serie-alerte-${a.niveau}`}>
            <strong>
              Rotation sur {a.code} : {a.nomFamille} en {String(a.annee)} sur {a.lieu}
            </strong>
            <span>
              {a.niveau === 'rouge'
                ? `Retour minimal après ${String(a.alerte.delais.minimalAns)} ans. Tu peux enregistrer quand même ; ta décision sera gardée.`
                : `Retour conseillé après ${String(a.alerte.delais.conseilleAns)} ans.`}
            </span>
          </div>
        ))}

        {serieId !== null && (
          <section aria-labelledby={idHistorique} className="serie-carte serie-historique">
            <h3 id={idHistorique} className="serie-etiquette">
              Historique
            </h3>
            {historique.length === 0 ? (
              <p className="serie-aide">Rien encore : l’historique arrive du serveur après la synchronisation.</p>
            ) : (
              <ol>
                {historique.map((m, i) => {
                  const detail = resume(m);
                  const acceptee = (m.apres?.rotation_acceptee ?? null) !== null;
                  const annulable = entreeAnnulable(m);
                  return (
                    <li key={m.id} data-testid="modification-historique" data-modification={m.id} data-operation={m.operation} className="serie-entree">
                      <span className="serie-entree-texte">
                        <strong>{OPERATIONS[m.operation]}</strong>
                        <span>
                          {quand(m)}
                          {detail === null ? '' : ` · ${detail}`}
                          {acceptee ? ' · alerte de rotation acceptée' : ''}
                        </span>
                        {!annulable && <span className="serie-entree-illisible">Ligne illisible : elle ne peut pas être annulée.</span>}
                      </span>
                      <button
                        type="button"
                        aria-label={`Annuler : ${OPERATIONS[m.operation]} du ${quand(m)}`}
                        className="serie-bouton-leger"
                        disabled={occupe || !annulable}
                        onClick={() => {
                          demanderAnnulation(m, i);
                        }}
                      >
                        Annuler
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        )}
      </>
    );
  }

  const peutEnregistrer = calcul !== null && calcul.manque === null && !occupe;
  return (
    <div className="serie-voile">
      <div
        ref={racine}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitre}
        data-testid="formulaire-serie"
        className="serie"
        tabIndex={-1}
        onKeyDown={(e) => {
          garderLeFocus(e);
          if (e.key === 'Escape' && confirmer === null) fermer();
        }}
      >
        <header className="serie-tete">
          <span className="serie-surtitre">Plan de culture {annee}</span>
          <h2 ref={titre} id={idTitre} tabIndex={-1}>
            {nom}
          </h2>
        </header>
        <div className="serie-corps">{corps}</div>
        <footer className="serie-pied">
          {erreur !== null && (
            <p role="alert" className="serie-erreur">
              {erreur}
            </p>
          )}
          {erreur === null && calcul?.manque != null && calcul.dates !== null && <p className="serie-aide">{calcul.manque}</p>}
          {/* Toujours en vue pendant la frappe : l'aperçu, planche par planche, peut être plus bas. */}
          {erreur === null && rempli !== null && rempli.plants > 0 && (
            <p data-testid="resume-plants" className="serie-resume">
              {plantsEnClair(rempli.plants)} sur {rempli.planches.filter((p) => p.plants > 0).length} {lieu}
              {rempli.planches.filter((p) => p.plants > 0).length > 1 ? 's' : ''}
              {rempli.manquants > 0 && <strong> · {manquantsEnClair(rempli.manquants)}</strong>}
            </p>
          )}
          <div className="serie-actions">
            <button type="button" className="serie-bouton-secondaire" onClick={fermer}>
              Fermer
            </button>
            <button type="button" className="serie-bouton-principal" disabled={!peutEnregistrer}
              onClick={() => {
                enregistrer();
              }}
            >
              {creation ? 'Planifier la série' : 'Enregistrer'}
            </button>
          </div>
        </footer>
      </div>

      {confirmer?.sorte === 'fermer' && (
        <GarderChangements
          manque={calcul?.manque ?? null}
          occupe={occupe}
          surEnregistrer={() => {
            setConfirmer(null);
            enregistrer();
          }}
          surAbandonner={surFermer}
          surContinuer={() => {
            setConfirmer(null);
          }}
        />
      )}
      {confirmer?.sorte === 'manquants' && (
        <Confirmation
          titre={manquantsEnClair(confirmer.manquants)}
          libelleConfirmer="Planter quand même"
          occupe={occupe}
          surRevenir={() => {
            setConfirmer(null);
          }}
          surConfirmer={() => {
            enregistrer(true);
          }}
        >
          <p>
            {nombreLisible(confirmer.plantes)} plants seront au plan. Il en restera {nombreLisible(confirmer.manquants)} sans place : ajoute une planche, ou plante-les ailleurs.
          </p>
        </Confirmation>
      )}
      {confirmer?.sorte === 'rotation' && (
        <Confirmation
          titre={`Alerte de rotation : ${confirmer.alerte.nomFamille}`}
          libelleConfirmer="Planifier quand même"
          occupe={occupe}
          surRevenir={() => {
            setConfirmer(null);
          }}
          surConfirmer={() => {
            accepterRotation(confirmer.alerte);
          }}
        >
          <p>
            {confirmer.alerte.nomFamille} en {String(confirmer.alerte.annee)} sur {confirmer.alerte.lieu} : le retour sur {confirmer.alerte.code} demande au moins{' '}
            {String(confirmer.alerte.alerte.delais.minimalAns)} ans.
          </p>
          <p>Si tu planifies quand même, ta décision est gardée dans l’historique de la série.</p>
        </Confirmation>
      )}
      {confirmer?.sorte === 'historique' && (
        <Confirmation
          titre={confirmer.plusRecentes > 0 ? 'Annuler aussi les changements plus récents ?' : 'Annuler ce changement ?'}
          libelleConfirmer={confirmer.plusRecentes > 0 ? 'Tout annuler jusqu’ici' : 'Abandonner et annuler'}
          occupe={occupe}
          surRevenir={() => {
            setConfirmer(null);
          }}
          surConfirmer={() => {
            void annulerHistorique(confirmer.entree);
          }}
        >
          {confirmer.plusRecentes > 0 && (
            <p>
              La série reviendra à son état d’avant le {jourLocal(confirmer.entree)} : les {String(confirmer.plusRecentes)}{' '}
              {confirmer.plusRecentes > 1 ? 'changements plus récents seront défaits' : 'changement plus récent sera défait'} aussi.
            </p>
          )}
          {confirmer.changee && <p>Tes changements non enregistrés seront abandonnés.</p>}
        </Confirmation>
      )}
    </div>
  );
}

export default FormulaireSerie;
