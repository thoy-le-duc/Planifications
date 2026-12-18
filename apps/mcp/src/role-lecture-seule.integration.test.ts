/**
 * T107, règle 1 : le serveur MCP se connecte avec un rôle Postgres en SELECT seul
 * (`agent_lecture`, créé par une migration, sans mot de passe dans le dépôt) ; toute écriture est
 * refusée par Postgres, même si la configuration fuite et que l'appelant lève la lecture seule.
 *
 * Le mot de passe est tiré au hasard ici, posé par le test sur la base jetable (comme
 * l'exploitant le pose sur Neon, docs/mise-en-ligne.md), et retiré à la fin.
 */
import { Client as ClientMcp } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { emettreJetonAcces, genererCleSignature, jwksPublic } from '../../api/src/auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, peuplerFerme, URL_BASE, type BaseJetable } from '../../api/src/sync/test/base-jetable.ts';
import { creerServeur } from './serveur.ts';
import { sessionDepuisEnv } from './session.ts';

const ROLE = 'agent_lecture';
const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-10-10T08:00:00Z');
const REFUSES = ['25006', '42501'];

/** Code SQLSTATE de l'erreur d'une requête qui doit échouer ('' si elle réussit). */
async function codeErreur(c: pg.ClientBase | pg.Pool, sql: string, valeurs: unknown[] = []): Promise<string> {
  try {
    await c.query(sql, valeurs);
    return '';
  } catch (e: unknown) {
    return (e as { code?: string }).code ?? 'sans-code';
  }
}

decrireAvecBase('T107')('T107 : rôle Postgres agent_lecture, SELECT seul', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let motDePasse = '';
  let roleExiste = false;
  let motDePasseInitial: string | null | undefined;
  let urlAgent = '';
  let agent: pg.Pool;

  beforeAll(async () => {
    base = await creerBaseJetable('t107');
    const { rowCount } = await base.pool.query(`SELECT 1 FROM pg_roles WHERE rolname = $1`, [ROLE]);
    roleExiste = rowCount === 1;
    const { rows: avant } = await base.pool.query<{ rolpassword: string | null }>(`SELECT rolpassword FROM pg_authid WHERE rolname = $1`, [ROLE]);
    motDePasseInitial = avant[0]?.rolpassword;
    motDePasse = randomBytes(18).toString('hex');
    if (roleExiste) await base.pool.query(`ALTER ROLE ${ROLE} PASSWORD '${motDePasse}'`);
    const u = new URL(base.url);
    u.username = ROLE;
    u.password = motDePasse;
    urlAgent = u.toString();
    agent = new pg.Pool({ connectionString: urlAgent, max: 2 });
  });

  afterAll(async () => {
    await agent.end();
    if (roleExiste) await base.pool.query(`ALTER ROLE ${ROLE} PASSWORD NULL`);
    await base.supprimer();
  });

  it('la migration crée le rôle : il se connecte, n’a aucun pouvoir d’administration, et lit en lecture seule par défaut', async () => {
    const { rows } = await base.pool.query<Record<string, boolean>>(
      `SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_roles WHERE rolname = $1`,
      [ROLE],
    );
    expect(rows).toEqual([{ rolcanlogin: true, rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false }]);
    const { rows: r } = await agent.query<{ utilisateur: string; ro: string }>(`SELECT current_user AS utilisateur, current_setting('default_transaction_read_only') AS ro`);
    expect(r[0]).toEqual({ utilisateur: ROLE, ro: 'on' });
  });

  it('aucun mot de passe n’est posé par les migrations : le rôle n’en a pas tant que l’exploitant ne le crée pas', () => {
    expect(roleExiste).toBe(true);
    expect(motDePasseInitial).toBeNull();
  });

  it('il lit les données de la ferme (SELECT)', async () => {
    const ferme = await creerFerme(base.pool, 'Ferme Lecture');
    const { rows } = await agent.query<{ nom: string }>(`SELECT nom FROM ferme WHERE id = $1`, [ferme]);
    expect(rows).toEqual([{ nom: 'Ferme Lecture' }]);
  });

  it('INSERT, UPDATE, DELETE, TRUNCATE, CREATE et DROP sont refusés par Postgres, et rien n’a changé', async () => {
    const ferme = await creerFerme(base.pool, 'Ferme Intacte');
    const refus = [
      await codeErreur(agent, `INSERT INTO ferme (id, nom, fuseau_horaire) VALUES ($1, 'Pirate', 'Europe/Paris')`, [randomUUID()]),
      await codeErreur(agent, `UPDATE ferme SET nom = 'Pirate' WHERE id = $1`, [ferme]),
      await codeErreur(agent, `DELETE FROM ferme WHERE id = $1`, [ferme]),
      await codeErreur(agent, `TRUNCATE ferme CASCADE`),
      await codeErreur(agent, `CREATE TABLE intrus (id int)`),
      await codeErreur(agent, `DROP TABLE emplacement CASCADE`),
      await codeErreur(agent, `ALTER TABLE ferme ADD COLUMN intrus int`),
      await codeErreur(agent, `CREATE ROLE intrus`),
    ];
    for (const c of refus) expect(REFUSES).toContain(c);
    const { rows } = await base.pool.query<{ nom: string }>(`SELECT nom FROM ferme WHERE id = $1`, [ferme]);
    expect(rows).toEqual([{ nom: 'Ferme Intacte' }]);
    const { rowCount } = await base.pool.query(`SELECT 1 FROM ferme WHERE nom = 'Pirate'`);
    expect(rowCount).toBe(0);
  });

  it('même en levant la lecture seule (SET, BEGIN READ WRITE), l’écriture reste refusée : c’est un droit manquant (42501)', async () => {
    const ferme = await creerFerme(base.pool, 'Ferme Levée');
    const c = await agent.connect();
    try {
      await c.query(`SET default_transaction_read_only = off`);
      expect(await codeErreur(c, `UPDATE ferme SET nom = 'Pirate' WHERE id = $1`, [ferme])).toBe('42501');
      await c.query(`BEGIN TRANSACTION READ WRITE`);
      expect(await codeErreur(c, `INSERT INTO ferme (id, nom, fuseau_horaire) VALUES ($1, 'Pirate', 'Europe/Paris')`, [randomUUID()])).toBe('42501');
      await c.query(`ROLLBACK`);
      expect(await codeErreur(c, `DELETE FROM ferme WHERE id = $1`, [ferme])).toBe('42501');
    } finally {
      c.release();
    }
    const { rows } = await base.pool.query<{ nom: string }>(`SELECT nom FROM ferme WHERE id = $1`, [ferme]);
    expect(rows).toEqual([{ nom: 'Ferme Levée' }]);
  });

  it('il ne lit ni les codes de connexion ni les jetons de renouvellement', async () => {
    expect(await codeErreur(agent, `SELECT * FROM code_connexion`)).toBe('42501');
    expect(await codeErreur(agent, `SELECT * FROM jeton_renouvellement`)).toBe('42501');
  });

  it('une table ajoutée plus tard par une migration est lisible par le rôle (droits par défaut), jamais modifiable', async () => {
    await base.pool.query(`CREATE TABLE t107_future (id int PRIMARY KEY)`);
    await base.pool.query(`INSERT INTO t107_future VALUES (1)`);
    expect(await codeErreur(agent, `SELECT * FROM t107_future`)).toBe('');
    // La lecture seule par défaut est contrôlée avant les droits (25006) : on la lève pour atteindre le droit manquant.
    const c = await agent.connect();
    try {
      await c.query(`SET default_transaction_read_only = off`);
      expect(await codeErreur(c, `INSERT INTO t107_future VALUES (2)`)).toBe('42501');
    } finally {
      c.release();
    }
    await base.pool.query(`DROP TABLE t107_future`);
  });

  it('plusieurs bases migrées en même temps (rôle partagé par tout le serveur Postgres) : aucune migration n’échoue', async () => {
    const bases = await Promise.all([1, 2, 3, 4].map(() => creerBaseJetable('t107c')));
    try {
      for (const b of bases) {
        const { rowCount } = await b.pool.query(`SELECT 1 FROM pg_roles WHERE rolname = $1`, [ROLE]);
        expect(rowCount).toBe(1);
      }
    } finally {
      await Promise.all(bases.map((b) => b.supprimer()));
    }
  });

  it('le serveur MCP, lancé avec DATABASE_URL du rôle, lit la ferme avec ses sept outils', async () => {
    const cles = { active: await genererCleSignature('cle-t107'), precedentes: [] };
    const ferme = await creerFerme(base.pool, 'Ferme Agent');
    const u = await creerUtilisateur(base.pool);
    await ajouterMembre(base.pool, u.id, ferme, { role: 'gerant' });
    await peuplerFerme(base.pool, ferme);
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, u.id, MAINTENANT);
    const dep = await sessionDepuisEnv({
      DATABASE_URL: urlAgent,
      JWT_CLES_PUBLIQUES: JSON.stringify(await jwksPublic(cles)),
      JWT_EMETTEUR: EMETTEUR,
      JWT_AUDIENCE: AUDIENCE,
      PLANIF_JETON: jeton,
      PLANIF_FERME_ID: ferme,
    });
    expect(dep).toBeDefined();
    if (dep === undefined) return;
    try {
      const [cote, coteServeur] = InMemoryTransport.createLinkedPair();
      await creerServeur({ ...dep, maintenant: () => MAINTENANT }).connect(coteServeur);
      const client = new ClientMcp({ name: 'test', version: '0.0.0' });
      await client.connect(cote);
      const appels: [string, Record<string, unknown>][] = [
        ['plan_de_la_ferme', {}],
        ['series', {}],
        ['travaux_du_jour', { date: '2026-08-05' }],
        ['recoltes', { du: '2026-09-01', au: '2026-10-31' }],
        ['traitements_en_cours', { date: '2026-10-10' }],
        ['vannes', {}],
        ['trouver_emplacement', { texte: 'T2-P03' }],
      ];
      for (const [nom, args] of appels) {
        const r = (await client.callTool({ name: nom, arguments: args })) as { isError?: boolean; content?: { text?: string }[] };
        expect(r.isError === true, `${nom} : ${(r.content ?? []).map((c) => c.text).join(' ')}`).toBe(false);
      }
      const plan = (await client.callTool({ name: 'plan_de_la_ferme', arguments: {} })) as { structuredContent?: { lignes: unknown[] } };
      expect(plan.structuredContent?.lignes.length).toBeGreaterThan(0);
    } finally {
      await dep.pool.end();
    }
  });

  it('l’URL de la base de référence n’est pas celle du rôle (le test ne triche pas avec le compte administrateur)', () => {
    expect(new URL(urlAgent).username).toBe(ROLE);
    expect(new URL(URL_BASE).username).not.toBe(ROLE);
  });
});
