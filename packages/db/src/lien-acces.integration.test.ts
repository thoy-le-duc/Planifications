/**
 * T124 — table `securite.lien_acces` : du serveur seul, jamais vers un téléphone ni dans un
 * export. Contrat : apps/api/src/auth/test/contrat-lien.ts.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appliquerMigrations } from './index.ts';
import * as securite from './securite.ts';

const URL_BASE = process.env.DATABASE_URL ?? '';
const decrireAvecBase = URL_BASE === '' ? describe.skip : describe;
const RACINE = fileURLToPath(new URL('../../../', import.meta.url));

describe('T124 : rien sur les liens d’accès ne sort du serveur', () => {
  it('securite.lienAcces est exportée par securite.ts, avec ses colonnes', () => {
    const table = (securite as Record<string, unknown>).lienAcces;
    expect(table, 'lienAcces exportée par securite.ts').toBeDefined();
    for (const c of ['id', 'sorte', 'fermeId', 'email', 'role', 'jetonHache', 'creePar', 'creeLe', 'expireLe', 'utiliseLe', 'revoqueLe']) {
      expect(table).toHaveProperty(c);
    }
  });

  // Gardes (vertes avant le ticket) : elles le restent après.
  it('règles PowerSync, schéma local et export ne citent ni la table ni l’empreinte du jeton', () => {
    const fichiers = [`${RACINE}powersync/sync-config.yaml`, `${RACINE}packages/sync/src/schema.ts`];
    const exportCoeur = `${RACINE}packages/core/src/export/`;
    fichiers.push(...readdirSync(exportCoeur).filter((n) => n.endsWith('.ts') && !n.endsWith('.test.ts')).map((n) => exportCoeur + n));
    for (const f of fichiers) expect(readFileSync(f, 'utf8'), f).not.toMatch(/lien_?acces|jeton_?hache/i);
  });
});

decrireAvecBase('T124 : migration de securite.lien_acces', { timeout: 30_000 }, () => {
  const nom = `t124_db_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  let client: pg.Client;

  const admin = async (requete: string): Promise<void> => {
    const a = new pg.Client({ connectionString: URL_BASE });
    await a.connect();
    try {
      await a.query(requete);
    } finally {
      await a.end();
    }
  };

  beforeAll(async () => {
    await admin(`CREATE DATABASE ${nom}`);
    const url = new URL(URL_BASE);
    url.pathname = `/${nom}`;
    await appliquerMigrations(url.toString());
    client = new pg.Client({ connectionString: url.toString() });
    await client.connect();
  }, 120_000);

  afterAll(async () => {
    await client.end();
    await admin(`DROP DATABASE IF EXISTS ${nom} WITH (FORCE)`);
  });

  it('colonnes et NOT NULL', async () => {
    const { rows } = await client.query<{ c: string; n: string }>(
      `SELECT column_name AS c, is_nullable AS n FROM information_schema.columns WHERE table_schema = 'securite' AND table_name = 'lien_acces'`,
    );
    expect(Object.fromEntries(rows.map((r) => [r.c, r.n]))).toEqual({
      id: 'NO',
      sorte: 'NO',
      ferme_id: 'NO',
      email: 'NO',
      role: 'NO',
      jeton_hache: 'NO',
      cree_par: 'NO',
      cree_le: 'NO',
      expire_le: 'NO',
      utilise_le: 'YES',
      revoque_le: 'YES',
    });
  });

  it('contraintes : sorte et rôle connus, empreinte unique, ferme et créateur existants', async () => {
    const [ferme, auteur] = [randomUUID(), randomUUID()];
    await client.query(`INSERT INTO utilisateur (id, email) VALUES ($1, $2)`, [auteur, `${auteur}@ferme.fr`]);
    await client.query(`INSERT INTO ferme (id, nom, fuseau_horaire) VALUES ($1, 'A', 'Europe/Paris')`, [ferme]);
    const ecrire = async (v: { sorte?: string; role?: string; hache?: string; ferme?: string; auteur?: string }): Promise<string> => {
      try {
        await client.query(
          `INSERT INTO securite.lien_acces (id, sorte, ferme_id, email, role, jeton_hache, cree_par, cree_le, expire_le)
           VALUES ($1, $2, $3, 'x@ferme.fr', $4, $5, $6, now(), now() + interval '7 days')`,
          [randomUUID(), v.sorte ?? 'invitation', v.ferme ?? ferme, v.role ?? 'equipier', v.hache ?? randomUUID(), v.auteur ?? auteur],
        );
        return 'ok';
      } catch (e) {
        return (e as { code?: string }).code ?? 'erreur';
      }
    };
    expect(await ecrire({ hache: 'h1' })).toBe('ok');
    expect(await ecrire({ hache: 'h1' })).toBe('23505');
    expect(await ecrire({ sorte: 'autre' })).toBe('23514');
    expect(await ecrire({ role: 'admin' })).toBe('23514');
    expect(await ecrire({ ferme: randomUUID() })).toBe('23503');
    expect(await ecrire({ auteur: randomUUID() })).toBe('23503');
  });

  it('jamais dans une publication', async () => {
    const existe = await client.query(`SELECT to_regclass('securite.lien_acces') AS t`);
    expect((existe.rows[0] as { t: string | null }).t).not.toBeNull();
    const { rows } = await client.query(`SELECT pubname FROM pg_publication_tables WHERE schemaname = 'securite' OR tablename = 'lien_acces'`);
    expect(rows).toEqual([]);
  });
});
