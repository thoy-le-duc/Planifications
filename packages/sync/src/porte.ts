/**
 * La porte d'accès aux données (T10) : seule façon pour l'appli web de lire et d'écrire la base
 * locale. Aucun réseau ici : une écriture change l'écran tout de suite, et part dans la file
 * d'envoi de PowerSync (voir envoi.ts) au retour du réseau.
 */
import { culturesMalComptees, exigerUnites, TOUCHE_UNITES } from './unites.ts';
import { creerGenerateurId, ECRITURES_MAX_PAR_LOT, TAILLE_MAX_PAR_LOT, validerSaisie, type Id } from '@planif/core';
import type {
  BaseLocale,
  ChangementPlacement,
  EvenementPrepare,
  LigneEvenementLocale,
  OptionsPorte,
  OrdreEcriture,
  PorteDonnees,
  RefusSynchro,
  ResumeSaisie,
  RequeteSurveillee,
  SaisieEvenement,
  TransactionLocale,
  VerificationEcriture,
} from './types.ts';
import { etatOccupations, NOMME_OCCUPATION, occupationsChangees, rangerDatesReelles, seriesDesOccupations } from './dates-reelles.ts';
import { aControler, cleFait, DejaFait, faitDeLigne, faitUnique, pasDejaFait, type FaitVise } from './fait-unique.ts';

const COLONNES_EVENEMENT = [
  'id',
  'ferme_id',
  'type',
  'date',
  'horodatage',
  'auteur_id',
  'source',
  'serie_id',
  'campagne_id',
  'emplacement_ids',
  'note',
  'photos',
  'remplace_sorte',
  'remplace_evenement_id',
  'detail',
] as const;

const SQL_SAISIE = `INSERT INTO evenement (${COLONNES_EVENEMENT.join(', ')}) VALUES (${COLONNES_EVENEMENT.map(() => '?').join(', ')})`;

const SQL_REFUS = `SELECT id, nom_table, ligne_id, operation, motif, message, cree_le,
    saisie_type, saisie_culture, saisie_date, saisie_quantite, saisie_unite
  FROM refus_synchro WHERE utilisateur_id = ? AND archive_le IS NULL ORDER BY cree_le DESC, id DESC`;

/**
 * T10l : archive des refus de l'utilisateur (ids en fin de requête). Seule archive_le change : la
 * synchro l'envoie en PATCH { archive_le }, seule forme que le serveur accepte. Un refus déjà
 * archivé garde sa première date ; celui d'un autre utilisateur n'est jamais touché.
 */
const sqlArchiverRefus = (n: number): string =>
  `UPDATE refus_synchro SET archive_le = ? WHERE utilisateur_id = ? AND archive_le IS NULL AND id IN (${Array.from({ length: n }, () => '?').join(', ')})`;

interface LigneRefus {
  readonly id: string;
  readonly nom_table: string;
  readonly ligne_id: string;
  readonly operation: RefusSynchro['operation'];
  readonly motif: string;
  readonly message: string;
  readonly cree_le: string;
  // T10k : nulles pour un refus sans résumé (ou absentes, ligne reçue d'un serveur d'avant).
  readonly saisie_type?: string | null;
  readonly saisie_culture?: string | null;
  readonly saisie_date?: string | null;
  readonly saisie_quantite?: number | null;
  readonly saisie_unite?: string | null;
}

const texteOuNul = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const nombreOuNul = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** T10k : résumé de la saisie, ou undefined quand le serveur n'en a calculé aucun. */
function resumeDepuisLigne(l: LigneRefus): ResumeSaisie | undefined {
  const resume: ResumeSaisie = {
    type: texteOuNul(l.saisie_type),
    culture: texteOuNul(l.saisie_culture),
    date: texteOuNul(l.saisie_date),
    quantite: nombreOuNul(l.saisie_quantite),
    unite: texteOuNul(l.saisie_unite),
  };
  return Object.values(resume).every((v) => v === null) ? undefined : resume;
}

function refusDepuisLigne(l: LigneRefus): RefusSynchro {
  const refus: RefusSynchro = {
    id: l.id,
    nomTable: l.nom_table,
    ligneId: l.ligne_id,
    operation: l.operation,
    motif: l.motif,
    message: l.message,
    creeLe: l.cree_le,
  };
  const saisie = resumeDepuisLigne(l);
  return saisie === undefined ? refus : { ...refus, saisie };
}

/**
 * Rejette une transaction locale plus lourde que TAILLE_MAX_PAR_LOT (octets UTF-8 de
 * `JSON.stringify(ordres)`), avant d'ouvrir quoi que ce soit. Le serveur refuse un corps de plus
 * de 6 Mio ('lot_trop_gros', saisie perdue) et coupe au-delà de 8 Mio (413, file bloquée) ; le
 * corps envoyé peut peser plus que les ordres (PowerSync y range toutes les colonnes de la
 * ligne) : la porte s'arrête donc à 5 Mio, pour garder la marge.
 */
function verifierTaille(ordres: readonly OrdreEcriture[]): void {
  const octets = new TextEncoder().encode(JSON.stringify(ordres)).length;
  if (octets > TAILLE_MAX_PAR_LOT) {
    throw new Error(`transaction de ${String(octets)} octets : ${String(TAILLE_MAX_PAR_LOT)} au plus`);
  }
}

/**
 * T13j : un ordre qui nomme le journal (`evenement`, même au milieu d'un nom :
 * `ps_data__evenement`, `"evenement"`, `evenement_id`) peut y écrire ; seuls ces ensembles sont
 * contrôlés. Un ordre qui ne le nomme pas ne peut pas y insérer de ligne (le schéma local n'a pas
 * de déclencheur qui y écrive) : faux positif possible (un contrôle de trop), jamais de faux
 * négatif.
 */
const NOMME_JOURNAL = /evenement/i;

/**
 * Où lire ce qu'une transaction a écrit dans le journal :
 *   - `table` : table SQLite où il est rangé, `ps_data__evenement` sous PowerSync (la vue
 *     `evenement` n'a pas de rowid), `evenement` elle-même dans la base mémoire des tests ;
 *   - `crud` : la file d'envoi `ps_crud` de PowerSync existe (absente de la base mémoire).
 * Journal introuvable : refus explicite, jamais d'écriture sans contrôle.
 */
interface RangementJournal {
  readonly table: string;
  readonly crud: boolean;
}

async function rangementJournal(tx: TransactionLocale): Promise<RangementJournal> {
  const noms = (await tx.getAll<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (SELECT value FROM json_each(?))`,
    [JSON.stringify(['ps_data__evenement', 'evenement', 'ps_crud'])],
  )).map((l) => l.name);
  const table = ['ps_data__evenement', 'evenement'].find((n) => noms.includes(n));
  if (table === undefined) throw new Error('journal local introuvable : la vérification « déjà fait » est impossible, rien n’est écrit');
  return { table, crud: noms.includes('ps_crud') };
}

type LigneEcrite = Readonly<
  Record<'id' | 'ferme_id' | 'type' | 'serie_id' | 'campagne_id' | 'remplace_sorte' | 'remplace_evenement_id' | 'emplacement_ids' | 'detail', unknown>
>;

/**
 * T13o : lignes du journal écrites par la transaction, relues en entier par leur id (une ligne
 * supprimée ensuite n'est plus là : rien à contrôler) :
 *   - d'après `ps_crud` : opérations PUT et PATCH sur `evenement` au-delà du plus grand id d'avant
 *     les ordres (AUTOINCREMENT : jamais réutilisé, même après un DELETE). Voit l'INSERT, l'UPDATE
 *     qui transforme une ligne en « Fait », le DELETE suivi d'un INSERT ;
 *   - d'après le rowid de la table de rangement, au-delà du plus grand d'avant : l'INSERT direct
 *     dans `ps_data__evenement`, qui ne passe pas par `ps_crud` ; seul repère sans `ps_crud`.
 * T13u : `UNION ALL`, pas `UNION` (un id en double ne change rien à `IN`). Avec `UNION`, le SQLite
 * du navigateur fusionne les deux sources triées par id (MERGE) et parcourt pour cela tout
 * l'index des id du journal : 220 à 290 ms à chaque écriture sur la grande ferme (51 000
 * événements), au lieu de quelques millisecondes.
 */
const sqlLignesEcrites = (r: RangementJournal): string =>
  `SELECT id, ferme_id, type, serie_id, campagne_id, remplace_sorte, remplace_evenement_id, emplacement_ids, detail FROM evenement
  WHERE id IN (SELECT id FROM "${r.table}" WHERE rowid > ?${
    r.crud
      ? `
    UNION ALL SELECT json_extract(data, '$.id') FROM ps_crud
    WHERE id > ? AND json_extract(data, '$.type') = 'evenement' AND json_extract(data, '$.op') IN ('PUT', 'PATCH')`
      : ''
  })`;

/**
 * T13o : la ligne `id` et les corrections de sa chaîne écrites par la même transaction (une
 * correction d'une correction comprise). Elles ne sont pas un second « Fait » : la correction
 * remplace l'original, elle n'en fait pas un doublon.
 */
function chaineEcrite(id: string, lignes: readonly LigneEcrite[]): string[] {
  const chaine = new Set([id]);
  for (let ajout = true; ajout; ) {
    ajout = false;
    for (const l of lignes) {
      const lid = String(l.id);
      if (l.remplace_sorte === 'correction' && !chaine.has(lid) && chaine.has(String(l.remplace_evenement_id))) {
        chaine.add(lid);
        ajout = true;
      }
    }
  }
  return [...chaine];
}

export function creerPorte(base: BaseLocale, options: OptionsPorte): PorteDonnees {
  const maintenant = options.maintenant ?? (() => new Date());
  const nouvelId =
    options.nouvelId ??
    creerGenerateurId({
      horloge: () => maintenant().getTime(),
      aleatoire: (n) => crypto.getRandomValues(new Uint8Array(n)),
    });

  function surveiller<T>(requete: RequeteSurveillee<T>, rappel: (lignes: T[]) => void): () => void {
    let actif = true;
    let enCours = false;
    /** Changements signalés : une lecture n'est à jour que si aucun n'est arrivé pendant qu'elle tournait. */
    let changements = 0;
    const convertir = requete.convertir;

    // Une seule lecture à la fois ; un changement arrivé pendant la lecture en relance une.
    async function relire(): Promise<void> {
      changements++;
      if (enCours) return;
      enCours = true;
      try {
        for (;;) {
          const vus = changements;
          const lignes = await base.getAll<Readonly<Record<string, unknown>>>(requete.sql, requete.parametres ?? []);
          if (!actif) return;
          rappel(convertir === undefined ? (lignes as T[]) : lignes.map(convertir));
          if (changements === vus) return;
        }
      } catch (erreur) {
        console.error('lecture surveillée en échec', erreur);
      } finally {
        enCours = false;
      }
    }

    const arreter = base.onChange({ onChange: () => relire() }, { tables: requete.tables });
    void relire();
    return () => {
      actif = false;
      arreter();
    };
  }

  /** Rangement du journal, cherché une fois par porte (relu après un échec). */
  let rangement: Promise<RangementJournal> | undefined;

  /**
   * Vérifications rendues par `preparerSaisie` de cette porte : le contrôle d'après les lignes
   * écrites refait exactement la même règle ; `ecrireEnsemble` ne la lance donc pas une seconde
   * fois avant les ordres (un seul « déjà fait » par tap). Optimisation seulement : elle ne
   * dispense d'aucun contrôle.
   */
  const verificationsPreparees = new WeakSet<VerificationEcriture>();

  /**
   * T13j, T13o : exécute les ordres d'une transaction, puis contrôle CHAQUE « Fait »
   * (faitDeLigne) que la transaction vient d'écrire dans le journal, d'après les lignes écrites,
   * quel que soit l'ordre (préparé, copié, SQL brut ; INSERT ou UPDATE) : un autre « Fait »
   * identique en vigueur, déjà là ou écrit par la même transaction → DejaFait, la transaction est
   * annulée, rien n'est écrit (ni le journal, ni la file d'envoi). Deux « Fait » identiques écrits
   * ensemble sont refusés, même si la transaction annule ou corrige l'un d'eux ; un « Fait » et
   * sa propre correction écrits ensemble sont acceptés (chaineEcrite).
   *
   * Lignes écrites (T13o, sqlLignesEcrites) : les PUT et PATCH sur `evenement` que la transaction
   * ajoute à `ps_crud` (id jamais réutilisé ; ni la synchro ni un autre onglet n'écrivent pendant
   * la transaction), plus les lignes de rowid au-delà du plus grand d'avant (INSERT direct dans
   * `ps_data__evenement`, base sans `ps_crud`), relues en entier par leur id. Une seule règle :
   * faitDeLigne dit ce qu'est un « Fait », faitUnique s'il est seul en vigueur.
   *
   * Limites connues (aucun chemin de l'appli ne les emprunte ; le journal est en ajout seul, le
   * serveur refuse UPDATE et DELETE sur `evenement`) :
   *   - un UPDATE direct de `ps_data__evenement` (sans la vue, donc sans `ps_crud`) qui
   *     transforme une ligne en « Fait » n'est pas vu ; un DELETE direct de sa dernière ligne
   *     suivi d'un INSERT direct non plus (rowid réutilisé). Écrire sous la vue contourne aussi
   *     la file d'envoi : la ligne ne partirait jamais. D'où la règle du brief : l'agent et le
   *     serveur MCP ne reçoivent jamais d'accès SQL brut à la porte ;
   *   - sans `ps_crud` (base mémoire des tests), seul le rowid repère les lignes : ni l'UPDATE ni
   *     le DELETE suivi d'un INSERT ne sont vus ;
   *   - une correction écrite par la transaction n'est pas contrôlée comme un « Fait » (règle
   *     d'avant T13o, faitDeLigne : un « Fait » est une ligne originale) ;
   *   - un déclencheur posé sur une autre table, qui écrirait dans le journal, échapperait au
   *     filtre NOMME_JOURNAL (le schéma local n'en a aucun).
   *
   * `verifier` (T13h) tourne avant les ordres, comme avant (sauf celle de `preparerSaisie`,
   * refaite après) ; il ne dispense d'aucun contrôle.
   * `exigerVerificateur` (ecrireEnsemble) : un « Fait » écrit sans vérificateur est refusé. Ce
   * n'est plus qu'une règle d'hygiène d'API (l'appelant passe la vérification rendue) : le
   * contrôle d'après les lignes écrites protège seul, avec ou sans vérificateur.
   */
  async function ecrireControle(
    tx: TransactionLocale,
    ordres: readonly OrdreEcriture[],
    verifier: VerificationEcriture | undefined,
    exigerVerificateur: boolean,
  ): Promise<void> {
    const lire = <T>(sql: string, parametres?: readonly unknown[]) => tx.getAll<T>(sql, parametres ?? []);
    if (verifier !== undefined && !verificationsPreparees.has(verifier)) await verifier(lire);
    // T152 : aucune culture en mètres sur une gouttière, ni en pains sur une planche, par aucun écran.
    const unites = ordres.some((o) => TOUCHE_UNITES.test(o.sql));
    const d = maintenant();
    const jour = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    const avantUnites = unites ? await culturesMalComptees(lire, jour) : [];
    await ecrireOrdres(tx, lire, ordres, verifier, exigerVerificateur);
    if (unites) await exigerUnites(lire, jour, avantUnites, options.utilisateurId);
  }

  /** Les ordres, le contrôle des « Fait » écrits, puis les dates réelles des séries touchées (T157). */
  async function ecrireOrdres(tx: TransactionLocale, lire: Parameters<VerificationEcriture>[0], ordres: readonly OrdreEcriture[], verifier: VerificationEcriture | undefined, exigerVerificateur: boolean): Promise<void> {
    const journal = ordres.some((o) => NOMME_JOURNAL.test(o.sql));
    const place = ordres.some((o) => NOMME_OCCUPATION.test(o.sql));
    if (!journal && !place) {
      for (const ordre of ordres) await tx.execute(ordre.sql, ordre.parametres ?? []);
      return;
    }
    rangement ??= rangementJournal(tx).catch((e: unknown) => {
      rangement = undefined;
      throw e;
    });
    const r = await rangement;
    const avant = (
      await lire<{ ligne: number | null; crud: number | null }>(
        `SELECT ${journal ? `(SELECT max(rowid) FROM "${r.table}")` : 'NULL'} AS ligne, ${r.crud ? '(SELECT max(id) FROM ps_crud)' : 'NULL'} AS crud`,
      )
    )[0];
    const crud = avant?.crud ?? 0;
    const occupations = place && !r.crud ? await etatOccupations(lire, options.fermeId) : null;
    for (const ordre of ordres) await tx.execute(ordre.sql, ordre.parametres ?? []);
    const series = new Set<string>();
    let saisies = 0;
    if (journal) {
      const lignes = await lire<LigneEcrite>(sqlLignesEcrites(r), r.crud ? [avant?.ligne ?? 0, crud] : [avant?.ligne ?? 0]);
      saisies = lignes.length;
      await controlerFaits(lire, lignes, verifier, exigerVerificateur);
      for (const l of lignes) if (l.ferme_id === options.fermeId && (l.type === 'realise' || l.type === 'recolte') && typeof l.serie_id === 'string') series.add(l.serie_id);
    }
    if (place) for (const id of await seriesDesOccupations(lire, options.fermeId, occupations === null ? { crud } : { avant: occupations })) series.add(id);
    if (series.size === 0) return;
    // Sans file, un ordre qui change cent lignes en compte cent (T174).
    const ecrites = r.crud
      ? ((await lire<{ n: number }>('SELECT count(*) AS n FROM ps_crud WHERE id > ?', [crud]))[0]?.n ?? 0)
      : Math.max(ordres.length, saisies + (occupations === null ? 0 : await occupationsChangees(lire, options.fermeId, occupations)));
    await rangerDatesReelles(tx, options.fermeId, [...series], ECRITURES_MAX_PAR_LOT - ecrites);
  }

  /** Le contrôle des « Fait » écrits, d'après les lignes du journal que la transaction vient d'écrire. */
  async function controlerFaits(lire: Parameters<VerificationEcriture>[0], lignes: readonly LigneEcrite[], verifier: VerificationEcriture | undefined, exigerVerificateur: boolean): Promise<void> {
    // « Fait » écrits, par clé : deux de même clé dans la transaction → DejaFait ; sinon, aucun
    // autre identique ne doit être en vigueur (faitUnique, qui écarte la ligne écrite et les
    // corrections de sa chaîne écrites avec elle).
    const faits = new Map<string, { readonly fait: FaitVise; readonly id: string }>();
    for (const ligne of lignes) {
      const fait = faitDeLigne(ligne);
      if (fait === undefined) continue;
      const cle = cleFait(fait);
      if (faits.has(cle)) throw new DejaFait('déjà fait');
      faits.set(cle, { fait, id: String(ligne.id) });
    }
    for (const { fait, id } of await aControler(lire, [...faits.values()])) await faitUnique(fait, chaineEcrite(id, lignes))(lire);
    if (exigerVerificateur && verifier === undefined && faits.size > 0) {
      throw new Error('« Fait » écrit sans vérification « déjà fait » : passer la vérification rendue par preparerSaisie');
    }
  }

  function preparerSaisie(saisie: SaisieEvenement): EvenementPrepare {
    const id = nouvelId<'Evenement'>();
    const ligne: LigneEvenementLocale = {
      id,
      ferme_id: options.fermeId,
      type: saisie.type,
      date: saisie.date,
      horodatage: maintenant().toISOString(),
      auteur_id: options.utilisateurId,
      source: saisie.source,
      serie_id: saisie.culture?.sorte === 'serie' ? saisie.culture.serieId : null,
      campagne_id: saisie.culture?.sorte === 'campagne' ? saisie.culture.campagneId : null,
      emplacement_ids: JSON.stringify(saisie.emplacementIds),
      note: saisie.note,
      photos: JSON.stringify(saisie.photos),
      remplace_sorte: saisie.remplaceEvenement?.sorte ?? null,
      remplace_evenement_id: saisie.remplaceEvenement?.evenementId ?? null,
      detail: JSON.stringify(saisie.detail),
    };
    // T58 : un changement d'état de serre (un tap, sans écran de confirmation) passe les règles du
    // cœur avant d'entrer dans le journal : un détail faux ne part jamais dans la file d'envoi.
    if (ligne.type === 'etat_abri') {
      const r = validerSaisie(ligne);
      if (!r.ok) throw new Error(`état de serre refusé : ${r.erreur.message}`);
    }
    const ordre: OrdreEcriture = { sql: SQL_SAISIE, parametres: COLONNES_EVENEMENT.map((c) => ligne[c]) };
    // T13j : vérification « déjà fait » d'un « Fait » (réalisé nouveau sur une culture,
    // intervention nouvelle qui solde un travail prévu), selon la règle unique de faitDeLigne.
    const fait = faitDeLigne(ligne);
    if (fait === undefined) return { id, ligne, ordre };
    const verification = pasDejaFait(fait);
    verificationsPreparees.add(verification);
    return { id, ligne, ordre, verification };
  }

  return {
    lire: <T>(sql: string, parametres?: readonly unknown[]) => base.getAll<T>(sql, parametres ?? []),

    async ecrire(sql, parametres) {
      verifierTaille([{ sql, parametres: parametres ?? [] }]);
      // T13j : le SQL brut passe par le même contrôle « déjà fait » que les autres chemins.
      await base.writeTransaction((tx) => ecrireControle(tx, [{ sql, parametres: parametres ?? [] }], undefined, false));
    },

    async ecrireEnsemble(ordres: readonly OrdreEcriture[], verifier?: VerificationEcriture) {
      // Liste vide : rien à écrire, aucune transaction (donc rien dans la file d'envoi). La vérification demandée se
      // fait quand même : qui la passe compte dessus (T174).
      if (ordres.length === 0) {
        await verifier?.((sql, parametres) => base.getAll(sql, parametres ?? []));
        return;
      }
      // Une transaction trop grosse serait refusée par le serveur (400) et bloquerait la file
      // d'envoi : rejet avant d'ouvrir quoi que ce soit.
      if (ordres.length > ECRITURES_MAX_PAR_LOT) {
        throw new Error(`${String(ordres.length)} écritures en une transaction : ${String(ECRITURES_MAX_PAR_LOT)} au plus`);
      }
      // Même règle pour le poids (verifierTaille).
      verifierTaille(ordres);
      // Une seule transaction locale : PowerSync l'envoie en un seul lot, que le serveur accepte ou
      // refuse en entier. Un ordre qui échoue rejette la promesse et annule tout. La vérification
      // (T13h) lit dans la transaction : rien ne s'écrit entre elle et les ordres. T13j : chaque
      // « Fait » écrit est contrôlé ensuite, dans la même transaction (ecrireControle).
      await base.writeTransaction((tx) => ecrireControle(tx, ordres, verifier, true));
    },

    surveiller,

    async saisirEvenement(saisie: SaisieEvenement): Promise<Id<'Evenement'>> {
      const { id, ordre } = preparerSaisie(saisie);
      verifierTaille([ordre]);
      // T13i, T13j : un « Fait » nouveau (voix, agent…) passe par la même règle « déjà fait » que
      // l'écran, contrôlée dans la transaction d'écriture d'après la ligne écrite.
      await base.writeTransaction((tx) => ecrireControle(tx, [ordre], undefined, false));
      return id;
    },

    preparerSaisie,

    surveillerRefus(rappel) {
      return surveiller<RefusSynchro>(
        {
          sql: SQL_REFUS,
          parametres: [options.utilisateurId],
          tables: ['refus_synchro'],
          convertir: (l) => refusDepuisLigne(l as unknown as LigneRefus),
        },
        rappel,
      );
    },

    async archiverRefus(ids: readonly string[]) {
      const uniques = [...new Set(ids)];
      // Au plus ECRITURES_MAX_PAR_LOT lignes par transaction locale : une transaction = un envoi,
      // que le serveur refuserait au-delà.
      for (let debut = 0; debut < uniques.length; debut += ECRITURES_MAX_PAR_LOT) {
        const lot = uniques.slice(debut, debut + ECRITURES_MAX_PAR_LOT);
        await base.writeTransaction(async (tx) => {
          await tx.execute(sqlArchiverRefus(lot.length), [maintenant().toISOString(), options.utilisateurId, ...lot]);
        });
      }
    },

    async placer(changements: readonly ChangementPlacement[]): Promise<readonly ChangementPlacement[]> {
      // Liste vide : rien à écrire, aucune transaction (donc rien dans la file d'envoi).
      if (changements.length === 0) return [];
      // Une transaction = un envoi, que le serveur refuserait au-delà : rejet avant d'ouvrir quoi que ce soit.
      if (changements.length > ECRITURES_MAX_PAR_LOT) {
        throw new Error(`${String(changements.length)} changements de placement à la fois : ${String(ECRITURES_MAX_PAR_LOT)} au plus`);
      }
      // T28s : chargé à la demande (règles du placement du cœur), hors du JavaScript de démarrage.
      const { ecrirePlacement } = await import('./placement.ts');
      return ecrirePlacement(base, { fermeId: options.fermeId, utilisateurId: options.utilisateurId, maintenant }, changements);
    },

    async reglerProfilCroissance(especeId: string, profil: unknown): Promise<void> {
      // T32c : chargé à la demande (règles du profil du cœur), hors du JavaScript de démarrage.
      const { ecrireProfilCroissance } = await import('./profil.ts');
      return ecrireProfilCroissance(base, { fermeId: options.fermeId, utilisateurId: options.utilisateurId, maintenant }, especeId, profil);
    },

    async personnaliserEspece(especeBibliothequeId: string): Promise<string> {
      // T32g : même morceau à la demande que le réglage, qui s'ouvre juste après.
      const { ecrirePersonnalisation } = await import('./profil.ts');
      const contexte = { fermeId: options.fermeId, utilisateurId: options.utilisateurId, maintenant };
      return ecrirePersonnalisation(base, contexte, nouvelId<'Espece'>(), especeBibliothequeId);
    },
  };
}
