/**
 * Données du plan déjà lues, par porte et par ferme (T11). Lire la ferme entière (400
 * emplacements, 3 000 occupations) prend près d'une seconde sur un téléphone moyen, bien plus que
 * les 300 ms du budget. D'où deux étages :
 *   - le début (les lignes des premières zones, avec toutes les occupations de leurs
 *     emplacements : exactes) se lit dès que la base est ouverte (`prechargerPlan`) : un tap sur
 *     « Planches » l'affiche tout de suite ;
 *   - la ferme entière se lit ensuite, une fois l'écran affiché, et remplace le début.
 * Les lignes lues ne dépendent pas de la saison : changer de saison ne relit rien, le plan se
 * recalcule.
 *
 * Changement des tables lues (saisie locale ou synchro) : la ferme entière est relue ici, puis
 * les écrans ouverts sont prévenus et prennent le plan relu, complet. Pendant la relecture, ils
 * gardent le plan affiché (jamais le début : pas de retour en haut ni de clignotement). Les
 * changements rapprochés sont regroupés : une relecture attend CALME_MS sans changement (une
 * synchro arrive en rafale), ATTENTE_MAX_MS au plus après le premier changement non relu ; deux
 * relectures commencent à au moins ESPACEMENT_RELECTURES_MS d'écart, une seule à la fois, et un
 * changement arrivé pendant l'une en relance une après elle (la dernière voit le dernier
 * changement).
 *
 * T157 : le plan complet dépend aussi du journal (plantée, arrachée : `occupationsReelles`), qui change à chaque
 * saisie. Quand lui seul a changé, lui seul est relu, et si rien de ce que le plan y regarde n'a bougé (une
 * récolte ordinaire), le plan reste le même objet et personne n'est prévenu. Aucun écran ouvert : rien n'est
 * relu après la saisie ; le plan gardé est montré à la prochaine ouverture, et le journal relu aussitôt.
 */
import type { PorteDonnees } from '@planif/sync';
import {
  chargerSaisons,
  construirePlan,
  DECOUPE_FOND,
  SANS_DECOUPE,
  lireDebutDePlan,
  lireLignesDuPlan,
  relireJournal,
  saisonParDefaut,
  type DecoupeDebut,
  type DonneesDebutDePlan,
  type DonneesPlan,
  type LignePlan,
  type Plan,
  type SaisonPlan,
} from './calculs.ts';
import { dernieresDates } from './dates-gardees.ts';
import { annoncerChangements, lireEtGarder } from './journal-partage.ts';
import { stockageParDefaut } from './instantane.ts';

/** Tables qui font relire toute la ferme. */
const TABLES_DE_LA_FERME = ['saison', 'zone', 'batiment', 'chemin', 'arbre', 'surface_plan', 'emplacement', 'occupation', 'serie', 'plantation', 'espece', 'variete', 'famille'] as const;
/** Tables dont le plan dépend : toutes celles que ./calculs.ts lit (tables-du-plan.test.ts le vérifie). */
const TABLES_DU_PLAN = [...TABLES_DE_LA_FERME, 'evenement'] as const;

/** Emplacements lus pour le début du plan : de quoi remplir la vue d'un téléphone. */
export const EMPLACEMENTS_DU_DEBUT = 12;

/** Écart minimal entre le début de deux relectures après changement (synchro en rafale). */
export const ESPACEMENT_RELECTURES_MS = 300;
/** Silence attendu après un changement avant de relire (fin de la rafale). */
export const CALME_MS = 150;
/** Délai maximal entre un changement et le début de sa relecture, même si la rafale continue. */
export const ATTENTE_MAX_MS = 1_000;

/** Plan affichable : complet, ou son début (les lignes des premières zones, exactes). */
export interface PlanLu {
  readonly plan: Plan;
  readonly complet: boolean;
  /**
   * Nombre de lignes du plan complet : l'écran réserve leur hauteur dès le début, pour que le
   * défilement ne bute pas sur la fin du début pendant que le reste se lit.
   */
  readonly totalLignes: number;
  /** T157 : le journal se lit encore : dates du dernier plan montré, ou prévues. Le plan sûr le remplace. */
  readonly provisoire?: true;
}

interface Entree<T> {
  readonly promesse: Promise<T>;
  valeur: T | null;
}

interface CacheFerme {
  saisons: Entree<SaisonPlan[]> | null;
  debut: Entree<DonneesDebutDePlan> | null;
  tout: Entree<DonneesPlan> | null;
  /** T157 : les lignes de `tout`, avant son journal, et les dernières dates connues. */
  lignes: Entree<DonneesPlan> | null;
  /** Ferme entière lue avant le dernier changement : montrée tant que la relecture n'a pas abouti. */
  ancien: DonneesPlan | null;
  /** Changement pas encore relu. */
  sale: boolean;
  /** T157 : ce changement (ou l'un d'eux) touche autre chose que le journal. */
  fermeChangee: boolean;
  /** T157 : le journal a changé depuis la lecture de `debut` et `tout`. */
  journalPerime: boolean;
  /** Premier et dernier changement pas encore relus (performance.now). */
  premierChangement: number;
  dernierChangement: number;
  enRelecture: boolean;
  minuterie: ReturnType<typeof setTimeout> | null;
  /** Début de la dernière relecture (performance.now), -Infinity si aucune. */
  derniere: number;
  /** Plans calculés, par données lues puis par saison et jour. */
  readonly plans: WeakMap<DonneesPlan, Map<string, Plan>>;
  readonly abonnes: Set<() => void>;
  /** T157 : lectures du journal en pause, écran fermé ; appelées quand il se rouvre. */
  readonly reveils: Set<() => void>;
  /** T13u : préchargements en cours, qui cèdent aux saisies ; `presser` les fait lire sans plus céder (T13v : plusieurs, App.tsx relance à chaque nouvel objet ferme). */
  readonly presser: Set<() => void>;
}

const caches = new WeakMap<PorteDonnees, Map<string, CacheFerme>>();

/** Promesse retenue avec sa valeur ; oubliée si elle échoue (le prochain affichage réessaiera). */
function retenir<T>(lire: () => Promise<T>, oublier: (e: Entree<T>) => void): Entree<T> {
  const promesse = lire();
  const e: Entree<T> = { promesse, valeur: null };
  promesse.then(
    (v) => {
      e.valeur = v;
    },
    () => {
      oublier(e);
    },
  );
  return e;
}

/** Presse tous les préchargements en cours (l'écran Planches attend leurs lectures). */
function presserTout(cache: CacheFerme): void {
  for (const presser of cache.presser) presser();
}

function cacheDe(porte: PorteDonnees, fermeId: string): CacheFerme {
  let parFerme = caches.get(porte);
  if (parFerme === undefined) {
    parFerme = new Map();
    caches.set(porte, parFerme);
  }
  let cache = parFerme.get(fermeId);
  if (cache === undefined) {
    const neuf: CacheFerme = {
      saisons: null,
      debut: null,
      tout: null,
      lignes: null,
      ancien: null,
      sale: false,
      fermeChangee: false,
      journalPerime: false,
      premierChangement: 0,
      dernierChangement: 0,
      enRelecture: false,
      minuterie: null,
      derniere: Number.NEGATIVE_INFINITY,
      plans: new WeakMap(),
      abonnes: new Set(),
      reveils: new Set(),
      presser: new Set(),
    };
    cache = neuf;
    parFerme.set(fermeId, neuf);
    // Premier appel tout de suite (rien n'a changé) : ignoré ; ensuite, chaque changement fait
    // relire (regroupé, voir planifierRelecture). Deux surveillances : la première dit que plus que le
    // journal a changé ; arrivée après l'autre, elle relance une relecture entière.
    const changement = annoncerChangements(porte, fermeId);
    const suivre = (tables: readonly string[], noter: () => void) => {
      let premier = true;
      porte.surveiller({ sql: 'SELECT 1 AS temoin', tables }, () => {
        if (premier) {
          premier = false;
          return;
        }
        noter();
        changement();
        const maintenant = performance.now();
        if (!neuf.sale) neuf.premierChangement = maintenant;
        neuf.sale = true;
        neuf.dernierChangement = maintenant;
        planifierRelecture(porte, fermeId, neuf);
      });
    };
    suivre(TABLES_DE_LA_FERME, () => {
      neuf.fermeChangee = true;
    });
    suivre(TABLES_DU_PLAN, () => undefined);
  }
  return cache;
}

/**
 * (Re)programme la relecture : après CALME_MS de silence (ATTENTE_MAX_MS au plus après le premier
 * changement non relu), jamais moins de ESPACEMENT_RELECTURES_MS après le début de la précédente,
 * une à la fois.
 */
function planifierRelecture(porte: PorteDonnees, fermeId: string, cache: CacheFerme): void {
  if (!cache.sale || cache.enRelecture) return;
  if (cache.minuterie !== null) clearTimeout(cache.minuterie);
  const quand = Math.max(
    Math.min(cache.dernierChangement + CALME_MS, cache.premierChangement + ATTENTE_MAX_MS),
    cache.derniere + ESPACEMENT_RELECTURES_MS,
  );
  const delai = Math.max(0, quand - performance.now());
  cache.minuterie = setTimeout(() => {
    cache.minuterie = null;
    relire(porte, fermeId, cache);
  }, delai);
}

function relire(porte: PorteDonnees, fermeId: string, cache: CacheFerme): void {
  cache.sale = false;
  cache.derniere = performance.now();
  if (!cache.fermeChangee) {
    cache.journalPerime = true;
    if (cache.abonnes.size > 0) void relireLeJournal(porte, fermeId, cache);
    return;
  }
  cache.fermeChangee = false;
  cache.journalPerime = false;
  // Ce qui était lu est périmé ; la ferme entière déjà lue reste montrable jusqu'à la relecture.
  cache.ancien = cache.tout?.valeur ?? cache.ancien;
  cache.saisons = null;
  cache.debut = null;
  cache.tout = null;
  cache.lignes = null;
  if (cache.abonnes.size === 0) {
    // Aucun écran ouvert : rien à relire maintenant, le prochain affichage lira.
    cache.ancien = null;
    return;
  }
  cache.enRelecture = true;
  void Promise.allSettled([obtenirSaisons(porte, fermeId), lireTout(porte, fermeId)])
    .then(([, tout]) => {
      if (tout.status === 'fulfilled') cache.ancien = null;
      else console.error('Plan illisible après un changement', tout.reason);
      for (const rappel of [...cache.abonnes]) rappel();
    })
    .finally(() => {
      cache.enRelecture = false;
      planifierRelecture(porte, fermeId, cache);
    });
}

/** T157 : écran Planches quitté pendant la lecture de la ferme : chaque requête du journal attend au plus ce délai (une dizaine en tout), l'écran ouvert à sa place lit d'abord. */
export const PAUSE_ECRAN_FERME_MS = 5_000;

/** Écran rouvert depuis au moins ce délai : on y reste, le journal reprend. */
const CALME_REOUVERTURE_MS = 300;

/** Avant chaque requête du journal de la ferme : une saisie en cours passe d'abord ; l'écran quitté, celui qui l'a remplacé aussi. */
function patience(cache: CacheFerme): () => Promise<void> {
  // Lue sans écran dès le départ : quelqu'un attend la réponse, pas de pause.
  if (cache.abonnes.size === 0) return () => cederAuxSaisies();
  return async () => {
    await cederAuxSaisies();
    if (cache.abonnes.size > 0) return;
    // Rouvert juste le temps de passer à un autre écran : le journal ne reprend pas pour si peu.
    const reprise = performance.now() + PAUSE_ECRAN_FERME_MS;
    do await attendreEcran(reprise - performance.now());
    while (cache.abonnes.size === 0 && performance.now() < reprise);
  };
  async function attendreEcran(delai: number): Promise<void> {
    await new Promise<void>((reprendre) => {
      const fin = () => {
        clearTimeout(minuterie);
        cache.reveils.delete(fin);
        reprendre();
      };
      const minuterie = setTimeout(fin, Math.max(0, delai));
      cache.reveils.add(fin);
    });
    await new Promise((calme) => setTimeout(calme, CALME_REOUVERTURE_MS));
  }
}

/** La même lecture, avec le journal d'aujourd'hui ; le même objet s'il n'a rien changé. L'ancienne valeur reste montrable d'ici là. */
function rafraichir(porte: PorteDonnees, fermeId: string, avant: Entree<DonneesPlan>, patienter: () => Promise<void>, oublier: (e: Entree<DonneesPlan>) => void): Entree<DonneesPlan> {
  const e = retenir(async () => {
    const donnees = await avant.promesse;
    const journal = await relireJournal(porte, fermeId, donnees, patienter);
    return journal.cle === donnees.journal?.cle ? donnees : { ...donnees, journal };
  }, oublier);
  e.valeur = avant.valeur;
  return e;
}

/** T157 : met à jour le journal de ce qui est déjà lu, s'il a changé depuis. */
function rafraichirJournal(porte: PorteDonnees, fermeId: string, cache: CacheFerme): void {
  if (!cache.journalPerime) return;
  cache.journalPerime = false;
  // Le début du plan ne lit pas le journal : rien à y mettre à jour.
  if (cache.tout === null) return;
  cache.debut = null;
  cache.tout = rafraichir(porte, fermeId, cache.tout, patience(cache), (x) => {
    if (cache.tout === x) cache.tout = null;
  });
}

/** Un écran est ouvert : le journal seul est relu ; les abonnés ne sont prévenus que si le plan change. */
async function relireLeJournal(porte: PorteDonnees, fermeId: string, cache: CacheFerme): Promise<void> {
  const avant = cache.tout?.valeur ?? cache.debut?.valeur ?? cache.ancien;
  cache.enRelecture = true;
  try {
    rafraichirJournal(porte, fermeId, cache);
    const apres = await (cache.tout ?? cache.debut)?.promesse;
    if (apres !== undefined && apres !== avant) for (const rappel of [...cache.abonnes]) rappel();
  } catch (erreur) {
    console.error('Plan illisible après une saisie', erreur);
  } finally {
    cache.enRelecture = false;
    planifierRelecture(porte, fermeId, cache);
  }
}

/**
 * Saisons de la ferme, lues une fois tant que rien ne change. `lecteur` : la porte par laquelle
 * lire (le cache reste celui de `porte`) ; `prechargerPlan` y passe une porte qui cède.
 */
export function obtenirSaisons(porte: PorteDonnees, fermeId: string, lecteur: PorteDonnees = porte): Promise<SaisonPlan[]> {
  const cache = cacheDe(porte, fermeId);
  if (lecteur === porte) presserTout(cache);
  cache.saisons ??= retenir(
    () => chargerSaisons(lecteur, fermeId),
    (e) => {
      if (cache.saisons === e) cache.saisons = null;
    },
  );
  return cache.saisons.promesse;
}

export function saisonsEnCache(porte: PorteDonnees, fermeId: string): SaisonPlan[] | null {
  return cacheDe(porte, fermeId).saisons?.valeur ?? null;
}

function lireDebut(porte: PorteDonnees, fermeId: string, lecteur: PorteDonnees = porte, decoupe?: () => DecoupeDebut): Promise<DonneesDebutDePlan> {
  const cache = cacheDe(porte, fermeId);
  rafraichirJournal(porte, fermeId, cache);
  const e =
    cache.debut ??
    retenir(
      async () => ({ ...(await lireDebutDePlan(lecteur, fermeId, EMPLACEMENTS_DU_DEBUT, decoupe)), connues: dernieresDates(stockageParDefaut(), fermeId) }),
      (x) => {
        if (cache.debut === x) cache.debut = null;
      },
    );
  cache.debut = e;
  return e.promesse;
}

function lireLignes(porte: PorteDonnees, fermeId: string, cache: CacheFerme): Promise<DonneesPlan> {
  cache.lignes ??= retenir(
    async () => ({ ...(await lireLignesDuPlan(porte, fermeId)), connues: dernieresDates(stockageParDefaut(), fermeId) }),
    (x) => {
      if (cache.lignes === x) cache.lignes = null;
    },
  );
  return cache.lignes.promesse;
}

function lireTout(porte: PorteDonnees, fermeId: string): Promise<DonneesPlan> {
  const cache = cacheDe(porte, fermeId);
  rafraichirJournal(porte, fermeId, cache);
  const e =
    cache.tout ??
    retenir(
      async () => {
        const lignes = lireLignes(porte, fermeId, cache);
        const journal = await lireEtGarder(porte, fermeId, lignes.then((l) => l.occupation), patience(cache));
        const lues: { -readonly [K in keyof DonneesPlan]: DonneesPlan[K] } = { ...(await lignes), journal };
        delete lues.connues;
        return lues;
      },
      (x) => {
        if (cache.tout === x) cache.tout = null;
      },
    );
  cache.tout = e;
  return e.promesse;
}

const clePlan = (saison: SaisonPlan, aujourdhui: string): string => `${saison.id}|${saison.debut}|${saison.fin}|${aujourdhui}`;

/** Deux plans des mêmes lignes de la base : ce que le journal change se voit dans les barres et les conflits. */
function memesLignes(a: Plan, b: Plan): boolean {
  const dates = (l: LignePlan): string => (l.sorte === 'emplacement' ? JSON.stringify([l.barres, l.conflits, l.encore, l.encoreAussi]) : '');
  return a.lignes.length === b.lignes.length && a.lignes.every((l, i) => dates(l) === dates(b.lignes[i] ?? l));
}

/** Plan de la saison sur ces données, calculé une fois. */
function planDe(cache: CacheFerme, donnees: DonneesPlan, saison: SaisonPlan, aujourdhui: string): Plan {
  let parSaison = cache.plans.get(donnees);
  if (parSaison === undefined) {
    parSaison = new Map();
    cache.plans.set(donnees, parSaison);
  }
  const cle = clePlan(saison, aujourdhui);
  let plan = parSaison.get(cle);
  if (plan === undefined) {
    plan = construirePlan(donnees, { saison, aujourdhui });
    parSaison.set(cle, plan);
  }
  return plan;
}

function complet(cache: CacheFerme, donnees: DonneesPlan, saison: SaisonPlan, aujourdhui: string): PlanLu {
  const plan = planDe(cache, donnees, saison, aujourdhui);
  return { plan, complet: true, totalLignes: plan.lignes.length };
}

function debutDe(cache: CacheFerme, donnees: DonneesDebutDePlan, saison: SaisonPlan, aujourdhui: string): PlanLu {
  const plan = planDe(cache, donnees, saison, aujourdhui);
  // Lignes du plan complet : celles du plan construit sur la structure seule (calculé une fois).
  const totalLignes = planDe(cache, donnees.structure, saison, aujourdhui).lignes.length;
  return { plan, complet: false, totalLignes: Math.max(totalLignes, plan.lignes.length) };
}

/** Début du plan de la saison (lignes des premières zones, exactes). */
export async function obtenirDebutDePlan(porte: PorteDonnees, fermeId: string, saison: SaisonPlan, aujourdhui: string): Promise<PlanLu> {
  presserTout(cacheDe(porte, fermeId));
  const donnees = await lireDebut(porte, fermeId);
  return debutDe(cacheDe(porte, fermeId), donnees, saison, aujourdhui);
}

/**
 * T157 : le plan complet sans attendre le journal, aux dernières dates connues ; `obtenirPlan`, demandé ensuite, le
 * remplace. Null si le plan sûr est déjà là.
 */
export async function obtenirPlanProvisoire(porte: PorteDonnees, fermeId: string, saison: SaisonPlan, aujourdhui: string): Promise<PlanLu | null> {
  const cache = cacheDe(porte, fermeId);
  presserTout(cache);
  const donnees = await lireLignes(porte, fermeId, cache);
  return cache.tout?.valeur != null ? null : { ...complet(cache, donnees, saison, aujourdhui), provisoire: true };
}

/** Plan complet de la saison. */
export async function obtenirPlan(porte: PorteDonnees, fermeId: string, saison: SaisonPlan, aujourdhui: string): Promise<PlanLu> {
  presserTout(cacheDe(porte, fermeId));
  const donnees = await lireTout(porte, fermeId);
  const cache = cacheDe(porte, fermeId);
  const lignes = cache.lignes?.valeur;
  const provisoire = lignes == null ? undefined : cache.plans.get(lignes)?.get(clePlan(saison, aujourdhui));
  // T157 : le journal n'a rien appris de neuf : le même plan, rien ne se redessine (la 3D ouverte non plus).
  if (provisoire !== undefined && memesLignes(provisoire, planDe(cache, donnees, saison, aujourdhui))) cache.plans.get(donnees)?.set(clePlan(saison, aujourdhui), provisoire);
  return complet(cache, donnees, saison, aujourdhui);
}

/**
 * Le plan le plus complet que les données déjà lues permettent, ou null. Pendant une relecture,
 * la ferme entière lue avant le changement (complète, bientôt remplacée).
 */
export function planEnCache(porte: PorteDonnees, fermeId: string, saison: SaisonPlan, aujourdhui: string): PlanLu | null {
  const cache = cacheDe(porte, fermeId);
  const tout = cache.tout?.valeur ?? cache.ancien;
  if (tout !== null) return complet(cache, tout, saison, aujourdhui);
  const lignes = cache.lignes?.valeur ?? null;
  if (lignes !== null) return { ...complet(cache, lignes, saison, aujourdhui), provisoire: true };
  const debut = cache.debut?.valeur ?? null;
  return debut === null ? null : debutDe(cache, debut, saison, aujourdhui);
}

/**
 * Appelle `rappel` quand les données du plan ont changé et que la ferme entière a été relue
 * (planEnCache rend alors le plan à jour) ; rend le désabonnement.
 */
export function surChangement(porte: PorteDonnees, fermeId: string, rappel: () => void): () => void {
  const cache = cacheDe(porte, fermeId);
  cache.abonnes.add(rappel);
  for (const reveiller of [...cache.reveils]) reveiller();
  // T157 : une saisie depuis la dernière fois : le plan gardé se montre, le journal se relit.
  if (cache.journalPerime && !cache.enRelecture) void relireLeJournal(porte, fermeId, cache);
  return () => {
    cache.abonnes.delete(rappel);
  };
}

/**
 * T13u : attente maximale d'une saisie par le préchargement, avant chaque lecture. Une écriture
 * qui ne se termine jamais ne retient pas le plan plus longtemps (l'écran Planches, s'il est
 * ouvert, attend ce même début du plan).
 */
export const CESSION_MAX_MS = 2_000;

/**
 * Cède à une saisie en cours : attend qu'aucune écriture ne soit en cours, CESSION_MAX_MS au plus.
 * Une écriture en cours se lit sur <html data-saisie-en-cours="oui">, que le compteur global
 * (`donnees/ecritures-en-cours.ts`, T11f) pose de son début à sa fin : le plan n'importe rien de
 * `donnees/`.
 */
export function cederAuxSaisies(levee?: Promise<void>): Promise<void> {
  // Sans page (Node) : aucune saisie à attendre.
  if (typeof document === 'undefined') return Promise.resolve();
  const html = document.documentElement;
  const libre = () => html.dataset.saisieEnCours !== 'oui';
  if (libre()) return Promise.resolve();
  return new Promise((servir) => {
    const fin = () => {
      observateur.disconnect();
      clearTimeout(minuterie);
      servir();
    };
    const observateur = new MutationObserver(() => {
      if (libre()) fin();
    });
    observateur.observe(html, { attributes: true, attributeFilter: ['data-saisie-en-cours'] });
    const minuterie = setTimeout(fin, CESSION_MAX_MS);
    // T13v : lecture levée (pressée) : plus d'attente, ni observateur ni minuteur.
    void levee?.then(fin);
  });
}

/** Porte qui cède (`porteQuiCede`), et de quoi la presser. */
export interface LecteurQuiCede {
  readonly porte: PorteDonnees;
  /** Vrai une fois pressée. */
  readonly pressee: () => boolean;
  /** Plus de cession : les lectures en attente et les suivantes partent tout de suite. */
  readonly presser: () => void;
}

/** T13u : lectures du préchargement envoyées à la base en même temps, au plus. */
export const LECTURES_EN_VOL = 2;

/**
 * T13u : porte de lecture d'un travail de fond. Au plus `enVolMax` lectures à la fois, et chacune
 * attend `ceder()` avant de partir : la base n'a qu'une connexion, et une lecture partie passe
 * devant tout ce qui arrive après elle. Une saisie (le premier « Fait » juste après l'ouverture de
 * la base) n'attend donc que les lectures déjà parties, jamais tout le préchargement. Deux en vol
 * plutôt qu'une : la base enchaîne la suivante sans attendre que la page, occupée au démarrage,
 * ait traité la précédente. Pressée (l'écran Planches attend ces lectures), elle ne cède plus et
 * ne limite plus rien.
 */
export function porteQuiCede(porte: PorteDonnees, ceder: (levee: Promise<void>) => Promise<void>, enVolMax = LECTURES_EN_VOL): LecteurQuiCede {
  let presse = false;
  let enVol = 0;
  const enAttente: (() => Promise<void>)[] = [];
  let liberer: (() => void) | undefined;
  const levee = new Promise<void>((tenir) => {
    liberer = tenir;
  });
  const servir = () => {
    while (enAttente.length > 0 && (presse || enVol < enVolMax)) void enAttente.shift()?.();
  };
  const lire = <T>(sql: string, parametres?: readonly unknown[]): Promise<T[]> =>
    new Promise<T[]>((rendre, refuser) => {
      enAttente.push(async () => {
        enVol += 1;
        try {
          if (!presse) await Promise.race([ceder(levee), levee]);
          rendre(await porte.lire<T>(sql, parametres));
        } catch (e) {
          refuser(e instanceof Error ? e : new Error(String(e)));
        } finally {
          enVol -= 1;
          servir();
        }
      });
      servir();
    });
  return {
    porte: { ...porte, lire },
    pressee: () => presse,
    presser: () => {
      presse = true;
      liberer?.();
      servir();
    },
  };
}

/**
 * Prépare le début du plan de la saison par défaut (base ouverte, avant le premier tap sur
 * « Planches ») : saisons et lignes du début lues, plan calculé. T13u : lu par une porte qui cède
 * aux saisies (`ceder`, par défaut `cederAuxSaisies`) : Aujourd'hui, écran d'accueil, écrit
 * avant que le plan ne finisse de se lire.
 */
export async function prechargerPlan(porte: PorteDonnees, fermeId: string, aujourdhui: string, ceder: (levee: Promise<void>) => Promise<void> = cederAuxSaisies): Promise<void> {
  const cache = cacheDe(porte, fermeId);
  const lecteur = porteQuiCede(porte, ceder);
  cache.presser.add(lecteur.presser);
  try {
    // Découpé en petites requêtes tant que personne n'attend le plan ; pressé, le reste d'un coup.
    const debut = lireDebut(porte, fermeId, lecteur.porte, () => (lecteur.pressee() ? SANS_DECOUPE : DECOUPE_FOND));
    const saison = saisonParDefaut(await obtenirSaisons(porte, fermeId, lecteur.porte), aujourdhui);
    await debut;
    if (saison !== null) await obtenirDebutDePlan(porte, fermeId, saison, aujourdhui);
  } finally {
    cache.presser.delete(lecteur.presser);
  }
}
