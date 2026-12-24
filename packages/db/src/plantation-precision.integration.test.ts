/**
 * Tests d'acceptation T142 — migration ADDITIVE : `plantation.precision_date` ('jour' | 'annee',
 * défaut 'jour') et `nombre_plants` facultatif. Les plantations d'avant ne changent pas.
 * Exécution : DATABASE_URL.
 */
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as db from './index.ts';

const URL_BASE = process.env.DATABASE_URL ?? '';
const decrireAvecBase = URL_BASE === '' ? describe.skip : describe;
/** Dernière migration avant T142 (0059_batiment_couverture). */
const AVANT = 59;

decrireAvecBase('T142 : migration des plantations (PostgreSQL)', { timeout: 30_000 }, () => {
  let admin: pg.Client;
  let c: pg.Client;
  const base = `t142_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const [ferme, famille, espece, ancienne] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const dossier = mkdtempSync(join(tmpdir(), 't142-'));
  let avant: Record<string, unknown> = {};
  const url = (nom: string): string => {
    const u = new URL(URL_BASE);
    u.pathname = `/${nom}`;
    return u.toString();
  };
  const lire = async (id: string) => (await c.query<{ l: Record<string, unknown> }>('SELECT to_jsonb(p) AS l FROM plantation p WHERE id = $1', [id])).rows[0]?.l ?? {};
  const inserer = async (date: string, plants: number | null, precision?: string) => {
    const id = randomUUID();
    await c.query(
      `INSERT INTO plantation (id, ferme_id, espece_id, date_plantation, nombre_plants${precision === undefined ? '' : ', precision_date'}) VALUES ($1, $2, $3, $4, $5${precision === undefined ? '' : ', $6'})`,
      [id, ferme, espece, date, plants, ...(precision === undefined ? [] : [precision])],
    );
    return id;
  };

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${base}`);
    cpSync(db.DOSSIER_MIGRATIONS, dossier, { recursive: true });
    const chemin = join(dossier, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(chemin, 'utf8')) as { entries: { idx: number }[] };
    writeFileSync(chemin, JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.idx <= AVANT) }));
    c = new pg.Client({ connectionString: url(base) });
    await c.connect();
    await migrate(drizzle(c), { migrationsFolder: dossier });
    await c.query(`INSERT INTO ferme (id, nom, fuseau_horaire) VALUES ($1, 'F', 'Europe/Paris')`, [ferme]);
    await c.query(`INSERT INTO famille (id, ferme_id, nom, delai_retour_minimal_ans, delai_retour_conseille_ans) VALUES ($1, $2, 'A', 2, 3)`, [famille, ferme]);
    await c.query(`INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte) VALUES ($1, $2, $3, 'Asperge', 'legume', true, 'kg')`, [espece, ferme, famille]);
    await c.query(`INSERT INTO plantation (id, ferme_id, espece_id, date_plantation, nombre_plants) VALUES ($1, $2, $3, '2019-03-15', 120)`, [ancienne, ferme, espece]);
    avant = await lire(ancienne);
    await db.appliquerMigrations(url(base));
  }, 120_000);

  afterAll(async () => {
    await c.end();
    await admin.query(`DROP DATABASE IF EXISTS ${base} WITH (FORCE)`);
    await admin.end();
    rmSync(dossier, { recursive: true, force: true });
  });

  it('la plantation d’avant est intacte, à la précision du jour', async () => {
    expect(await lire(ancienne)).toEqual({ ...avant, precision_date: 'jour' });
  });
  it('une insertion sans la colonne (serveur d’avant) : précision « jour »', async () => {
    expect((await lire(await inserer('2020-05-01', 10))).precision_date).toBe('jour');
  });
  it('année seule et nombre de plants non dit : acceptés', async () => {
    const l = await lire(await inserer('2019-01-01', null, 'annee'));
    expect([l.precision_date, l.date_plantation, l.nombre_plants]).toEqual(['annee', '2019-01-01', null]);
  });
  it.each([
    ['précision inconnue', '2019-01-01', 10, 'mois'],
    ['année qui n’est pas au 1er janvier', '2019-03-15', 10, 'annee'],
    ['zéro plant', '2019-01-01', 0, 'jour'],
  ])('refusé (CHECK) : %s', async (_nom, date, plants, precision) => {
    await expect(inserer(date, plants, precision)).rejects.toMatchObject({ code: '23514' });
  });
});
