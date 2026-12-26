/**
 * T105 — l'écran « Dicter » : parler (ou écrire), lire ce que l'appli a compris, valider d'un tap.
 * Rien n'est écrit avant « Valider » ; « Annuler » défait tout pendant 10 s. La phrase part chez
 * DeepSeek par notre serveur, après accord donné sur l'appareil. Une ligne se lit et se corrige dans
 * ./LigneDictee.tsx ; ce qu'elle écrira est décidé dans ./analyse.ts, écrit dans ./ecrire.ts.
 * T143 : une question posée dans la phrase a sa réponse, calculée ici sur la base du téléphone (./repondre.ts).
 * Contrats : packages/core/src/dictee/test/contrat.ts, packages/core/src/outils/test/contrat.ts.
 */
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import { TEXTE_DICTE_MAX, type DemandeDictee, type ResultatDictee } from '@planif/core/dictee';
import type { ContexteQuestion, Question } from '@planif/core/outils';
import type { CatalogueEphy } from '@planif/core/ephy';
import type { PorteDonnees } from '@planif/sync';
import { BoutonPrincipal } from '../../ui/elements.tsx';
import { jourDuTelephone } from '../aujourdhui/jour.ts';
import { chargerCatalogueParDefaut, useCatalogueEphy } from '../aujourdhui/traitement/catalogue-ephy.ts';
import { generateur } from '../serie/ecritures.ts';
import { lireQuantite, type Juger } from '../aujourdhui/quantite.ts';
import { analyserTout, cocher, inverserCotes, jourDeSemaine, jourMois, lieuCourt, ligneDe, recompter, recompterRecoltes, type Analyse, type DroiteVers, type Ligne } from './analyse.ts';
import { accordDonne, chacunSonTour, demandeDe, donnerAccord, garderPhrase, oublierPhrase, phrasesGardees, retirerAccord, type PhraseGardee, type StockageDictee } from './attente.ts';
import { phraseDUnite } from '../hors-sol/convertir.ts';
import { PlantationChangee, phraseDateRecoltee, phraseRecoltee } from '../plantation/ecritures.ts';
import { ecrireDictee, EcritureIncertaine, estEcrit } from './ecrire.ts';
import { lireDonnees, lirePerennesDes, lirePhyto, type DonneesDictee } from './lecture.ts';
import { joursRecoltes } from './recolte.ts';
import { preparerReponses, repondre } from './repondre.ts';
import { QuestionIncomprise, ReponseQuestion, type ReponseAffichee } from './ReponseQuestion.tsx';
import { LigneDictee } from './LigneDictee.tsx';
import { QuestionPartage } from './LigneTraitement.tsx';
import { accepter, ajouterOubli, autreCulture, choisirCulture, choisirZone, dater, ecartsDe, eclater, joursTraites, pasNote, placer, preparerLignes, type Partage, type Proposee, type Repartitions } from './traitement.ts';
import { ecouter, microDisponible, type Ecoute } from './micro.ts';
import { DEJA_NOTEE, MESSAGES_ECHEC, MESSAGES_MICRO, NON_GARDEE, RIEN_COMPRIS } from './textes.ts';
import './dicter.css';

/** T143b : la fiche d'un produit inconnu, celle de l'onglet Ferme, par-dessus la dictée : la phrase et les lignes restent. */
const FicheProduit = lazy(async () => ({ default: (await import('../ferme/phyto/index.ts')).EcranProduitsPhyto }));

/** La planche à montrer dans la 3D, et le jour dont il s'agit. */
export interface PlancheAVoir {
  readonly emplacementId: string;
  readonly date: string;
}

export interface ProprietesEcranDicter {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly utilisateurId: string;
  readonly envoyer: (fermeId: string, demande: DemandeDictee, gestes: readonly string[]) => Promise<ResultatDictee>;
  readonly ici?: { readonly id: string; readonly nom: string } | null;
  /** 'AAAA-MM-JJ' ; défaut : jour du téléphone. */
  readonly aujourdhui?: () => string;
  /** Défaut : localStorage. */
  readonly stockage?: StockageDictee;
  /** « Voir dans la 3D », après « Valider ». Absent : pas de bouton. */
  readonly surVoir3d?: ((p: PlancheAVoir) => void) | undefined;
  /** T143 : où en est la synchro quand une question arrive. Absent : ce téléphone n'est pas dit à jour. */
  readonly synchro?: ContexteQuestion['synchro'] | (() => ContexteQuestion['synchro']) | undefined;
  /** Démo : une phrase d'exemple, annoncée comme telle ; ni accord, ni micro, ni réseau. */
  readonly exemple?: string | undefined;
  /** T143b : catalogue e-phy, comme au formulaire de traitement ; défaut : celui de l'appli, chargé à la demande. */
  readonly chargerCatalogue?: () => Promise<CatalogueEphy>;
}

const DUREE_ANNULER_MS = 10_000;
/** T154 : ce que cet écran sait afficher en plus ('terrain' : T143d) ; annoncé à chaque envoi, une phrase gardée avant la mise à jour comprise. */
const GESTES: readonly string[] = ['arracher', 'questions', 'saisies', 'terrain'];
const PAS_A_JOUR: ContexteQuestion['synchro'] = { aJour: false, le: null };
const nouvelId = generateur(() => new Date());

interface Fait {
  readonly texte: string;
  readonly voir: PlancheAVoir | null;
  readonly defaire: (() => Promise<string | null>) | null;
}

interface Proposition {
  readonly phrase: PhraseGardee;
  /** La phrase est sur l'appareil : c'est elle qui dit si elle est encore à noter. */
  readonly gardee: boolean;
  readonly donnees: DonneesDictee;
  readonly lignes: readonly Ligne[];
  /** Jour de la proposition : l'appli a pu rester ouverte depuis hier. */
  readonly jour: string;
  /** T142 : zones aux rangs est-ouest dont la droite est dite. */
  readonly droiteVers: DroiteVers;
  /** T143b : les lignes telles qu'arrivées, pour dire ce que la phrase dit et qu'aucune ne reprend. */
  readonly arrivee: readonly Ligne[];
  /** T143b : une quantité dite pour plusieurs cultures, au total ou pour chacune. */
  readonly repartitions: Repartitions;
  /** T143b : écarts avec la phrase, vérifiés d'un tap. */
  readonly verifies: ReadonlySet<string>;
  /** T162 : de quoi juger les quantités récoltées, lu une fois par culture de la proposition. */
  readonly quantites: ReadonlyMap<string, Juger>;
}

/** T143 : ce qui répond aux questions de la dernière phrase envoyée. */
interface Reponses {
  readonly phrase: PhraseGardee;
  readonly questions: readonly Question[];
  readonly liste: readonly ReponseAffichee[];
  /** Une question au moins n'a pas été comprise par l'assistant. */
  readonly incompris: boolean;
}

const partageDe = (a: Analyse): Partage | null => a.traitement?.partage ?? a.terrain?.partage ?? null;

const SANS_REPONSE: DroiteVers = new Map();

/** Première planche écrite, et son jour (une plantation d'il y a dix ans se regarde aujourd'hui). */
function aVoir(lignes: readonly Ligne[], analyses: readonly Analyse[], jour: string): PlancheAVoir | null {
  const i = analyses.findIndex((a) => a.ecritures.length > 0);
  const emplacementId = (analyses[i]?.planches ?? lignes[i]?.emplacementIds)?.[0];
  return emplacementId === undefined ? null : { emplacementId, date: analyses[i]?.plantation == null ? (lignes[i]?.date ?? '') : jour };
}

function Micro() {
  return (
    <svg viewBox="0 0 24 24" width="46" height="46" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" stroke="none" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

export function EcranDicter({ porte, fermeId, utilisateurId, envoyer, ici = null, aujourdhui = jourDuTelephone, stockage = localStorage, surVoir3d, synchro = PAS_A_JOUR, exemple, chargerCatalogue = chargerCatalogueParDefaut }: ProprietesEcranDicter) {
  const [accord, setAccord] = useState(() => exemple !== undefined || accordDonne(stockage));
  const [phrase, setPhrase] = useState(exemple ?? '');
  /** La phrase du champ, envoyée ou reprise : intacte, elle garde son jour ; retouchée, son envoi remplace celle qui est gardée. */
  const [origine, setOrigine] = useState<PhraseGardee | null>(null);
  const [retouchee, setRetouchee] = useState(false);
  const [gardees, setGardees] = useState<readonly PhraseGardee[]>([]);
  const [iciActif, setIciActif] = useState(ici);
  const [message, setMessage] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [ecritureEnCours, setEcritureEnCours] = useState(false);
  const [ecoute, setEcoute] = useState<Ecoute | null>(null);
  const [proposition, setProposition] = useState<Proposition | null>(null);
  const [reponses, setReponses] = useState<Reponses | null>(null);
  const [fait, setFait] = useState<Fait | null>(null);
  /** T143b : la ligne dont on crée la fiche produit. */
  const [fiche, setFiche] = useState<{ readonly cle: number; readonly nom: string } | null>(null);
  const idPhrase = useId();
  const idValider = useId();
  const micro = exemple === undefined && microDisponible();
  const memePhrase = retouchee ? null : origine;

  const monte = useRef(true);
  const envoiEnCours = useRef(false);
  /** Lu sans attendre le rendu : deux taps d'un coup n'écrivent qu'une fois. */
  const validationEnCours = useRef(false);
  /** Une clé par ligne et par envoi : rien d'une ancienne proposition ne passe dans la suivante. */
  const derniereCle = useRef(0);
  useEffect(() => {
    monte.current = true;
    return () => {
      monte.current = false;
    };
  }, []);
  useEffect(
    () => () => {
      ecoute?.abandonner();
    },
    [ecoute],
  );

  // T143 : la base se réveille pendant que la phrase se dit ; la démo ne pose pas de question.
  const sansQuestion = exemple !== undefined;
  useEffect(() => {
    return sansQuestion ? undefined : preparerReponses(porte, fermeId, jourDuTelephone());
  }, [porte, fermeId, sansQuestion]);

  // ── Envoyer ────────────────────────────────────────────────────────────────────────────────

  const relireGardees = (): void => {
    if (monte.current) setGardees(phrasesGardees(stockage, utilisateurId, fermeId));
  };
  /** Garde une phrase sur l'appareil ; faux si c'est impossible (stockage refusé, démo). */
  function garder(p: PhraseGardee): boolean {
    const gardee = exemple === undefined && garderPhrase(stockage, utilisateurId, fermeId, p);
    relireGardees();
    return gardee;
  }
  function oublier(p: PhraseGardee): void {
    if (exemple === undefined) oublierPhrase(stockage, utilisateurId, fermeId, p.id);
    relireGardees();
  }

  /** Le champ change, au clavier ou au micro : la proposition répondait à l'ancien texte. Vidé, il commence une autre phrase. */
  function changerPhrase(texte: string): void {
    setPhrase(texte);
    setProposition(null);
    if (texte.trim() === '') setOrigine(null);
    setRetouchee(texte.trim() !== '');
  }
  function viderChamp(): void {
    setPhrase(exemple ?? '');
    setOrigine(null);
    setRetouchee(false);
  }

  /** Les réponses sur la base de maintenant : après « Valider » ou « Annuler », elles ont changé. « Demain » reste celui de la dictée. */
  function repondreA(questions: readonly Question[], p: PhraseGardee): Promise<readonly ReponseAffichee[]> {
    const contexte = { aujourdhui: aujourdhui(), jourDicte: p.jour, phrase: p.texte, synchro: typeof synchro === 'function' ? synchro() : synchro, ici: p.ici?.id ?? null };
    return Promise.all(questions.map(async (q, i) => ({ cle: `${p.id} ${String(i)}`, outil: q.outil, reponse: await repondre(porte, fermeId, q, contexte) })));
  }
  async function recalculerReponses(): Promise<void> {
    if (reponses === null || reponses.liste.length === 0) return;
    const { questions, phrase: p } = reponses;
    try {
      const liste = await repondreA(questions, p);
      if (monte.current) setReponses((x) => (x?.phrase === p ? { ...x, liste } : x));
    } catch (erreur) {
      console.error('Dictée : réponse non recalculée', erreur);
      // Une réponse d'avant l'écriture serait fausse : plus de réponse.
      if (monte.current) setReponses((x) => (x?.phrase === p ? null : x));
    }
  }

  async function demander(p: PhraseGardee): Promise<void> {
    if (envoiEnCours.current) return;
    envoiEnCours.current = true;
    setEnvoi(true);
    setMessage(null);
    setFait(null);
    setProposition(null);
    setReponses(null);
    setOrigine(p);
    setRetouchee(false);
    // Gardée jusqu'à « Valider » ou « Abandonner » : ni une coupure, ni un refus, ni l'appli fermée ne la perd.
    const gardee = garder({ ...p, automatique: true });
    try {
      const r = await envoyer(fermeId, demandeDe(p), GESTES);
      if (!r.ok) {
        const horsLigne = r.raison === 'hors_ligne';
        garder({ ...p, automatique: horsLigne });
        if (!monte.current) return;
        // Sans réseau, le champ se libère pour la phrase suivante ; celle-ci attend dans « Phrase gardée ».
        if (horsLigne && gardee) viderChamp();
        setMessage(horsLigne && !gardee ? NON_GARDEE : MESSAGES_ECHEC[r.raison]);
        return;
      }
      const jour = aujourdhui();
      const { questions = [], incompris = false } = r;
      const liste = await repondreA(questions, p);
      // T143b : le jour d'un traitement se lit dans la phrase, depuis le jour où elle a été dite.
      const actions = dater(r.actions, p.texte, p.jour);
      const donnees = actions.length > 0 ? await lireDonnees(porte, fermeId, jour, joursTraites(actions, jour), new Set(actions.map((a) => a.type)), joursRecoltes(actions, jour)) : null;
      // Écran quitté pendant la réponse : la phrase repart à sa réouverture.
      if (!monte.current) return;
      if (liste.length > 0 || incompris) setReponses({ phrase: p, questions, liste, incompris });
      // Que des questions, et leurs réponses : rien à valider, donc rien à garder ; le champ attend la suivante.
      if (donnees === null && !incompris && liste.length > 0 && liste.every((x) => x.reponse.compris)) {
        oublier(p);
        viderChamp();
        return;
      }
      garder({ ...p, automatique: false });
      if (donnees !== null) {
        const cle = () => ++derniereCle.current;
        const arrivee = recompterRecoltes(donnees, preparerLignes(donnees, p.texte, actions.map((a) => ligneDe(a, cle())), jour, cle, p.ici?.id ?? null, p.jour), SANS_REPONSE, jour);
        setProposition({ phrase: p, gardee, donnees, jour, droiteVers: SANS_REPONSE, lignes: arrivee, arrivee, repartitions: new Map(), verifies: new Set(), quantites: new Map() });
      } else if (liste.length === 0 && !incompris) setMessage(RIEN_COMPRIS);
    } catch (erreur) {
      console.error('Dictée : proposition illisible sur ce téléphone', erreur);
      garder({ ...p, automatique: false });
      if (monte.current) setMessage(MESSAGES_ECHEC.erreur);
    } finally {
      envoiEnCours.current = false;
      if (monte.current) setEnvoi(false);
    }
  }

  function envoyerPhrase(): void {
    if (memePhrase !== null) {
      void demander({ ...memePhrase, ici: iciActif });
      return;
    }
    // Phrase retouchée : la nouvelle remplace celle qui était gardée, elles ne s'ajoutent pas.
    if (origine !== null) oublier(origine);
    void demander({ id: nouvelId(), texte: phrase, jour: aujourdhui(), ici: iciActif, automatique: false });
  }

  function reprendre(p: PhraseGardee): void {
    setPhrase(p.texte);
    setOrigine(p);
    setRetouchee(false);
    setIciActif(p.ici);
    setMessage(null);
  }

  /** Ouverture, retour du réseau : la phrase gardée revient dans le champ s'il est libre ; elle ne part seule que faute de réseau. */
  function reprise(): void {
    if (exemple !== undefined || !accordDonne(stockage)) return;
    const liste = phrasesGardees(stockage, utilisateurId, fermeId);
    setGardees(liste);
    const p = liste.find((x) => x.automatique) ?? liste[0];
    const libre = phrase.trim() === '' ? iciActif === null || iciActif.id === p?.ici?.id : memePhrase !== null && memePhrase.id === p?.id;
    if (p === undefined || !libre || proposition !== null || ecoute !== null || envoiEnCours.current) return;
    reprendre(p);
    if (p.automatique) void demander(p);
  }
  const derniereReprise = useRef(reprise);
  useEffect(() => {
    derniereReprise.current = reprise;
  });
  useEffect(() => {
    const lancer = (): void => {
      derniereReprise.current();
    };
    // Différé d'un tour : l'effet ne pose aucun état lui-même.
    const id = setTimeout(lancer, 0);
    window.addEventListener('online', lancer);
    return () => {
      clearTimeout(id);
      window.removeEventListener('online', lancer);
    };
  }, []);

  // ── Micro ──────────────────────────────────────────────────────────────────────────────────

  function parler(): void {
    if (ecoute !== null) {
      ecoute.arreter();
      return;
    }
    setMessage(null);
    const avant = phrase.trim();
    const e = ecouter({
      surTexte: (t) => {
        changerPhrase([avant, t].filter((x) => x !== '').join(' ').slice(0, TEXTE_DICTE_MAX));
      },
      surErreur: (raison) => {
        setMessage(MESSAGES_MICRO[raison]);
        setEcoute(null);
      },
      surFin: () => {
        setEcoute(null);
      },
    });
    if (e === null) setMessage(MESSAGES_MICRO.autre);
    else setEcoute(e);
  }

  // ── Proposition ────────────────────────────────────────────────────────────────────────────

  // T143b : e-phy n'est lu que si un produit de la proposition a un N° AMM.
  const [besoinEphy, setBesoinEphy] = useState(false);
  const { etat: ephy, reessayer } = useCatalogueEphy(besoinEphy, chargerCatalogue);
  const analyses = useMemo(() => (proposition === null ? [] : analyserTout({ d: proposition.donnees, aujourdhui: proposition.jour, ephy, repartitions: proposition.repartitions, quantites: proposition.quantites }, proposition.lignes)), [proposition, ephy]);
  if (!besoinEphy && analyses.some((a) => a.traitement !== undefined && a.traitement.ephy !== 'inutile')) setBesoinEphy(true);
  const lignes = proposition?.lignes ?? [];
  const bloquees = analyses.filter((a) => a.problemes.length > 0).length;
  const aConfirmer = lignes.flatMap((l, i) => (analyses[i]?.problemes.includes('fait_a_preciser') === true ? [l.cle] : []));
  const nbAlertes = analyses.filter((a) => a.alertes.includes('conflit') || a.alertes.includes('rotation') || (a.traitement !== undefined && a.alertes.length > 0)).length;
  const nbEcritures = analyses.reduce((n, a) => n + a.ecritures.length, 0);

  function changer(cle: number, change: Partial<Ligne>): void {
    setProposition((p) => (p === null ? null : { ...p, lignes: cocher(p.donnees, p.lignes, cle, change, p.droiteVers, p.jour) }));
  }
  // ── Quantités étonnantes (T162) ────────────────────────────────────────────────────────────
  /** Lectures déjà parties, par proposition. */
  const lectures = useRef(new WeakMap<PhraseGardee, Set<string>>());
  useEffect(() => {
    if (proposition === null) return;
    const { phrase: p, quantites } = proposition;
    const parties = lectures.current.get(p) ?? new Set<string>();
    lectures.current.set(p, parties);
    for (const { recolte } of analyses) {
      if (recolte === undefined || quantites.has(recolte.cle) || parties.has(recolte.cle)) continue;
      parties.add(recolte.cle);
      lireQuantite(porte, fermeId, recolte.culture, recolte.date).then(
        (juger) => {
          setProposition((x) => (x?.phrase !== p ? x : { ...x, quantites: new Map(x.quantites).set(recolte.cle, juger) }));
        },
        (e: unknown) => {
          // Illisible : la récolte se note sans question.
          console.error('Dictée : quantité, références illisibles', e);
        },
      );
    }
  }, [analyses, proposition, porte, fermeId]);
  // ── Traitements (T143b) ────────────────────────────────────────────────────────────────────

  const partages = [...new Map(analyses.flatMap((a) => partageDe(a) ?? []).map((p) => [p.lot, p])).values()];
  const partsDe = (p: Partage) => analyses.flatMap(({ traitement: t, terrain, lieu }) => terrain?.partage?.lot === p.lot ? [{ nom: lieu, dose: terrain.dose === '' ? '?' : `${terrain.dose} ${terrain.unite}` }] : (t?.partage?.lot === p.lot ? [{ nom: t.cultures.find((c) => c.cle === t.culture?.cibleId)?.libelle ?? 'Culture à choisir', dose: t.dose === '' ? '?' : `${t.dose} ${t.unite}` }] : []));
  const nonDits = useMemo(
    () => (proposition === null ? [] : pasNote(proposition.phrase.texte, proposition.arrivee)),
    [proposition],
  );
  const ecarts = useMemo(
    () => (proposition === null ? [] : ecartsDe(proposition.donnees, proposition.phrase.texte, proposition.lignes, analyses.map((a) => a.traitement), { arrivee: proposition.arrivee, questions: reponses?.questions.flatMap((q) => Object.values(q.args)) ?? [], aujourdhui: proposition.jour, jourDicte: proposition.phrase.jour, ici: proposition.phrase.ici !== null }).filter((e) => !proposition.verifies.has(e.cle))),
    [proposition, analyses, reponses],
  );
  const gestesDe = (l: Ligne) => ({
    surCulture: (cibleId: string) => {
      setProposition((p) => (p === null ? null : { ...p, lignes: p.lignes.map((x) => (x.cle === l.cle ? { ...x, ...choisirCulture(p.donnees, x, cibleId, p.jour) } : x)) }));
    },
    surZone: (zoneId: string) => {
      setProposition((p) => (p === null ? null : { ...p, lignes: choisirZone(p.donnees, p.lignes, l.cle, zoneId, p.jour, () => ++derniereCle.current) }));
    },
    surOui: (propose: Proposee) => {
      setProposition((p) => (p === null ? null : { ...p, lignes: accepter(p.donnees, p.lignes, l.cle, propose, p.jour, () => ++derniereCle.current) }));
    },
    surAutreCulture: () => {
      const cle = ++derniereCle.current;
      setProposition((p) => (p === null ? null : { ...p, lignes: p.lignes.flatMap((x) => (x.cle === l.cle ? [x, autreCulture(x, cle)] : [x])) }));
    },
    surFiche: () => {
      setFiche({ cle: l.cle, nom: l.action.mots?.produit ?? '' });
    },
    surReessayerEphy: reessayer,
  });

  /** Relit les produits, et les cultures en place des jours de la proposition ; les lignes restent. */
  const jours = proposition === null ? '' : joursTraites(proposition.lignes.map((l) => ({ type: l.action.type, date: l.date })), proposition.jour).join(' ');
  const manquants = proposition?.donnees.phyto != null && jours.split(' ').some((j) => j !== '' && proposition.donnees.phyto?.cultures.has(j) !== true);
  async function relirePhyto(): Promise<void> {
    const phyto = await lirePhyto(porte, fermeId, jours.split(' ').filter((j) => j !== ''));
    if (!monte.current) return;
    setProposition((p) => {
      if (p === null) return p;
      const donnees = { ...p.donnees, phyto: { ...phyto, cultures: new Map([...(p.donnees.phyto?.cultures ?? []), ...phyto.cultures]), anciennes: new Map([...(p.donnees.phyto?.anciennes ?? []), ...phyto.anciennes]) } };
      return { ...p, donnees, lignes: eclater(donnees, p.lignes.map((l) => (l.terrain !== null && l.emplacementIds.length === 0 ? placer(donnees, l, p.jour) : l)), p.jour, () => ++derniereCle.current) };
    });
  }
  const derniereRelecture = useRef(relirePhyto);
  useEffect(() => {
    derniereRelecture.current = relirePhyto;
  });
  useEffect(() => {
    if (!manquants) return;
    derniereRelecture.current().catch((erreur: unknown) => {
      console.error('Dictée : cultures du jour illisibles', erreur);
      if (monte.current) setMessage('Les cultures de ce jour n’ont pas pu se lire sur ce téléphone. Choisissez le jour à nouveau.');
    });
  }, [manquants, jours]);

  /** T182 : une récolte change de jour, les pérennes en place aussi ; d'ici leur lecture, sa ligne est bloquée. */
  const joursPerennes = proposition === null ? '' : joursRecoltes(proposition.lignes.map((l) => ({ type: l.action.type, date: l.date })), proposition.jour).filter((j) => proposition.donnees.perennes?.has(j) !== true).join(' ');
  useEffect(() => {
    if (joursPerennes === '') return;
    lirePerennesDes(porte, fermeId, joursPerennes.split(' ')).then(
      (lues) => {
        setProposition((p) => {
          if (p === null) return p;
          const donnees = { ...p.donnees, perennes: new Map([...(p.donnees.perennes ?? []), ...lues]) };
          return { ...p, donnees, lignes: recompterRecoltes(donnees, p.lignes, p.droiteVers, p.jour) };
        });
      },
      (erreur: unknown) => {
        console.error('Dictée : pérennes du jour illisibles', erreur);
        if (monte.current) setMessage('Les cultures de ce jour n’ont pas pu se lire sur ce téléphone. Choisissez le jour à nouveau.');
      },
    );
  }, [joursPerennes, porte, fermeId]);

  /** T142 : la première ligne de chaque zone comptée « à droite » ou « à gauche » porte les réglages de la zone. */
  function cotesDe(l: Ligne) {
    const zoneId = l.groupe?.planches.sorte === 'cote' ? l.groupe.zoneId : null;
    if (proposition === null || zoneId === null || lignes.find((x) => x.groupe?.zoneId === zoneId && x.groupe.planches.sorte === 'cote') !== l) return undefined;
    return {
      droiteVers: proposition.droiteVers.get(zoneId) ?? null,
      surInverser: () => {
        setProposition((p) => (p === null ? null : { ...p, lignes: inverserCotes(p.donnees, p.lignes, zoneId, p.droiteVers, p.jour) }));
      },
      surDroiteVers: (v: 'nord' | 'sud') => {
        setProposition((p) => {
          if (p === null) return null;
          const droiteVers = new Map(p.droiteVers).set(zoneId, v);
          return { ...p, droiteVers, lignes: recompter(p.donnees, p.lignes, droiteVers, p.jour) };
        });
      },
    };
  }
  function retirer(cle: number): void {
    if (lignes.length === 1) abandonner();
    else setProposition((p) => (p === null ? null : { ...p, lignes: p.lignes.filter((l) => l.cle !== cle) }));
  }
  function abandonner(): void {
    if (proposition !== null) oublier(proposition.phrase);
    setProposition(null);
  }

  async function valider(): Promise<void> {
    if (proposition === null || ecritureEnCours || validationEnCours.current || ecarts.length > 0) return;
    validationEnCours.current = true;
    setEcritureEnCours(true);
    setMessage(null);
    try {
      await chacunSonTour(() => noter(proposition));
    } catch (erreur) {
      console.error('Dictée non enregistrée', erreur);
      if (erreur instanceof EcritureIncertaine) {
        // Ni « noté » ni « rien n'est noté » : on le dit. La phrase reste gardée avec sa preuve : elle ne se notera pas deux fois.
        setProposition(null);
        setMessage('Ce téléphone n’a pas répondu : impossible de dire si c’est noté. Renvoyez la phrase : elle ne sera pas notée deux fois.');
        return;
      }
      // T178 : un arrachage dicté avant une récolte déjà notée.
      const { raison, le } = erreur instanceof PlantationChangee ? erreur : { raison: null, le: null };
      setMessage(raison === 'avant_recolte' && le !== null ? `Rien n’a été enregistré. ${phraseDateRecoltee(raison, le, aujourdhui())}` : 'Rien n’a été enregistré : ce téléphone a refusé l’écriture. Relisez les lignes et réessayez.');
    } finally {
      validationEnCours.current = false;
      setEcritureEnCours(false);
    }
  }

  async function noter({ phrase: p, gardee, lignes: aNoter, donnees: lues, jour, ...reste }: Proposition): Promise<void> {
    if (gardee) {
      const rangee = phrasesGardees(stockage, utilisateurId, fermeId).find((x) => x.id === p.id);
      if (rangee === undefined || (rangee.preuve !== undefined && (await estEcrit(porte, rangee.preuve)))) {
        oublier(p);
        setProposition(null);
        viderChamp();
        setMessage(DEJA_NOTEE);
        return;
      }
    }
    // Le plan a pu changer depuis la proposition (synchro, autre onglet) : on n'écrit que ce qui a été lu à l'écran.
    const donnees = await lireDonnees(porte, fermeId, jour, joursTraites(aNoter.map((l) => ({ type: l.action.type, date: l.date })), jour), new Set(aNoter.map((l) => l.action.type)), joursRecoltes(aNoter.map((l) => ({ type: l.action.type, date: l.date })), jour));
    const lire = (d: DonneesDictee): string => JSON.stringify(analyserTout({ d, aujourdhui: jour, ephy, repartitions: reste.repartitions, quantites: reste.quantites }, aNoter));
    if (lire(donnees) !== lire(lues)) {
      setProposition({ phrase: p, gardee, lignes: aNoter, jour, donnees, ...reste });
      setMessage('Le plan vient de changer : relisez les lignes, puis validez.');
      return;
    }
    const defaire = await ecrireDictee(
      porte,
      fermeId,
      aNoter.map((l, i) => ({ date: l.date, ecritures: analyses[i]?.ecritures ?? [] })),
      (preuve) => {
        if (gardee) garder({ ...p, automatique: false, preuve });
      },
    );
    oublier(p);
    const ecrites = analyses.filter((x) => x.ecritures.length > 0);
    setFait({ texte: ecrites.map((x) => `${x.titre}, ${x.quand}${x.traitement?.recolteAutoriseeLe == null ? '' : `, récolte permise à partir du ${jourMois(x.traitement.recolteAutoriseeLe)}`}`).join(' · '), voir: aVoir(aNoter, analyses, jour), defaire });
    setProposition(null);
    viderChamp();
    await recalculerReponses();
  }

  const aDefaire = fait?.defaire ?? null;
  useEffect(() => {
    if (aDefaire === null) return undefined;
    const id = setTimeout(() => {
      setFait((f) => (f === null ? null : { ...f, defaire: null }));
    }, DUREE_ANNULER_MS);
    return () => {
      clearTimeout(id);
    };
  }, [aDefaire]);

  function annuler(): void {
    if (aDefaire === null) return;
    const avant = fait;
    setFait(null);
    aDefaire().then(
      (converti) => {
        setMessage(converti === null ? 'Annulé : tout est comme avant.' : `Annulé. ${converti}`);
        void recalculerReponses();
      },
      (erreur: unknown) => {
        console.error('Dictée : annulation impossible', erreur);
        // Une transaction : rien n'est défait, « Annuler » revient.
        setFait(avant);
        const recoltee = phraseRecoltee(erreur, aujourdhui());
        setMessage(recoltee !== null ? `Rien n’est annulé. ${recoltee}` : (phraseDUnite(erreur) ?? 'Annulation impossible pour l’instant : tout est encore noté. Réessayez.'));
      },
    );
  }

  // Lignes hors de l'écran (cachées sous « Valider » ou plus haut) : dites à côté de « Valider ».
  const bas = useRef<HTMLDivElement>(null);
  const [cachees, setCachees] = useState<readonly number[]>([]);
  const cles = lignes.map((l) => l.cle).join(' ');
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || cles === '') return undefined;
    const vues = new Map<number, boolean>();
    const dessous = Math.max(0, Math.round(window.innerHeight - (bas.current?.getBoundingClientRect().top ?? window.innerHeight)));
    const observateur = new IntersectionObserver(
      (entrees) => {
        for (const e of entrees) vues.set(Number((e.target as HTMLElement).dataset.cle), e.intersectionRatio >= 0.5);
        setCachees([...vues].flatMap(([cle, vue]) => (vue ? [] : [cle])));
      },
      { rootMargin: `0px 0px -${String(dessous)}px 0px`, threshold: [0, 0.5, 1] },
    );
    for (const li of section.current?.querySelectorAll('[data-testid="ligne-dictee"]') ?? []) observateur.observe(li);
    return () => {
      observateur.disconnect();
    };
  }, [cles]);
  const horsEcran = lignes.filter((l) => cachees.includes(l.cle));

  // La proposition arrive : elle passe en haut de l'écran, la phrase et l'en-tête sont déjà lus.
  const section = useRef<HTMLElement>(null);
  const arrivee = proposition?.donnees ?? null;
  useEffect(() => {
    if (arrivee !== null) section.current?.scrollIntoView({ block: 'start' });
  }, [arrivee]);

  // T143 : la réponse aussi, quand rien n'est à valider avec elle.
  const zoneReponses = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reponses !== null && arrivee === null) zoneReponses.current?.scrollIntoView({ block: 'start' });
  }, [reponses, arrivee]);

  // ── Rendu ──────────────────────────────────────────────────────────────────────────────────

  if (!accord) {
    return (
      <section data-testid="accord-dictee" className="dicter-carte dicter-accord" aria-label="Avant de dicter">
        <h2>Avant de dicter</h2>
        <p>
          Votre phrase, avec les noms de vos zones, planches, cultures et variétés, est envoyée à <strong>DeepSeek</strong>, un service situé <strong>hors d’Europe</strong> (Chine), qui la met en forme.
        </p>
        <p>Ni votre nom, ni votre adresse, ni vos quantités enregistrées ne partent. Ne dictez pas de nom de personne.</p>
        <p>Rien n’est écrit dans votre ferme tant que vous n’avez pas validé.</p>
        <BoutonPrincipal
          onClick={() => {
            donnerAccord(stockage);
            setAccord(true);
          }}
        >
          J’accepte
        </BoutonPrincipal>
      </section>
    );
  }

  const enProposition = proposition !== null;
  const ecrites = analyses.filter((a) => a.ecritures.length > 0).length;
  const dicteLe = memePhrase !== null && memePhrase.jour !== aujourdhui() ? memePhrase.jour : null;
  const autresGardees = enProposition || envoi ? [] : gardees.filter((g) => g.id !== origine?.id);
  const peutEnvoyer = phrase.trim() !== '' && !envoi && !ecritureEnCours;
  return (
    <div className="dicter">
      {exemple !== undefined && (
        <p data-testid="exemple-dictee" className="dicter-exemple">
          <strong>Exemple fictif.</strong> Dans la démo, rien n’est envoyé : l’appli répond toujours à cette phrase, avec les cultures de la ferme de démonstration.
        </p>
      )}
      {iciActif !== null && (
        <div data-testid="dictee-ici" className="dicter-ici">
          <span>
            Ici : <strong>{iciActif.nom}</strong>
          </span>
          <button
            type="button"
            onClick={() => {
              setIciActif(null);
            }}
          >
            Ne pas préciser
          </button>
        </div>
      )}
      <div className={enProposition ? 'dicter-phrase dicter-phrase-dite' : 'dicter-phrase'}>
        <label htmlFor={idPhrase}>Votre phrase</label>
        {dicteLe !== null && (
          <span data-testid="dicte-le" className="dicter-jour">
            dicté le {jourDeSemaine(dicteLe)}
          </span>
        )}
        <textarea
          id={idPhrase}
          value={phrase}
          maxLength={TEXTE_DICTE_MAX}
          readOnly={exemple !== undefined || envoi || ecritureEnCours}
          rows={enProposition ? 2 : 4}
          placeholder="Planté des tomates en E1, planche 1. Ou : combien de place libre en E1 ?"
          onChange={(e) => {
            changerPhrase(e.target.value);
          }}
        />
      </div>
      {message !== null && (
        <p data-testid="message-dictee" role="status" className="dicter-message">
          {message}
        </p>
      )}
      {autresGardees.map((autreGardee) => (
        <div key={autreGardee.id} data-testid="phrase-gardee" className="dicter-gardee">
          <p>
            <strong>Phrase gardée, dictée le {jourDeSemaine(autreGardee.jour)} :</strong> « {autreGardee.texte} »
          </p>
          <div className="dicter-choix">
            <button
              type="button"
              // Un texte en cours ne se perd pas : on reprend quand le champ est vide ou déjà envoyé.
              disabled={phrase.trim() !== '' && memePhrase === null}
              onClick={() => {
                reprendre(autreGardee);
              }}
            >
              Reprendre
            </button>
            <button
              type="button"
              onClick={() => {
                oublier(autreGardee);
              }}
            >
              Effacer
            </button>
          </div>
        </div>
      ))}
      {/* Toujours là : un lecteur d'écran annonce ce qui y arrive. */}
      <div ref={zoneReponses} aria-live="polite" className="dicter-reponses">
        {reponses !== null && (
          <>
            {reponses.liste.length > 0 && !enProposition && phrase.trim() !== reponses.phrase.texte.trim() && <p className="dicter-question">« {reponses.phrase.texte} »</p>}
            {reponses.liste.map((x) => (
              <ReponseQuestion key={x.cle} affichee={x} surVoir3d={surVoir3d} sansSaisie={enProposition} />
            ))}
            {reponses.incompris && <QuestionIncomprise />}
          </>
        )}
      </div>
      {enProposition && (
        <section ref={section} data-testid="proposition" aria-label="Ce que j’ai compris" className="dicter-proposition">
          <h2>Ce que j’ai compris</h2>
          {nonDits.length > 0 && (
            <p data-testid="pas-note" role="status" className="dicter-message">
              <strong>Compris, mais pas noté :</strong> {nonDits.join(', ')}. Le registre n’a pas de champ pour l’eau de la bouillie.
            </p>
          )}
          {ecarts.length > 0 && (
            <div data-testid="a-verifier" role="status" className="dicter-partage dicter-partage-a-repondre">
              {ecarts.map((e) => (
                <div key={e.cle} className="dicter-ecart">
                  <p data-testid="dit-non-repris">{e.texte}</p>
                  {e.ajouts.length > 0 && (
                    <div className="dicter-choix">
                      {e.ajouts.map((ajout) => (
                        <button
                          key={`${ajout.sorte} ${ajout.id}`}
                          type="button"
                          onClick={() => {
                            setProposition((x) => (x === null ? null : { ...x, lignes: ajouterOubli(x.donnees, x.phrase.texte, x.lignes, ajout, x.jour, () => ++derniereCle.current) }));
                          }}
                        >
                          Ajouter {ajout.libelle}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {/* Un seul geste, quel que soit le nombre de morceaux. */}
              <button
                type="button"
                className="dicter-bouton-fin"
                onClick={() => {
                  setProposition((x) => (x === null ? null : { ...x, verifies: new Set([...x.verifies, ...ecarts.map((e) => e.cle)]) }));
                }}
              >
                J’ai relu, rien d’autre à noter
              </button>
            </div>
          )}
          {partages.map((p) => (
            <QuestionPartage
              key={p.lot}
              partage={p}
              parts={partsDe(p)}
              surChoix={(r) => {
                setProposition((x) => (x === null ? null : { ...x, repartitions: new Map(x.repartitions).set(p.lot, r) }));
              }}
            />
          ))}
          <ul>
            {lignes.map((l, i) => {
              const analyse = analyses[i];
              return analyse === undefined ? null : (
                <LigneDictee
                  key={l.cle}
                  ligne={l}
                  analyse={analyse}
                  donnees={proposition.donnees}
                  aujourdhui={proposition.jour}
                  surChange={(c) => {
                    changer(l.cle, c);
                  }}
                  surRetirer={() => {
                    retirer(l.cle);
                  }}
                  cotes={cotesDe(l)}
                  gestesTraitement={gestesDe(l)}
                />
              );
            })}
          </ul>
          {lignes.some((l) => l.traitement !== null) && <p className="dicter-info">Un second produit qui n’a pas encore de fiche peut être oublié sans avertissement : relisez votre phrase avant de valider.</p>}
        </section>
      )}
      {fait !== null && (
        <div data-testid="bandeau-dictee" role="status" className="dicter-bandeau">
          <p>
            <strong>C’est noté.</strong> {fait.texte}
          </p>
          <div className="dicter-choix">
            {fait.defaire !== null && (
              <button type="button" onClick={annuler}>
                Annuler
              </button>
            )}
            {surVoir3d !== undefined && fait.voir !== null && (
              <button
                type="button"
                onClick={() => {
                  if (fait.voir !== null) surVoir3d(fait.voir);
                }}
              >
                Voir dans la 3D
              </button>
            )}
          </div>
        </div>
      )}
      {fiche !== null && (
        <Suspense>
          <FicheProduit
            porte={porte}
            fermeId={fermeId}
            nouveau={fiche.nom}
            chargerCatalogue={chargerCatalogue}
            surCree={(id) => {
              // Créée depuis cette ligne : c'est elle qu'on voulait.
              setProposition((p) => (p === null ? null : { ...p, lignes: p.lignes.map((l) => (l.cle === fiche.cle && l.traitement !== null ? { ...l, traitement: { ...l.traitement, produitId: id, dar: null, usage: null } } : l)) }));
            }}
            surFermer={() => {
              setFiche(null);
              relirePhyto().catch((erreur: unknown) => {
                console.error('Dictée : produits illisibles', erreur);
              });
            }}
          />
        </Suspense>
      )}
      {/* Zone du pouce : l'action du moment, toujours en bas. */}
      <div ref={bas} className="dicter-bas">
        {enProposition ? (
          <>
            {aConfirmer.length > 1 && (
              <p data-testid="a-confirmer" className="dicter-reste">
                {lignes.flatMap((l, i) => (aConfirmer.includes(l.cle) ? [`${analyses[i]?.titre ?? ''} (${lieuCourt(proposition.donnees, l, analyses[i])})`] : [])).join(', ')}
              </p>
            )}
            {aConfirmer.length > 1 && (
              <button
                type="button"
                className="dicter-bouton-fin"
                onClick={() => {
                  setProposition((p) => (p === null ? null : { ...p, lignes: p.lignes.map((l) => (aConfirmer.includes(l.cle) ? { ...l, reponse: 'fait' } : l)) }));
                }}
              >
                Les {aConfirmer.length} sont faites
              </button>
            )}
            {bloquees > 0 && <p className="dicter-reste">{bloquees === 1 ? '1 ligne à corriger avant de valider' : `${String(bloquees)} lignes à corriger avant de valider`}</p>}
            {ecarts.length > 0 && <p className="dicter-reste dicter-alerte">{'Une partie de la phrase est à relire, plus haut'}</p>}
            {bloquees === 0 && nbEcritures === 0 && <p className="dicter-reste">Rien à écrire : tout est déjà noté.</p>}
            {bloquees === 0 && nbAlertes > 0 && (
              <p data-testid="a-lire" className="dicter-reste dicter-alerte">
                {nbAlertes === 1 ? '1 alerte à lire avant de valider' : `${String(nbAlertes)} alertes à lire avant de valider`}
              </p>
            )}
            {horsEcran.length > 0 && (
              <button
                type="button"
                data-testid="hors-ecran"
                className="dicter-lien"
                onClick={() => {
                  section.current?.querySelector(`[data-cle="${String(horsEcran[0]?.cle)}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
                }}
              >
                {horsEcran.length === 1 ? '1 ligne hors de l’écran : la lire' : `${String(horsEcran.length)} lignes hors de l’écran : les lire`}
              </button>
            )}
            <div className="dicter-valider">
              <button
                type="button"
                className="dicter-lien"
                onClick={abandonner}
              >
                Abandonner
              </button>
              <BoutonPrincipal aria-labelledby={idValider} disabled={bloquees > 0 || ecarts.length > 0 || nbEcritures === 0 || ecritureEnCours || envoi} onClick={() => void valider()}>
                <span>
                  <span id={idValider}>Valider</span>
                  {ecrites > 1 && ` les ${String(ecrites)} lignes`}
                </span>
              </BoutonPrincipal>
            </div>
          </>
        ) : (
          <>
            {micro && (
              <button type="button" className={ecoute === null ? 'dicter-micro' : 'dicter-micro dicter-micro-ecoute'} onClick={parler} disabled={envoi}>
                <Micro />
                <span>{ecoute === null ? 'Parler' : 'Arrêter'}</span>
              </button>
            )}
            <BoutonPrincipal disabled={!peutEnvoyer || ecoute !== null} onClick={envoyerPhrase}>
              {envoi ? 'L’assistant lit…' : 'Envoyer'}
            </BoutonPrincipal>
            {exemple === undefined && (
              <button
                type="button"
                className="dicter-lien"
                onClick={() => {
                  ecoute?.abandonner();
                  setEcoute(null);
                  retirerAccord(stockage);
                  setMessage(null);
                  setAccord(false);
                  setGardees([]);
                  viderChamp();
                }}
              >
                Retirer mon accord
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
