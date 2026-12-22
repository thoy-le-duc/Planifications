/**
 * T123b : le comptage voyage à la fin du fichier chiffré (128 octets en clair, des nombres et rien
 * d'autre) ; la restauration le recalcule. Mêmes conditions que sauvegarde.integration.test.ts.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { appliquerMigrations } from './migrations.ts';
import { demarrerFauxS3, lancer, RESTAURER, SAUVEGARDER } from './test/sauvegarde.ts';
import type { FauxS3, Resultat } from './test/sauvegarde.ts';

const URL_BASE = process.env.DATABASE_URL ?? '';
const PG_BIN = process.env.PG_BIN ?? '';
const PIED = 128;

async function sql<T extends pg.QueryResultRow>(url: string, requete: string, valeurs: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query<T>(requete, valeurs)).rows;
  } finally {
    await client.end();
  }
}
const pied = (ferme: number, serie: number, evenement: number, emplacement: number): string =>
  `\n${`planif-lignes 1 ferme=${String(ferme)} serie=${String(serie)} evenement=${String(evenement)} emplacement=${String(emplacement)}`.padEnd(PIED - 2)}\n`;

describe.skipIf(URL_BASE === '')('T123b : comptage gardé avec la copie', () => {
  const bases: string[] = [];
  let dossier = '';
  let source = '';
  let identite = '';
  let clePublique = '';
  let faux: FauxS3;

  async function creerBase(): Promise<string> {
    const nom = `t123b_${randomBytes(6).toString('hex')}`;
    await sql(URL_BASE, `CREATE DATABASE ${nom}`);
    bases.push(nom);
    const url = new URL(URL_BASE);
    url.pathname = `/${nom}`;
    return url.toString();
  }
  beforeAll(async () => {
    dossier = mkdtempSync(join(tmpdir(), 't123b-'));
    identite = join(dossier, 'identite.txt');
    expect(spawnSync('age-keygen', ['-o', identite]).status, 'age-keygen').toBe(0);
    clePublique = spawnSync('age-keygen', ['-y', identite], { encoding: 'utf8' }).stdout.trim();
    source = await creerBase();
    await appliquerMigrations(source);
    const [ferme, zone] = [randomUUID(), randomUUID()];
    await sql(source, `INSERT INTO ferme (id, nom, fuseau_horaire) VALUES ($1, E'Deux\\nlignes', 'Europe/Paris'), ($2, E'\\\\.', 'Europe/Paris')`, [ferme, randomUUID()]);
    await sql(source, `INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, 'Z', 'hors_sol')`, [zone, ferme]);
    for (const code of ['A', 'B', 'C']) {
      await sql(source, `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du) VALUES ($1, $2, $3, $4, 'planche', 20, '2025-01-01')`, [randomUUID(), ferme, zone, code]);
    }
  }, 120_000);
  afterAll(async () => {
    for (const base of bases) await sql(URL_BASE, `DROP DATABASE IF EXISTS ${base} WITH (FORCE)`);
    if (dossier !== '') rmSync(dossier, { recursive: true, force: true });
  }, 60_000);
  beforeEach(async () => {
    faux = await demarrerFauxS3();
  });
  afterEach(async () => {
    await faux.fermer();
  });

  const sauvegarder = (): Promise<Resultat> =>
    lancer(SAUVEGARDER, { ...faux.reglages, DATABASE_URL_PRODUCTION: source, SAUVEGARDE_CLE_PUBLIQUE: clePublique, PG_BIN });
  const nomIlYa = (jours: number): string =>
    `planif-${new Date(Date.now() - jours * 86_400_000).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z.dump.age`;
  async function copie(): Promise<Buffer> {
    const resultat = await sauvegarder();
    expect(resultat.code, resultat.sortie).toBe(0);
    return [...faux.objets.values()].at(-1) ?? Buffer.alloc(0);
  }
  async function restaurer(octets: Buffer): Promise<{ resultat: Resultat; cible: string }> {
    const fichier = join(dossier, `${randomUUID()}.dump.age`);
    writeFileSync(fichier, octets);
    const cible = await creerBase();
    return { resultat: await lancer(RESTAURER, { DATABASE_URL_RESTAURATION: cible, PG_BIN }, [fichier, identite]), cible };
  }
  const vide = async (cible: string): Promise<boolean> =>
    (await sql(cible, `SELECT 1 FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')`)).length === 0;

  it('le fichier finit par le comptage exact, et par rien d’autre ; il se restaure et le dit', async () => {
    const octets = await copie();
    expect(octets.subarray(-PIED).toString('latin1')).toBe(pied(2, 0, 0, 3));
    const { resultat, cible } = await restaurer(octets);
    expect(resultat.code, resultat.sortie).toBe(0);
    expect(resultat.sortie).toMatch(/comptage.*conforme/i);
    expect(await sql(cible, `SELECT count(*)::int AS n FROM emplacement`)).toEqual([{ n: 3 }]);
  }, 60_000);

  it('comptage falsifié : la restauration le voit et refuse, la base reste vide', async () => {
    const octets = await copie();
    const { resultat, cible } = await restaurer(Buffer.concat([octets.subarray(0, -PIED), Buffer.from(pied(2, 500, 0, 3))]));
    expect(resultat.code).not.toBe(0);
    expect(resultat.sortie).toMatch(/comptage/i);
    expect(await vide(cible)).toBe(true);
  }, 60_000);

  it('comptage mal écrit : refusé', async () => {
    const octets = await copie();
    const { resultat, cible } = await restaurer(Buffer.concat([octets.subarray(0, -PIED), Buffer.from(pied(2, 0, 0, 3).replace('ferme=2', 'ferme=x'))]));
    expect(resultat.code).not.toBe(0);
    expect(await vide(cible)).toBe(true);
  }, 60_000);

  it('copie d’avant T123b, ou comptage retiré : restaurée, et le message le signale', async () => {
    const octets = await copie();
    const { resultat, cible } = await restaurer(octets.subarray(0, -PIED));
    expect(resultat.code, resultat.sortie).toBe(0);
    expect(resultat.sortie).toMatch(/sans comptage/i);
    expect(await sql(cible, `SELECT count(*)::int AS n FROM ferme`)).toEqual([{ n: 2 }]);
  }, 60_000);

  it('séries disparues depuis les nuits passées : copie gardée, rien d’effacé, rouge, la table est nommée', async () => {
    for (const j of [1, 2, 3, 4, 5, 6, 7, 40, 41]) faux.objets.set(nomIlYa(j), Buffer.concat([Buffer.alloc(500), Buffer.from(pied(2, 120, 0, 3))]));
    const resultat = await sauvegarder();
    expect(resultat.code).not.toBe(0);
    expect(resultat.sortie).toMatch(/serie : 120 → 0/);
    expect(resultat.sortie).toMatch(/perte de données/);
    expect(faux.journal.filter((l) => l.startsWith('DELETE '))).toEqual([]);
    expect(faux.objets.size).toBe(10);
  }, 60_000);

  it('anciennes copies sans comptage, même minuscules : vert, le ménage continue', async () => {
    for (const j of [1, 2, 3, 4, 5, 6, 7, 40, 41]) faux.objets.set(nomIlYa(j), Buffer.from(j === 1 ? '' : 'ancienne'));
    const resultat = await sauvegarder();
    expect(resultat.code, resultat.sortie).toBe(0);
    expect(faux.journal.filter((l) => l.startsWith('DELETE '))).toHaveLength(2);
  }, 60_000);
});
