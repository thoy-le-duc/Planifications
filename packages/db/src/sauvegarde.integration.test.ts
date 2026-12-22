/**
 * T123 : essai de restauration et échecs de la sauvegarde, contre un vrai Postgres et un faux
 * serveur S3 local. Contrat : scripts/sauvegarde/CONTRAT.md. Données fictives seulement.
 *
 * DATABASE_URL : comme les autres tests d'intégration (CREATEDB). Sans elle, échec en CI, sauté en
 * local avec un avertissement. Outils demandés : age, age-keygen, pg_dump (version du serveur au
 * moins), pg_restore : absents, le test échoue et les nomme.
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
import type { FauxS3, Resultat } from './test/sauvegarde.ts';

const URL_BASE = process.env.DATABASE_URL ?? '';
const EN_CI = (process.env.CI ?? '') !== '' && process.env.CI !== 'false';
const PG_BIN = process.env.PG_BIN ?? '';
const NOM_SAUVEGARDE = /^planif-\d{8}T\d{6}Z\.dump\.age$/;

if (URL_BASE === '') {
  if (EN_CI) {
    it('T123 : DATABASE_URL est obligatoire en CI', () => {
      throw new Error('DATABASE_URL absente : l’essai de restauration ne doit pas être sauté en CI.');
    });
  } else {
    console.warn('T123 : DATABASE_URL absente, essai de restauration SAUTÉ.');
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

function adresse(base: string): string {
  const url = new URL(URL_BASE);
  url.pathname = `/${base}`;
  return url.toString();
}

const bases: string[] = [];
async function creerBase(): Promise<string> {
  const nom = `t123_${randomBytes(6).toString('hex')}`;
  await sql(URL_BASE, `CREATE DATABASE ${nom}`);
  bases.push(nom);
  return adresse(nom);
}

/** Version majeure affichée par un outil ; 0 s'il manque. */
function version(commande: string): number {
  const resultat = spawnSync(commande, ['--version'], { encoding: 'utf8' });
  return resultat.status === 0 ? Number(/(\d+)\./.exec(resultat.stdout)?.[1] ?? '1') : 0;
}

async function tables(url: string): Promise<string[]> {
  const lignes = await sql<{ t: string }>(
    url,
    `SELECT format('%I.%I', schemaname, tablename) AS t FROM pg_tables
     WHERE schemaname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1`,
  );
  return lignes.map((l) => l.t);
}

/** Tout ce qui doit revenir à l'identique. */
async function photo(url: string): Promise<Record<string, unknown>> {
  const contenu: Record<string, unknown> = {};
  for (const table of await tables(url)) {
    contenu[table] = (
      await sql(url, `SELECT count(*)::int AS n, md5(coalesce(string_agg(x::text, E'\\n' ORDER BY x::text), '')) AS somme FROM ${table} AS x`)
    )[0];
  }
  const catalogue: Record<string, string> = {
    sequences: `SELECT schemaname, sequencename, last_value::text FROM pg_sequences ORDER BY 1, 2`,
    vues: `SELECT schemaname, viewname, definition FROM pg_views WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY 1, 2`,
    contraintes: `SELECT conrelid::regclass::text AS t, conname, pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid <> 0 AND connamespace::regnamespace::text NOT IN ('pg_catalog','information_schema') ORDER BY 1, 2`,
    index: `SELECT schemaname, indexname, indexdef FROM pg_indexes WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY 1, 2`,
    declencheurs: `SELECT tgrelid::regclass::text AS t, tgname, tgenabled FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1, 2`,
    regles: `SELECT * FROM pg_policies ORDER BY schemaname, tablename, policyname`,
    publication: `SELECT pubname, schemaname, tablename FROM pg_publication_tables ORDER BY 1, 2, 3`,
    droits: `SELECT schemaname, tablename, has_table_privilege('agent_lecture', format('%I.%I', schemaname, tablename), 'SELECT') AS lit FROM pg_tables WHERE schemaname = 'public' ORDER BY 1, 2`,
  };
  for (const [cle, requete] of Object.entries(catalogue)) contenu[cle] = await sql(url, requete);
  return contenu;
}

describe.skipIf(URL_BASE === '')('T123 : sauvegarde et restauration', () => {
  let dossier = '';
  let source = '';
  let clePublique = '';
  let identite = '';
  let cleSecrete = '';
  let autreIdentite = '';
  let faux: FauxS3;

  function paire(nom: string): { fichier: string; publique: string; secrete: string } {
    const fichier = join(dossier, nom);
    const cree = spawnSync('age-keygen', ['-o', fichier], { encoding: 'utf8' });
    if (cree.status !== 0) throw new Error('age-keygen absent ou en échec : installer « age ».');
    const contenu = readFileSync(fichier, 'utf8');
    return {
      fichier,
      publique: /public key: (age1\w+)/.exec(contenu)?.[1] ?? '',
      secrete: /^AGE-SECRET-KEY-\w+$/m.exec(contenu)?.[0] ?? '',
    };
  }

  beforeAll(async () => {
    const serveur = Math.floor(
      Number((await sql<{ server_version_num: string }>(URL_BASE, 'SHOW server_version_num'))[0]?.server_version_num) / 10_000,
    );
    const pgDump = version(PG_BIN === '' ? 'pg_dump' : join(PG_BIN, 'pg_dump'));
    const manques = [
      ...['age', 'age-keygen'].filter((c) => version(c) === 0),
      ...(pgDump < serveur ? [`pg_dump ${String(serveur)} ou plus (trouvé : ${String(pgDump)}, voir PG_BIN)`] : []),
    ];
    if (manques.length > 0) throw new Error(`T123 : outils manquants : ${manques.join(', ')}. bash scripts/sauvegarde/installer-outils.sh`);

    dossier = mkdtempSync(join(tmpdir(), 't123-'));
    const theo = paire('identite.txt');
    ({ fichier: identite, publique: clePublique, secrete: cleSecrete } = theo);
    autreIdentite = paire('autre.txt').fichier;

    source = await creerBase();
    await appliquerMigrations(source);
    // Données fictives : deux fermes, accents, apostrophes, valeurs nulles, jsonb, schéma hors public.
    await sql(
      source,
      `INSERT INTO ferme (id, nom, fuseau_horaire, position, supprime_le) VALUES
        ($1, 'Ferme d’essai « Les Pêchers » — Noël, l''été', 'Europe/Paris', NULL, NULL),
        ($2, E'Autre ferme\tà tabulation\net retour \\\\ ligne', 'Europe/Paris', '{"latitude": 43.5, "longitude": 1.25}', now())`,
      [randomUUID(), randomUUID()],
    );
    await sql(source, `INSERT INTO securite.demande_ip (id, ip, action) VALUES ($1, '192.0.2.1', 'code')`, [randomUUID()]);
    await sql(source, `CREATE TABLE essai_t123 (id serial PRIMARY KEY, libelle text, quantite numeric(12,3))`);
    await sql(source, `INSERT INTO essai_t123 (libelle, quantite) VALUES ('Fraisiers à œil', 12.500), (NULL, NULL), ('', 0), ('supprimée', 1)`);
    await sql(source, `DELETE FROM essai_t123 WHERE libelle = 'supprimée'`);
    // La production est lue, jamais écrite : toute écriture du script échouerait ici.
    await sql(URL_BASE, `ALTER DATABASE ${bases[0] ?? ''} SET default_transaction_read_only = on`);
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

  /** Aucune valeur secrète dans la sortie. */
  function discret({ sortie }: Resultat, env: NodeJS.ProcessEnv): void {
    for (const nom of ['DATABASE_URL_PRODUCTION', 'SAUVEGARDE_S3_CLE_SECRETE', 'SAUVEGARDE_S3_CLE_ID']) {
      const valeur = env[nom] ?? '';
      expect(valeur).not.toBe('');
      expect(sortie, nom).not.toContain(valeur);
    }
    expect(sortie).not.toContain(cleSecrete);
  }

  const restaurer = (fichier: string, cle: string, cible: string, autres: NodeJS.ProcessEnv = {}): Promise<Resultat> =>
    lancer(RESTAURER, { DATABASE_URL_RESTAURATION: cible, PG_BIN, ...autres }, [fichier, cle]);

  /** Une sauvegarde réussie, rangée dans un fichier local. */
  async function copie(): Promise<{ fichier: string; octets: Buffer; resultat: Resultat }> {
    const resultat = await lancer(SAUVEGARDER, reglages());
    expect(resultat.code, resultat.sortie).toBe(0);
    const [nom = ''] = [...faux.objets.keys()];
    const octets = faux.objets.get(nom) ?? Buffer.alloc(0);
    const fichier = join(dossier, `${randomUUID()}-${nom}`);
    writeFileSync(fichier, octets);
    return { fichier, octets, resultat };
  }

  it('une nuit réussie : un seul fichier, chiffré, taille vérifiée, rien en clair ni d’affiché', async () => {
    const { octets, resultat } = await copie();
    const [nom = ''] = [...faux.objets.keys()];
    expect(nom).toMatch(NOM_SAUVEGARDE);
    // T123b : la copie, puis son petit fichier de comptage, rien d'autre.
    expect([...faux.objets.keys()]).toEqual([nom, `${nom}.lignes`]);
    expect(octets.subarray(0, 22).toString('latin1')).toBe('age-encryption.org/v1\n');
    for (const clair of ['PGDMP', 'demande_ip', 'Les Pêchers']) expect(octets.includes(clair)).toBe(false);
    expect(faux.refus).toEqual([]);
    expect(faux.journal.indexOf(`HEAD ${nom}`)).toBeGreaterThan(faux.journal.indexOf(`PUT ${nom}`));
    expect(resultat.restes).toEqual([]);
    expect(resultat.sortie).not.toContain(AUCUNE);
    discret(resultat, reglages());
  }, 120_000);

  it('aller-retour : la base restaurée a les mêmes tables, lignes, contenu, séquences et droits', async () => {
    const { fichier } = await copie();
    const cible = await creerBase();
    const resultat = await restaurer(fichier, identite, cible);
    expect(resultat.code, resultat.sortie).toBe(0);
    const avant = await photo(source);
    expect(avant['public.ferme']).toMatchObject({ n: 2 });
    expect(avant['public.essai_t123']).toMatchObject({ n: 3 });
    expect(await photo(cible)).toEqual(avant);
    // La séquence continue après la ligne supprimée.
    expect(await sql(cible, `INSERT INTO essai_t123 (libelle) VALUES ('suivante') RETURNING id`)).toEqual([{ id: 5 }]);
    expect(resultat.restes).toEqual([]);
    expect(resultat.sortie).not.toContain(cleSecrete);
  }, 120_000);

  it.each([
    ['un octet modifié à la fin', (o: Buffer) => Buffer.concat([o.subarray(0, -5), Buffer.from([(o.at(-5) ?? 0) ^ 1]), o.subarray(-4)])],
    ['un octet modifié au milieu', (o: Buffer) => {
      const c = Buffer.from(o);
      const i = Math.floor(c.length / 2);
      c[i] = (c[i] ?? 0) ^ 1;
      return c;
    }],
    ['un fichier tronqué', (o: Buffer) => o.subarray(0, o.length - 100)],
    ['des octets ajoutés', (o: Buffer) => Buffer.concat([o, Buffer.from('en plus')])],
    ['un fichier non chiffré', () => Buffer.from('CREATE TABLE intrus (id int);\n')],
    ['un fichier vide', () => Buffer.alloc(0)],
  ])('copie abîmée (%s) : refusée, la base cible reste vide', async (_, abimer) => {
    const { octets } = await copie();
    const fichier = join(dossier, `${randomUUID()}.dump.age`);
    writeFileSync(fichier, abimer(octets));
    const cible = await creerBase();
    const resultat = await restaurer(fichier, identite, cible);
    expect(resultat.code).not.toBe(0);
    expect(await tables(cible)).toEqual([]);
    expect(resultat.restes).toEqual([]);
    expect(resultat.sortie).not.toContain(cleSecrete);
  }, 120_000);

  it('mauvaise clé privée : refusée, la base cible reste vide', async () => {
    const { fichier } = await copie();
    const cible = await creerBase();
    expect((await restaurer(fichier, autreIdentite, cible)).code).not.toBe(0);
    expect(await tables(cible)).toEqual([]);
  }, 120_000);

  it('restaurer refuse une base non vide, et n’écrit jamais ailleurs que DATABASE_URL_RESTAURATION', async () => {
    const { fichier } = await copie();
    const occupee = await creerBase();
    await sql(occupee, `CREATE TABLE deja_la (id int); INSERT INTO deja_la VALUES (1)`);
    expect((await restaurer(fichier, identite, occupee)).code).not.toBe(0);
    expect(await tables(occupee)).toEqual(['public.deja_la']);

    const vide = await creerBase();
    const sansCible = await lancer(RESTAURER, { DATABASE_URL: vide, DATABASE_URL_PRODUCTION: vide, PG_BIN }, [fichier, identite]);
    expect(sansCible.code).not.toBe(0);
    expect(sansCible.sortie).toContain('DATABASE_URL_RESTAURATION');
    expect(await tables(vide)).toEqual([]);
  }, 120_000);

  /** Dix sauvegardes de 2025 et des fichiers étrangers. */
  const anciennes = Array.from({ length: 10 }, (_, i) => `planif-202501${String(i + 1).padStart(2, '0')}T020000Z.dump.age`);
  const etrangers = ['notes.txt', 'planif-20240101T020000Z.dump.age.bak'];
  const garnir = (): void => {
    for (const nom of [...anciennes, ...etrangers]) faux.objets.set(nom, Buffer.from('ancienne'));
  };

  it('après une copie réussie : efface les vieilles au-delà des 7 dernières, rien d’étranger', async () => {
    garnir();
    const resultat = await lancer(SAUVEGARDER, reglages());
    expect(resultat.code, resultat.sortie).toBe(0);
    const nouvelle = [...faux.objets.keys()].filter((n) => NOM_SAUVEGARDE.test(n) && !anciennes.includes(n));
    expect(nouvelle).toHaveLength(1);
    expect([...faux.objets.keys()].sort()).toEqual([...anciennes.slice(4), ...etrangers, ...nouvelle, ...nouvelle.map((n) => `${n}.lignes`)].sort());
    const premier = faux.journal.findIndex((l) => l.startsWith('DELETE '));
    expect(premier).toBeGreaterThan(faux.journal.indexOf(`HEAD ${nouvelle[0] ?? ''}`));
  }, 120_000);

  /** Échec : rouge, discret, sans reste, et aucune ancienne sauvegarde touchée. */
  async function echec(env: NodeJS.ProcessEnv): Promise<Resultat> {
    garnir();
    const resultat = await lancer(SAUVEGARDER, env);
    expect(resultat.code, resultat.sortie).not.toBe(0);
    expect([...faux.objets.keys()].sort()).toEqual([...anciennes, ...etrangers].sort());
    expect(resultat.restes).toEqual([]);
    discret(resultat, env);
    return resultat;
  }

  it('envoi refusé par le stockage : rouge, rien n’est effacé', async () => {
    faux.panne = 'envoi';
    await echec(reglages());
    expect(faux.journal.some((l) => l.startsWith('PUT '))).toBe(true);
  }, 120_000);

  it('clé de stockage refusée : rouge, rien n’est effacé', async () => {
    await echec(reglages({ SAUVEGARDE_S3_CLE_SECRETE: `fausse-${randomUUID()}` }));
    expect(faux.refus.length).toBeGreaterThan(0);
  }, 120_000);

  it('stockage injoignable : rouge', async () => {
    await echec(reglages({ SAUVEGARDE_S3_ADRESSE: 'http://127.0.0.1:1' }));
  }, 120_000);

  it('taille relue différente : rouge, l’objet tronqué est effacé, et lui seul', async () => {
    faux.panne = 'taille';
    await echec(reglages());
    const envoye = faux.journal.find((l) => l.startsWith('PUT '))?.slice(4) ?? '';
    expect(faux.journal.filter((l) => l.startsWith('DELETE '))).toEqual([`DELETE ${envoye}`]);
  }, 120_000);

  it.each(['liste', 'effacement'] as const)('panne de %s au ménage : rouge, la nouvelle copie reste', async (panne) => {
    faux.panne = panne;
    garnir();
    const resultat = await lancer(SAUVEGARDER, reglages());
    expect(resultat.code).not.toBe(0);
    expect(faux.objets.size).toBe(anciennes.length + etrangers.length + 2); // la copie et son comptage (T123b)
    discret(resultat, reglages());
  }, 120_000);

  it('clé publique invalide : rouge, rien n’est envoyé', async () => {
    await echec(reglages({ SAUVEGARDE_CLE_PUBLIQUE: 'age1pasunecle' }));
    expect(faux.journal.filter((l) => l.startsWith('PUT '))).toEqual([]);
  }, 120_000);

  it('clé privée collée à la place de la publique : rouge, jamais affichée, rien n’est envoyé', async () => {
    await echec(reglages({ SAUVEGARDE_CLE_PUBLIQUE: cleSecrete }));
    expect(faux.journal.filter((l) => l.startsWith('PUT '))).toEqual([]);
  }, 120_000);

  it('base sans aucune table (copie vide, mauvaise adresse) : rouge, rien n’est envoyé', async () => {
    await echec(reglages({ DATABASE_URL_PRODUCTION: await creerBase() }));
    expect(faux.journal.filter((l) => l.startsWith('PUT '))).toEqual([]);
  }, 120_000);

  /** Dossier PG_BIN avec un faux pg_dump ; les autres outils restent les vrais. */
  function faussePgDump(corps: string): string {
    const bin = mkdtempSync(join(dossier, 'bin-'));
    writeFileSync(join(bin, 'pg_dump'), `#!/usr/bin/env bash\ncase "$*" in *--version*) echo "pg_dump (PostgreSQL) 99.0"; exit 0;; esac\n${corps}\n`);
    for (const outil of ['pg_restore', 'psql']) {
      writeFileSync(join(bin, outil), `#!/usr/bin/env bash\nexec ${PG_BIN === '' ? outil : join(PG_BIN, outil)} "$@"\n`);
      chmodSync(join(bin, outil), 0o755);
    }
    chmodSync(join(bin, 'pg_dump'), 0o755);
    return bin;
  }
  /** Écrit `texte` là où pg_dump écrirait (-f, --file ou la sortie standard). */
  const ECRIRE = (texte: string): string =>
    `f=/dev/stdout; while [ $# -gt 0 ]; do case "$1" in -f|--file) f="$2"; shift;; --file=*) f="\${1#--file=}";; -f?*) f="\${1#-f}";; esac; shift; done; printf '${texte}' > "$f"`;

  it.each([
    ['pg_dump échoue après avoir écrit un début de copie', `${ECRIRE('PGDMPdebut')}; exit 1`],
    ['pg_dump ne produit rien mais conclut bien', ECRIRE('')],
  ])('%s : rouge, rien n’est envoyé', async (_, corps) => {
    await echec(reglages({ PG_BIN: faussePgDump(corps) }));
    expect(faux.journal.filter((l) => l.startsWith('PUT '))).toEqual([]);
  }, 120_000);

  it.each([
    ['compte refusé', (u: URL) => u],
    ['hôte inconnu', (u: URL) => {
      u.hostname = 'hote-inconnu-t123.invalid';
      return u;
    }],
  ])('base injoignable (%s) : rouge, sans adresse, hôte, compte ni mot de passe', async (_, changer) => {
    const url = changer(new URL(source));
    url.username = `compte-${randomBytes(6).toString('hex')}`;
    url.password = `mdp-${randomBytes(6).toString('hex')}`;
    const resultat = await echec(reglages({ DATABASE_URL_PRODUCTION: url.toString() }));
    for (const morceau of [url.username, url.password, 'hote-inconnu-t123']) expect(resultat.sortie).not.toContain(morceau);
    expect(faux.journal.filter((l) => l.startsWith('PUT '))).toEqual([]);
  }, 120_000);
});
