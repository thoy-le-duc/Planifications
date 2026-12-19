/**
 * Tests d'acceptation T112b — une zone d'une serre-module garde ses chapelles et son tronçon, en base
 * (docs/backlog/T112b-module-enregistre.md, périmètre `packages/db/`).
 *
 * ── Schéma attendu ──────────────────────────────────────────────────────────────────────────
 *
 *   zone.chapelle_debut   integer, facultative ; 1 à 100 (chapelles comptées de 1).
 *   zone.chapelle_fin     integer, facultative ; 1 à 100, ≥ chapelle_debut. Les deux ensemble ou aucune des deux (CHECK, 23514).
 *   zone.troncon          integer, facultative ; 1 à 50 (tronçon compté de 1).
 *   Nulles par défaut : une zone d'avant la migration est inchangée (comportement de T88 : une case par sous-zone, par ordre des noms).
 *   Une zone peut ne donner que son tronçon (une chapelle seule se note debut = fin) : `troncon` seul est permis.
 *
 * Drizzle : `chapelleDebut`, `chapelleFin`, `troncon` sur la table `zone` de @planif/db. Migration GÉNÉRÉE par drizzle-kit (0052 ou
 * après), qui ne réécrit aucune ligne existante. Exécution comme serre-grille.integration.test.ts : DATABASE_URL.
 *
 * Que la zone parente soit dans la même ferme, ou que les chapelles tiennent dans la grille de la serre du parent, la base seule ne le
 * sait pas : c'est le contrôle du serveur (apps/api/src/sync/zone-module.integration.test.ts).
 */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as db from './index.ts';

const URL_BASE = process.env.DATABASE_URL ?? '';
const decrireAvecBase = URL_BASE === '' ? describe.skip : describe;
const VIOLATION_CHECK = '23514';
const COLONNES = ['chapelle_debut', 'chapelle_fin', 'troncon'] as const;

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
  throw new Error('la base a accepté la ligne : une contrainte était attendue (T112b)');
}

describe('T112b : schéma Drizzle et migration générée', () => {
  const colonnes = () => {
    const t = (Object.values(db) as unknown[]).filter((v): v is PgTable => v instanceof PgTable).map((x) => getTableConfig(x)).find((x) => x.name === 'zone');
    return t?.columns ?? [];
  };

  it('zone a chapelle_debut, chapelle_fin et troncon (entiers), tous facultatifs', () => {
    for (const nom of COLONNES) {
      const c = colonnes().find((x) => x.name === nom);
      expect(c?.columnType, nom).toBe('PgInteger');
      expect(c?.notNull, nom).toBe(false);
    }
  });

  it('le dernier instantané de drizzle-kit connaît les colonnes : migration générée, pas écrite à la main', () => {
    const meta = new URL('../migrations/meta/', import.meta.url);
    const journal = JSON.parse(readFileSync(new URL('_journal.json', meta), 'utf8')) as { entries: { idx: number }[] };
    const dernier = journal.entries.at(-1)?.idx ?? -1;
    expect(dernier, 'une migration après 0051').toBeGreaterThanOrEqual(52);
    const nom = `${String(dernier).padStart(4, '0')}_snapshot.json`;
    const instantane = JSON.parse(readFileSync(new URL(nom, meta), 'utf8')) as { tables: Record<string, { columns: Record<string, unknown> } | undefined> };
    const cles = Object.keys(instantane.tables['public.zone']?.columns ?? {});
    for (const nom2 of COLONNES) expect(cles).toContain(nom2);
  });

  it('les migrations du ticket ne réécrivent aucune ligne existante', () => {
    const dossier = new URL('../migrations/', import.meta.url);
    const nouvelles = readdirSync(dossier).filter((f) => /^\d{4}_.*\.sql$/.test(f) && Number(f.slice(0, 4)) >= 52);
    expect(nouvelles.length, 'au moins une migration T112b (0052 ou après)').toBeGreaterThan(0);
    for (const f of nouvelles) {
      const sql = readFileSync(new URL(f, dossier), 'utf8');
      expect(sql, f).not.toMatch(/\bUPDATE\s+"?(ferme|zone|emplacement|batiment|evenement|serie)"?\s+SET\b/i);
      expect(sql, f).not.toMatch(/\bDELETE\s+FROM\b/i);
      expect(sql, f).not.toMatch(/\bDROP\s+(TABLE|COLUMN)\b/i);
    }
  });
});

decrireAvecBase('T112b : chapelles et tronçon d’une zone en base (PostgreSQL)', { timeout: 30_000 }, () => {
  let admin: pg.Client;
  let c: pg.Client;
  const base = `t112b_${randomUUID().replaceAll('-', '').slice(0, 14)}`;
  const ferme = randomUUID();
  /** Zone d'avant la migration : insérée sans nommer les trois colonnes. */
  const ancienne = randomUUID();
  const parente = randomUUID();

  /** Une sous-zone de la serre : chapelles (début, fin) et tronçon, dans l'ordre. */
  function sousZone(valeurs: readonly [unknown, unknown, unknown], id: string = randomUUID()): Promise<unknown> {
    return c.query(
      `INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, chapelle_debut, chapelle_fin, troncon) VALUES ($1, $2, $3, $4, 'serre', $5, $6, $7)`,
      [id, ferme, `Zone ${id.slice(0, 6)}`, parente, valeurs[0], valeurs[1], valeurs[2]],
    );
  }

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${base}`);
    await db.appliquerMigrations(urlDe(base));
    c = new pg.Client({ connectionString: urlDe(base) });
    await c.connect();
    await c.query(`INSERT INTO ferme (id, nom, fuseau_horaire) VALUES ($1, 'Ferme T112b', 'Europe/Paris')`, [ferme]);
    await c.query(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, 'Grande serre', 'serre')`, [parente, ferme]);
    await c.query(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, surface_m2) VALUES ($1, $2, 'Asperges d’avant', $3, 'serre', 384)`, [ancienne, ferme, parente]);
  }, 120_000);

  afterAll(async () => {
    await c.end();
    await admin.query(`DROP DATABASE IF EXISTS ${base} WITH (FORCE)`);
    await admin.end();
  }, 60_000);

  it('migration aller : une zone qui n’a pas les colonnes les a nulles, et ses autres valeurs sont intactes', async () => {
    const r = await c.query<Record<string, unknown>>(`SELECT nom, zone_parente_id, type_abri, surface_m2, chapelle_debut, chapelle_fin, troncon FROM zone WHERE id = $1`, [ancienne]);
    expect(r.rows[0]).toMatchObject({ nom: 'Asperges d’avant', zone_parente_id: parente, type_abri: 'serre', chapelle_debut: null, chapelle_fin: null, troncon: null });
    expect(Number(r.rows[0]?.surface_m2)).toBe(384);
  });

  it('colonnes nulles acceptées ; « Asperges 1 » = chapelles 4 à 7 acceptée et relue telle quelle ; tronçon seul accepté', async () => {
    await sousZone([null, null, null]);
    const id = randomUUID();
    await sousZone([4, 7, null], id);
    const r = await c.query(`SELECT chapelle_debut, chapelle_fin, troncon FROM zone WHERE id = $1`, [id]);
    expect(r.rows[0]).toEqual({ chapelle_debut: 4, chapelle_fin: 7, troncon: null });
    await sousZone([null, null, 2]);
    await sousZone([3, 3, 3]);
  });

  it('bornes comprises : chapelles 1 et 100, tronçon 1 et 50', async () => {
    await sousZone([1, 100, 1]);
    await sousZone([100, 100, 50]);
  });

  it('chapelles hors bornes (0, −1, 101) ou tronçon hors bornes (0, −1, 51) : refusé', async () => {
    await sousZone([4, 7, 1]); // la forme valide passe d'abord
    for (const n of [0, -1, 101]) {
      expect(await codeErreur(sousZone([n, 101, null])), `chapelle_debut ${String(n)}`).toBe(VIOLATION_CHECK);
      expect(await codeErreur(sousZone([1, n, null])), `chapelle_fin ${String(n)}`).toBe(VIOLATION_CHECK);
    }
    for (const n of [0, -1, 51]) expect(await codeErreur(sousZone([4, 7, n])), `troncon ${String(n)}`).toBe(VIOLATION_CHECK);
  });

  it('fin avant début (7 à 4) : refusé', async () => {
    expect(await codeErreur(sousZone([7, 4, null]))).toBe(VIOLATION_CHECK);
  });

  it('un seul des deux bouts (début sans fin, fin sans début) : refusé', async () => {
    expect(await codeErreur(sousZone([4, null, null]))).toBe(VIOLATION_CHECK);
    expect(await codeErreur(sousZone([null, 7, 1]))).toBe(VIOLATION_CHECK);
  });

  it('aussi en modifiant une zone existante', async () => {
    const id = randomUUID();
    await sousZone([4, 7, 1], id);
    expect(await codeErreur(c.query(`UPDATE zone SET chapelle_fin = 3 WHERE id = $1`, [id]))).toBe(VIOLATION_CHECK);
    expect(await codeErreur(c.query(`UPDATE zone SET chapelle_debut = NULL WHERE id = $1`, [id]))).toBe(VIOLATION_CHECK);
    await c.query(`UPDATE zone SET chapelle_debut = NULL, chapelle_fin = NULL, troncon = NULL WHERE id = $1`, [id]); // l'annulation rend les nuls
  });
});
