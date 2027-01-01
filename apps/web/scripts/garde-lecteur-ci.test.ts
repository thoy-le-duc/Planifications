/**
 * Tests d'acceptation T192 — scripts/garde-lecteur-ci.sh, hook PreToolUse de l'agent lecteur-ci :
 * il n'admet que `scripts/journal-ci.sh` suivi d'un ou deux numéros. Code 0 : admis ; code 2 :
 * refusé (le seul code qui bloque l'outil). Refus par défaut.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SCRIPT = join(RACINE, 'scripts', 'garde-lecteur-ci.sh');

const lancer = (entree: string, env: NodeJS.ProcessEnv = process.env) => spawnSync('/bin/bash', [SCRIPT], { input: entree, env, encoding: 'utf8', timeout: 60_000 });
const bash = (command: unknown): string => JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });

describe('T192 : garde du lecteur de CI', () => {
  it.each(['scripts/journal-ci.sh 53023635865', 'scripts/journal-ci.sh 53023635865 164182674520'])('admet « %s »', (commande) => {
    expect(lancer(bash(commande)).status).toBe(0);
  });

  it.each([
    'ls',
    'gh api repos/x/y',
    'scripts/journal-ci.sh',
    'scripts/journal-ci.sh abc',
    'scripts/journal-ci.sh 1 2 3',
    'scripts/journal-ci.sh 1; ls',
    'scripts/journal-ci.sh 1 && ls',
    'scripts/journal-ci.sh 1 | head',
    'scripts/journal-ci.sh 1 > f',
    'scripts/journal-ci.sh 1 < f',
    'scripts/journal-ci.sh $(id)',
    'scripts/journal-ci.sh 1\nls',
    'scripts/journal-ci.sh 1\n',
    'scripts/journal-ci.sh\n1',
    'scripts/journal-ci.sh 1 &',
    'bash scripts/journal-ci.sh 1',
    'X=1 scripts/journal-ci.sh 1',
    './scripts/journal-ci.sh 1',
    '/tmp/scripts/journal-ci.sh 1',
    'scripts/journal-ciXsh 1',
    ' scripts/journal-ci.sh 1',
    '',
  ])('refuse %j', (commande) => {
    const r = lancer(bash(commande));
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('refus');
  });

  it.each([
    '',
    'pas du JSON',
    'null',
    '[]',
    '{}',
    bash(12),
    bash(['scripts/journal-ci.sh 1']),
    JSON.stringify({ tool_name: 'Write', tool_input: { command: 'scripts/journal-ci.sh 1' } }),
  ])('refuse une entrée illisible ou inattendue : %j', (entree) => {
    expect(lancer(entree).status).toBe(2);
  });

  it('refuse aussi quand il ne peut pas lire l’entrée (node introuvable)', () => {
    expect(lancer(bash('scripts/journal-ci.sh 1'), { PATH: '/nulle-part' }).status).toBe(2);
  });

  it('branché dans l’en-tête de lecteur-ci, et bloquant même si le script manque', () => {
    const entete = readFileSync(join(RACINE, '.claude/agents/lecteur-ci.md'), 'utf8').split('---')[1] ?? '';
    expect(entete).toMatch(/PreToolUse:/);
    expect(entete).toMatch(/matcher: ["']?Bash/);
    expect(entete).toMatch(/garde-lecteur-ci\.sh"? \|\| exit 2/);
  });
});
