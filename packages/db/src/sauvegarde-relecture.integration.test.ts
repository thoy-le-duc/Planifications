/**
 * T123, relecture : base vidée de ses données, copie qui a fondu, mot de passe jamais en argument,
 * serveur plus récent que l'outil. Mêmes conditions que sauvegarde.integration.test.ts (qui échoue en
 * CI sans DATABASE_URL) : ici, sauté sans elle.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { appliquerMigrations } from './migrations.ts';
import { AUCUNE, demarrerFauxS3, lancer, RESTAURER, SAUVEGARDER } from './test/sauvegarde.ts';
import type { FauxS3 } from './test/sauvegarde.ts';

const URL_BASE = process.env.DATABASE_URL ?? '';
const PG_BIN = process.env.PG_BIN ?? '';

async function sql(url: string, requete: string, valeurs: unknown[] = []): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(requete, valeurs);
  } finally {
    await client.end();
  }
}

describe.skipIf(URL_BASE === '')('T123 : relecture', () => {
  const bases: string[] = [];
  let dossier = '';
  let source = '';
  let videe = '';
  let identite = '';
  let clePublique = '';
  let faux: FauxS3;

  async function creerBase(): Promise<string> {
    const nom = `t123r_${randomBytes(6).toString('hex')}`;
    await sql(URL_BASE, `CREATE DATABASE ${nom}`);
    bases.push(nom);
    const url = new URL(URL_BASE);
    url.pathname = `/${nom}`;
    return url.toString();
  }

  beforeAll(async () => {
    dossier = mkdtempSync(join(tmpdir(), 't123r-'));
    identite = join(dossier, 'identite.txt');
    expect(spawnSync('age-keygen', ['-o', identite]).status, 'age-keygen').toBe(0);
    clePublique = spawnSync('age-keygen', ['-y', identite], { encoding: 'utf8' }).stdout.trim();
    source = await creerBase();
    videe = await creerBase();
    for (const base of [source, videe]) await appliquerMigrations(base);
    await sql(source, `INSERT INTO ferme (id, nom, fuseau_horaire) VALUES ($1, E'Ferme\\nfictive', 'Europe/Paris')`, [randomUUID()]);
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

  const reglages = (autres: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
    ...faux.reglages,
    DATABASE_URL_PRODUCTION: source,
    SAUVEGARDE_CLE_PUBLIQUE: clePublique,
    PG_BIN,
    ...autres,
  });
  const nomIlYa = (jours: number): string =>
    `planif-${new Date(Date.now() - jours * 86_400_000).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z.dump.age`;
  /** Des copies de 20 Mo : celle d'aujourd'hui en fera bien moins de la moitié. */
  function garnir(taille = 20_000_000): string[] {
    const noms = [1, 2, 3, 4, 5, 6, 7, 40, 41].map(nomIlYa);
    for (const nom of noms) faux.objets.set(nom, Buffer.alloc(taille));
    return noms;
  }
  const effacements = (): string[] => faux.journal.filter((l) => l.startsWith('DELETE '));

  it('base migrée mais sans aucune ferme : rouge, rien d’envoyé, rien d’effacé', async () => {
    garnir(10);
    const resultat = await lancer(SAUVEGARDER, reglages({ DATABASE_URL_PRODUCTION: videe }));
    expect(resultat.code).not.toBe(0);
    expect(resultat.sortie).toContain(AUCUNE);
    expect(resultat.sortie).toMatch(/aucune ferme/i);
    expect(faux.journal).toEqual([]);
  }, 60_000);

  it('copie de moins de la moitié de la précédente : envoyée et gardée, rien d’effacé, rouge et clair', async () => {
    const anciennes = garnir();
    const resultat = await lancer(SAUVEGARDER, reglages());
    expect(resultat.code).not.toBe(0);
    expect(resultat.sortie).toMatch(/moins de la moitié/);
    expect(resultat.sortie).toMatch(/perte de données/);
    expect(resultat.sortie).not.toContain(AUCUNE);
    expect(effacements()).toEqual([]);
    expect(faux.objets.size).toBe(anciennes.length + 2); // la copie et son comptage (T123b)
  }, 60_000);

  it('même baisse, déclarée voulue par le fichier témoin : vert, le ménage reprend', async () => {
    const anciennes = garnir();
    faux.objets.set(`planif-baisse-voulue-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}.txt`, Buffer.alloc(0));
    const resultat = await lancer(SAUVEGARDER, reglages());
    expect(resultat.code, resultat.sortie).toBe(0);
    // 8 plus récentes que lui, dont celle du jour : seules les deux de plus de 30 jours partent, hors 7 dernières.
    expect(effacements()).toEqual([`DELETE ${anciennes[8] ?? ''}`, `DELETE ${anciennes[7] ?? ''}`]);
  }, 60_000);

  /** Outils PostgreSQL qui notent leurs arguments et le mot de passe reçu, puis font le vrai travail. */
  function espions(journal: string): string {
    const bin = mkdtempSync(join(dossier, 'bin-'));
    for (const outil of ['pg_dump', 'pg_restore', 'psql']) {
      const vrai = PG_BIN === '' ? spawnSync('which', [outil], { encoding: 'utf8' }).stdout.trim() : join(PG_BIN, outil);
      writeFileSync(join(bin, outil), `#!/usr/bin/env bash\nprintf '%s|%s|%s\\n' ${outil} "\${PGPASSWORD:-}" "$*" >> '${journal}'\nexec '${vrai}' "$@"\n`);
      chmodSync(join(bin, outil), 0o755);
    }
    return bin;
  }

  it('mot de passe de la base : jamais en argument, transmis décodé, dans les deux scripts', async () => {
    const motDePasse = 'fictif:p@ss/é\\n%41 $x';
    const avec = (adresse: string): string => {
      const url = new URL(adresse);
      return `postgres://${url.username}:${encodeURIComponent(motDePasse)}@${url.host}${url.pathname}`;
    };
    const verifier = (journal: string, outils: readonly string[]): void => {
      const texte = readFileSync(journal, 'utf8');
      for (const outil of outils) expect(texte, outil).toContain(`${outil}|${motDePasse}|`);
      for (const ligne of texte.trim().split(/\n(?=(?:pg_dump|pg_restore|psql)\|)/)) {
        const argumentsVus = ligne.slice(ligne.startsWith('psql|') || ligne.startsWith('pg_') ? ligne.indexOf('|', ligne.indexOf('|') + 1) : 0);
        expect(argumentsVus).not.toContain(motDePasse);
        expect(argumentsVus).not.toContain(encodeURIComponent(motDePasse));
      }
    };
    // Postgres des tests : l'authentification vérifie ou non ce mot de passe ; on ne lit que le journal.
    const journalCopie = join(dossier, 'copie.log');
    await lancer(SAUVEGARDER, reglages({ DATABASE_URL_PRODUCTION: avec(source), PG_BIN: espions(journalCopie) }));
    verifier(journalCopie, ['pg_dump']);

    const copie = await lancer(SAUVEGARDER, reglages());
    expect(copie.code, copie.sortie).toBe(0);
    const fichier = join(dossier, 'copie.dump.age');
    writeFileSync(fichier, [...faux.objets].filter(([nom]) => nom.endsWith('.age')).at(-1)?.[1] ?? '');
    const journalRetour = join(dossier, 'retour.log');
    await lancer(RESTAURER, { DATABASE_URL_RESTAURATION: avec(await creerBase()), PG_BIN: espions(journalRetour) }, [fichier, identite]);
    verifier(journalRetour, ['psql']);
  }, 120_000);

  it.each(['host=127.0.0.1 password=fictif', 'postgres://u@127.0.0.1/b?password=fictif', 'adresse'])(
    'adresse qui n’est pas une URL, ou mot de passe ailleurs qu’à sa place (%s) : refusée sans l’afficher',
    async (adresse) => {
      const copie = await lancer(SAUVEGARDER, reglages({ DATABASE_URL_PRODUCTION: adresse }));
      expect(copie.code).not.toBe(0);
      expect(copie.sortie).toMatch(/DATABASE_URL_PRODUCTION mal formée/);
      const retour = await lancer(RESTAURER, { DATABASE_URL_RESTAURATION: adresse, PG_BIN }, [identite, identite]);
      expect(retour.code).not.toBe(0);
      expect(retour.sortie).toMatch(/DATABASE_URL_RESTAURATION mal formée/);
      for (const { sortie } of [copie, retour]) expect(sortie).not.toContain('fictif');
    },
    60_000,
  );

  it('serveur passé à une version de Postgres plus récente que pg_dump : rouge, et le message dit quoi faire', async () => {
    const bin = espions(join(dossier, 'version.log'));
    writeFileSync(
      join(bin, 'pg_dump'),
      `#!/usr/bin/env bash\necho 'pg_dump: error: aborting because of server version mismatch' >&2\necho 'pg_dump: detail: server version: 18.1; pg_dump version: 17.7' >&2\nexit 1\n`,
    );
    const resultat = await lancer(SAUVEGARDER, reglages({ PG_BIN: bin }));
    expect(resultat.code).not.toBe(0);
    expect(resultat.sortie).toMatch(/PostgreSQL 18\.1/);
    expect(resultat.sortie).toMatch(/installer-outils\.sh/);
    expect(resultat.sortie).toMatch(/demander à Claude/);
  }, 60_000);
});
