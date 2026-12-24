/**
 * Tests d'acceptation T128 — la colonne batiment.couverture en base (migration 0059, additive).
 * Contrat : ../../core/src/placement/couverture.test.ts. Exécution : DATABASE_URL.
 */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as db from './index.ts';

const URL_BASE = process.env.DATABASE_URL ?? '';
const decrireAvecBase = URL_BASE === '' ? describe.skip : describe;

describe('T128 : schéma et migration', () => {
  it('batiment.couverture est un texte facultatif, sans valeur par défaut en base', () => {
    const colonne = (Object.values(db) as unknown[])
      .filter((v): v is PgTable => v instanceof PgTable)
      .map((t) => getTableConfig(t))
      .find((t) => t.name === 'batiment')
      ?.columns.find((c) => c.name === 'couverture');
    expect(colonne?.columnType).toBe('PgText');
    expect(colonne?.notNull).toBe(false);
    expect(colonne?.hasDefault).toBe(false);
  });

  it('une migration 0059, additive : rien de retiré, renommé ni réécrit', () => {
    const dossier = new URL('../migrations/', import.meta.url);
    const fichiers = readdirSync(dossier).filter((f) => f.startsWith('0059_') && f.endsWith('.sql'));
    expect(fichiers).toHaveLength(1);
    const sql = readFileSync(new URL(fichiers[0] ?? '', dossier), 'utf8');
    expect(sql).toContain('couverture');
    expect(sql).not.toMatch(/\b(DROP|RENAME|TRUNCATE|DELETE FROM|SET NOT NULL|ALTER COLUMN|UPDATE "?batiment)/i);
  });
});

decrireAvecBase('T128 : batiment.couverture en base (PostgreSQL)', { timeout: 30_000 }, () => {
  let admin: pg.Client;
  let c: pg.Client;
  const base = `t128_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const ferme = randomUUID();
  const voisine = randomUUID();
  const url = (nom: string): string => {
    const u = new URL(URL_BASE);
    u.pathname = `/${nom}`;
    return u.toString();
  };
  const creer = async (fermeId: string, type: string, couverture: string | null): Promise<string> => {
    const id = randomUUID();
    await c.query(
      `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, couverture)
       VALUES ($1, $2, $3, $4, 40, 8, 4, 0, 0, 0, $5)`,
      [id, fermeId, id, type, couverture],
    );
    return id;
  };
  const lire = async (id: string): Promise<unknown> => (await c.query<{ couverture: unknown }>('SELECT couverture FROM batiment WHERE id = $1', [id])).rows[0]?.couverture;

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

  it.each<[string, string | null]>([
    ['serre_chapelle', 'bache'], ['serre_chapelle', 'verre'], ['serre_tunnel', 'verre_solaire'], ['serre_tunnel', null],
    ['hangar', 'tuile'], ['magasin', 'tole_rouge'], ['local', 'tole_grise'], ['chambre_froide', 'solaire'], ['autre', 'tole_rouge'], ['hangar', null],
  ])('%s accepte %s', async (type, v) => {
    expect(await lire(await creer(ferme, type, v))).toBe(v);
  });

  it('une insertion qui ne nomme pas la colonne (appli d’avant) laisse nul', async () => {
    const id = randomUUID();
    await c.query(
      `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg) VALUES ($1, $2, 'Avant', 'hangar', 20, 10, 5, 0, 0, 0)`,
      [id, ferme],
    );
    expect(await lire(id)).toBeNull();
  });

  it.each<[string, string]>([['hangar', 'verre'], ['magasin', 'bache'], ['serre_chapelle', 'tuile'], ['serre_tunnel', 'solaire'], ['serre_tunnel', 'ardoise'], ['hangar', ''], ['serre_chapelle', 'Verre']])('%s refuse « %s » (CHECK)', async (type, v) => {
    await expect(creer(ferme, type, v)).rejects.toMatchObject({ code: '23514' });
  });

  it('changer la couverture des bâtiments d’une ferme ne touche pas ceux de la voisine', async () => {
    const chezNous = await creer(ferme, 'hangar', null);
    const chezElle = await creer(voisine, 'hangar', 'tuile');
    await c.query(`UPDATE batiment SET couverture = 'solaire' WHERE ferme_id = $1 AND id = $2`, [ferme, chezNous]);
    expect(await lire(chezNous)).toBe('solaire');
    expect(await lire(chezElle)).toBe('tuile');
  });
});
