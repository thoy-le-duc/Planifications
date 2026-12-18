/**
 * T107, troisième relecture : PowerSync appelle pg_logical_emit_message avec son rôle de
 * réplication (non superutilisateur chez Neon). 0051 retire ce droit à PUBLIC : un rôle de
 * réplication qui existait avant la migration doit le garder (sinon la synchro de toutes les
 * fermes casse), et agent_lecture ne doit toujours pas l'avoir.
 *
 * Le rôle de réplication du test est commun au serveur Postgres et n'est jamais supprimé : les
 * autres bases migrées en même temps lui donnent aussi le droit, ce qui empêcherait un DROP ROLE.
 * Il ne peut pas se connecter (NOLOGIN) et n'a aucun autre droit.
 */
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { creerBaseJetable, decrireAvecBase, URL_BASE, type BaseJetable } from '../../api/src/sync/test/base-jetable.ts';

const REPLICATION = 't107_replication';
const SIGNATURES = `SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'pg_catalog'::regnamespace AND p.proname = 'pg_logical_emit_message'`;

decrireAvecBase('T107')('T107 : pg_logical_emit_message reste ouvert aux rôles de réplication', { timeout: 60_000 }, () => {
  let base: BaseJetable;

  beforeAll(async () => {
    const admin = new pg.Client({ connectionString: URL_BASE });
    await admin.connect();
    try {
      await admin.query(
        `DO $$ BEGIN
           CREATE ROLE ${REPLICATION} NOLOGIN NOSUPERUSER REPLICATION;
         EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
         END $$`,
      );
    } finally {
      await admin.end();
    }
    base = await creerBaseJetable('t107r');
  });

  afterAll(async () => {
    await base.supprimer();
  });

  it('le rôle de réplication non superutilisateur, créé avant la migration, exécute toutes les signatures', async () => {
    const { rows } = await base.pool.query<{ permis: boolean }>(`SELECT has_function_privilege($1, s.oid, 'EXECUTE') AS permis FROM (${SIGNATURES}) s`, [REPLICATION]);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.every((r) => r.permis)).toBe(true);
  });

  it('il écrit réellement un message dans le WAL (SET ROLE), comme PowerSync', async () => {
    const c = await base.pool.connect();
    try {
      await c.query(`SET ROLE ${REPLICATION}`);
      const { rows } = await c.query<{ lsn: string | null }>(`SELECT pg_logical_emit_message(false, 't107', 'keepalive')::text AS lsn`);
      expect(rows[0]?.lsn).toMatch(/^[0-9A-F]+\/[0-9A-F]+$/);
    } finally {
      await c.query('RESET ROLE').catch(() => undefined);
      c.release();
    }
  });

  it('agent_lecture ne l’exécute toujours pas, et PUBLIC non plus', async () => {
    const { rows } = await base.pool.query<{ agent: boolean; public: boolean }>(
      `SELECT has_function_privilege('agent_lecture', s.oid, 'EXECUTE') AS agent,
              EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = s.oid AND a.grantee = 0 AND a.privilege_type = 'EXECUTE') AS public
         FROM (${SIGNATURES}) s`,
    );
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.filter((r) => r.agent || r.public)).toEqual([]);
  });
});
