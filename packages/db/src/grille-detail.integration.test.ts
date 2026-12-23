/**
 * Tests d'acceptation T127 — la colonne batiment.grille_detail en base.
 * Contrat : ../../core/src/placement/test/contrat-serre-un-batiment.ts. Exécution : DATABASE_URL.
 */
import { randomUUID } from 'node:crypto';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as db from './index.ts';

const URL_BASE = process.env.DATABASE_URL ?? '';
const decrireAvecBase = URL_BASE === '' ? describe.skip : describe;

describe('T127 : schéma', () => {
  it('batiment.grille_detail est un jsonb facultatif', () => {
    const colonne = (Object.values(db) as unknown[])
      .filter((v): v is PgTable => v instanceof PgTable)
      .map((t) => getTableConfig(t))
      .find((t) => t.name === 'batiment')
      ?.columns.find((c) => c.name === 'grille_detail');
    expect(colonne?.columnType).toBe('PgJsonb');
    expect(colonne?.notNull).toBe(false);
  });
});

decrireAvecBase('T127 : grille_detail en base (PostgreSQL)', { timeout: 30_000 }, () => {
  let admin: pg.Client;
  let c: pg.Client;
  const base = `t127_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const ferme = randomUUID();
  const url = (nom: string): string => {
    const u = new URL(URL_BASE);
    u.pathname = `/${nom}`;
    return u.toString();
  };
  const serre = (chapelles: number | null, detail: string | null): Promise<unknown> =>
    c.query(
      `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, nb_chapelles, grille_detail)
       VALUES ($1, $2, 'Serre', 'serre_chapelle', 40, 28.8, 4, 0, 0, 0, $3, $4::jsonb)`,
      [randomUUID(), ferme, chapelles, detail],
    );

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${base}`);
    await db.appliquerMigrations(url(base));
    c = new pg.Client({ connectionString: url(base) });
    await c.connect();
    await c.query(`INSERT INTO ferme (id, nom, fuseau_horaire) VALUES ($1, 'F', 'Europe/Paris')`, [ferme]);
  }, 120_000);
  afterAll(async () => {
    await c.end();
    await admin.query(`DROP DATABASE IF EXISTS ${base} WITH (FORCE)`);
    await admin.end();
  });

  it('accepte un objet avec une grille, et nul', async () => {
    await serre(3, '{"troncons_m":[40],"allees_m":[],"exceptions":[]}');
    await serre(3, null);
  });

  it.each<[string, number | null, string]>([
    ['un tableau', 3, '[1,2]'],
    ['un nombre', 3, '40'],
    ['sans nb_chapelles', null, '{"troncons_m":[40],"allees_m":[],"exceptions":[]}'],
  ])('refuse %s (CHECK)', async (_nom, chapelles, detail) => {
    await expect(serre(chapelles, detail)).rejects.toMatchObject({ code: '23514' });
  });
});
