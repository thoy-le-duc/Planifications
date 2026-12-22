/**
 * Tests d'acceptation T111 — tables `arbre` et `surface_plan` en base (règles 1, 2 et 6).
 *
 * ── Schéma attendu ──────────────────────────────────────────────────────────────────────────
 * Comme T61 : id uuid PK ; ferme_id uuid NOT NULL → ferme ; cree_le, modifie_le timestamptz NOT NULL (défaut now()) ;
 * supprime_le nullable. Migration GÉNÉRÉE par drizzle-kit, avec l'ajout à la publication « powersync ».
 *   arbre         x_m, y_m numeric NOT NULL (x² + y² ≤ 25 000 000) ; rayon_m numeric NOT NULL, 0,3 à 15 ; hauteur_m numeric
 *                 NOT NULL, 0,5 à 40 ; sorte text NOT NULL (CHECK des cinq sortes) ; groupe text nullable, 1 à 80 non blanc.
 *   surface_plan  genre text NOT NULL (bassin | cour) ; nom text NOT NULL, 1 à 80 non blanc ; contour jsonb NOT NULL :
 *                 tableau de 3 à 200 objets {x, y} numériques à 5 000 m au plus de l'origine.
 * Exécution comme plan-chemins.integration.test.ts (DATABASE_URL ; sans elle, sautés en local).
 */
import { randomUUID } from 'node:crypto';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as db from './index.ts';

const URL_BASE = process.env.DATABASE_URL ?? '';
const decrireAvecBase = URL_BASE === '' ? describe.skip : describe;
const CHECK = '23514';
const CLE_ETRANGERE = '23503';
const NON_NUL = '23502';

const HORO = ['cree_le', 'ferme_id', 'id', 'modifie_le', 'supprime_le'];
const COLONNES = {
  arbre: [...HORO, 'groupe', 'hauteur_m', 'rayon_m', 'sorte', 'x_m', 'y_m'].sort(),
  surface_plan: [...HORO, 'contour', 'genre', 'nom'].sort(),
};

function urlDe(base: string): string {
  const url = new URL(URL_BASE);
  url.pathname = `/${base}`;
  return url.toString();
}
async function codeErreur(requete: Promise<unknown>): Promise<string> {
  try {
    await requete;
  } catch (e) {
    return (e as { code?: string }).code ?? 'sans code';
  }
  return 'acceptée';
}

describe('T111 : schéma Drizzle', () => {
  it('@planif/db déclare les deux tables, avec leurs colonnes', () => {
    const tables = (Object.values(db) as unknown[]).filter((v): v is PgTable => v instanceof PgTable).map((t) => getTableConfig(t));
    for (const [nom, colonnes] of Object.entries(COLONNES)) expect(tables.find((t) => t.name === nom)?.columns.map((c) => c.name).sort(), nom).toEqual(colonnes);
  });
});

decrireAvecBase('T111 : arbres et surfaces en base (PostgreSQL)', { timeout: 30_000 }, () => {
  let admin: pg.Client;
  let c: pg.Client;
  const base = `t111_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const ferme = randomUUID();

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${base}`);
    await db.appliquerMigrations(urlDe(base));
    c = new pg.Client({ connectionString: urlDe(base) });
    await c.connect();
    await c.query(`INSERT INTO ferme (id, nom, fuseau_horaire) VALUES ($1, 'Ferme T111', 'Europe/Paris')`, [ferme]);
  }, 120_000);

  afterAll(async () => {
    await c.end();
    await admin.query(`DROP DATABASE IF EXISTS ${base} WITH (FORCE)`);
    await admin.end();
  }, 60_000);

  const arbre = (o: Record<string, unknown> = {}) => {
    const l = { ferme_id: ferme, x_m: 1, y_m: 2, rayon_m: 4, hauteur_m: 9, sorte: 'noyer', groupe: null, ...o };
    return c.query(`INSERT INTO arbre (id, ferme_id, x_m, y_m, rayon_m, hauteur_m, sorte, groupe) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [randomUUID(), l.ferme_id, l.x_m, l.y_m, l.rayon_m, l.hauteur_m, l.sorte, l.groupe]);
  };
  const triangle = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
  const points = (n: number) => Array.from({ length: n }, (_, i) => ({ x: 100 * Math.cos((2 * Math.PI * i) / n), y: 100 * Math.sin((2 * Math.PI * i) / n) }));
  const surface = (o: Record<string, unknown> = {}) => {
    const l = { ferme_id: ferme, genre: 'bassin', nom: 'Bassin', contour: triangle as unknown, ...o };
    return c.query(`INSERT INTO surface_plan (id, ferme_id, genre, nom, contour) VALUES ($1,$2,$3,$4,$5::jsonb)`, [randomUUID(), l.ferme_id, l.genre, l.nom, l.contour === null ? null : JSON.stringify(l.contour)]);
  };

  it('mesures en numeric (aucun flottant), contour en jsonb', async () => {
    const r = await c.query<{ n: string; t: string }>(`SELECT table_name || '.' || column_name AS n, data_type AS t FROM information_schema.columns WHERE table_name IN ('arbre', 'surface_plan')`);
    expect(Object.fromEntries(r.rows.map((l) => [l.n, l.t]))).toMatchObject({ 'arbre.x_m': 'numeric', 'arbre.y_m': 'numeric', 'arbre.rayon_m': 'numeric', 'arbre.hauteur_m': 'numeric', 'surface_plan.contour': 'jsonb' });
  });

  it.each([
    { rayon_m: 0.3 },
    { rayon_m: 15 },
    { hauteur_m: 0.5 },
    { hauteur_m: 40 },
    { sorte: 'feuillu' },
    { sorte: 'conifere' },
    { sorte: 'fruitier' },
    { sorte: 'arbuste' },
    { groupe: 'g'.repeat(80) },
    { x_m: 3000, y_m: 4000 },
  ])('arbre accepté : %o', async (o) => {
    expect(await codeErreur(arbre(o))).toBe('acceptée');
  });

  it.each([
    [{ rayon_m: 0.299 }, CHECK],
    [{ rayon_m: 15.001 }, CHECK],
    [{ hauteur_m: 0.499 }, CHECK],
    [{ hauteur_m: 40.001 }, CHECK],
    [{ sorte: 'palmier' }, CHECK],
    [{ groupe: '   ' }, CHECK],
    [{ groupe: 'g'.repeat(81) }, CHECK],
    [{ x_m: 3000, y_m: 4000.1 }, CHECK],
    [{ x_m: null }, NON_NUL],
    [{ rayon_m: null }, NON_NUL],
    [{ sorte: null }, NON_NUL],
    [{ ferme_id: randomUUID() }, CLE_ETRANGERE],
  ])('arbre refusé : %o', async (o, code) => {
    expect(await codeErreur(arbre(o))).toBe(code);
  });

  it.each([{}, { genre: 'cour' }, { nom: 'n'.repeat(80) }, { contour: points(200) }])('surface acceptée : %#', async (o) => {
    expect(await codeErreur(surface(o))).toBe('acceptée');
  });

  it.each([
    [{ genre: 'mare' }, CHECK],
    [{ nom: '  ' }, CHECK],
    [{ nom: 'n'.repeat(81) }, CHECK],
    [{ contour: points(2) }, CHECK],
    [{ contour: points(201) }, CHECK],
    [{ contour: [{ x: 0, y: 0 }, { x: '1', y: 0 }, { x: 0, y: 1 }] }, CHECK],
    [{ contour: [{ x: 0, y: 0 }, { x: 5001, y: 0 }, { x: 0, y: 1 }] }, CHECK],
    [{ contour: { x: 0, y: 0 } }, CHECK],
    [{ contour: null }, NON_NUL],
    [{ ferme_id: randomUUID() }, CLE_ETRANGERE],
  ])('surface refusée : %#', async (o, code) => {
    expect(await codeErreur(surface(o))).toBe(code);
  });
});
