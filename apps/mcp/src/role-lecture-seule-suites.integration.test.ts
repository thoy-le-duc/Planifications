/**
 * T107, relecture critique : suites du rôle `agent_lecture`.
 *   - aucun objet binaire (large object) ne peut être créé, même lecture seule levée (sinon le
 *     disque pourrait être rempli sans toucher à aucune table) ;
 *   - délai maximal de 10 s par requête (statement_timeout du rôle) ;
 *   - aucun accès aux schémas `securite` (mots de passe, échecs, limites) et `interne`.
 *
 * Le test se met dans la peau du rôle par `SET ROLE` sur une connexion d'administration (les
 * droits vérifiés sont alors ceux du rôle) : il ne pose aucun mot de passe, pour ne pas gêner
 * role-lecture-seule.integration.test.ts qui, lui, se connecte vraiment avec le rôle.
 */
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { creerBaseJetable, decrireAvecBase, type BaseJetable } from '../../api/src/sync/test/base-jetable.ts';

const ROLE = 'agent_lecture';

/** Code SQLSTATE de l'erreur d'une requête ('' si elle réussit). */
async function codeErreur(c: pg.PoolClient, sql: string): Promise<string> {
  try {
    await c.query(sql);
    return '';
  } catch (e: unknown) {
    return (e as { code?: string }).code ?? 'sans-code';
  }
}

decrireAvecBase('T107')('T107 : rôle agent_lecture, objets binaires, délai et schémas réservés', { timeout: 60_000 }, () => {
  let base: BaseJetable;

  beforeAll(async () => {
    base = await creerBaseJetable('t107s');
  });

  afterAll(async () => {
    await base.supprimer();
  });

  /** Exécute `f` sur une connexion passée au rôle de l'agent, lecture seule levée. */
  async function commeAgent<T>(f: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await base.pool.connect();
    try {
      await c.query(`SET ROLE ${ROLE}`);
      await c.query(`SET default_transaction_read_only = off`);
      return await f(c);
    } finally {
      await c.query('ROLLBACK').catch(() => undefined);
      await c.query('RESET ROLE').catch(() => undefined);
      await c.query('RESET default_transaction_read_only').catch(() => undefined);
      c.release();
    }
  }

  it('aucun objet binaire ne peut être créé, même en levant la lecture seule (42501), et aucun n’existe', async () => {
    const { rows: avant } = await base.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM pg_largeobject_metadata`);
    const codes = await commeAgent(async (c) => {
      const r = [
        await codeErreur(c, `SELECT lo_from_bytea(0, '\\x00'::bytea)`),
        await codeErreur(c, `SELECT lo_create(0)`),
        await codeErreur(c, `SELECT lo_creat(-1)`),
      ];
      await c.query('BEGIN TRANSACTION READ WRITE');
      r.push(await codeErreur(c, `SELECT lo_from_bytea(0, '\\x00'::bytea)`));
      await c.query('ROLLBACK');
      return r;
    });
    expect(codes).toEqual(['42501', '42501', '42501', '42501']);
    const { rows: apres } = await base.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM pg_largeobject_metadata`);
    expect(apres).toEqual(avant);
  });

  it('PUBLIC n’a plus le droit d’exécuter les fonctions qui créent ou écrivent un objet binaire', async () => {
    const { rows } = await base.pool.query<{ fonction: string; permis: boolean }>(
      `SELECT f AS fonction, has_function_privilege($1, f, 'EXECUTE') AS permis
         FROM unnest(ARRAY['lo_create(oid)', 'lo_creat(integer)', 'lo_from_bytea(oid,bytea)', 'lo_put(oid,bigint,bytea)', 'lowrite(integer,bytea)', 'lo_import(text)', 'lo_import(text,oid)']) f`,
      [ROLE],
    );
    expect(rows.filter((r) => r.permis)).toEqual([]);
  });

  it('les requêtes du rôle sont coupées au bout de 10 secondes (statement_timeout du rôle)', async () => {
    const { rows } = await base.pool.query<{ reglages: string[] }>(
      `SELECT s.setconfig AS reglages FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole WHERE r.rolname = $1 AND s.setdatabase = 0`,
      [ROLE],
    );
    expect(rows[0]?.reglages).toEqual(expect.arrayContaining(['statement_timeout=10s', 'default_transaction_read_only=on']));
  });

  it('le rôle ne lit ni le schéma securite (mots de passe, échecs, limites) ni le schéma interne', async () => {
    const codes = await commeAgent(async (c) => [
      await codeErreur(c, `SELECT * FROM securite.mot_de_passe`),
      await codeErreur(c, `SELECT * FROM securite.echec_mot_de_passe`),
      await codeErreur(c, `SELECT * FROM securite.demande_ip`),
      await codeErreur(c, `SELECT * FROM securite.debit_synchro`),
      await codeErreur(c, `SELECT * FROM interne.chaine_evenement`),
    ]);
    expect(codes).toEqual(['42501', '42501', '42501', '42501', '42501']);
  });

  it('le rôle lit bien une table de la ferme dans les mêmes conditions (le test ne refuse pas tout)', async () => {
    expect(await commeAgent((c) => codeErreur(c, `SELECT * FROM ferme`))).toBe('');
  });
});
