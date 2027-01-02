/**
 * Saisir un traitement au champ (T52, règle 2), depuis Aujourd'hui : la culture, puis un seul
 * écran (emplacements cochés par défaut, produit, date du jour, dose, surface calculée, cible,
 * opérateur), « Enregistrer ». Chargé à la demande (morceau à part) ; reçoit la porte, tout marche
 * hors ligne. Saisie manuelle (principe 3) : écrite au tap, « Annuler ce traitement » reste
 * possible tant que le dialogue est ouvert, puis depuis le registre (onglet Ferme).
 *
 * La dose au-dessus de la dose maximale du produit est dite (avertissement), jamais bloquée.
 *
 * Délai avant récolte (T76) : un champ du formulaire, seule source du DAR figé dans le traitement.
 * Produit venu d'e-phy (son AMM est dans le catalogue) : prérempli du DAR de l'usage de LA culture
 * traitée s'il est unique ; usages de DAR différents : l'utilisateur choisit ; aucun usage :
 * avertissement « non homologué » (non bloquant), DAR à saisir ; DAR absent d'e-phy (Q47) : vide,
 * jamais deviné. Produit sans N° AMM : DAR de la fiche. Produit dont l'AMM n'est pas dans le
 * catalogue chargé (retiré d'un catalogue plus récent, ou tapé à la main) : DAR de la fiche et avis
 * « AMM inconnu d'e-phy » (non bloquant, T79) : il a pu être fixé pour une autre culture.
 * Produit avec N° AMM et catalogue en chargement : champ vide et avis « chargement d'e-phy… » ;
 * après un échec : champ vide, avis « e-phy indisponible » (non bloquant) et bouton « Réessayer »
 * (le dialogue ne retente pas seul, T79) ; jamais le DAR de la fiche, qui peut être celui d'une autre culture.
 *
 * Plusieurs cultures (T78) : cases « Cultures traitées » ; produit, date, dose, cible et opérateur
 * communs ; pour chaque culture cochée, ses emplacements, son DAR (règle ci-dessus appliquée à
 * CETTE culture) et sa surface. Le cœur (detailsLotTraitement) juge les DAR, tout ou rien ; un
 * événement par culture, en une transaction ; « Annuler ce traitement » annule tout le lot.
 *
 * Le stock (T195) : ./StockTraitement.tsx ; une ferme qui n'en tient pas ne voit rien de plus.
 *
 * Le jour (T185) : choisi en haut de la liste, ou dans le formulaire ; les cultures proposées sont celles de CE jour.
 * Une culture cochée qui n'était pas en place le nouveau jour est dite, ne s'enregistre pas, et revient avec le jour
 * d'avant ; rien de ce qui est tapé ne se perd.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactElement } from 'react';
import { ajouterJours, avertissementDose, DAR_MAX_JOURS, detailsLotTraitement, jourMois, surfaceEmplacements, avertissementUsage, type DateCalendaire } from '@planif/core';
import type { CatalogueEphy } from '@planif/core/ephy';
import { libelleUsage } from '../../ferme/phyto/RechercheEphy.tsx';
import type { PorteDonnees } from '@planif/sync';
import '../../parcellaire/parcellaire.css';
import { annoncerSaisie } from '../cache.ts';
import { ChampRecherche, FiniesAnciennes, motsCherches, PAR_PAGE, rechercheDe, trouve } from '../recherche.tsx';
import { AVerser } from './AVerser.tsx';
import { useReglagesBouillie } from './reglages-bouillie.ts';
import { AvisRetrait, ChoixProduit, ResteApres, useStocks } from './StockTraitement.tsx';
import { CarteCulture } from './CarteCulture.tsx';
import {
  annulerLotTraitement,
  ecrireLotTraitement,
  lireCulturesEnDeuxTemps,
  lireFiniesAnciennes,
  lireProduitsUtilisables,
  lireZonesDesPlanches,
  TraitementPlusEnVigueur,
  TraitementRefuse,
  type CultureEnPlace,
  type ProduitUtilisable,
  type SaisieDuTraitement,
  type TraitementEcrit,
} from './donnees.ts';
import type { Stocks } from '../../ferme/phyto/stock-donnees.ts';
import { cleDe, raisonsHorsDate, type CultureVue } from './hors-date.ts';
import { JourDuTraitement, jourPermis } from './JourDuTraitement.tsx';
import { lireNombreSansDoute, phraseAmbigue, type NombreLu } from './nombres.ts';
import { joursRecoltes, lireRecoltesNotees, type RecolteNotee } from './recoltes-du-delai.ts';
import { chargerCatalogueParDefaut, useCatalogueEphy } from './catalogue-ephy.ts';
import { darPropose, enFrancais, ephyInconnu as usageInconnu, lireJours, sansSurface, unitePorteeParSurface, usageAChoisir, usagesCultures, type EtatCatalogue, type UsagesCulture } from './regles.ts';

export interface ProprietesSaisieTraitement {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  /** Jour du téléphone, 'AAAA-MM-JJ'. */
  readonly aujourdhui: string;
  readonly surFermer: () => void;
  /** Un traitement vient d'être écrit ou annulé : l'écran relit les délais avant récolte. */
  readonly surEcrit?: () => void;
  /** T148 : ouvert depuis une planche (3D) : sa culture est déjà choisie, cette planche seule cochée. */
  readonly depart?: { readonly cibleId: string; readonly plancheId: string };
  /**
   * Catalogue e-phy (T76) ; défaut : celui de l'appli, chargé à la demande (cache du navigateur,
   * hors ligne après un premier chargement). Un échec n'empêche rien : DAR à saisir, « Réessayer » relance (T79).
   */
  readonly chargerCatalogue?: () => Promise<CatalogueEphy>;
}

/**
 * DAR tapé pour le lot, même règle que `lireJours` (chiffres seuls) : vide → null (manquant) ;
 * tout autre texte (« 1e1 », « 0x5 », « 5. », « +3 », « 2,5 ») → NaN, que le cœur refuse (invalide).
 */
function joursDuLot(texte: string): number | null {
  const t = texte.trim();
  if (t === '') return null;
  return /^\d+$/.test(t) ? Number(t) : Number.NaN;
}

const UNITE_PAR_DEFAUT = 'L/ha';

/** Les cultures d'un jour, lues en entier (ou telles qu'on a pu les lire). */
interface CulturesDuJour {
  readonly jour: string;
  readonly cultures: readonly CultureEnPlace[];
}

/** La recherche dans une liste de cultures. Ce qu'elle en lit se calcule à la première frappe, jamais à l'ouverture. */
function useRecherche(cultures: readonly CultureEnPlace[], zones: ReadonlyMap<string, string>) {
  const [recherche, setRecherche] = useState('');
  const [montrees, setMontrees] = useState(PAR_PAGE);
  /** Dès qu'on a cherché, la liste se dessine par pages. */
  const [cherche, setCherche] = useState(false);
  const textes = useMemo(() => (cherche ? new Map(cultures.map((c) => [c, rechercheDe(c.nom, c.emplacements.map((e) => ({ code: e.code, zone: zones.get(e.id) ?? '' })))])) : null), [cultures, cherche, zones]);
  const mots = useMemo(() => motsCherches(recherche), [recherche]);
  /** Les cultures trouvées, `limite` au plus, et toujours celles à `garder` ; combien d'autres attendent. */
  const choisir = (garder: (c: CultureEnPlace) => boolean, limite = montrees) => {
    const trouvees = textes === null || mots.length === 0 ? cultures : cultures.filter((c) => trouve(textes.get(c) ?? '', mots));
    const aucune = trouvees.length === 0;
    if (trouvees.length === cultures.length && trouvees.length <= limite) return { vues: cultures, reste: 0, aucune };
    const premieres = new Set(trouvees.slice(0, limite));
    return { vues: cultures.filter((c) => premieres.has(c) || garder(c)), reste: trouvees.length - premieres.size, aucune };
  };
  return {
    recherche,
    mots,
    cherche,
    choisir,
    changer: (v: string) => {
      setRecherche(v);
      setMontrees(PAR_PAGE);
      setCherche(true);
    },
    plus: () => {
      setMontrees((n) => n + PAR_PAGE);
    },
  };
}

function VoirPlus({ reste, surPlus }: { readonly reste: number; readonly surPlus: () => void }) {
  if (reste === 0) return null;
  return (
    <button type="button" className="auj-autre" onClick={surPlus}>
      Voir plus ({reste})
    </button>
  );
}

function messageEchec(e: unknown): string {
  if (e instanceof TraitementRefuse) return `Traitement refusé : ${e.message}`;
  if (e instanceof TraitementPlusEnVigueur) return 'Ce traitement a déjà été annulé ou corrigé : rien de plus n’est enregistré.';
  return 'Le traitement n’a pas pu s’enregistrer sur ce téléphone. Réessayez ; si cela recommence, signalez-le.';
}

function IconeFermer() {
  return (
    <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

/** Une culture traitée du lot, telle qu'enregistrée : la confirmation dit son DAR (T78). */
interface LigneDuLot {
  readonly culture: CultureEnPlace;
  readonly dar: number;
  readonly ecrit: TraitementEcrit;
}

interface ProprietesFormulaire {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  /** La culture choisie à l'étape 1. */
  readonly culture: CultureEnPlace;
  /** T148 : la seule planche de `culture` cochée à l'ouverture ; absente : toutes. */
  readonly planche: string | undefined;
  /** Le jour du traitement (T185). */
  readonly jour: string;
  readonly surJour: (jour: string) => void;
  /** Les cultures en place : on peut en cocher plusieurs (T78). Celles du jour d'avant tant que celles de `jour` se lisent. */
  readonly posee: CulturesDuJour;
  /** Zone de chaque planche, pour la recherche. */
  readonly zones: ReadonlyMap<string, string>;
  readonly produits: readonly ProduitUtilisable[];
  /** T195 ; null : pas de stock, ou pas encore lu. */
  readonly stocks: Stocks | null;
  readonly etatCatalogue: EtatCatalogue;
  /** Relance le chargement du catalogue après un échec (bouton « Réessayer »). */
  readonly surReessayer: () => void;
  readonly aujourdhui: string;
  readonly occupe: boolean;
  /** T176 : les cultures à la fin passée se lisent (encore) : on n'enregistre pas avant. */
  readonly enLecture: boolean;
  /** T176 : leur lecture a échoué (`echec`) : des planches peuvent manquer ; T185, 'jour' : rien n'a pu se lire de ce jour. */
  readonly echec: 'suite' | 'jour' | null;
  readonly surRelire: () => void;
  readonly message: string | null;
  /** Une saisie par culture cochée, dans l'ordre ; `dar` : le DAR figé de chacune. */
  readonly surEnregistrer: (lot: readonly { readonly culture: CultureEnPlace; readonly dar: number; readonly saisie: SaisieDuTraitement }[]) => void;
  readonly surMessage: (m: string | null) => void;
}

/** Une culture cochée, et le jour où elle l'a été : ses planches de ce jour-là sont celles qu'on a choisies. */
interface CultureCochee extends CultureVue {
  readonly choisieLe: string;
}

/** Une surface tapée, et les planches cochées à ce moment-là. */
interface SurfaceTapee {
  readonly texte: string;
  readonly planches: string;
}

const AUCUN: ReadonlySet<string> = new Set();

type ParCulture<T> = Readonly<Record<string, T>>;

const sans = <T,>(r: ParCulture<T>, cle: string): ParCulture<T> => Object.fromEntries(Object.entries(r).filter(([k]) => k !== cle));

/** Sous le champ : « 1.200 » peut valoir 1200 ou 1,2 (T198). */
function AvisAmbigu({ id, texte, lu }: { readonly id: string; readonly texte: string; readonly lu: NombreLu }): ReactElement | null {
  return lu.ambigu === null ? null : (
    <p id={id} className="parc-erreur">
      {phraseAmbigue(texte, lu.ambigu)}
    </p>
  );
}

function Formulaire({ porte, fermeId, culture: initiale, planche, jour, surJour, posee, zones, produits, stocks, etatCatalogue, surReessayer, aujourdhui, occupe, enLecture, echec, surRelire, message, surEnregistrer, surMessage }: ProprietesFormulaire): ReactElement {
  const id = useId();
  const { cultures } = posee;
  /** Les cultures cochées, par `cleDe`, avec toutes les planches vues : un autre jour, elle ou l'une d'elles peut manquer. */
  const [cochees, setCochees] = useState<ReadonlyMap<string, CultureCochee>>(() => new Map([[cleDe(initiale), { culture: initiale, vueLe: jour, choisieLe: jour }]]));
  /** Emplacements DÉCOCHÉS, par culture : une planche lue après coup (« Réessayer ») arrive cochée, jamais oubliée. */
  const [decoches, setDecoches] = useState<ParCulture<ReadonlySet<string>>>(() =>
    initiale.emplacements.some((e) => e.id === planche) ? { [cleDe(initiale)]: new Set(initiale.emplacements.flatMap((e) => (e.id === planche ? [] : [e.id]))) } : {},
  );
  /** T185 : planches de plus un autre jour que celui du choix, pas encore touchées : décochées, et c'est dit. */
  const [enPlus, setEnPlus] = useState<ParCulture<ReadonlySet<string>>>({});
  const parCle = useMemo(() => new Map(cultures.map((c) => [cleDe(c), c])), [cultures]);
  const [derniere, setDerniere] = useState(posee);
  if (derniere !== posee) {
    setDerniere(posee);
    const suivantes = new Map(cochees);
    const plus = new Map<string, ReadonlySet<string>>();
    for (const [cle, vue] of cochees) {
      const c = parCle.get(cle);
      if (c === undefined) continue;
      const connues = new Set(vue.culture.emplacements.map((e) => e.id));
      const nouvelles = c.emplacements.filter((e) => !connues.has(e.id));
      suivantes.set(cle, { ...vue, culture: { ...c, emplacements: [...new Map([...vue.culture.emplacements, ...c.emplacements].map((e) => [e.id, e])).values()] }, vueLe: posee.jour });
      if (nouvelles.length > 0 && posee.jour !== vue.choisieLe) plus.set(cle, new Set(nouvelles.map((e) => e.id)));
    }
    setCochees(suivantes);
    if (plus.size > 0) {
      const ajouter = (avant: ParCulture<ReadonlySet<string>>) => ({ ...avant, ...Object.fromEntries([...plus].map(([cle, ids]) => [cle, new Set([...(avant[cle] ?? AUCUN), ...ids])])) });
      setDecoches(ajouter);
      setEnPlus(ajouter);
    }
  }
  const [produitId, setProduitId] = useState('');
  /** Le texte du champ ; `jour` ne prend que les dates permises. */
  const [date, setDate] = useState(jour);
  const [dose, setDose] = useState('');
  const [unite, setUnite] = useState(UNITE_PAR_DEFAUT);
  const [surfacesSaisies, setSurfacesSaisies] = useState<ParCulture<SurfaceTapee>>({});
  const [cible, setCible] = useState('');
  const [operateur, setOperateur] = useState('');
  /** DAR tapé ou choisi, par culture ; absent : la proposition (e-phy de CETTE culture, ou fiche du produit). */
  const [darsSaisis, setDarsSaisis] = useState<ParCulture<string>>({});
  const [usagesChoisis, setUsagesChoisis] = useState<ParCulture<number>>({});

  /** Les cultures traitées, dans l'ordre de la liste ; vide si aucune culture cochée n'était en place ce jour-là (T185). */
  const traitees = useMemo(() => cultures.filter((c) => cochees.has(cleDe(c))), [cultures, cochees]);
  /** T185 : cochées, mais pas en place le jour choisi : dites, jamais enregistrées. */
  const absentes = useMemo(() => (posee.jour === jour ? [...cochees].filter(([cle]) => !parCle.has(cle)).map(([, vue]) => vue) : []), [cochees, parCle, posee, jour]);
  const cleAbsentes = `${jour} ${absentes.map((a) => cleDe(a.culture)).join(' ')}`;
  const [raisons, setRaisons] = useState<{ readonly cle: string; readonly textes: ReadonlyMap<string, string> }>({ cle: '', textes: new Map() });
  useEffect(() => {
    if (absentes.length === 0) return undefined;
    let actif = true;
    const poser = (textes: ReadonlyMap<string, string>) => {
      if (actif) setRaisons({ cle: cleAbsentes, textes });
    };
    if (echec !== null) poser(new Map());
    else
      raisonsHorsDate(porte, fermeId, jour, absentes).then(poser, (e: unknown) => {
        console.error('Cultures hors date illisibles', e);
        poser(new Map());
      });
    return () => {
      actif = false;
    };
  }, [porte, fermeId, jour, absentes, cleAbsentes, echec]);
  const raisonsLues = absentes.length === 0 || raisons.cle === cleAbsentes;
  /** T185 : les planches cochées d'une culture encore en place, mais pas elles. */
  const planchesAbsentes = (c: CultureEnPlace): readonly string[] => {
    const la = new Set(c.emplacements.map((e) => e.id));
    return (cochees.get(cleDe(c))?.culture.emplacements ?? []).filter((e) => !la.has(e.id) && decoches[cleDe(c)]?.has(e.id) !== true).map((e) => e.code);
  };
  const recherche = useRecherche(cultures, zones);
  const lot = traitees.length > 1;
  const produit = produits.find((p) => p.id === produitId) ?? null;
  const stock = produit === null ? undefined : stocks?.get(produit.id.toLowerCase());
  const catalogue = etatCatalogue.sorte === 'lu' ? etatCatalogue.catalogue : null;
  const ephy = useMemo(() => usagesCultures(catalogue, produit, traitees), [catalogue, produit, traitees]);
  const ephyInconnu = usageInconnu(produit, etatCatalogue);
  /** Produit avec N° AMM, catalogue lu, AMM absent du catalogue : DAR de la fiche, avec un avis (T79). */
  const ammInconnu = produit !== null && produit.numeroAmm !== '' && catalogue !== null && ephy === null;
  const pourCulture = lot ? 'chaque culture' : 'cette culture';
  const avisEphy = useRef<HTMLDivElement>(null);
  /** « Réessayer » touché : si le catalogue est lu, le focus passe au DAR de la première culture (l'avis disparaît). */
  const reessaiEnCours = useRef(false);
  useEffect(() => {
    if (etatCatalogue.sorte === 'chargement' || !reessaiEnCours.current) return;
    reessaiEnCours.current = false;
    if (etatCatalogue.sorte === 'lu') document.getElementById(lot ? `${id}-dar-0` : `${id}-dar`)?.focus();
  }, [etatCatalogue.sorte, id, lot]);
  const doseLue = lireNombreSansDoute(dose);
  const valeurDose = doseLue.valeur;
  const bouillie = useReglagesBouillie(fermeId);
  const avertissement = produit === null || valeurDose === null ? null : avertissementDose({ valeur: valeurDose, unite }, produit.doseMaximale, bouillie.volume.valeur);

  const cochesDe = (c: CultureEnPlace): ReadonlySet<string> => new Set(c.emplacements.map((e) => e.id).filter((e) => decoches[cleDe(c)]?.has(e) !== true));
  const emplacementsDe = (c: CultureEnPlace) => c.emplacements.filter((e) => cochesDe(c).has(e.id));
  const planchesDe = (c: CultureEnPlace): string => emplacementsDe(c).map((e) => e.id).join(' ');
  const surfaceCalculee = (c: CultureEnPlace): string => enFrancais(surfaceEmplacements(emplacementsDe(c)));
  /** Une surface tapée n'est jamais remplacée. T188 : aucune planche, la surface est inconnue, pas « 0 ». */
  const surfaceDe = (c: CultureEnPlace): string => surfacesSaisies[cleDe(c)]?.texte ?? (c.emplacements.length === 0 || sansSurface(emplacementsDe(c)).length > 0 ? '' : surfaceCalculee(c));
  const surfaceLue = (c: CultureEnPlace): NombreLu => lireNombreSansDoute(surfaceDe(c));
  /** T195 : les planches cochées sans largeur, si rien n'est tapé : leur somme serait trop petite, la surface est inconnue. */
  const largeursInconnues = (c: CultureEnPlace): readonly string[] => (surfaceDe(c).trim() === '' ? sansSurface(emplacementsDe(c)) : []);
  /** T188, T195 : sans planche, ou sans largeur, la surface peut rester vide (écrite 0, « surface inconnue » au registre). */
  const surfaceManque = (c: CultureEnPlace): boolean => surfaceLue(c).valeur === null && !(surfaceDe(c).trim() === '' && (c.emplacements.length === 0 || largeursInconnues(c).length > 0));
  /** T185 : tapée pour d'autres planches que celles cochées maintenant : l'écart à dire, sinon null. */
  const surfaceGardee = (c: CultureEnPlace): string | null => {
    const tapee = surfacesSaisies[cleDe(c)];
    if (tapee === undefined || tapee.planches === planchesDe(c)) return null;
    const { valeur } = lireNombreSansDoute(tapee.texte);
    if (valeur === null || enFrancais(valeur) === surfaceCalculee(c)) return null;
    // Une largeur inconnue, ou aucune planche : le calcul serait faux.
    return emplacementsDe(c).length === 0 || sansSurface(emplacementsDe(c)).length > 0 ? `Surface : ${enFrancais(valeur)} m² gardés ; les planches cochées ont changé.` : `Surface : ${enFrancais(valeur)} m² gardés, ${surfaceCalculee(c)} m² pour les planches cochées.`;
  };
  /** T185 : les planches de plus de ce jour-là, pas encore cochées ni refusées. */
  const planchesEnPlus = (c: CultureEnPlace): readonly string[] => c.emplacements.filter((e) => enPlus[cleDe(c)]?.has(e.id) === true).map((e) => e.code);
  const ephyDe = (c: CultureEnPlace): UsagesCulture | null => ephy?.get(c.cibleId) ?? null;
  const darDe = (c: CultureEnPlace): string => {
    const saisi = darsSaisis[cleDe(c)];
    return saisi ?? darPropose(produit, ephyInconnu, ephyDe(c));
  };
  const choixUsageDe = (c: CultureEnPlace): boolean => usageAChoisir(ephyDe(c));

  function basculerCulture(c: CultureEnPlace): void {
    setCochees((avant) => {
      const n = new Map(avant);
      if (!n.delete(cleDe(c))) n.set(cleDe(c), { culture: c, vueLe: posee.jour, choisieLe: posee.jour });
      return n.size === 0 ? avant : n;
    });
    // Recochée : tous ses emplacements, sa surface recalculée, son DAR proposé à nouveau.
    setDecoches((avant) => sans(avant, cleDe(c)));
    setEnPlus((avant) => sans(avant, cleDe(c)));
    setSurfacesSaisies((avant) => sans(avant, cleDe(c)));
    setDarsSaisis((avant) => sans(avant, cleDe(c)));
    setUsagesChoisis((avant) => sans(avant, cleDe(c)));
  }

  function basculer(c: CultureEnPlace, e: string): void {
    setDecoches((avant) => {
      const n = new Set(avant[cleDe(c)] ?? []);
      if (n.has(e)) n.delete(e);
      else n.add(e);
      return { ...avant, [cleDe(c)]: n };
    });
    setEnPlus((avant) => ({ ...avant, [cleDe(c)]: new Set([...(avant[cleDe(c)] ?? AUCUN)].filter((x) => x !== e)) }));
  }

  function choisirProduit(v: string): void {
    setProduitId(v);
    setDarsSaisis({});
    setUsagesChoisis({});
    const p = produits.find((x) => x.id === v);
    if (p?.doseMaximale != null) setUnite(p.doseMaximale.unite);
  }

  /** Le problème commun à tout le lot (hors DAR), ou null. */
  function problemeCommun(): string | null {
    const sansEmplacement = traitees.find((c) => c.emplacements.length > 0 && emplacementsDe(c).length === 0);
    const aSaisir = traitees.find(surfaceManque);
    if (doseLue.ambigu !== null) return `Dose : ${phraseAmbigue(dose, doseLue.ambigu)}`;
    const surfaceAmbigue = aSaisir === undefined ? null : surfaceLue(aSaisir).ambigu;
    if (valeurDose !== null && unite.trim() !== '' && aSaisir !== undefined && surfaceAmbigue !== null) return `Surface traitée${lot ? ` pour ${aSaisir.nom}` : ''} : ${phraseAmbigue(surfaceDe(aSaisir), surfaceAmbigue)}`;
    return valeurDose === null
      ? 'Indiquez la dose (un nombre, virgule acceptée).'
      : unite.trim() === ''
        ? 'Indiquez l’unité de la dose.'
        : aSaisir !== undefined
          ? `Indiquez la surface traitée en m² (un nombre)${lot ? ` pour ${aSaisir.nom}` : ''}.`
          : cible.trim() === ''
            ? 'Indiquez la cible (ravageur ou maladie).'
            : date === '' || date > aujourdhui
              ? 'La date du traitement ne peut pas être après aujourd’hui.'
              : date !== jour
                ? 'Indiquez la date du traitement.'
              : sansEmplacement !== undefined
                ? `Cochez au moins un emplacement traité${lot ? ` pour ${sansEmplacement.nom}` : ''}.`
                : null;
  }

  function enregistrer(): void {
    if (produit === null) {
      surMessage('Choisissez le produit.');
      return;
    }
    if (traitees.length === 0) {
      surMessage('Aucune des cultures cochées n’était en place à cette date : changez la date, ou cochez une autre culture.');
      return;
    }
    // Une seule culture : le DAR d'abord, comme avant T78.
    const seule = lot ? undefined : traitees[0];
    if (seule !== undefined && lireJours(darDe(seule)) === null) {
      surMessage(`Indiquez le délai avant récolte (jours entiers, ${String(DAR_MAX_JOURS)} au plus)${choixUsageDe(seule) ? ', ou choisissez l’usage e-phy' : ''}.`);
      return;
    }
    const commun = problemeCommun();
    if (commun !== null || valeurDose === null) {
      surMessage(commun);
      return;
    }
    // Le DAR de chaque culture est jugé par le cœur : tout ou rien, aucun deviné (T78).
    const r = detailsLotTraitement(
      produit,
      { dose: { valeur: valeurDose, unite: unite.trim() }, cible, operateur },
      date,
      traitees.map((c) => ({ cultureId: c.cibleId, surfaceTraiteeM2: surfaceLue(c).valeur ?? 0, delaiAvantRecolteJours: joursDuLot(darDe(c)) })),
    );
    if (!r.ok) {
      const fautive = traitees.find((c) => c.cibleId === r.erreur.champ);
      const nom = fautive?.nom ?? '';
      surMessage(
        r.erreur.code === 'dar_manquant'
          ? `Indiquez le délai avant récolte pour ${nom}${fautive !== undefined && choixUsageDe(fautive) ? ', ou choisissez son usage e-phy' : ''}.`
          : r.erreur.code === 'dar_invalide'
            ? `Délai avant récolte de ${nom} : jours entiers, de 0 à ${String(DAR_MAX_JOURS)}.`
            : 'Cochez au moins une culture traitée, une seule fois chacune.',
      );
      return;
    }
    surMessage(null);
    surEnregistrer(
      traitees.map((c) => {
        const dar = joursDuLot(darDe(c)) ?? 0;
        return {
          culture: c,
          dar,
          saisie: {
            culture: c.cible,
            emplacementIds: emplacementsDe(c).map((e) => e.id),
            // Le DAR figé est celui du champ de CETTE culture, pas forcément celui de la fiche (T76, T78).
            produit: { ...produit, delaiAvantRecolteJours: dar },
            date,
            dose: { valeur: valeurDose, unite: unite.trim() },
            surfaceTraiteeM2: surfaceLue(c).valeur ?? 0,
            cible,
            operateur,
          },
        };
      }),
    );
  }

  /** Emplacements d'une culture ; T69 : la dernière planche cochée le reste (un traitement sans planche bloquerait toute la culture). */
  const emplacements = (c: CultureEnPlace, legende: string) =>
    c.emplacements.length > 0 && (
      <fieldset className="parc-champ-bloc" style={{ border: 0, margin: 0, padding: 0 }}>
        <legend className="parc-etiquette">{legende}</legend>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {c.emplacements.map((e) => (
            <label key={e.id} className="parc-bouton-secondaire" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={cochesDe(c).has(e.id)} disabled={cochesDe(c).has(e.id) && cochesDe(c).size === 1} style={{ width: 28, height: 28 }} onChange={() => { basculer(c, e.id); }} />
              {e.code}
            </label>
          ))}
        </div>
      </fieldset>
    );

  const avertissementCulture = (c: CultureEnPlace) => {
    const e = ephyDe(c);
    return (
      e !== null &&
      !e.homologue && (
        <p data-testid="avertissement-culture" data-cible={c.cibleId} role="status" className="parc-erreur">
          Produit non homologué sur cette culture dans e-phy ({c.espece}). Vérifiez avant de traiter ; le délai avant récolte est à saisir.
        </p>
      )
    );
  };

  /**
   * DAR tapé (par exemple pendant qu'e-phy manquait) gardé, mais e-phy propose autre chose : le DAR
   * proposé, sinon null (T79). Nombres comparés : « 01 » vaut 1 j ; un texte qui n'est pas un nombre diffère.
   */
  const autreDarDe = (c: CultureEnPlace): number | null => {
    const saisi = darsSaisis[cleDe(c)]?.trim() ?? '';
    const propose = ephyDe(c)?.dar ?? null;
    return propose !== null && saisi !== '' && (!/^\d+$/.test(saisi) || Number(saisi) !== propose) ? propose : null;
  };

  const choixUsage = (c: CultureEnPlace, k: number) => {
    const e = ephyDe(c);
    if (e === null || !choixUsageDe(c)) return null;
    return (
      <div role="radiogroup" aria-label={lot ? `Usage e-phy pour ${c.nom}` : 'Usage e-phy pour cette culture'} className="parc-champ-bloc">
        <span className="parc-etiquette">Usage e-phy (le délai avant récolte en dépend)</span>
        <div className="parc-liste">
          {e.candidats.map((u, i) => (
            <label key={`${String(i)}-${libelleUsage(u)}`} className="parc-bouton-secondaire" style={{ display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left' }}>
              <input
                type="radio"
                name={`${id}-usage-${String(k)}`}
                checked={usagesChoisis[cleDe(c)] === i}
                style={{ width: 24, height: 24, flex: 'none' }}
                onChange={() => {
                  setUsagesChoisis((avant) => ({ ...avant, [cleDe(c)]: i }));
                  setDarsSaisis((avant) => ({ ...avant, [cleDe(c)]: u.dar === null ? '' : String(u.dar) }));
                }}
              />
              {libelleUsage(u)}
            </label>
          ))}
        </div>
      </div>
    );
  };

  /** L'avis « e-phy propose N j » n'est pas une région live (relu à chaque frappe) : le champ le cite par aria-describedby. */
  const champDar = (c: CultureEnPlace, cle: string, suffixe: string) => {
    const autreDar = autreDarDe(c);
    const idAvis = `${id}-dar-propose${cle}`;
    return (
      <div className="parc-champ-bloc">
        <label className="parc-etiquette" htmlFor={`${id}-dar${cle}`}>
          Délai avant récolte (jours){suffixe}
        </label>
        <input
          id={`${id}-dar${cle}`}
          className="parc-champ"
          inputMode="numeric"
          autoComplete="off"
          aria-describedby={autreDar === null ? undefined : idAvis}
          value={darDe(c)}
          onChange={(e) => { const v = e.target.value; setDarsSaisis((avant) => ({ ...avant, [cleDe(c)]: v })); }}
        />
        {autreDar !== null && (
          <p id={idAvis} data-testid="avertissement-dar-saisi" data-cible={c.cibleId} className="parc-aide">
            Délai saisi gardé : e-phy propose {String(autreDar)} j pour {lot ? c.nom : 'cette culture'}.
          </p>
        )}
      </div>
    );
  };

  const champSurface = (c: CultureEnPlace, cle: string, suffixe: string) => (
    <div className="parc-champ-bloc">
      <label className="parc-etiquette" htmlFor={`${id}-surface${cle}`}>
        Surface traitée (m²){suffixe}
      </label>
      <input id={`${id}-surface${cle}`} className="parc-champ" inputMode="decimal" autoComplete="off" aria-describedby={surfaceLue(c).ambigu === null ? undefined : `${id}-surface-avis${cle}`} placeholder={c.emplacements.length === 0 || largeursInconnues(c).length > 0 ? 'inconnue' : undefined} value={surfaceDe(c)} onChange={(e) => { const v = e.target.value; setSurfacesSaisies((avant) => ({ ...avant, [cleDe(c)]: { texte: v, planches: planchesDe(c) } })); }} />
      <AvisAmbigu id={`${id}-surface-avis${cle}`} texte={surfaceDe(c)} lu={surfaceLue(c)} />
      {surfaceGardee(c) !== null && (
        <p data-testid="surface-gardee" data-cible={c.cibleId} role="status" className="parc-aide">
          {surfaceGardee(c)}
        </p>
      )}
      {largeursInconnues(c).length > 0 && (
        <p data-testid="surface-incomplete" role="status" className="parc-erreur">
          Surface incomplète : largeur {largeursInconnues(c).length > 1 ? 'des planches' : 'de la planche'} {largeursInconnues(c).join(', ')} inconnue. Tapez la surface traitée, sinon le registre dira « surface inconnue »
          {stocks !== null && ' et le stock ne comptera pas ce traitement'}.
        </p>
      )}
    </div>
  );

  /** La culture traitée quand il n'y en a qu'une ; null : aucune ce jour-là. */
  const seule = lot ? null : (traitees[0] ?? null);
  const affichees = recherche.choisir((c) => cochees.has(cleDe(c)));

  // T185 : ce qui a déjà été récolté pendant le délai de ce traitement. Le DAR de chacune, s'il est lisible.
  const aVenir = date !== jour || produit === null ? [] : traitees.flatMap((c) => {
    const jours = lireJours(darDe(c));
    // T188 : des planches, aucune cochée : pas « toute la culture », rien à citer tant qu'on n'a pas coché.
    if (jours === null || (c.emplacements.length > 0 && emplacementsDe(c).length === 0)) return [];
    const cultureId = c.cible === null ? null : c.cible.sorte === 'serie' ? c.cible.serieId : c.cible.campagneId;
    return [{ culture: c, traitement: { date: jour, recolteAutoriseeLe: ajouterJours(jour as DateCalendaire, jours), emplacementIds: emplacementsDe(c).map((e) => e.id), cultureId } }];
  });
  const fin = aVenir.reduce((max, a) => (a.traitement.recolteAutoriseeLe > max ? a.traitement.recolteAutoriseeLe : max), jour);
  const [recoltes, setRecoltes] = useState<{ readonly cle: string; readonly notees: readonly RecolteNotee[] | null }>({ cle: '', notees: [] });
  /** Ces jours-là : sans délai, rien à lire. « Enregistrer » attend que ce soit lu, ou en échec. */
  const cleRecoltes = `${jour} ${fin}`;
  const recoltesEnLecture = fin !== jour && recoltes.cle !== cleRecoltes;
  useEffect(() => {
    if (fin === jour) return undefined;
    let actif = true;
    lireRecoltesNotees(porte, fermeId, jour, fin).then(
      (notees) => {
        if (actif) setRecoltes({ cle: cleRecoltes, notees });
      },
      (e: unknown) => {
        console.error('Récoltes déjà notées illisibles', e);
        if (actif) setRecoltes({ cle: cleRecoltes, notees: null });
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, fermeId, jour, fin, cleRecoltes]);
  const recoltees = fin === jour || recoltesEnLecture || recoltes.notees === null ? [] : aVenir.flatMap(({ culture, traitement }) => {
    const jours = joursRecoltes(recoltes.notees ?? [], traitement);
    return jours.length === 0 ? [] : [{ culture, autorisee: traitement.recolteAutoriseeLe, memeJour: jours.includes(jour), apres: jours.filter((j) => j > jour) }];
  });

  /** T188 : en place ce jour-là sans planche : le traitement vaut pour toute la culture, et c'est dit avant. */
  const surToute = posee.jour === jour && !enLecture ? traitees.filter((c) => c.emplacements.length === 0) : [];
  const pasLues = (codes: readonly string[]): string => (echec === null ? 'pas en place à cette date' : codes.length > 1 ? 'n’ont pas pu être lues' : 'n’a pas pu être lue');
  const partiellement = traitees.filter((c) => c.emplacements.length > 0 && planchesAbsentes(c).length > 0);

  return (
    <div className="parc-carte">
      {echec !== null && (
        <div role="alert" className="parc-erreur">
          <p style={{ margin: 0 }}>{echec === 'jour' ? 'Les cultures en place à cette date n’ont pas pu se lire.' : 'Les cultures dont la fin est passée n’ont pas pu se lire : des planches peuvent manquer.'}</p>
          <button type="button" className="parc-bouton-secondaire" onClick={surRelire}>
            Réessayer
          </button>
        </div>
      )}
      {enLecture && (
        <p role="status" className="parc-aide">
          Lecture des planches…
        </p>
      )}
      {cultures.length > (seule === null && !lot ? 0 : 1) && (
        <fieldset className="parc-champ-bloc" style={{ border: 0, margin: 0, padding: 0 }}>
          <legend className="parc-etiquette">Cultures traitées</legend>
          <ChampRecherche valeur={recherche.recherche} surChanger={recherche.changer} />
          {affichees.aucune && <p className="parc-aide">Aucune culture trouvée.</p>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {affichees.vues.map((c, k) => {
              // Deux cultures de même nom : les planches et la fin les distinguent, à l'œil et au lecteur d'écran.
              const description = [c.emplacements.map((e) => e.code).join(' · '), c.mention ?? ''].filter((x) => x !== '').join(' · ');
              return (
                <label key={c.cibleId} className="parc-bouton-secondaire" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, textAlign: 'left' }}>
                  {/* La dernière culture cochée le reste : un traitement vise au moins une culture. */}
                  <input type="checkbox" aria-label={c.nom} aria-describedby={description === '' ? undefined : `${id}-culture-${String(k)}`} checked={cochees.has(cleDe(c))} disabled={cochees.has(cleDe(c)) && traitees.length === 1} style={{ width: 28, height: 28, flex: 'none' }} onChange={() => { basculerCulture(c); }} />
                  <span>
                    {c.nom}
                    {description !== '' && (
                      <span id={`${id}-culture-${String(k)}`} className="parc-aide" style={{ display: 'block', margin: 0 }}>
                        {description}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
          <VoirPlus reste={affichees.reste} surPlus={recherche.plus} />
        </fieldset>
      )}
      {seule !== null && emplacements(seule, 'Emplacements')}
      <div className="parc-champ-bloc">
        <label className="parc-etiquette" htmlFor={`${id}-produit`}>
          Produit
        </label>
        <ChoixProduit id={`${id}-produit`} valeur={produitId} surChoisir={choisirProduit} produits={produits} stocks={stocks} catalogue={catalogue} cultures={traitees} />
      </div>
      <AvisRetrait produit={produit} catalogue={catalogue} />
      {(ephyInconnu || ammInconnu) && (
        // Un seul conteneur role="status", du chargement à l'échec et au nouvel essai : les lecteurs
        // d'écran suivent le même nœud ; il reçoit le focus quand « Réessayer » disparaît (T79).
        <div ref={avisEphy} tabIndex={-1} data-testid="avertissement-ephy" role="status" className={ephyInconnu && etatCatalogue.sorte !== 'echec' ? 'parc-aide' : 'parc-erreur'}>
          {ammInconnu ? (
            <p style={{ margin: 0 }}>AMM inconnu d’e-phy : vérifiez le DAR pour {pourCulture} (repris de la fiche du produit).</p>
          ) : etatCatalogue.sorte === 'echec' ? (
            <>
              <p style={{ margin: 0 }}>e-phy indisponible sur ce téléphone : vérifiez le DAR pour {pourCulture}, puis saisissez-le.</p>
              <button
                type="button"
                className="parc-bouton-secondaire"
                onClick={() => {
                  avisEphy.current?.focus();
                  reessaiEnCours.current = true;
                  surReessayer();
                }}
              >
                Réessayer
              </button>
            </>
          ) : (
            <p style={{ margin: 0 }}>Chargement d’e-phy… le DAR de {pourCulture} sera proposé dès qu’il est lu.</p>
          )}
        </div>
      )}
      {lot ? (
        traitees.map((c, k) => (
          <fieldset key={c.cibleId} className="parc-champ-bloc" style={{ border: 0, margin: 0, padding: 0 }}>
            <legend className="parc-etiquette">
              <strong>{c.nom}</strong>
            </legend>
            {emplacements(c, `Emplacements · ${c.nom}`)}
            {avertissementCulture(c)}
            {choixUsage(c, k)}
            <div className="parc-grille">
              {champDar(c, `-${String(k)}`, ` · ${c.nom}`)}
              {champSurface(c, `-${String(k)}`, ` · ${c.nom}`)}
            </div>
          </fieldset>
        ))
      ) : seule === null ? null : (
        <>
          {avertissementCulture(seule)}
          {choixUsage(seule, 0)}
        </>
      )}
      <div className="parc-grille">
        {seule !== null && champDar(seule, '', '')}
        <div className="parc-champ-bloc">
          <label className="parc-etiquette" htmlFor={`${id}-dose`}>
            Dose
          </label>
          <input id={`${id}-dose`} className="parc-champ" inputMode="decimal" autoComplete="off" aria-describedby={doseLue.ambigu === null ? undefined : `${id}-dose-avis`} value={dose} onChange={(e) => { setDose(e.target.value); }} />
          <AvisAmbigu id={`${id}-dose-avis`} texte={dose} lu={doseLue} />
        </div>
        <div className="parc-champ-bloc">
          <label className="parc-etiquette" htmlFor={`${id}-unite`}>
            Unité
          </label>
          <input id={`${id}-unite`} className="parc-champ" autoComplete="off" value={unite} onChange={(e) => { setUnite(e.target.value); }} />
        </div>
        {seule !== null && champSurface(seule, '', '')}
        <div className="parc-champ-bloc">
          <label className="parc-etiquette" htmlFor={`${id}-date`}>
            Date
          </label>
          <input id={`${id}-date`} className="parc-champ" type="date" max={aujourdhui} value={date} onChange={(e) => { const v = e.target.value; setDate(v); if (jourPermis(v, aujourdhui)) surJour(v); }} />
        </div>
        {(absentes.length > 0 || partiellement.length > 0 || surToute.length > 0) && raisonsLues && (
          <div role="status" className="parc-large parc-erreur">
            {absentes.map(({ culture: c }) => (
              <p key={cleDe(c)} data-testid="hors-date" data-cible={c.cibleId} style={{ margin: 0 }}>
                <strong>{c.nom}</strong> : {raisons.textes.get(cleDe(c)) ?? (echec === null ? 'pas en place à cette date' : 'n’a pas pu être lue')}. Pas de traitement noté pour elle.
              </p>
            ))}
            {partiellement.map((c) => [c, planchesAbsentes(c)] as const).map(([c, codes]) => (
              <p key={cleDe(c)} data-testid="planches-hors-date" data-cible={c.cibleId} style={{ margin: 0 }}>
                <strong>{c.nom}</strong> : {codes.join(', ')} {pasLues(codes)}, {codes.length > 1 ? 'pas notées' : 'pas notée'}.
              </p>
            ))}
            {surToute.map((c) => [c, planchesAbsentes(c)] as const).map(([c, codes]) => (
              <p key={cleDe(c)} data-testid="toute-la-culture" data-cible={c.cibleId} style={{ margin: 0 }}>
                <strong>{c.nom}</strong> : {codes.length > 0 ? `${codes.join(', ')} ${pasLues(codes)}` : echec === null ? 'aucune planche en place à cette date' : 'aucune planche lue'}. Le traitement sera noté sur toute la culture.
                {surfacesSaisies[cleDe(c)] === undefined && ' Surface inconnue : indiquez-la si vous la connaissez.'}
              </p>
            ))}
          </div>
        )}
        {traitees.some((c) => planchesEnPlus(c).length > 0) && (
          <div role="status" className="parc-large parc-erreur">
            {traitees.map((c) => [c, planchesEnPlus(c)] as const).filter(([, codes]) => codes.length > 0).map(([c, codes]) => (
              <p key={cleDe(c)} data-testid="planches-en-plus" data-cible={c.cibleId} style={{ margin: 0 }}>
                <strong>{c.nom}</strong> : {codes.length > 1 ? `${codes.join(', ')} étaient aussi en place ce jour-là. Cochez-les si elles ont été traitées.` : `${codes.join('')} était aussi en place ce jour-là. Cochez-la si elle a été traitée.`}
              </p>
            ))}
          </div>
        )}
        <div className="parc-champ-bloc parc-large">
          <label className="parc-etiquette" htmlFor={`${id}-cible`}>
            Cible
          </label>
          <input id={`${id}-cible`} className="parc-champ" autoComplete="off" placeholder="mildiou, pucerons…" value={cible} onChange={(e) => { setCible(e.target.value); }} />
        </div>
        <div className="parc-champ-bloc parc-large">
          <label className="parc-etiquette" htmlFor={`${id}-operateur`}>
            Opérateur
          </label>
          <input id={`${id}-operateur`} className="parc-champ" autoComplete="name" placeholder="facultatif" value={operateur} onChange={(e) => { setOperateur(e.target.value); }} />
        </div>
      </div>
      {lot && unite.trim() !== '' && !unitePorteeParSurface(unite) && (
        <p data-testid="avertissement-unite-lot" role="status" className="parc-erreur">
          Unité « {unite.trim()} » : c’est une quantité totale, et elle sera notée telle quelle pour chaque culture. Préférez une dose par hectare (L/ha, kg/ha), ou saisissez chaque culture à part.
        </p>
      )}
      {avertissement !== null && (
        <p data-testid="avertissement-dose" role="status" className="parc-erreur">
          {avertissement}
        </p>
      )}
      {valeurDose !== null && traitees.map((c) => {
        // L'usage choisi, sinon tous les usages possibles ; sans catalogue, rien n'est dit de l'usage.
        const choisi = usagesChoisis[cleDe(c)];
        const candidats = ephyDe(c)?.candidats ?? [];
        const usages = choisi === undefined ? candidats : candidats.slice(choisi, choisi + 1);
        const texte = avertissementUsage(c.nom, { valeur: valeurDose, unite: unite.trim() }, usages.map((u) => u.dose), bouillie.volume.valeur);
        return (
          texte !== null && (
            <p key={c.cibleId} data-testid="avertissement-usage" data-cible={c.cibleId} role="status" className="parc-erreur">
              {texte}
            </p>
          )
        );
      })}
      {recoltees.length > 0 && (
        <div role="status" className="parc-erreur">
          {recoltees.map(({ culture: c, autorisee, memeJour, apres }) => (
            <p key={cleDe(c)} data-testid="recolte-pendant-delai" data-cible={c.cibleId} style={{ margin: 0 }}>
              {apres.length > 0 && (
                <>
                  <strong>{c.nom}</strong> : récolte déjà notée le {apres.map(jourMois).join(', le ')}, pendant le délai avant récolte (récolte autorisée le {jourMois(autorisee)}). Vérifiez la date avant d’enregistrer.{' '}
                </>
              )}
              {memeJour && (
                <>
                  <strong>{c.nom}</strong> : récolte notée le même jour ({jourMois(jour)}). Vérifiez qu’elle a eu lieu avant le traitement.
                </>
              )}
            </p>
          ))}
        </div>
      )}
      {fin !== jour && !recoltesEnLecture && recoltes.notees === null && (
        <p role="status" className="parc-aide">
          Les récoltes déjà notées n’ont pas pu se lire : vérifiez qu’aucune ne tombe pendant le délai.
        </p>
      )}
      {valeurDose !== null && traitees.length > 0 && (
        <AVerser
          reglages={bouillie}
          dose={{ valeur: valeurDose, unite: unite.trim() }}
          surfacesM2={traitees.map((c) => surfaceLue(c).valeur ?? 0)}
          recoltes={aVenir.map(({ culture: c, traitement }) => ({ cle: c.cibleId, nom: lot ? c.nom : null, jour: traitement.recolteAutoriseeLe }))}
        />
      )}
      {stock !== undefined && valeurDose !== null && traitees.length > 0 && traitees.every((c) => surfaceLue(c).ambigu === null) && (
        // La surface telle qu'elle s'enregistre : le reste annoncé est celui que le calcul donnera ensuite.
        <ResteApres stock={stock} dose={{ valeur: valeurDose, unite: unite.trim() }} jour={jour} traitees={traitees.map((c) => ({ nom: c.nom, surfaceM2: surfaceLue(c).valeur ?? 0 }))} />
      )}
      {message !== null && (
        <p role="alert" className="parc-erreur">
          {message}
        </p>
      )}
      <div className="parc-actions">
        <button type="button" className="parc-bouton-principal" disabled={occupe || enLecture || posee.jour !== jour || !raisonsLues || recoltesEnLecture} onClick={enregistrer}>
          Enregistrer
        </button>
        {recoltesEnLecture && (
          <p role="status" className="parc-aide" style={{ flexBasis: '100%' }}>
            Lecture des récoltes…
          </p>
        )}
      </div>
    </div>
  );
}

const AUCUNE: readonly CultureEnPlace[] = [];
const SANS_ZONES: ReadonlyMap<string, string> = new Map();

type Etape =
  | { readonly sorte: 'culture' }
  | { readonly sorte: 'formulaire'; readonly culture: CultureEnPlace }
  | { readonly sorte: 'enregistre'; readonly culture: CultureEnPlace; readonly date: string; readonly lot: readonly LigneDuLot[]; readonly annule: boolean };

export function SaisieTraitement({ porte, fermeId, aujourdhui, surFermer, surEcrit, depart, chargerCatalogue = chargerCatalogueParDefaut }: ProprietesSaisieTraitement): ReactElement {
  const idTitre = useId();
  const titre = useRef<HTMLHeadingElement>(null);
  /** T185 : le jour choisi ; null : aujourd'hui, sans rien toucher. */
  const [choisi, setChoisi] = useState<string | null>(null);
  const jour = choisi ?? aujourdhui;
  const [produits, setProduits] = useState<readonly ProduitUtilisable[] | null>(null);
  /** `premieres` : les cartes montrées d'abord, et si elles avaient une mention : la suite les complète sans les agrandir. */
  const [lue, setLu] = useState<(CulturesDuJour & { readonly premieres: ReadonlyMap<string, boolean>; readonly complet: boolean }) | null>(null);
  /** Jamais la liste d'un jour quitté. */
  const lu = lue?.jour === jour ? lue : null;
  /** T185 : la dernière liste sûre, que le formulaire garde pendant qu'un autre jour se lit. */
  const [posee, setPosee] = useState<CulturesDuJour | null>(null);
  const [echecSuite, setEchecSuite] = useState(false);
  /** « Réessayer » : relit tout. */
  const [essai, setEssai] = useState(0);
  /** Carte touchée avant la fin des lectures : le formulaire s'ouvrira de lui-même, avec toutes ses planches. */
  const [touchee, setTouchee] = useState<string | null>(depart?.cibleId ?? null);
  const [echecLecture, setEchecLecture] = useState(false);
  const [etape, setEtape] = useState<Etape>({ sorte: 'culture' });
  const [occupe, setOccupe] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** T176 : une grande ferme a des centaines de cultures en place : les premières d'abord, le reste juste après. */
  const [toutesDessinees, setToutesDessinees] = useState(false);
  useEffect(() => {
    if (lue === null) return undefined;
    let t = 0;
    const r = requestAnimationFrame(() => {
      t = window.setTimeout(() => {
        setToutesDessinees(true);
      }, 0);
    });
    return () => {
      cancelAnimationFrame(r);
      window.clearTimeout(t);
    };
  }, [lue]);
  /** T176 : cultures finies depuis plus d'un an, pas proposées ; comptées après l'affichage de la liste. */
  const [anciennes, setAnciennes] = useState(0);
  const complet = lu?.complet === true;
  useEffect(() => {
    if (!complet) return undefined;
    let actif = true;
    lireFiniesAnciennes(porte, fermeId, jour).then(
      (l) => {
        if (actif) setAnciennes(l.length);
      },
      (e: unknown) => {
        console.error('Cultures finies illisibles', e);
      },
    );
    return () => {
      actif = false;
    };
  }, [complet, porte, fermeId, jour]);
  const [zones, setZones] = useState(SANS_ZONES);
  useEffect(() => {
    if (!complet) return undefined;
    let actif = true;
    lireZonesDesPlanches(porte, fermeId).then(
      (z) => {
        if (actif) setZones(z);
      },
      (e: unknown) => {
        console.error('Zones illisibles', e);
      },
    );
    return () => {
      actif = false;
    };
  }, [complet, porte, fermeId]);
  /** Une fois lancé, un autre jour ne le relit pas. */
  const [listeLue, setListeLue] = useState(false);
  if (!listeLue && (complet || echecSuite || echecLecture)) setListeLue(true);
  const stocks = useStocks(porte, fermeId, listeLue);
  const avecAmm = produits?.some((p) => p.numeroAmm !== '') === true;
  const recherche = useRecherche(lu?.cultures ?? AUCUNE, zones);


  // Le catalogue e-phy n'est chargé que si un produit de la ferme a un N° AMM.
  const { etat: etatCatalogue, reessayer } = useCatalogueEphy(avecAmm, chargerCatalogue);

  useEffect(() => {
    titre.current?.focus();
  }, []);

  useEffect(() => {
    let actif = true;
    Promise.all([lireCulturesEnDeuxTemps(porte, fermeId, jour, aujourdhui), lireProduitsUtilisables(porte, fermeId)]).then(
      ([{ courantes, toutes }, produitsLus]) => {
        const premieres = new Map(courantes.map((c) => [c.cibleId, c.mention !== null]));
        // Même arrêtée, la suite est attendue : son échec ne doit pas rester sans réponse.
        toutes.then(
          (cultures) => {
            if (!actif) return;
            setLu((avant) => ({ jour, cultures, premieres: avant?.jour === jour ? avant.premieres : premieres, complet: true }));
            setPosee({ jour, cultures });
          },
          (e: unknown) => {
            console.error('Cultures à la fin passée illisibles', e);
            if (!actif) return;
            setEchecSuite(true);
            setPosee({ jour, cultures: courantes });
          },
        );
        if (!actif) return;
        setProduits(produitsLus);
        setLu((avant) => ({ jour, cultures: courantes, premieres: avant?.jour === jour ? avant.premieres : premieres, complet: false }));
      },
      (e: unknown) => {
        console.error('Cultures ou produits illisibles', e);
        if (actif) setEchecLecture(true);
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, fermeId, jour, aujourdhui, essai]);

  /** T185 : un autre jour ; ce qui était lu, touché ou dit pour le jour quitté ne vaut plus. */
  function changerJour(j: string): void {
    if (j === jour) return;
    setChoisi(j);
    setTouchee(null);
    setEchecSuite(false);
    setEchecLecture(false);
    setToutesDessinees(false);
    setAnciennes(0);
    setMessage(null);
  }

  function relire(): void {
    setEchecSuite(false);
    setEchecLecture(false);
    setLu((avant) => (avant === null ? null : { ...avant, complet: false }));
    setEssai((n) => n + 1);
  }

  // La carte touchée s'ouvre dès que ses planches sont sûres, ou que leur lecture a échoué.
  if (touchee !== null && lu !== null && (lu.complet || echecSuite)) {
    const culture = lu.cultures.find((c) => c.cibleId === touchee);
    setTouchee(null);
    if (culture !== undefined) {
      // Le jour ne suit plus le téléphone : passé minuit, la saisie commencée garde le sien.
      setChoisi(jour);
      setEtape({ sorte: 'formulaire', culture });
    }
  }

  // La journée suivie ne relit que la culture touchée (un traitement ne change pas ses tâches).
  const annoncer = (c: Parameters<typeof annoncerSaisie>[2]) => annoncerSaisie(porte, fermeId, c, false);

  function enregistrer(culture: CultureEnPlace, lot: readonly { readonly culture: CultureEnPlace; readonly dar: number; readonly saisie: SaisieDuTraitement }[]): void {
    setOccupe(true);
    // Une culture ou plusieurs : un événement par culture, en une transaction (T78).
    ecrireLotTraitement(
      porte,
      lot.map((l) => l.saisie),
      annoncer,
      aujourdhui,
    ).then(
      (ecrits) => {
        setOccupe(false);
        setEtape({ sorte: 'enregistre', culture: lot.some((l) => cleDe(l.culture) === cleDe(culture)) ? culture : (lot[0]?.culture ?? culture), date: jour, lot: lot.flatMap((l, i) => { const ecrit = ecrits[i]; return ecrit === undefined ? [] : [{ culture: l.culture, dar: l.dar, ecrit }]; }), annule: false });
        surEcrit?.();
      },
      (e: unknown) => {
        console.error('Traitement non enregistré', e);
        setOccupe(false);
        setMessage(messageEchec(e));
      },
    );
  }

  function annuler(): void {
    if (etape.sorte !== 'enregistre' || etape.annule) return;
    setOccupe(true);
    // Tout le lot ou rien, en une transaction.
    annulerLotTraitement(
      porte,
      fermeId,
      etape.lot.map((l) => l.ecrit.id),
      aujourdhui,
      annoncer,
    ).then(
      () => {
        setOccupe(false);
        setMessage(null);
        setEtape({ ...etape, annule: true });
        surEcrit?.();
      },
      (e: unknown) => {
        console.error('Traitement non annulé', e);
        setOccupe(false);
        setMessage(messageEchec(e));
      },
    );
  }

  const cartes = recherche.choisir((c) => c.cibleId === touchee, recherche.cherche ? undefined : toutesDessinees ? Number.POSITIVE_INFINITY : PAR_PAGE);
  const toucher = useCallback((cibleId: string) => {
    setMessage(null);
    setTouchee(cibleId);
  }, []);
  const surtitre = etape.sorte === 'culture' ? 'Quelle culture ?' : etape.culture.nom;

  return (
    <div className="parc-voile">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitre}
        data-saisie-en-cours="oui"
        className="parc-feuille"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            surFermer();
          }
        }}
      >
        <div className="parc-tete">
          <div className="parc-tete-textes">
            <span className="parc-surtitre">{surtitre}</span>
            <h2 id={idTitre} ref={titre} tabIndex={-1}>
              Traitement
            </h2>
          </div>
          <button type="button" aria-label="Fermer" className="parc-fermer" onClick={surFermer}>
            <IconeFermer />
          </button>
        </div>
        <div className="parc-corps">
          {/* Dessinés dès l'ouverture, pendant que les cultures se lisent : la première carte ne les attend pas. */}
          {etape.sorte === 'culture' && produits?.length !== 0 && !(echecLecture && produits === null) && (
            <>
              <JourDuTraitement jour={jour} aujourdhui={aujourdhui} surChoisir={changerJour} />
              <ChampRecherche valeur={recherche.recherche} surChanger={recherche.changer} />
            </>
          )}
          {echecLecture && produits === null ? (
            <p role="alert" className="parc-erreur">
              Les cultures ou les produits n’ont pas pu se lire sur ce téléphone. Fermez et réessayez.
            </p>
          ) : produits === null ? (
            <p className="parc-aide">Lecture des cultures et des produits…</p>
          ) : produits.length === 0 ? (
            <p className="parc-aide">Aucun produit phyto pour l’instant : ajoutez-les dans Ferme › Produits phyto.</p>
          ) : etape.sorte === 'culture' ? (
            <>
              {echecLecture ? (
                <p role="alert" className="parc-erreur">
                  Les cultures en place à cette date n’ont pas pu se lire sur ce téléphone. Fermez et réessayez.
                </p>
              ) : lu === null || (lu.cultures.length === 0 && !lu.complet && !echecSuite) ? (
                <p className="parc-aide">Lecture des cultures…</p>
              ) : lu.cultures.length === 0 ? (
                <p className="parc-aide">{jour === aujourdhui ? 'Aucune culture en place aujourd’hui.' : 'Aucune culture en place ce jour-là.'}</p>
              ) : cartes.vues.length === 0 ? (
                <p className="parc-aide">{lu.complet || echecSuite ? 'Aucune culture trouvée.' : 'Lecture des cultures…'}</p>
              ) : (
                <ul className="parc-liste auj-traiter-liste">
                  {cartes.vues.map((c) => (
                    <li key={c.cibleId}>
                      <CarteCulture
                        culture={c}
                        mots={recherche.mots}
                        mentionEnLigne={lu.premieres.get(c.cibleId) === false}
                        touchee={touchee === c.cibleId}
                        surToucher={toucher}
                      />
                    </li>
                  ))}
                </ul>
              )}
              <VoirPlus reste={recherche.cherche ? cartes.reste : 0} surPlus={recherche.plus} />
              {echecSuite && (
                <p role="alert" className="parc-erreur">
                  Les cultures dont la fin est passée n’ont pas pu se lire sur ce téléphone.
                </p>
              )}
              <FiniesAnciennes combien={anciennes} className="parc-aide" />
            </>
          ) : etape.sorte === 'formulaire' ? (
            <Formulaire
              porte={porte}
              fermeId={fermeId}
              culture={etape.culture}
              planche={etape.culture.cibleId === depart?.cibleId ? depart.plancheId : undefined}
              jour={jour}
              surJour={changerJour}
              posee={posee ?? { jour: '', cultures: AUCUNE }}
              zones={zones}
              produits={produits}
              stocks={stocks}
              etatCatalogue={etatCatalogue}
              surReessayer={reessayer}
              aujourdhui={aujourdhui}
              occupe={occupe}
              enLecture={!complet && !echecSuite && !echecLecture}
              echec={echecLecture ? 'jour' : echecSuite ? 'suite' : null}
              surRelire={relire}
              message={message}
              surMessage={setMessage}
              surEnregistrer={(lot) => {
                enregistrer(etape.culture, lot);
              }}
            />
          ) : (
            <div className="parc-carte" role="status">
              <strong style={{ fontSize: 20 }}>{etape.annule ? 'Traitement annulé' : `Traitement noté${etape.date === aujourdhui ? '' : ` au ${jourMois(etape.date)}`}`}</strong>
              {!etape.annule &&
                (etape.lot.length === 1 ? (
                  <span>Récolte autorisée le {jourMois(etape.lot[0]?.ecrit.recolteAutoriseeLe ?? '')}. Enregistré sur le téléphone, envoyé dès que le réseau revient.</span>
                ) : (
                  <>
                    <ul className="parc-liste">
                      {etape.lot.map((l) => (
                        <li key={l.culture.cibleId} data-testid="lot-culture" data-cible={l.culture.cibleId}>
                          <strong>{l.culture.nom}</strong> · DAR {String(l.dar)} j · Récolte autorisée le {jourMois(l.ecrit.recolteAutoriseeLe)}
                        </li>
                      ))}
                    </ul>
                    <span>Enregistré sur le téléphone, envoyé dès que le réseau revient.</span>
                  </>
                ))}
              {message !== null && (
                <p role="alert" className="parc-erreur">
                  {message}
                </p>
              )}
              <div className="parc-actions">
                {!etape.annule && (
                  <button type="button" className="parc-bouton-danger" disabled={occupe} onClick={annuler}>
                    Annuler ce traitement
                  </button>
                )}
                <button type="button" className="parc-bouton-principal" onClick={surFermer}>
                  Fermer
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
