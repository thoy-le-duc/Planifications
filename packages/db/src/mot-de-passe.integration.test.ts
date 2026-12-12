/**
 * T94 (critique : sécurité, base) : schéma de la connexion par mot de passe, contre un vrai Postgres.
 *
 * ── Noms imposés au développeur ─────────────────────────────────────────────────────────────
 *
 * - `utilisateur.mot_de_passe_hache` : text, NULLABLE, sans valeur par défaut. Export Drizzle
 *   `utilisateur.motDePasseHache` (@planif/db). Les comptes existants gardent NULL.
 * - Nouvelle action limitée par IP : `'mot_de_passe'` (ACTIONS_LIMITEES_IP de `securite.ts`) ;
 *   la contrainte CHECK `demande_ip_action` de `securite.demande_ip` l'accepte, et refuse toujours
 *   toute autre valeur.
 * - Règle 4, STOCKAGE DES ÉCHECS PAR ADRESSE (choix du testeur) : table
 *   `securite.echec_mot_de_passe`, une ligne par échec :
 *       id        uuid  PRIMARY KEY
 *       email     text  NOT NULL            (adresse normalisée)
 *       cree_le   timestamptz NOT NULL      (horloge ctx.maintenant(), jamais now() SQL)
 *     index sur (email, cree_le). Export Drizzle `echecMotDePasse` de '@planif/db/securite'
 *     (colonnes `id`, `email`, `creeLe`). Donnée du serveur seul : dans le schéma `securite`,
 *     jamais publiée vers PowerSync. Sans clé étrangère vers `utilisateur` (une adresse inconnue
 *     ou un compte supprimé comptent aussi, pour ne rien révéler).
 *
 * Exécution : DATABASE_URL désigne un Postgres où l'on peut créer des bases (comme comptes.integration.test.ts).
 */
import { randomUUID } from 'node:crypto';
import { getTableColumns } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as db from './index.ts';
import * as securite from './securite.ts';

const URL_BASE = process.env.DATABASE_URL ?? '';
const decrireAvecBase = URL_BASE === '' ? describe.skip : describe;
const VIOLATION_CHECK = '23514';
const VIOLATION_NOT_NULL = '23502';

async function codeErreur(requete: Promise<unknown>): Promise<string> {
  try {
    await requete;
  } catch (e: unknown) {
    if (typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'string') return e.code;
    throw e;
  }
  throw new Error('la requête aurait dû être refusée par la base');
}

describe('T94 : exports Drizzle', () => {
  it('utilisateur.motDePasseHache existe et correspond à mot_de_passe_hache', () => {
    const colonnes = getTableColumns(db.utilisateur) as Record<string, { name: string; notNull: boolean; hasDefault: boolean } | undefined>;
    expect(colonnes.motDePasseHache?.name).toBe('mot_de_passe_hache');
    expect(colonnes.motDePasseHache?.notNull).toBe(false);
    expect(colonnes.motDePasseHache?.hasDefault).toBe(false);
  });

  it('securite.echecMotDePasse : id, email, creeLe', () => {
    const table = (securite as Record<string, unknown>).echecMotDePasse;
    expect(table, 'echecMotDePasse exportée par securite.ts').toBeDefined();
    const colonnes = getTableColumns(table as Parameters<typeof getTableColumns>[0]) as Record<string, { name: string } | undefined>;
    expect(Object.keys(colonnes).sort()).toEqual(['creeLe', 'email', 'id']);
    expect(colonnes.creeLe?.name).toBe('cree_le');
  });

  it('ACTIONS_LIMITEES_IP contient « mot_de_passe », sans perdre « code » ni « verifier »', () => {
    expect([...securite.ACTIONS_LIMITEES_IP].sort()).toEqual(['code', 'mot_de_passe', 'verifier']);
  });
});

decrireAvecBase('T94 : migration et colonne mot_de_passe_hache', { timeout: 30_000 }, () => {
  const nom = `t94_schema_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  let admin: pg.Client;
  let c: pg.Client;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${nom}`);
    const url = new URL(URL_BASE);
    url.pathname = `/${nom}`;
    await db.appliquerMigrations(url.toString());
    c = new pg.Client({ connectionString: url.toString() });
    await c.connect();
  }, 120_000);

  afterAll(async () => {
    await c.end();
    await admin.query(`DROP DATABASE IF EXISTS ${nom} WITH (FORCE)`);
    await admin.end();
  });

  it('utilisateur.mot_de_passe_hache : text, nullable, sans défaut', async () => {
    const { rows } = await c.query<{ data_type: string; is_nullable: string; column_default: string | null }>(
      `SELECT data_type, is_nullable, column_default FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'utilisateur' AND column_name = 'mot_de_passe_hache'`,
    );
    expect(rows).toEqual([{ data_type: 'text', is_nullable: 'YES', column_default: null }]);
  });

  it('un compte créé sans mot de passe (compte existant avant T94) garde NULL', async () => {
    const id = randomUUID();
    await c.query(`INSERT INTO utilisateur (id, email) VALUES ($1, $2)`, [id, `t94-${id}@ferme.fr`]);
    const { rows } = await c.query<{ mot_de_passe_hache: string | null }>(`SELECT mot_de_passe_hache FROM utilisateur WHERE id = $1`, [id]);
    expect(rows[0]?.mot_de_passe_hache).toBeNull();
  });

  it('securite.echec_mot_de_passe : colonnes, types et NOT NULL', async () => {
    const { rows } = await c.query<{ column_name: string; data_type: string; is_nullable: string }>(
      `SELECT column_name, data_type, is_nullable FROM information_schema.columns
       WHERE table_schema = 'securite' AND table_name = 'echec_mot_de_passe' ORDER BY column_name`,
    );
    expect(rows).toEqual([
      { column_name: 'cree_le', data_type: 'timestamp with time zone', is_nullable: 'NO' },
      { column_name: 'email', data_type: 'text', is_nullable: 'NO' },
      { column_name: 'id', data_type: 'uuid', is_nullable: 'NO' },
    ]);
  });

  it('echec_mot_de_passe : id clé primaire, email et cree_le obligatoires, sans lien avec utilisateur', async () => {
    const pk = await c.query<{ attname: string }>(
      `SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
       WHERE i.indrelid = 'securite.echec_mot_de_passe'::regclass AND i.indisprimary`,
    );
    expect(pk.rows.map((r) => r.attname)).toEqual(['id']);
    expect(await codeErreur(c.query(`INSERT INTO securite.echec_mot_de_passe (id, email, cree_le) VALUES ($1, NULL, now())`, [randomUUID()]))).toBe(VIOLATION_NOT_NULL);
    expect(await codeErreur(c.query(`INSERT INTO securite.echec_mot_de_passe (id, email, cree_le) VALUES ($1, 'x@ferme.fr', NULL)`, [randomUUID()]))).toBe(VIOLATION_NOT_NULL);
    // Une adresse sans compte compte aussi : aucune clé étrangère.
    await c.query(`INSERT INTO securite.echec_mot_de_passe (id, email, cree_le) VALUES ($1, $2, now())`, [randomUUID(), `inconnu-${randomUUID()}@ferme.fr`]);
  });

  it('echec_mot_de_passe : un index couvre (email, cree_le)', async () => {
    const { rows } = await c.query<{ def: string }>(
      `SELECT indexdef AS def FROM pg_indexes WHERE schemaname = 'securite' AND tablename = 'echec_mot_de_passe' AND indexdef NOT ILIKE '%UNIQUE%'`,
    );
    expect(rows.some((r) => r.def.includes('(email, cree_le)'))).toBe(true);
  });

  it('demande_ip : l’action « mot_de_passe » est acceptée, toute autre refusée', async () => {
    await c.query(`INSERT INTO securite.demande_ip (id, ip, action, cree_le) VALUES ($1, '198.18.0.1', 'mot_de_passe', now())`, [randomUUID()]);
    for (const action of ['code', 'verifier']) {
      await c.query(`INSERT INTO securite.demande_ip (id, ip, action, cree_le) VALUES ($1, '198.18.0.1', $2, now())`, [randomUUID(), action]);
    }
    expect(await codeErreur(c.query(`INSERT INTO securite.demande_ip (id, ip, action, cree_le) VALUES ($1, '198.18.0.1', 'autre', now())`, [randomUUID()]))).toBe(VIOLATION_CHECK);
  });

  it('jamais publiées vers PowerSync : aucune table du schéma securite dans la publication', async () => {
    const { rows } = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM pg_publication_tables WHERE schemaname = 'securite'`);
    expect(rows[0]?.n).toBe(0);
  });
});
