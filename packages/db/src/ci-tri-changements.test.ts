/**
 * T153 — tri des changements de la CI : une PR ou un push de pure documentation ne lance pas les
 * e2e ni les mesures ; « CI verte » le dit. Au moindre doute, tout se lance. Typage, lint et
 * tests unitaires tournent toujours.
 *
 * - `scripts/tri-changements.ts` : `estDocumentation(chemin)` et `decider(contexte)`.
 * - Sur une branche, on compare toute la branche à son point de départ de `main` ; sur `main`,
 *   à la dernière CI verte de `main` (jamais au commit précédent).
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { decider, estDocumentation, type Contexte } from '../../../scripts/tri-changements.ts';

const RACINE = fileURLToPath(new URL('../../../', import.meta.url));
const SCRIPT = join(RACINE, 'scripts/tri-changements.ts');
const ZEROS = '0'.repeat(40);

const dossiers: string[] = [];
afterEach(() => {
  for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true });
});

function git(depot: string, ...args: string[]): string {
  const r = spawnSync('git', ['-C', depot, ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} : ${r.stderr}`);
  return r.stdout.trim();
}

function ecrire(depot: string, fichiers: Readonly<Record<string, string>>): string {
  for (const [chemin, contenu] of Object.entries(fichiers)) {
    mkdirSync(dirname(join(depot, chemin)), { recursive: true });
    writeFileSync(join(depot, chemin), contenu);
  }
  git(depot, 'add', '-A');
  git(depot, 'commit', '-q', '-m', Object.keys(fichiers).join(' '));
  return git(depot, 'rev-parse', 'HEAD');
}

/** Un dépôt avec `origin/main`, et une branche `ticket/x` qui en part. */
function depotNeuf(): { depot: string; base: string } {
  const depot = mkdtempSync(join(tmpdir(), 'tri-'));
  dossiers.push(depot);
  git(depot, 'init', '-q', '-b', 'main');
  git(depot, 'config', 'user.email', 'essai@example.invalid');
  git(depot, 'config', 'user.name', 'Essai');
  git(depot, 'config', 'commit.gpgsign', 'false');
  const base = ecrire(depot, { 'apps/web/src/a.ts': 'export const a = 1;\n', 'docs/journal.md': 'un\n' });
  git(depot, 'update-ref', 'refs/remotes/origin/main', base);
  git(depot, 'checkout', '-q', '-b', 'ticket/x');
  return { depot, base };
}

function branche(depot: string, avant: string, plus: Partial<Contexte> = {}): Contexte {
  return { depot, evenement: 'push', ref: 'refs/heads/ticket/x', avant, derniereCiVerte: () => null, ...plus };
}
function surMain(depot: string, avant: string, verte: string | null): Contexte {
  return { depot, evenement: 'push', ref: 'refs/heads/main', avant, derniereCiVerte: () => verte };
}

describe('T153 : ce qui compte comme documentation', () => {
  it.each(['docs/journal.md', 'docs/backlog/T153-ci-sans-hasard.md', 'docs/suivi/T105-3d.png', 'docs/maquettes/Plan.dc.html', 'docs/suivi/etat.json', 'CLAUDE.md', 'packages/sync/README.md', '.claude/agents/relecteur.md'])(
    '%s : documentation',
    (chemin) => {
      expect(estDocumentation(chemin)).toBe(true);
    },
  );

  it.each([
    'docs/mise-en-ligne.md',
    'docs/boucle.md',
    'docs/import/importer.md',
    'apps/api/README.md',
    'apps/web/public/polices/LISEZMOI.md',
    'apps/web/src/notes.md',
    'docs/suivi/generer.py',
    'docs/nouveau.json',
    'docs/outil.ts',
    'docs/sans-extension',
    'apps/web/src/a.ts',
    'package.json',
    '.github/workflows/ci.yml',
    'docsx/a.png',
  ])('%s : code', (chemin) => {
    expect(estDocumentation(chemin)).toBe(false);
  });

  it('tout document de docs/ ou README lu par un test est traité comme du code', () => {
    const suivis = spawnSync('git', ['-C', RACINE, 'ls-files', '*.test.ts', '*.test.tsx'], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
    const lus = new Set<string>();
    for (const fichier of suivis) {
      if (fichier.endsWith('ci-tri-changements.test.ts')) continue;
      const source = readFileSync(join(RACINE, fichier), 'utf8');
      for (const m of source.matchAll(/(?:lire\w*\(\s*['"`]|\}|\.\.\/)(docs\/[\w./-]+\.(?:md|html|json|png))/g)) lus.add(m[1] ?? '');
    }
    expect(lus).toContain('docs/mise-en-ligne.md');
    expect(lus).toContain('docs/boucle.md');
    expect([...lus].filter(estDocumentation)).toEqual([]);
  });
});

describe('T153 : décision sur une branche', () => {
  it('pure documentation : e2e sautés, avec la raison', () => {
    const { depot, base } = depotNeuf();
    ecrire(depot, { 'docs/journal.md': 'deux\n', 'docs/questions.md': 'q\n' });
    const d = decider(branche(depot, base));
    expect(d.e2e).toBe(false);
    expect(d.raison).toMatch(/documentation/);
    expect(d.raison).not.toContain('\n');
  });

  it('PR mixte : tout se lance', () => {
    const { depot, base } = depotNeuf();
    ecrire(depot, { 'docs/journal.md': 'deux\n', 'apps/web/src/a.ts': 'export const a = 2;\n' });
    const d = decider(branche(depot, base));
    expect(d.e2e).toBe(true);
    expect(d.raison).toContain('apps/web/src/a.ts');
  });

  it('du code poussé avant, puis de la documentation : tout se lance (le code n’est peut-être pas testé)', () => {
    const { depot } = depotNeuf();
    const code = ecrire(depot, { 'apps/web/src/a.ts': 'export const a = 2;\n' });
    ecrire(depot, { 'docs/journal.md': 'deux\n' });
    expect(decider(branche(depot, code)).e2e).toBe(true);
  });

  it('un code renommé en documentation compte comme du code', () => {
    const { depot, base } = depotNeuf();
    git(depot, 'mv', 'apps/web/src/a.ts', 'docs/a.md');
    git(depot, 'commit', '-q', '-m', 'renommage');
    expect(decider(branche(depot, base)).e2e).toBe(true);
  });

  it('branche neuve de pure documentation : e2e sautés (tout l’écart avec main est comparé)', () => {
    const { depot } = depotNeuf();
    ecrire(depot, { 'docs/journal.md': 'deux\n' });
    expect(decider(branche(depot, ZEROS)).e2e).toBe(false);
  });

  it('branche neuve avec du code, même suivi de documentation : tout', () => {
    const { depot } = depotNeuf();
    ecrire(depot, { 'apps/web/src/a.ts': 'export const a = 2;\n' });
    ecrire(depot, { 'docs/journal.md': 'deux\n' });
    expect(decider(branche(depot, ZEROS)).e2e).toBe(true);
  });

  it('branche neuve sans ancêtre commun, sans écart, ou commit précédent absent : tout', () => {
    const { depot, base } = depotNeuf();
    expect(decider(branche(depot, ZEROS)).e2e).toBe(true);
    ecrire(depot, { 'docs/journal.md': 'deux\n' });
    expect(decider(branche(depot, '')).e2e).toBe(true);
    git(depot, 'update-ref', 'refs/remotes/origin/main', git(depot, 'commit-tree', '-m', 'sans lien', `${base}^{tree}`));
    expect(decider(branche(depot, ZEROS)).e2e).toBe(true);
  });

  it.each([
    [
      'lien symbolique',
      (depot: string) => {
        symlinkSync('../apps/web/src/a.ts', join(depot, 'docs/lien.md'));
      },
    ],
    [
      'fichier exécutable',
      (depot: string) => {
        writeFileSync(join(depot, 'docs/outil.md'), '#!/bin/sh\n');
        chmodSync(join(depot, 'docs/outil.md'), 0o755);
      },
    ],
  ])('un %s en .md compte comme du code', (_, poser) => {
    const { depot } = depotNeuf();
    poser(depot);
    git(depot, 'add', '-A');
    git(depot, 'commit', '-q', '-m', 'mode');
    expect(decider(branche(depot, ZEROS)).e2e).toBe(true);
  });

  it('commit précédent inconnu ou historique réécrit : tout', () => {
    const { depot, base } = depotNeuf();
    const ancien = ecrire(depot, { 'docs/journal.md': 'deux\n' });
    git(depot, 'reset', '-q', '--hard', base);
    ecrire(depot, { 'docs/journal.md': 'trois\n' });
    expect(decider(branche(depot, ancien)).e2e).toBe(true);
    expect(decider(branche(depot, 'a'.repeat(40))).e2e).toBe(true);
  });

  it('une fusion dans les commits poussés : tout', () => {
    const { depot, base } = depotNeuf();
    const avant = ecrire(depot, { 'docs/journal.md': 'deux\n' });
    git(depot, 'checkout', '-q', 'main');
    const main = ecrire(depot, { 'docs/questions.md': 'q\n' });
    git(depot, 'update-ref', 'refs/remotes/origin/main', main);
    git(depot, 'checkout', '-q', 'ticket/x');
    git(depot, 'merge', '-q', '--no-ff', '-m', 'fusion', 'main');
    expect(base).not.toBe(main);
    expect(decider(branche(depot, avant)).e2e).toBe(true);
  });

  it('origin/main introuvable, aucun changement, lancement à la main, étiquette : tout', () => {
    const { depot, base } = depotNeuf();
    expect(decider(branche(depot, base)).e2e).toBe(true);
    ecrire(depot, { 'docs/journal.md': 'deux\n' });
    expect(decider(branche(depot, base, { evenement: 'workflow_dispatch' })).e2e).toBe(true);
    expect(decider(branche(depot, base, { ref: 'refs/tags/v1' })).e2e).toBe(true);
    git(depot, 'update-ref', '-d', 'refs/remotes/origin/main');
    expect(decider(branche(depot, base)).e2e).toBe(true);
  });
});

describe('T153 : décision sur main', () => {
  function surLaBrancheMain(): { depot: string; verte: string } {
    const { depot, base } = depotNeuf();
    git(depot, 'checkout', '-q', 'main');
    return { depot, verte: base };
  }

  it('documentation seule depuis la dernière CI verte : e2e sautés, même par un commit de fusion', () => {
    const { depot, verte } = surLaBrancheMain();
    git(depot, 'checkout', '-q', 'ticket/x');
    ecrire(depot, { 'docs/journal.md': 'deux\n' });
    git(depot, 'checkout', '-q', 'main');
    git(depot, 'merge', '-q', '--no-ff', '-m', 'fusion', 'ticket/x');
    expect(decider(surMain(depot, verte, verte)).e2e).toBe(false);
  });

  it('code non testé avant le dernier commit : tout, même si le dernier push n’est que documentation', () => {
    const { depot, verte } = surLaBrancheMain();
    const code = ecrire(depot, { 'apps/web/src/a.ts': 'export const a = 2;\n' });
    ecrire(depot, { 'docs/journal.md': 'deux\n' });
    expect(decider(surMain(depot, code, verte)).e2e).toBe(true);
  });

  it('dernière CI verte inconnue, illisible, absente du dépôt ou hors de l’histoire : tout', () => {
    const { depot, verte } = surLaBrancheMain();
    ecrire(depot, { 'docs/journal.md': 'deux\n' });
    expect(decider(surMain(depot, verte, null)).e2e).toBe(true);
    expect(decider(surMain(depot, verte, 'n’importe quoi')).e2e).toBe(true);
    expect(decider(surMain(depot, verte, 'b'.repeat(40))).e2e).toBe(true);
    git(depot, 'checkout', '-q', 'ticket/x');
    const ailleurs = ecrire(depot, { 'docs/questions.md': 'q\n' });
    git(depot, 'checkout', '-q', 'main');
    expect(decider(surMain(depot, verte, ailleurs)).e2e).toBe(true);
    expect(
      decider({
        ...surMain(depot, verte, verte),
        derniereCiVerte: () => {
          throw new Error('API indisponible');
        },
      }).e2e,
    ).toBe(true);
  });
});

describe('T153 : le script tel que la CI le lance', () => {
  function lancer(depot: string, env: Readonly<Record<string, string>>, gh: string): { sortie: string; resume: string; status: number | null } {
    const outils = mkdtempSync(join(tmpdir(), 'tri-gh-'));
    dossiers.push(outils);
    writeFileSync(join(outils, 'gh'), `#!/bin/sh\n${gh}\n`);
    chmodSync(join(outils, 'gh'), 0o755);
    const sortie = join(outils, 'sortie');
    const resume = join(outils, 'resume');
    const r = spawnSync(process.execPath, [SCRIPT], {
      cwd: depot,
      encoding: 'utf8',
      env: { PATH: `${outils}:${process.env.PATH ?? ''}`, GITHUB_OUTPUT: sortie, GITHUB_STEP_SUMMARY: resume, GITHUB_REPOSITORY: 'o/d', ...env },
    });
    const lire = (f: string): string => (existsSync(f) ? readFileSync(f, 'utf8') : '');
    return { sortie: lire(sortie), resume: lire(resume), status: r.status };
  }

  it('main : interroge la dernière CI verte, écrit la sortie et le résumé', () => {
    const { depot, base } = depotNeuf();
    git(depot, 'checkout', '-q', 'main');
    ecrire(depot, { 'docs/journal.md': 'deux\n' });
    const r = lancer(depot, { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', TRI_AVANT: base }, `case "$*" in *"branch=main&status=success"*) echo ${base} ;; *) exit 1 ;; esac`);
    expect(r.status).toBe(0);
    expect(r.sortie).toMatch(/^e2e=false\nraison=.*documentation.*\n$/);
    expect(r.resume).toMatch(/sauté/);
  });

  it('gh en échec : tout se lance, sans faire rougir le job', () => {
    const { depot, base } = depotNeuf();
    git(depot, 'checkout', '-q', 'main');
    ecrire(depot, { 'docs/journal.md': 'deux\n' });
    const r = lancer(depot, { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', TRI_AVANT: base }, 'exit 1');
    expect(r.status).toBe(0);
    expect(r.sortie).toMatch(/^e2e=true\n/);
  });
});

type Objet = Record<string, unknown>;
interface Etape {
  readonly id?: string;
  readonly if?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly with?: Objet;
  readonly env?: Record<string, string>;
}
interface Job {
  readonly needs?: readonly string[];
  readonly outputs?: Record<string, string>;
  readonly permissions?: unknown;
  readonly steps: readonly Etape[];
}
const workflow = parse(readFileSync(join(RACINE, '.github/workflows/ci.yml'), 'utf8')) as { permissions?: unknown; jobs: Record<string, Job> };
const LOURDS = ['e2e-temps', 'demo', 'synchro'] as const;
const SI = "steps.tri.outputs.e2e != 'false'";
const job = (nom: string): Job => {
  const j = workflow.jobs[nom];
  if (j === undefined) throw new Error(`job ${nom} absent`);
  return j;
};

describe('T153 : ci.yml', () => {
  it.each(LOURDS)('%s : trie avec tout l’historique, puis ne lance e2e et mesures que si le tri ne dit pas non', (nom) => {
    const etapes = job(nom).steps;
    const tri = etapes.findIndex((e) => e.run === 'node scripts/tri-changements.ts');
    expect(tri).toBeGreaterThan(-1);
    expect(etapes[tri]?.id).toBe('tri');
    expect(etapes[tri]?.env?.TRI_AVANT).toBe('${{ github.event.before }}');
    expect(etapes.find((e) => e.uses?.startsWith('actions/checkout'))?.with).toEqual({ 'fetch-depth': 0 });
    const lourdes = etapes.filter((e) => /pnpm (build|budget|e2e)|playwright install|tirer "/.test(e.run ?? ''));
    expect(lourdes.length).toBeGreaterThan(0);
    for (const e of lourdes) {
      expect(e.if, e.run).toBe(SI);
      expect(etapes.indexOf(e)).toBeGreaterThan(tri);
    }
  });

  it('typage, lint et tests unitaires ne dépendent pas du tri', () => {
    for (const nom of ['typage-lint', 'tests']) for (const e of job(nom).steps) expect(e.if).toBeUndefined();
  });

  it('aucun droit ni secret de plus', () => {
    expect(workflow.permissions).toBeUndefined();
    for (const j of Object.values(workflow.jobs)) expect(j.permissions).toBeUndefined();
    expect(readFileSync(join(RACINE, '.github/workflows/ci.yml'), 'utf8')).not.toContain('secrets.');
  });

  it('« CI verte » dit dans son résumé ce qui a été sauté et pourquoi', () => {
    const etape = job('ci-verte').steps.find((e) => e.run?.includes('GITHUB_STEP_SUMMARY'));
    expect(etape).toBeDefined();
    const env: Record<string, string> = {};
    for (const [cle, valeur] of Object.entries(etape?.env ?? {})) {
      const m = /^\$\{\{ needs\.([\w-]+)\.outputs\.(e2e|raison) \}\}$/.exec(valeur);
      expect(m, valeur).not.toBeNull();
      const [, nom = '', sortie = ''] = m ?? [];
      expect(job(nom).outputs?.[sortie]).toBe(`\${{ steps.tri.outputs.${sortie} }}`);
      env[cle] = sortie === 'e2e' ? 'false' : `documentation seule (${nom})`;
    }
    const dossier = mkdtempSync(join(tmpdir(), 'tri-ci-'));
    dossiers.push(dossier);
    const resume = join(dossier, 'resume');
    const r = spawnSync('bash', ['-ec', etape?.run ?? ''], { env: { ...process.env, ...env, GITHUB_STEP_SUMMARY: resume } });
    expect(r.status).toBe(0);
    const texte = readFileSync(resume, 'utf8');
    for (const nom of LOURDS) expect(texte).toContain(`documentation seule (${nom})`);
    expect(texte).toMatch(/sauté/);
  });
});
