/**
 * Ordre des verrous, écrit ici et nulle part ailleurs (T125). Toute transaction qui touche à un
 * compte, à une adhésion ou aux écritures d'une ferme passe par `transactionVerrouillee` : deux
 * demandes croisées s'attendent, sans jamais s'interbloquer. Prendre un verrou dans le désordre est
 * une erreur de programmation et lève tout de suite (verrous.test.ts, verrous.integration.test.ts).
 *
 *   1. ferme     verrou consultatif `ferme:<id>`, par id : envois tout ou rien, retrait, rôle ;
 *   2. adresse   verrou consultatif de l'adresse : connexion, lien, mot de passe, retrait ;
 *   3. lien      lignes de securite.lien_acces ;
 *   4. famille   verrou consultatif d'une session (rotation des jetons, déconnexion) ;
 *   5. compte    lignes de `utilisateur`, par id ;
 *   6. adhesion  lignes de `membre`, par id ;
 *   puis les lignes écrites (sessions, liens à révoquer, données de la ferme).
 *
 * Attente bornée : qui tient une ferme n'attend un compte ou une adhésion que ATTENTE_SOUS_FERME_MS.
 * Au-delà, la transaction est annulée (la ferme se libère, les autres téléphones passent), le verrou
 * est attendu seul, puis tout recommence.
 */
import type { Id } from '@planif/core';
import { membre, utilisateur } from '@planif/db';
import { asc, sql, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

export const ORDRE_DES_VERROUS = ['ferme', 'adresse', 'lien', 'famille', 'compte', 'adhesion'] as const;
export type Rang = (typeof ORDRE_DES_VERROUS)[number];

/** Attente au plus d'un compte ou d'une adhésion par une transaction qui tient une ferme. */
export const ATTENTE_SOUS_FERME_MS = 250;
/** Attente totale au plus, nouveaux essais compris ; ensuite l'erreur remonte (500, le téléphone renverra). */
export const ATTENTE_TOTALE_MS = 10_000;

/** Transaction en cours. */
export type Transaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];
type Mode = 'update' | 'share' | 'key share';

/** SQLSTATE d'une erreur de la base, éventuellement enveloppée par Drizzle (`cause`). */
function codeSql(erreur: unknown): string | null {
  let e: unknown = erreur;
  for (let i = 0; i < 5 && typeof e === 'object' && e !== null; i++) {
    const { code, cause } = e as { code?: unknown; cause?: unknown };
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return code;
    e = cause;
  }
  return null;
}
const VERROU_TROP_LONG = '55P03';

/** Verrou tenu par un autre au-delà d'ATTENTE_SOUS_FERME_MS : à attendre hors de la transaction. */
class VerrouOccupe extends Error {
  readonly attendre: (tx: Transaction) => Promise<unknown>;
  constructor(attendre: (tx: Transaction) => Promise<unknown>) {
    super('verrou occupé');
    this.name = 'VerrouOccupe';
    this.attendre = attendre;
  }
}

const lireComptes = (tx: Transaction, condition: SQL | undefined, mode: Mode) =>
  tx.select({ id: utilisateur.id }).from(utilisateur).where(condition).orderBy(asc(utilisateur.id)).for(mode);

const lireAdhesions = (tx: Transaction, condition: SQL | undefined, mode: Mode) =>
  tx
    .select({ id: membre.id, utilisateurId: membre.utilisateurId, fermeId: membre.fermeId, role: membre.role, etat: membre.etat, supprimeLe: membre.supprimeLe })
    .from(membre)
    .where(condition)
    .orderBy(asc(membre.id))
    .for(mode);
export type AdhesionVerrouillee = Awaited<ReturnType<typeof lireAdhesions>>[number];

/** Les verrous d'une transaction, pris dans l'ordre d'ORDRE_DES_VERROUS. */
export class Verrous {
  readonly #tx: Transaction;
  #rang = 0;
  /** Une ferme est tenue : l'attente des verrous suivants est bornée (lock_timeout). */
  #borne = false;

  constructor(tx: Transaction) {
    this.#tx = tx;
  }

  #avancer(rang: Rang): void {
    const n = ORDRE_DES_VERROUS.indexOf(rang);
    if (n < this.#rang) throw new Error(`verrous dans le désordre : « ${rang} » après « ${ORDRE_DES_VERROUS[this.#rang] ?? ''} »`);
    this.#rang = n;
  }

  async #borner<T>(prendre: (tx: Transaction) => Promise<T>): Promise<T> {
    try {
      return await prendre(this.#tx);
    } catch (erreur) {
      if (codeSql(erreur) === VERROU_TROP_LONG) throw new VerrouOccupe(prendre);
      throw erreur;
    }
  }

  /** Écritures de ces fermes : une transaction à la fois par ferme. */
  async fermes(ids: Iterable<string>): Promise<void> {
    this.#avancer('ferme');
    const triees = [...new Set(ids)].sort();
    for (const [i, id] of triees.entries()) {
      const prendre = sql`pg_advisory_xact_lock(hashtextextended(${`ferme:${id}`}, 0))`;
      // La borne se pose avec la dernière ferme, une fois prise : un aller-retour de moins par envoi.
      if (i < triees.length - 1) await this.#tx.execute(sql`SELECT ${prendre}`);
      else await this.#tx.execute(sql`SELECT ${prendre}, set_config('lock_timeout', ${`${String(ATTENTE_SOUS_FERME_MS)}ms`}, true)`);
    }
    if (triees.length > 0) this.#borne = true;
  }

  /** Tout ce qui touche au mot de passe d'une adresse : essais comptés, inscription, liens. */
  async adresse(email: string): Promise<void> {
    this.#avancer('adresse');
    await this.#borner((tx) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`mot_de_passe:${email}`}))`));
  }

  /** Lignes de securite.lien_acces : `prendre` les lit FOR UPDATE, par id. */
  async liens<T>(prendre: (tx: Transaction) => Promise<T>): Promise<T> {
    this.#avancer('lien');
    return this.#borner(prendre);
  }

  /** Session (même connexion) : vérification et émission d'un jeton, ou révocation, l'une après l'autre. */
  async famille(id: string): Promise<void> {
    this.#avancer('famille');
    await this.#tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`famille:${id}`}))`);
  }

  /**
   * Comptes visés, tous d'un coup. `update` : ni session ni adhésion ne s'y ajoutent d'ici la fin ;
   * `key share` : le compte ne passe pas sous `update` pendant que j'écris en son nom.
   */
  async comptes(condition: SQL | undefined, mode: 'update' | 'key share'): Promise<Id<'Utilisateur'>[]> {
    this.#avancer('compte');
    return (await this.#borner((tx) => lireComptes(tx, condition, mode))).map((l) => l.id);
  }

  /**
   * Compte qu'on vient de créer dans cette transaction : personne d'autre ne tient ses adhésions, le
   * prendre après d'autres adhésions ne peut pas interbloquer. Seule exception à l'ordre.
   */
  async compteCree(condition: SQL | undefined): Promise<void> {
    await lireComptes(this.#tx, condition, 'update');
  }

  /** Adhésions visées. `share` : les droits lus tiennent jusqu'à la fin ; `update` : pour les changer. */
  async adhesions(condition: SQL | undefined, mode: 'update' | 'share'): Promise<AdhesionVerrouillee[]> {
    this.#avancer('adhesion');
    const lues = await this.#borner((tx) => lireAdhesions(tx, condition, mode));
    // Dernier rang : les écritures qui suivent attendent comme avant.
    if (this.#borne) await this.#tx.execute(sql`SELECT set_config('lock_timeout', '0', true)`);
    this.#borne = false;
    return lues;
  }
}

/**
 * Transaction dont les verrous passent par `Verrous`. `faire` peut être rejouée depuis le début :
 * tout ce qu'elle accumule doit naître dans l'appel.
 */
export async function transactionVerrouillee<T>(db: NodePgDatabase, faire: (tx: Transaction, verrous: Verrous) => Promise<T>): Promise<T> {
  const fin = performance.now() + ATTENTE_TOTALE_MS;
  for (;;) {
    try {
      return await db.transaction((tx) => faire(tx, new Verrous(tx)));
    } catch (erreur) {
      if (!(erreur instanceof VerrouOccupe)) throw erreur;
      const reste = Math.ceil(fin - performance.now());
      if (reste <= 0) throw erreur;
      // Attendu seul, sans tenir de ferme : quand il se libère, on recommence tout.
      try {
        await db.transaction(async (tx) => {
          await tx.execute(sql`SELECT set_config('lock_timeout', ${`${String(reste)}ms`}, true)`);
          await erreur.attendre(tx);
        });
      } catch (attente) {
        if (codeSql(attente) !== VERROU_TROP_LONG) throw attente;
      }
    }
  }
}
