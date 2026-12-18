/**
 * T107, contre-relecture critique : le rôle `agent_lecture` n'écrit rien dans le WAL
 * (`pg_logical_emit_message`, retenu par le slot de PowerSync), et ses connexions sont bornées
 * (3 au plus, sessions et transactions inactives coupées).
 *
 * Comme role-lecture-seule-suites : `SET ROLE` sur une connexion d'administration, sans poser
 * de mot de passe au rôle.
 */
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { creerBaseJetable, decrireAvecBase, type BaseJetable } from '../../api/src/sync/test/base-jetable.ts';

const ROLE = 'agent_lecture';

async function codeErreur(c: pg.PoolClient, sql: string): Promise<string> {
  try {
    await c.query(sql);
    return '';
  } catch (e: unknown) {
    return (e as { code?: string }).code ?? 'sans-code';
  }
}

decrireAvecBase('T107')('T107 : rôle agent_lecture, WAL et connexions', { timeout: 60_000 }, () => {
  let base: BaseJetable;

  beforeAll(async () => {
    base = await creerBaseJetable('t107w');
  });

  afterAll(async () => {
    await base.supprimer();
  });

  it('aucune signature de pg_logical_emit_message n’est exécutable par le rôle', async () => {
    const { rows } = await base.pool.query<{ fonction: string; permis: boolean }>(
      `SELECT p.oid::regprocedure::text AS fonction, has_function_privilege($1, p.oid, 'EXECUTE') AS permis
         FROM pg_proc p WHERE p.pronamespace = 'pg_catalog'::regnamespace AND p.proname = 'pg_logical_emit_message'`,
      [ROLE],
    );
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.filter((r) => r.permis)).toEqual([]);
  });

  it('le rôle n’écrit aucun message dans le WAL, en lecture seule comme après l’avoir levée (42501)', async () => {
    const c = await base.pool.connect();
    try {
      await c.query(`SET ROLE ${ROLE}`);
      const codes = [
        await codeErreur(c, `SELECT pg_logical_emit_message(false, 't107', 'x'::text)`),
        await codeErreur(c, `SELECT pg_logical_emit_message(true, 't107', '\\x00'::bytea)`),
      ];
      await c.query(`SET default_transaction_read_only = off`);
      await c.query('BEGIN TRANSACTION READ WRITE');
      codes.push(await codeErreur(c, `SELECT pg_logical_emit_message(true, 't107', 'x'::text)`));
      await c.query('ROLLBACK');
      expect(codes).toEqual(['42501', '42501', '42501']);
    } finally {
      await c.query('ROLLBACK').catch(() => undefined);
      await c.query('RESET ROLE').catch(() => undefined);
      await c.query('RESET default_transaction_read_only').catch(() => undefined);
      c.release();
    }
  });

  it('3 connexions au plus, transactions inactives coupées à 30 s, sessions inactives à 10 min', async () => {
    const { rows } = await base.pool.query<{ limite: number; reglages: string[] }>(
      `SELECT r.rolconnlimit AS limite, s.setconfig AS reglages
         FROM pg_roles r JOIN pg_db_role_setting s ON s.setrole = r.oid AND s.setdatabase = 0 WHERE r.rolname = $1`,
      [ROLE],
    );
    expect(rows[0]?.limite).toBe(3);
    expect(rows[0]?.reglages).toEqual(
      expect.arrayContaining(['statement_timeout=10s', 'idle_in_transaction_session_timeout=30s', 'idle_session_timeout=10min', 'default_transaction_read_only=on']),
    );
  });
});
