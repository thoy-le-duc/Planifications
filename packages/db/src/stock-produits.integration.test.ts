/**
 * Tests d'acceptation T195, base — table `mouvement_produit_phyto`
 * (docs/backlog/T195-stock-produits.md, Conception).
 *
 * ── Schéma attendu ──────────────────────────────────────────────────────────────────────────
 *
 *   mouvement_produit_phyto   id uuid, ferme_id (NOT NULL, vers ferme), produit_phyto_id (NOT NULL,
 *                             vers produit_phyto), date (date NOT NULL), quantite numeric(12,6)
 *                             NOT NULL, unite ('L' | 'kg'), motif ('achat' > 0, 'perte' < 0,
 *                             'inventaire' >= 0, 'annulation' = 0), mouvement_annule_id (vers la
 *                             même table, si et seulement si 'annulation' ; pas unique : deux
 *                             téléphones peuvent annuler le même), numero_lot et note (text
 *                             facultatifs), cree_le (NOT NULL, instant du téléphone). AJOUT SEUL
 *                             (UPDATE, DELETE, TRUNCATE refusés). Publiée (powersync), dans
 *                             le flux `mouvement_stock` de sync-config.yaml.
 *
 * La migration n'ajoute que cette table : aucune table existante modifiée. Rejouable.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as db from './index.ts';

const URL_BASE = process.env.DATABASE_URL ?? '';
const decrireAvecBase = URL_BASE === '' ? describe.skip : describe;
const DOSSIER = new URL('../migrations/', import.meta.url);
const COLONNES = ['id', 'ferme_id', 'produit_phyto_id', 'date', 'quantite', 'unite', 'motif', 'mouvement_annule_id', 'numero_lot', 'note', 'cree_le'];

const textes = (): string[] =>
  (JSON.parse(readFileSync(new URL('meta/_journal.json', DOSSIER), 'utf8')) as { entries: { tag: string }[] }).entries.map((e) =>
    readFileSync(new URL(`${e.tag}.sql`, DOSSIER), 'utf8'),
  );

describe('T195 : schéma, migration et règles de synchro', () => {
  it('@planif/db déclare mouvement_produit_phyto, ces colonnes et aucune autre', () => {
    const t = (Object.values(db) as unknown[])
      .filter((v): v is PgTable => v instanceof PgTable)
      .map((x) => getTableConfig(x))
      .find((x) => x.name === 'mouvement_produit_phyto');
    expect(t, 'table mouvement_produit_phyto').toBeDefined();
    expect(t?.columns.map((c) => c.name).sort()).toEqual([...COLONNES].sort());
    for (const nom of ['ferme_id', 'produit_phyto_id', 'date', 'quantite', 'unite', 'motif', 'cree_le']) {
      expect(t?.columns.find((c) => c.name === nom)?.notNull, nom).toBe(true);
    }
  });

  it('la migration crée la table, la publie, et ne touche aucune table existante', () => {
    const m = textes().find((x) => x.includes('CREATE TABLE "mouvement_produit_phyto"'));
    expect(m, 'migration de mouvement_produit_phyto').toBeDefined();
    const sql = (m ?? '').replace(/--(?! statement-breakpoint).*$/gm, '');
    expect(sql).toMatch(/ALTER PUBLICATION powersync ADD TABLE[^;]*mouvement_produit_phyto/);
    const creees = [...sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?"?(\w+)"?/g)].map((x) => x[1]);
    expect(creees).toEqual(['mouvement_produit_phyto']);
    const modifiees = [...sql.matchAll(/ALTER TABLE (?:ONLY )?(?:"?public"?\.)?"?(\w+)"?/g)].map((x) => x[1]);
    expect(modifiees.filter((x) => x !== 'mouvement_produit_phyto')).toEqual([]);
    expect(sql).not.toMatch(/\bDROP\s+(TABLE|COLUMN|CONSTRAINT)\b|\bUPDATE\s+"?\w+"?\s+SET\b/);
  });

  it('flux PowerSync : les mouvements de la ferme, à ses membres actifs seulement', () => {
    const regles = readFileSync(new URL('../../../powersync/sync-config.yaml', import.meta.url), 'utf8');
    // Dans le flux `mouvement_stock` (T111 : un flux de plus dépasserait les 1000 résultats de PowerSync), sous ce
    // filtre exact ; aucune autre ligne des règles, hors commentaires, ne cite la table.
    const flux = /\n {2}mouvement_stock:\n {4}auto_subscribe: true\n {4}queries:\n((?: {6}- .*\n)+)/.exec(regles)?.[1] ?? '';
    const requete = (table: string) => `      - SELECT * FROM ${table} WHERE ferme_id IN (SELECT ferme_id FROM fermes_actives)`;
    expect(flux.trimEnd().split('\n')).toEqual([requete('mouvement_stock'), requete('mouvement_produit_phyto')]);
    const citations = regles.split('\n').filter((l) => !l.trimStart().startsWith('#') && l.includes('mouvement_produit_phyto'));
    expect(citations).toEqual([requete('mouvement_produit_phyto')]);
  });
});

decrireAvecBase('T195 : mouvements de produits (PostgreSQL)', { timeout: 120_000 }, () => {
  let admin: pg.Client;
  let c: pg.Client;
  const base = `t195_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const url = (): string => {
    const u = new URL(URL_BASE);
    u.pathname = `/${base}`;
    return u.toString();
  };
  const ferme = randomUUID();
  const produit = randomUUID();

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${base}`);
    await db.appliquerMigrations(url());
    c = new pg.Client({ connectionString: url() });
    await c.connect();
    await c.query(`INSERT INTO ferme (id, nom, fuseau_horaire) VALUES ($1, 'Ferme T195', 'Europe/Paris')`, [ferme]);
    await c.query(
      `INSERT INTO produit_phyto (id, ferme_id, nom_commercial, numero_amm, substance_active, delai_avant_recolte_jours, utilisable_en_bio) VALUES ($1, $2, 'Bouillie', '9300417', 'cuivre', 3, true)`,
      [produit, ferme],
    );
  }, 180_000);

  afterAll(async () => {
    await c.end();
    await admin.query(`DROP DATABASE IF EXISTS ${base} WITH (FORCE)`);
    await admin.end();
  }, 60_000);

  const inserer = (autres: Record<string, unknown> = {}) => {
    const l: Record<string, unknown> = { id: randomUUID(), ferme_id: ferme, produit_phyto_id: produit, date: '2027-03-01', quantite: 5, unite: 'L', motif: 'achat', ...autres };
    const cols = Object.keys(l);
    return c.query(`INSERT INTO mouvement_produit_phyto (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${String(i + 1)}`).join(', ')})`, Object.values(l));
  };
  const codeDe = async (requete: Promise<unknown>): Promise<string> => {
    try {
      await requete;
    } catch (e) {
      return (e as { code?: string }).code ?? 'sans code';
    }
    return 'acceptée';
  };

  it.each([
    ['achat', {}],
    ['perte', { motif: 'perte', quantite: -0.5 }],
    ['inventaire à zéro', { motif: 'inventaire', quantite: 0 }],
    ['inventaire, en kg, avec lot et note', { motif: 'inventaire', quantite: 0.5, unite: 'kg', numero_lot: 'A1', note: 'recompté' }],
  ])('%s : acceptée', async (_cas, autres) => {
    expect(await codeDe(inserer(autres))).toBe('acceptée');
  });

  it.each([
    ['achat nul', { quantite: 0 }],
    ['inventaire négatif', { motif: 'inventaire', quantite: -1 }],
    ['annulation sans cible', { motif: 'annulation', quantite: 0 }],
    ['achat négatif', { quantite: -5 }],
    ['perte positive', { motif: 'perte' }],
    ['motif inconnu', { motif: 'recolte' }],
    ['unité inconnue', { unite: 'mL' }],
  ])('%s : refusée (CHECK)', async (_cas, autres) => {
    expect(await codeDe(inserer(autres))).toBe('23514');
  });

  it.each([
    ['sans ferme', { ferme_id: null }, '23502'],
    ['sans produit', { produit_phyto_id: null }, '23502'],
    ['produit inexistant', { produit_phyto_id: randomUUID() }, '23503'],
    ['ferme inexistante', { ferme_id: randomUUID() }, '23503'],
  ])('%s : refusée', async (_cas, autres, code) => {
    expect(await codeDe(inserer(autres))).toBe(code);
  });

  it('annulation : désigne un mouvement, deux fois s’il le faut ; quantité ou cible de travers refusées', async () => {
    const cible = randomUUID();
    await inserer({ id: cible });
    const annule = { motif: 'annulation', quantite: 0, mouvement_annule_id: cible };
    expect(await codeDe(inserer(annule))).toBe('acceptée');
    expect(await codeDe(inserer(annule))).toBe('acceptée');
    expect(await codeDe(inserer({ ...annule, quantite: 5 }))).toBe('23514');
    expect(await codeDe(inserer({ mouvement_annule_id: cible }))).toBe('23514');
    expect(await codeDe(inserer({ ...annule, mouvement_annule_id: randomUUID() }))).toBe('23503');
  });

  it('cree_le donné : gardé tel quel', async () => {
    const id = randomUUID();
    await inserer({ id, cree_le: '2026-03-01T07:12:34.567Z' });
    const r = await c.query<{ t: Date }>(`SELECT cree_le AS t FROM mouvement_produit_phyto WHERE id = $1`, [id]);
    expect(r.rows[0]?.t.toISOString()).toBe('2026-03-01T07:12:34.567Z');
  });

  it('ajout seul : ni modification, ni suppression, ni vidage', async () => {
    const id = randomUUID();
    await inserer({ id });
    for (const requete of [
      () => c.query(`UPDATE mouvement_produit_phyto SET quantite = 9 WHERE id = $1`, [id]),
      () => c.query(`DELETE FROM mouvement_produit_phyto WHERE id = $1`, [id]),
      () => c.query(`TRUNCATE mouvement_produit_phyto`),
    ]) {
      expect(await codeDe(requete())).not.toBe('acceptée');
    }
    const r = await c.query<{ q: string }>(`SELECT quantite::text AS q FROM mouvement_produit_phyto WHERE id = $1`, [id]);
    expect(r.rows[0]?.q).toBe('5.000000');
  });

  it('publiée, et rejouable sans rien réécrire', async () => {
    const publiee = await c.query(`SELECT 1 FROM pg_publication_tables WHERE pubname = 'powersync' AND tablename = 'mouvement_produit_phyto'`);
    expect(publiee.rowCount).toBe(1);
    const avant = (await c.query(`SELECT id, xmin::text FROM mouvement_produit_phyto ORDER BY id`)).rows;
    await db.appliquerMigrations(url());
    expect((await c.query(`SELECT id, xmin::text FROM mouvement_produit_phyto ORDER BY id`)).rows).toEqual(avant);
  });
});
