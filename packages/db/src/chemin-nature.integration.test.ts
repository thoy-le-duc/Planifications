/**
 * Tests d'acceptation T133 — la colonne chemin.nature en base (migration 0058, additive).
 * Contrat : ../../core/src/placement/chemins-nature.test.ts. Exécution : DATABASE_URL.
 */
import { randomUUID } from 'node:crypto';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as db from './index.ts';

const URL_BASE = process.env.DATABASE_URL ?? '';
const decrireAvecBase = URL_BASE === '' ? describe.skip : describe;

describe('T133 : schéma', () => {
  it('chemin.nature est un texte facultatif, sans valeur par défaut en base', () => {
    const colonne = (Object.values(db) as unknown[])
      .filter((v): v is PgTable => v instanceof PgTable)
      .map((t) => getTableConfig(t))
      .find((t) => t.name === 'chemin')
      ?.columns.find((c) => c.name === 'nature');
    expect(colonne?.columnType).toBe('PgText');
    expect(colonne?.notNull).toBe(false);
    expect(colonne?.hasDefault).toBe(false);
  });
});

decrireAvecBase('T133 : chemin.nature en base (PostgreSQL)', { timeout: 30_000 }, () => {
  let admin: pg.Client;
  let c: pg.Client;
  const base = `t133_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const ferme = randomUUID();
  const voisine = randomUUID();
  const url = (nom: string): string => {
    const u = new URL(URL_BASE);
    u.pathname = `/${nom}`;
    return u.toString();
  };
  const POINTS = '[{"x":0,"y":0},{"x":10,"y":0}]';
  const creer = async (fermeId: string, nature: string | null): Promise<string> => {
    const id = randomUUID();
    await c.query(`INSERT INTO chemin (id, ferme_id, nom, points, largeur_m, nature) VALUES ($1, $2, NULL, $3::jsonb, 3, $4)`, [id, fermeId, POINTS, nature]);
    return id;
  };
  const lire = async (id: string): Promise<unknown> => (await c.query<{ nature: unknown }>('SELECT nature FROM chemin WHERE id = $1', [id])).rows[0]?.nature;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${base}`);
    await db.appliquerMigrations(url(base));
    c = new pg.Client({ connectionString: url(base) });
    await c.connect();
    for (const f of [ferme, voisine]) await c.query(`INSERT INTO ferme (id, nom, fuseau_horaire) VALUES ($1, 'F', 'Europe/Paris')`, [f]);
  }, 120_000);
  afterAll(async () => {
    await c.end();
    await admin.query(`DROP DATABASE IF EXISTS ${base} WITH (FORCE)`);
    await admin.end();
  });

  it.each(['route', 'chemin', 'piste', null])('accepte %s', async (nature) => {
    expect(await lire(await creer(ferme, nature))).toBe(nature);
  });

  it('une insertion qui ne nomme pas la colonne (appli d’avant) laisse nul', async () => {
    const id = randomUUID();
    await c.query(`INSERT INTO chemin (id, ferme_id, points, largeur_m) VALUES ($1, $2, $3::jsonb, 3)`, [id, ferme, POINTS]);
    expect(await lire(id)).toBeNull();
  });

  it.each(['', 'Route', 'autoroute', 'passage', ' piste'])('refuse « %s » (CHECK)', async (nature) => {
    await expect(creer(ferme, nature)).rejects.toMatchObject({ code: '23514' });
  });

  it('changer la nature des chemins d’une ferme ne touche pas ceux de la voisine', async () => {
    const chezNous = await creer(ferme, null);
    const chezElle = await creer(voisine, 'piste');
    await c.query(`UPDATE chemin SET nature = 'route' WHERE ferme_id = $1`, [ferme]);
    expect(await lire(chezNous)).toBe('route');
    expect(await lire(chezElle)).toBe('piste');
  });
});
