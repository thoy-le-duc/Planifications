/**
 * Tests d'acceptation T192 — scripts/journal-ci.sh <run_id> [job_id] : lecture seule des journaux
 * de la CI par `gh api` (GET), sur ce seul dépôt, sortie bornée à 200 lignes et 20 000 caractères.
 * Un faux `gh`, placé en tête du PATH, note ses arguments : aucun appel réseau.
 *
 * Emplacement : `apps/web/scripts/`, comme verrou-e2e.test.ts (`scripts/` n'est pas collecté).
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SCRIPT = join(RACINE, 'scripts', 'journal-ci.sh');

let dossier: string;

beforeEach(() => {
  dossier = mkdtempSync(join(tmpdir(), 'journal-ci-'));
  writeFileSync(join(dossier, 'gh'), '#!/usr/bin/env bash\nprintf \'%s\\n\' "$*" >> "$(dirname "$0")/appels"\ncat "$(dirname "$0")/reponse"\n');
  chmodSync(join(dossier, 'gh'), 0o755);
  writeFileSync(join(dossier, 'reponse'), '');
});

afterEach(() => {
  rmSync(dossier, { recursive: true, force: true });
});

function lancer(args: string[], reponse = '') {
  writeFileSync(join(dossier, 'reponse'), reponse);
  return spawnSync('bash', [SCRIPT, ...args], {
    env: { ...process.env, PATH: `${dossier}${delimiter}${process.env.PATH ?? ''}` },
    encoding: 'utf8',
    timeout: 60_000,
  });
}

const appels = (): string[] => {
  const chemin = join(dossier, 'appels');
  return existsSync(chemin) ? readFileSync(chemin, 'utf8').trim().split('\n') : [];
};

const horodate = (i: number, texte: string): string => `2027-01-01T08:00:${String(i % 60).padStart(2, '0')}.1234567Z ${texte}`;

describe('T192 : scripts/journal-ci.sh', () => {
  it.each([
    [[]],
    [['abc']],
    [['12; rm -rf /']],
    [['-1']],
    [['--method=DELETE']],
    [['12', 'x']],
    [['12', '34/../../..']],
    [['12', '34\n56']],
    [['12', '']],
    [['12', '34', '56']],
  ])('refuse %j sans rien demander à GitHub', (args) => {
    const r = lancer(args);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('usage');
    expect(appels()).toEqual([]);
  });

  it('sans job : une lecture (GET) des jobs du run, toutes tentatives, sur ce seul dépôt', () => {
    const r = lancer(['53023635865'], '164 e2e (part 4/4) failure\n');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('164 e2e (part 4/4) failure');
    expect(appels()).toHaveLength(1);
    expect(appels()[0]).toMatch(/^api -X GET repos\/thoy-le-duc\/Planifications\/actions\/runs\/53023635865\/jobs\?filter=all/);
  });

  it('sans job en échec : le dit', () => {
    expect(lancer(['12']).stdout).toContain('aucun job');
  });

  it('avec un job : lit son journal (GET) et retire les horodatages', () => {
    const r = lancer(['12', '34'], `\uFEFF${horodate(1, 'bonjour')}\r\n${horodate(2, '\u001b[31mError: raté\u001b[0m')}\r\n`);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('bonjour\nError: raté\n');
    expect(appels()).toEqual(['api -X GET repos/thoy-le-duc/Planifications/actions/jobs/34/logs']);
  });

  it('grand journal : borné, garde la fin et les lignes d’erreur du début avec leur voisinage', () => {
    const lignes = Array.from({ length: 5000 }, (_, i) => horodate(i, `ligne ${String(i)} ${'x'.repeat(40)}`));
    lignes[100] = horodate(100, '  ✘  12 [telephone] › traitement.e2e.ts › affiche en moins de 300 ms');
    lignes[102] = horodate(102, 'relevé : médiane 412 ms');
    lignes[900] = horodate(900, '##[error]Process completed with exit code 1.');
    const r = lancer(['12', '34'], lignes.join('\n'));
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('traitement.e2e.ts');
    expect(r.stdout).toContain('médiane 412 ms');
    expect(r.stdout).toContain('##[error]');
    expect(r.stdout).toContain('ligne 4999 ');
    expect(r.stdout).toContain('[...]');
    expect(r.stdout.split('\n').length).toBeLessThanOrEqual(201);
    expect(r.stdout.length).toBeLessThanOrEqual(20_000);
  });

  it('pire cas (lignes immenses, erreurs partout) : toujours borné', () => {
    const lignes = Array.from({ length: 3000 }, (_, i) => horodate(i, i % 13 === 0 ? `Error: ${'é'.repeat(5000)}` : 'y'.repeat(i % 2 === 0 ? 3000 : 1)));
    const r = lancer(['12', '34'], lignes.join('\n'));
    expect(r.status).toBe(0);
    expect(r.stdout.split('\n').length).toBeLessThanOrEqual(201);
    expect(r.stdout.length).toBeLessThanOrEqual(20_000);
    expect(r.stdout.length).toBeGreaterThan(1000);
  });

  // Faux secrets assemblés à l'exécution : aucun texte ressemblant à un jeton n'est écrit ici.
  const faux = (...bouts: string[]): string => bouts.join('');
  const F = faux('zz9', 'FAUX', 'secret', '0123456789abcdef');

  it.each([
    [faux('postgres:', '//app:', F, '@db.exemple:5432/base'), 'postgres://app:***@db.exemple:5432/base'],
    [faux('redis:', '//:', F, '@hote/0'), 'redis://:***@hote/0'],
    [faux('jeton gh', 'p_', F, ' fin'), 'jeton *** fin'],
    [faux('jeton gh', 's_', F), 'jeton ***'],
    [faux('jeton github', '_pat_', F, '_', F), 'jeton ***'],
    [faux('Authorization: Bear', 'er ', F), 'Authorization: Bearer ***'],
    [faux('jwt ey', 'J', F, '.ey', 'J', F, '.', F, ' fin'), 'jwt *** fin'],
    [faux('API_K', 'EY=', F, ' suite'), 'API_KEY=*** suite'],
    [faux('GH_TOK', 'EN="', F, ' deux"'), 'GH_TOKEN=***'],
    [faux("CLIENT_SEC", "RET='", F, "'"), 'CLIENT_SECRET=***'],
    [faux('PGPASS', 'WORD=', F), 'PGPASSWORD=***'],
    [faux('pass', 'word=', F, '&a=1'), 'password=***&a=1'],
  ])('masque un secret : %#', (ligne, attendu) => {
    const r = lancer(['12', '34'], horodate(1, ligne));
    expect(r.status).toBe(0);
    expect(r.stdout).toBe(`${attendu}\n`);
    expect(r.stdout).not.toContain('FAUX');
  });

  it.each([
    'Error: expect(received).toBe(expected) // Object.is equality',
    'Received:    53.26249999999998254',
    'at http://localhost:4173/@vite/client:12:3',
    'voir https://github.com/thoy-le-duc/Planifications/pull/413',
    "GET http://127.0.0.1:8080/api/fermes a échoué : Bearer manquant",
    'src/a.ts(3,7): error TS2322: Type "string" is not assignable to type "number".',
    'if (CLE_TOKEN === undefined) throw new Error("TOKEN absent")',
    'Cache hit for: node-cache-Linux-x64-pnpm-1a626a1902536aa3bc96cff3ea46702b8a266ac425cf9a8e0a9d1edec97769cb',
  ])('laisse intacte une ligne ordinaire : %s', (ligne) => {
    expect(lancer(['12', '34'], horodate(1, ligne)).stdout).toBe(`${ligne}\n`);
  });

  it.each([[''], ['\n\n'], [`${horodate(1, '')}\n`]])('journal vide %# : message clair, code non nul', (journal) => {
    const r = lancer(['12', '34'], journal);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('journal vide');
    expect(r.stdout).toBe('');
  });

  it.each([[['12']], [['12', '34']]])('délai dépassé %j : message clair, code non nul', (args) => {
    // Faux `timeout` : rend 124, comme le vrai quand le délai est passé.
    writeFileSync(join(dossier, 'timeout'), '#!/usr/bin/env bash\nexit 124\n');
    chmodSync(join(dossier, 'timeout'), 0o755);
    const r = lancer(args);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('délai de 50 s');
    expect(r.stdout).toBe('');
  });

  it('liste de jobs coupée à 100 : le dit ; complète : ne dit rien', () => {
    const coupee = lancer(['12'], '#lus=100/130\n1 e2e : failure (tentative 1)\n');
    expect(coupee.status).toBe(0);
    expect(coupee.stdout).toContain('100 jobs lus sur 130');
    expect(coupee.stdout).toContain('1 e2e : failure');
    expect(coupee.stdout).not.toContain('#lus');
    expect(lancer(['12'], '#lus=9/9\n').stdout).toBe('aucun job en échec ou annulé\n');
  });

  it('borne de 200 lignes, séparateurs compris', () => {
    const lignes = Array.from({ length: 4000 }, (_, i) => horodate(i, i % 13 === 0 ? 'Error: x' : '.'));
    const r = lancer(['12', '34'], lignes.join('\n'));
    const sortie = r.stdout.trimEnd().split('\n');
    expect(sortie).toContain('[...]');
    expect(sortie.length).toBeLessThanOrEqual(200);
    expect(sortie.length).toBeGreaterThan(190);
  });
});
