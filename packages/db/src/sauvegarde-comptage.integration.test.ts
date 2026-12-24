/**
 * T123b : le comptage est rangé dans un petit fichier voisin, `<copie>.lignes` (des nombres et rien
 * d'autre) ; la copie reste un fichier `age` ordinaire. La restauration recompte et compare. Mêmes conditions que sauvegarde.integration.test.ts.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { appliquerMigrations } from './migrations.ts';
import { demarrerFauxS3, lancer, RESTAURER, SAUVEGARDER } from './test/sauvegarde.ts';
import type { FauxS3, Resultat } from './test/sauvegarde.ts';

const URL_BASE = process.env.DATABASE_URL ?? '';
const PG_BIN = process.env.PG_BIN ?? '';

async function sql<T extends pg.QueryResultRow>(url: string, requete: string, valeurs: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query<T>(requete, valeurs)).rows;
  } finally {
    await client.end();
  }
}
const comptage = (ferme: number, serie: number, evenement: number, emplacement: number): Buffer =>
  Buffer.from(`planif-lignes 1 ferme=${String(ferme)} serie=${String(serie)} evenement=${String(evenement)} emplacement=${String(emplacement)}\n`);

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
  async function copie(): Promise<{ octets: Buffer; lignes: Buffer }> {
    const resultat = await sauvegarder();
    expect(resultat.code, resultat.sortie).toBe(0);
    const [nom = ''] = [...faux.objets.keys()];
    return { octets: faux.objets.get(nom) ?? Buffer.alloc(0), lignes: faux.objets.get(`${nom}.lignes`) ?? Buffer.alloc(0) };
  }
  async function restaurer(octets: Buffer, lignes: Buffer | null): Promise<{ resultat: Resultat; fermes: number }> {
    const fichier = join(dossier, `${randomUUID()}.dump.age`);
    writeFileSync(fichier, octets);
    if (lignes !== null) writeFileSync(`${fichier}.lignes`, lignes);
    const cible = await creerBase();
    const resultat = await lancer(RESTAURER, { DATABASE_URL_RESTAURATION: cible, PG_BIN }, [fichier, identite]);
    const [ligne] = resultat.code === 0 ? await sql<{ n: number }>(cible, `SELECT count(*)::int AS n FROM ferme`) : [];
    return { resultat, fermes: ligne?.n ?? 0 };
  }
  /** Neuf copies anciennes, dont deux de plus de 30 jours (les deux dernières de la liste). */
  const AGES = [1, 2, 3, 4, 5, 6, 7, 40, 41];
  function garnir(lignes: Buffer | null): string[] {
    const noms = AGES.map(nomIlYa);
    for (const nom of noms) {
      faux.objets.set(nom, Buffer.alloc(500));
      if (lignes !== null) faux.objets.set(`${nom}.lignes`, lignes);
    }
    return noms;
  }
  const effaces = (): string[] => faux.journal.filter((l) => l.startsWith('DELETE ')).map((l) => l.slice(7));

  it('le fichier voisin porte le comptage exact, envoyé après la copie vérifiée, puis relu', async () => {
    const { lignes } = await copie();
    expect(lignes.toString()).toBe(comptage(2, 0, 0, 3).toString());
    const [nom = ''] = [...faux.objets.keys()];
    const rangs = [`PUT ${nom}`, `HEAD ${nom}`, `PUT ${nom}.lignes`, `GET ${nom}.lignes`, 'LISTE'].map((l) => faux.journal.indexOf(l));
    expect(rangs).not.toContain(-1);
    expect(rangs).toEqual([...rangs].sort((a, b) => a - b));
  }, 60_000);

  it('la copie est un fichier age ordinaire : « age » puis « pg_restore » suffisent, sans nos scripts ni les rôles', async () => {
    const { octets } = await copie();
    const [chiffre, clair] = [join(dossier, 'secours.dump.age'), join(dossier, 'secours.dump')];
    writeFileSync(chiffre, octets);
    expect(spawnSync('age', ['--decrypt', '-i', identite, '-o', clair, chiffre]).status).toBe(0);
    const cible = await creerBase();
    const outil = PG_BIN === '' ? 'pg_restore' : join(PG_BIN, 'pg_restore');
    const retour = spawnSync(outil, ['--no-owner', '--no-privileges', '--single-transaction', '--exit-on-error', `--dbname=${cible}`, clair], { encoding: 'utf8' });
    expect(retour.status, retour.stderr).toBe(0);
    expect(await sql(cible, `SELECT count(*)::int AS n FROM emplacement`)).toEqual([{ n: 3 }]);
    const guide = readFileSync(new URL('../../../docs/mise-en-ligne.md', import.meta.url), 'utf8');
    expect(guide).toMatch(/age --decrypt -i \S+ -o copie\.dump \S+/);
    expect(guide).toContain('pg_restore" --no-owner --no-privileges --single-transaction --exit-on-error --dbname="$DATABASE_URL_RESTAURATION" copie.dump');
  }, 60_000);

  it('restauration avec le bon comptage : conforme', async () => {
    const { octets, lignes } = await copie();
    const { resultat, fermes } = await restaurer(octets, lignes);
    expect(resultat.code, resultat.sortie).toBe(0);
    expect(resultat.sortie).toMatch(/comptage conforme/i);
    expect(fermes).toBe(2);
  }, 60_000);

  it.each([
    ['falsifié', comptage(2, 500, 0, 3), /ATTENTION.*comptage.*ne correspond pas/i],
    ['absent', null, /sans comptage/i],
    ['illisible', Buffer.from('ferme=x\0'), /comptage illisible/i],
    ['vide', Buffer.alloc(0), /comptage illisible/i],
  ])('comptage %s : signalé, mais la copie, intacte, est restaurée', async (_, lignes, attendu) => {
    const { octets } = await copie();
    const { resultat, fermes } = await restaurer(octets, lignes);
    expect(resultat.code, resultat.sortie).toBe(0);
    expect(resultat.sortie).toMatch(attendu);
    expect(resultat.sortie).not.toMatch(/conforme/i);
    expect(fermes).toBe(2);
  }, 60_000);

  it('séries disparues : copie gardée, rien d’effacé, rouge ; la table et le pourcentage, jamais les nombres', async () => {
    garnir(comptage(2, 137, 0, 3));
    const resultat = await sauvegarder();
    expect(resultat.code).not.toBe(0);
    expect(resultat.sortie).toMatch(/serie : -100 %/);
    expect(resultat.sortie).toMatch(/perte de données/);
    // Le nom de la copie (horodaté) et sa taille changent à chaque lancement et peuvent contenir « 137 »
    // (planif-…T013715Z) : retirés avant de chercher le nombre de lignes dans tout le reste.
    const sansHeureNiTaille = resultat.sortie
      .replace(/planif-\d{8}T\d{6}Z\.dump\.age/g, 'COPIE')
      .replace(/\d+ octets chiffrés/g, 'TAILLE');
    expect(sansHeureNiTaille).not.toContain('137');
    expect(effaces()).toEqual([]);
    expect([...faux.objets.keys()].filter((n) => n.endsWith('.age'))).toHaveLength(AGES.length + 1);
  }, 60_000);

  it('ménage : un comptage part avec sa copie, et après elle', async () => {
    const noms = garnir(comptage(2, 0, 0, 3));
    const resultat = await sauvegarder();
    expect(resultat.code, resultat.sortie).toBe(0);
    const [a, b] = [noms[8] ?? '', noms[7] ?? ''];
    expect(effaces()).toEqual([a, b, `${a}.lignes`, `${b}.lignes`]);
  }, 60_000);

  it('copies sans fichier voisin (d’avant, ou envoi coupé entre les deux) : vert, le ménage continue', async () => {
    const noms = garnir(null);
    const resultat = await sauvegarder();
    expect(resultat.code, resultat.sortie).toBe(0);
    expect(effaces()).toEqual([noms[8], noms[7]]);
  }, 60_000);

  it('orphelins : jamais comptés comme des sauvegardes ; effacés passé 30 jours, laissés avant', async () => {
    const orphelins = [10, 11, 12, 13, 14, 15, 16, 50].map((j) => `${nomIlYa(j)}.lignes`);
    for (const nom of orphelins) faux.objets.set(nom, comptage(9, 999, 999, 999));
    const vieilles = [60, 61, 62, 63, 64, 65].map(nomIlYa);
    for (const nom of vieilles) faux.objets.set(nom, Buffer.alloc(500));
    const resultat = await sauvegarder();
    expect(resultat.code, resultat.sortie).toBe(0);
    // Sept copies en tout : aucune ne part, malgré huit orphelins plus récents.
    expect(effaces()).toEqual([orphelins[7]]);
  }, 60_000);

  it('comptage illisible chez le stockage : ignoré et signalé, sans bloquer', async () => {
    const noms = garnir(comptage(2, 0, 0, 3));
    faux.objets.set(`${noms[0] ?? ''}.lignes`, Buffer.from('n’importe quoi'));
    const resultat = await sauvegarder();
    expect(resultat.code, resultat.sortie).toBe(0);
    expect(resultat.sortie).toMatch(/comptage illisible/i);
  }, 60_000);

  it('envoi du comptage raté : rouge et clair, la copie du jour reste, rien n’est effacé', async () => {
    garnir(comptage(2, 0, 0, 3));
    const ranger = faux.objets.set.bind(faux.objets);
    faux.objets.set = (nom, octets) => (nom.endsWith('.lignes') ? faux.objets : ranger(nom, octets));
    const resultat = await sauvegarder();
    expect(resultat.code).not.toBe(0);
    expect(resultat.sortie).toMatch(/Sauvegarde du jour faite.*comptage/);
    expect(effaces()).toEqual([]);
    expect([...faux.objets.keys()].filter((n) => n.endsWith('.age'))).toHaveLength(AGES.length + 1);
  }, 60_000);
});
