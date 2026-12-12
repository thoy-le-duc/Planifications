/**
 * T94 (critique : sécurité, base) : schéma de la connexion par mot de passe, contre un vrai Postgres.
 *
 * ── Noms imposés au développeur ─────────────────────────────────────────────────────────────
 *
 * - DÉCISION DU CHEF : l'empreinte n'est PAS dans `utilisateur` (table publiée vers PowerSync Cloud ;
 *   le test T09 « aucun mot de passe (Q9) » de comptes.integration.test.ts reste inchangé). Elle est
 *   dans `securite.mot_de_passe`, jamais publiée :
 *       utilisateur_id uuid PRIMARY KEY, clé étrangère → public.utilisateur(id)
 *       hache          text NOT NULL        (« scrypt$N$r$p$sel$empreinte »)
 *       cree_le, modifie_le  timestamptz NOT NULL
 *     Export Drizzle `motDePasse` de '@planif/db/securite' (colonnes utilisateurId, hache, creeLe,
 *     modifieLe). Pas de ligne = compte sans mot de passe. `utilisateur` ne gagne aucune colonne.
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
  it('utilisateur ne gagne aucune colonne de mot de passe (table publiée)', () => {
    const colonnes = Object.keys(getTableColumns(db.utilisateur));
    expect(colonnes.filter((c) => /mot|passe|hache/i.test(c))).toEqual([]);
  });

  it('securite.motDePasse : utilisateurId, hache, creeLe, modifieLe', () => {
    const table = (securite as Record<string, unknown>).motDePasse;
    expect(table, 'motDePasse exportée par securite.ts').toBeDefined();
    const colonnes = getTableColumns(table as Parameters<typeof getTableColumns>[0]) as Record<string, { name: string; notNull: boolean } | undefined>;
    expect(Object.keys(colonnes).sort()).toEqual(['creeLe', 'hache', 'modifieLe', 'utilisateurId']);
    expect(colonnes.utilisateurId?.name).toBe('utilisateur_id');
    expect(colonnes.hache?.notNull).toBe(true);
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

decrireAvecBase('T94 : migration et table securite.mot_de_passe', { timeout: 30_000 }, () => {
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

  it('public.utilisateur n’a aucune colonne de mot de passe', async () => {
    const { rows } = await c.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'utilisateur' AND column_name ~* 'passe|hache'`,
    );
    expect(rows).toEqual([]);
  });

  it('securite.mot_de_passe : colonnes, types et NOT NULL', async () => {
    const { rows } = await c.query<{ column_name: string; data_type: string; is_nullable: string }>(
      `SELECT column_name, data_type, is_nullable FROM information_schema.columns
       WHERE table_schema = 'securite' AND table_name = 'mot_de_passe' ORDER BY column_name`,
    );
    expect(rows).toEqual([
      { column_name: 'cree_le', data_type: 'timestamp with time zone', is_nullable: 'NO' },
      { column_name: 'hache', data_type: 'text', is_nullable: 'NO' },
      { column_name: 'modifie_le', data_type: 'timestamp with time zone', is_nullable: 'NO' },
      { column_name: 'utilisateur_id', data_type: 'uuid', is_nullable: 'NO' },
    ]);
  });

  it('mot_de_passe : clé primaire utilisateur_id, clé étrangère vers utilisateur, un seul mot de passe par compte', async () => {
    const pk = await c.query<{ attname: string }>(
      `SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
       WHERE i.indrelid = 'securite.mot_de_passe'::regclass AND i.indisprimary`,
    );
    expect(pk.rows.map((r) => r.attname)).toEqual(['utilisateur_id']);
    const id = randomUUID();
    await c.query(`INSERT INTO utilisateur (id, email) VALUES ($1, $2)`, [id, `t94-${id}@ferme.fr`]);
    expect(await codeErreur(c.query(`INSERT INTO securite.mot_de_passe (utilisateur_id, hache, cree_le, modifie_le) VALUES ($1, NULL, now(), now())`, [id]))).toBe(VIOLATION_NOT_NULL);
    await c.query(`INSERT INTO securite.mot_de_passe (utilisateur_id, hache, cree_le, modifie_le) VALUES ($1, 'scrypt$x', now(), now())`, [id]);
    expect(await codeErreur(c.query(`INSERT INTO securite.mot_de_passe (utilisateur_id, hache, cree_le, modifie_le) VALUES ($1, 'scrypt$y', now(), now())`, [id]))).toBe('23505');
    expect(await codeErreur(c.query(`INSERT INTO securite.mot_de_passe (utilisateur_id, hache, cree_le, modifie_le) VALUES ($1, 'scrypt$z', now(), now())`, [randomUUID()]))).toBe('23503');
  });

  it('un compte sans ligne dans securite.mot_de_passe est un compte sans mot de passe (comptes d’avant T94)', async () => {
    const id = randomUUID();
    await c.query(`INSERT INTO utilisateur (id, email) VALUES ($1, $2)`, [id, `t94-${id}@ferme.fr`]);
    const { rows } = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM securite.mot_de_passe WHERE utilisateur_id = $1`, [id]);
    expect(rows[0]?.n).toBe(0);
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

  it('jamais publiées vers PowerSync : aucune table du schéma securite, mot_de_passe comprise, dans aucune publication', async () => {
    const { rows } = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM pg_publication_tables WHERE schemaname = 'securite'`);
    expect(rows[0]?.n).toBe(0);
    const nommee = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM pg_publication_tables WHERE tablename = 'mot_de_passe'`);
    expect(nommee.rows[0]?.n).toBe(0);
    // Publication de « toutes les tables » : elle l'emporterait sur la liste, il n'y en a pas.
    const toutes = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM pg_publication WHERE puballtables`);
    expect(toutes.rows[0]?.n).toBe(0);
  });
});
