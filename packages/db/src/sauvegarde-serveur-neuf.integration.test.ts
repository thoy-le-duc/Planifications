/**
 * T123 : restauration sur un serveur NEUF, sans les rôles de l'appli, par un compte qui n'est pas
 * superutilisateur (comme `neondb_owner` chez Neon). pg_dump n'emporte pas les rôles : restaurer.sh
 * crée ceux qu'il connaît, sans connexion ni mot de passe, et s'arrête devant un rôle inconnu.
 *
 * Il faut un serveur à part : les rôles sont communs à tout un serveur, et les autres tests se
 * servent d'agent_lecture en même temps. En CI, un conteneur de l'image POSTGRES_IMAGE. En local,
 * le même si Docker tourne, sinon SERVEUR_NEUF_URL (superutilisateur d'un Postgres 17 jetable).
 *
 * La clé est ici post-quantique (`age-keygen -pq`), celle que le guide fait créer.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appliquerMigrations } from './migrations.ts';
import { demarrerFauxS3, lancer, RESTAURER, SAUVEGARDER } from './test/sauvegarde.ts';

const EN_CI = (process.env.CI ?? '') !== '' && process.env.CI !== 'false';
const IMAGE = process.env.POSTGRES_IMAGE ?? 'postgres:17';
const PG_BIN = process.env.PG_BIN ?? '';
const URL_LOCALE = process.env.SERVEUR_NEUF_URL ?? '';
const docker = (...args: string[]) => spawnSync('docker', args, { encoding: 'utf8', timeout: 60_000 });
const AVEC_DOCKER = URL_LOCALE === '' && docker('info').status === 0;
const POSSIBLE = URL_LOCALE !== '' || AVEC_DOCKER;

if (!POSSIBLE) {
  if (EN_CI) {
    it('T123 : Docker est obligatoire en CI', () => {
      throw new Error('Docker absent : la restauration sur un serveur neuf ne doit pas être sautée en CI.');
    });
  } else {
    console.warn('T123 : ni Docker ni SERVEUR_NEUF_URL, restauration sur un serveur neuf SAUTÉE.');
  }
}

async function sql<T extends pg.QueryResultRow>(url: string, requete: string, valeurs: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query<T>(requete, valeurs)).rows;
  } finally {
    await client.end();
  }
}

const ROLES = ['agent_lecture', 'powersync_role', 'sauvegarde_lecture'] as const;
const GUIDE = fileURLToPath(new URL('../../../docs/mise-en-ligne.md', import.meta.url));
const PROPRIETAIRE = 'neondb_owner';

describe.skipIf(!POSSIBLE)('T123 : restauration sur un serveur sans les rôles de l’appli', () => {
  const conteneur = `planif-t123-${randomBytes(4).toString('hex')}`;
  const motDePasse = randomUUID();
  let dossier = '';
  let admin = URL_LOCALE;
  let copie = '';
  let identite = '';
  let reglagesAgent: unknown;

  function adresse(base: string, proprietaire = true): string {
    const url = new URL(admin);
    url.pathname = `/${base}`;
    if (proprietaire) {
      url.username = PROPRIETAIRE;
      url.password = motDePasse;
    }
    return url.toString();
  }
  async function creerBase(nom: string): Promise<string> {
    await sql(admin, `DROP DATABASE IF EXISTS ${nom} WITH (FORCE)`);
    await sql(admin, `CREATE DATABASE ${nom} OWNER ${PROPRIETAIRE}`);
    return adresse(nom);
  }
  const roles = async (noms: readonly string[]): Promise<string[]> =>
    (await sql<{ n: string }>(admin, `SELECT rolname AS n FROM pg_roles WHERE rolname = ANY ($1) ORDER BY 1`, [noms])).map((l) => l.n);
  const reglages = (): Promise<unknown> =>
    sql(
      admin,
      `SELECT r.rolconnlimit, r.rolinherit, (SELECT array_agg(c ORDER BY c) FROM pg_db_role_setting s, unnest(s.setconfig) c
                                              WHERE s.setrole = r.oid AND s.setdatabase = 0) AS reglages
         FROM pg_roles r WHERE rolname = 'agent_lecture'`,
    );
  async function sansRoles(): Promise<void> {
    for (const role of [...ROLES, 'comptable_inconnu']) await sql(admin, `DROP ROLE IF EXISTS ${role}`);
  }

  const ajouterFerme = (url: string) =>
    sql(url, `INSERT INTO ferme (id, nom, fuseau_horaire) VALUES ($1, 'Ferme fictive', 'Europe/Paris')`, [randomUUID()]);

  /** Une sauvegarde de `source`, dans un fichier, puis la base et les rôles de l'appli disparaissent. */
  async function sauvegarderPuisPerdre(source: string, base: string, fichier: string): Promise<void> {
    const faux = await demarrerFauxS3();
    try {
      const cle = spawnSync('age-keygen', ['-y', identite], { encoding: 'utf8' }).stdout.trim();
      expect(cle).toMatch(/^age1pq1/);
      const resultat = await lancer(SAUVEGARDER, { ...faux.reglages, DATABASE_URL_PRODUCTION: source, SAUVEGARDE_CLE_PUBLIQUE: cle, PG_BIN });
      expect(resultat.code, resultat.sortie).toBe(0);
      writeFileSync(fichier, [...faux.objets.values()][0] ?? '');
    } finally {
      await faux.fermer();
    }
    await sql(admin, `DROP DATABASE ${base} WITH (FORCE)`);
    await sansRoles();
  }
  const restaurer = (cible: string, fichier: string) => lancer(RESTAURER, { DATABASE_URL_RESTAURATION: cible, PG_BIN }, [fichier, identite]);

  beforeAll(async () => {
    dossier = mkdtempSync(join(tmpdir(), 't123-neuf-'));
    identite = join(dossier, 'identite.txt');
    expect(spawnSync('age-keygen', ['-pq', '-o', identite]).status, 'age-keygen -pq').toBe(0);
    if (AVEC_DOCKER) {
      const lance = docker('run', '-d', '--name', conteneur, '-p', '127.0.0.1::5432', '-e', `POSTGRES_PASSWORD=${motDePasse}`, IMAGE);
      if (lance.status !== 0) throw new Error(`docker run ${IMAGE} : ${lance.stderr}`);
      const port = docker('port', conteneur, '5432/tcp').stdout.trim().split(':').at(-1) ?? '';
      admin = `postgres://postgres:${motDePasse}@127.0.0.1:${port}/postgres`;
      const limite = Date.now() + 60_000;
      for (;;) {
        try {
          await sql(admin, 'SELECT 1');
          break;
        } catch (erreur) {
          if (Date.now() > limite) throw erreur;
          await new Promise((suite) => setTimeout(suite, 300));
        }
      }
    }
    // Un serveur « comme Neon » : un propriétaire sans superpouvoir et les rôles de l'hébergeur.
    for (const base of ['t123_source', 't123_cible', 't123_inconnu']) await sql(admin, `DROP DATABASE IF EXISTS ${base} WITH (FORCE)`);
    await sansRoles();
    for (const role of [PROPRIETAIRE, 'cloud_admin', 'neon_superuser']) await sql(admin, `DROP ROLE IF EXISTS ${role}`);
    await sql(admin, `CREATE ROLE ${PROPRIETAIRE} LOGIN CREATEDB CREATEROLE REPLICATION PASSWORD '${motDePasse}'`);
    await sql(admin, `CREATE ROLE cloud_admin SUPERUSER NOLOGIN`);
    await sql(admin, `CREATE ROLE neon_superuser NOLOGIN`);

    const source = await creerBase('t123_source');
    // Ce que Neon pose dans chaque base : pg_restore ne peut pas le rejouer sans superutilisateur.
    await sql(
      adresse('t123_source', false),
      `ALTER DEFAULT PRIVILEGES FOR ROLE cloud_admin IN SCHEMA public GRANT ALL ON TABLES TO neon_superuser WITH GRANT OPTION`,
    );
    await sql(source, `CREATE ROLE powersync_role WITH REPLICATION LOGIN PASSWORD '${randomUUID()}'`);
    await appliquerMigrations(source);
    // Étape 2 du guide.
    await sql(source, `GRANT SELECT ON ALL TABLES IN SCHEMA public TO powersync_role`);
    await sql(source, `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO powersync_role`);
    await sql(source, `REVOKE SELECT ON code_connexion, jeton_renouvellement FROM powersync_role`);
    await ajouterFerme(source);
    // Étape 10 : le compte de lecture, par le bloc du guide lui-même, puis une migration plus tardive.
    const bloc = [...readFileSync(GUIDE, 'utf8').matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1] ?? '').find((b) => b.includes('CREATE ROLE sauvegarde_lecture'));
    expect(bloc, 'bloc SQL de sauvegarde_lecture dans le guide').toBeDefined();
    // T123b : un schéma de l'hébergeur, que le compte courant ne possède pas, n'arrête pas le bloc.
    await sql(adresse('t123_source', false), `CREATE SCHEMA hebergeur AUTHORIZATION cloud_admin`);
    await sql(source, (bloc ?? '').replace('MOT_DE_PASSE_ICI', motDePasse));
    // Rôle déjà là (« already exists ») : le guide fait changer CREATE en ALTER sur la première ligne.
    expect(readFileSync(GUIDE, 'utf8')).toMatch(/role "sauvegarde_lecture" already exists[^\n]*`CREATE`[^\n]*`ALTER`/);
    await sql(source, (bloc ?? '').replace('CREATE ROLE', 'ALTER ROLE').replace('MOT_DE_PASSE_ICI', motDePasse));
    await sql(source, `CREATE SCHEMA futur CREATE TABLE futur.apres (id serial, note text)`);
    await sql(source, `INSERT INTO futur.apres (note) VALUES ('plus tard')`);
    reglagesAgent = await reglages();
    copie = join(dossier, 'copie.dump.age');
    // Copie faite par ce compte, qui ne peut rien écrire.
    const lecture = new URL(source);
    lecture.username = 'sauvegarde_lecture';
    await expect(sql(lecture.toString(), `INSERT INTO ferme (id, nom, fuseau_horaire) VALUES (gen_random_uuid(), 'x', 'Europe/Paris')`)).rejects.toThrow();
    await sauvegarderPuisPerdre(lecture.toString(), 't123_source', copie);
  }, 180_000);

  afterAll(async () => {
    if (AVEC_DOCKER) docker('rm', '-f', '-v', conteneur);
    else {
      for (const base of ['t123_source', 't123_cible', 't123_inconnu']) await sql(admin, `DROP DATABASE IF EXISTS ${base} WITH (FORCE)`);
      await sansRoles();
    }
    if (dossier !== '') rmSync(dossier, { recursive: true, force: true });
  }, 60_000);

  it('rôles absents : restauration complète, rôles recréés sans connexion ni mot de passe, et nommés', async () => {
    expect(await roles(ROLES)).toEqual([]);
    const cible = await creerBase('t123_cible');
    const resultat = await restaurer(cible, copie);
    expect(resultat.code, resultat.sortie).toBe(0);
    for (const role of ROLES) expect(resultat.sortie).toContain(role);
    for (const secret of [motDePasse, /^AGE-SECRET-KEY-\S+$/m.exec(readFileSync(identite, 'utf8'))?.[0] ?? '']) {
      expect(secret).not.toBe('');
      expect(resultat.sortie).not.toContain(secret);
    }
    expect(await sql(cible, `SELECT nom FROM ferme`)).toEqual([{ nom: 'Ferme fictive' }]);
    expect(await sql(cible, `SELECT id, note, nextval('futur.apres_id_seq')::int AS suivant FROM futur.apres`)).toEqual([{ id: 1, note: 'plus tard', suivant: 2 }]);

    expect(
      await sql(admin, `SELECT rolname, rolcanlogin, rolpassword, rolsuper, rolreplication, rolcreaterole FROM pg_authid WHERE rolname = ANY ($1) ORDER BY 1`, [ROLES]),
    ).toEqual(ROLES.map((rolname) => ({ rolname, rolcanlogin: false, rolpassword: null, rolsuper: false, rolreplication: false, rolcreaterole: false })));
    // Les réglages posés par les migrations (lecture seule, délais) sont revenus.
    expect(await reglages()).toEqual(reglagesAgent);

    // Droits : tables d'aujourd'hui, secrets fermés, tables de demain.
    await sql(cible, `CREATE TABLE plus_tard (id int)`);
    for (const role of ROLES) {
      expect(
        await sql(
          cible,
          `SELECT has_table_privilege($1, 'ferme', 'SELECT') AS ferme, has_table_privilege($1, 'ferme', 'INSERT') AS ecrit,
                  has_table_privilege($1, 'jeton_renouvellement', 'SELECT') AS jeton,
                  has_table_privilege($1, 'plus_tard', 'SELECT') AS plus_tard`,
          [role],
        ),
        role,
      ).toEqual([{ ferme: true, ecrit: false, jeton: role === 'sauvegarde_lecture', plus_tard: true }]);
    }
  }, 120_000);

  it('échec après la création des rôles : ils sont nommés ; à la relance, on redit lesquels rouvrir', async () => {
    await sql(admin, `DROP DATABASE IF EXISTS t123_cible WITH (FORCE)`);
    await sansRoles();
    const encombree = await creerBase('t123_cible');
    // Pas de table, donc acceptée ; mais le schéma de la copie ne peut plus être créé.
    await sql(encombree, `CREATE SCHEMA securite`);
    const rate = await restaurer(encombree, copie);
    expect(rate.code).not.toBe(0);
    expect(rate.sortie).toMatch(/restent sur le serveur/);
    for (const role of ROLES) expect(rate.sortie).toContain(role);
    expect(await sql(encombree, `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`)).toEqual([]);

    const reprise = await restaurer(await creerBase('t123_cible'), copie);
    expect(reprise.code, reprise.sortie).toBe(0);
    for (const role of ROLES) expect(reprise.sortie).toContain(role);
    expect(reprise.sortie).toMatch(/à rouvrir/);
  }, 120_000);

  it('rôle inconnu cité par la copie : arrêt avant toute écriture, le rôle est nommé', async () => {
    const source = await creerBase('t123_source');
    await sql(source, `CREATE ROLE comptable_inconnu NOLOGIN`);
    await appliquerMigrations(source);
    await ajouterFerme(source); // sans ferme, la sauvegarde est refusée
    await sql(source, `CREATE TABLE facture (id int)`);
    await sql(source, `GRANT SELECT ON facture TO comptable_inconnu`);
    const fichier = join(dossier, 'inconnu.dump.age');
    await sql(admin, `DROP DATABASE IF EXISTS t123_cible WITH (FORCE)`);
    await sauvegarderPuisPerdre(source, 't123_source', fichier);

    const cible = await creerBase('t123_inconnu');
    const resultat = await restaurer(cible, fichier);
    expect(resultat.code).not.toBe(0);
    expect(resultat.sortie).toContain('comptable_inconnu');
    expect(await sql(cible, `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`)).toEqual([]);
    expect(await roles(['comptable_inconnu', ...ROLES])).toEqual([]);
  }, 120_000);
});
