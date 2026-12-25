/**
 * T153 — tri des changements, lancé par la CI avant les e2e et les mesures.
 *
 * La pure documentation ne lance ni e2e ni mesures. Typage, lint et tests unitaires ne passent
 * pas par ici : ils tournent toujours. Au moindre doute, tout se lance.
 *
 * - Sur une branche : tout ce que la branche change depuis son départ de `main` (pas seulement la
 *   dernière poussée : un code poussé avant a pu voir sa CI annulée).
 * - Sur `main` : tout ce qui a changé depuis la dernière CI verte de `main`, pour ne jamais sauter
 *   un code non testé (CI rouge ou annulée entre-temps).
 *
 * Sortie : `e2e=true|false` et `raison=…` dans $GITHUB_OUTPUT, une ligne dans le résumé du job.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Documentation lue par des tests ou livrée avec l'appli : traitée comme du code. Un test vérifie
 * qu'aucun document lu par un test n'est oublié (packages/db/src/ci-tri-changements.test.ts).
 */
const DOCS_TRAITEES_COMME_CODE: readonly RegExp[] = [
  /^docs\/mise-en-ligne\.md$/,
  /^docs\/boucle\.md$/,
  /^docs\/import\//,
  /^apps\/api\/README\.md$/,
  /(^|\/)(src|public)\//,
];

/** Liste fermée : un fichier d'un autre genre (script, .json, extension nouvelle) lance tout. */
const DOCUMENTATION: readonly RegExp[] = [/^docs\/.+\.(md|png|jpg|html)$/, /\.md$/, /^docs\/suivi\/etat\.json$/];

export function estDocumentation(chemin: string): boolean {
  return !DOCS_TRAITEES_COMME_CODE.some((r) => r.test(chemin)) && DOCUMENTATION.some((r) => r.test(chemin));
}

export interface Contexte {
  readonly depot: string;
  readonly evenement: string;
  /** `refs/heads/…` */
  readonly ref: string;
  /** Tête de la branche avant cette poussée (`github.event.before`). */
  readonly avant: string;
  /** Commit de la dernière CI verte de `main` ; null si inconnu. */
  readonly derniereCiVerte: () => string | null;
}

export interface Decision {
  readonly e2e: boolean;
  /** Une ligne. */
  readonly raison: string;
}

const SHA = /^[0-9a-f]{40}$/;

class Doute extends Error {}

function git(depot: string, ...args: string[]): string {
  const r = spawnSync('git', ['-C', depot, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Doute(`comparaison impossible (git ${args[0] ?? ''})`);
  return r.stdout;
}

/** Vrai si `commit` est dans l'histoire de HEAD. */
function ancetreDeHead(depot: string, commit: string): boolean {
  return spawnSync('git', ['-C', depot, 'merge-base', '--is-ancestor', commit, 'HEAD']).status === 0;
}

/** Le commit à partir duquel comparer ; lève un Doute s'il n'y en a pas de sûr. */
function baseDeComparaison({ depot, ref, avant, derniereCiVerte }: Contexte): { base: string; depuis: string } {
  if (ref === 'refs/heads/main') {
    const verte = derniereCiVerte();
    if (verte === null || !SHA.test(verte)) throw new Doute('dernière CI verte de main inconnue');
    if (!ancetreDeHead(depot, verte)) throw new Doute('dernière CI verte de main hors de l’histoire de ce commit');
    return { base: verte, depuis: `la dernière CI verte de main (${verte.slice(0, 8)})` };
  }
  if (!ref.startsWith('refs/heads/')) throw new Doute('ce n’est pas une branche');
  if (!SHA.test(avant)) throw new Doute('commit précédent inconnu');
  // Des zéros : première poussée, tous les commits de la branche sont nouveaux.
  const nouvelle = /^0+$/.test(avant);
  if (!nouvelle && !ancetreDeHead(depot, avant)) throw new Doute('commit précédent inconnu ou histoire réécrite');
  const base = git(depot, 'merge-base', 'origin/main', 'HEAD').trim();
  if (git(depot, 'rev-list', '--merges', `${nouvelle ? base : avant}..HEAD`).trim() !== '') throw new Doute('fusion dans les commits poussés');
  return { base, depuis: 'le départ de la branche sur main' };
}

/** Modes git d'un fichier ordinaire, ou absent. Un lien (120000) ou un exécutable (100755) est du code. */
const MODES_ORDINAIRES: readonly string[] = ['000000', '100644'];

interface Change {
  readonly chemin: string;
  readonly ordinaire: boolean;
}

/** --no-renames : un code renommé en document apparaît aussi comme supprimé. -z : noms tels quels. */
function changements(depot: string, base: string): Change[] {
  const champs = git(depot, 'diff', '--raw', '--no-renames', '-z', base, 'HEAD').split('\0');
  const liste: Change[] = [];
  for (let i = 0; i + 1 < champs.length; i += 2) {
    const [avant = '', apres = ''] = (champs[i] ?? '').replace(/^:/, '').split(' ');
    liste.push({ chemin: champs[i + 1] ?? '', ordinaire: MODES_ORDINAIRES.includes(avant) && MODES_ORDINAIRES.includes(apres) });
  }
  return liste;
}

export function decider(contexte: Contexte): Decision {
  try {
    if (contexte.evenement !== 'push') return { e2e: true, raison: `tout se lance : lancement « ${contexte.evenement} »` };
    const { base, depuis } = baseDeComparaison(contexte);
    const fichiers = changements(contexte.depot, base);
    if (fichiers.length === 0) return { e2e: true, raison: `tout se lance : aucun changement depuis ${depuis}` };
    const code = fichiers.filter((f) => !f.ordinaire || !estDocumentation(f.chemin));
    if (code.length > 0) {
      const exemple = (code[0]?.chemin ?? '').replace(/[\r\n]+/g, ' ');
      return { e2e: true, raison: `tout se lance : ${String(code.length)} fichier(s) hors documentation depuis ${depuis}, dont ${exemple}` };
    }
    return { e2e: false, raison: `e2e et mesures sautés : documentation seule (${String(fichiers.length)} fichier(s)) depuis ${depuis}` };
  } catch (erreur) {
    return { e2e: true, raison: `tout se lance : ${erreur instanceof Doute ? erreur.message : 'erreur pendant le tri'}` };
  }
}

/** Par `gh`, présent sur les machines GitHub, avec le jeton par défaut du run. */
function derniereCiVerteParGh(depotGithub: string): string | null {
  const r = spawnSync(
    'gh',
    ['api', `repos/${depotGithub}/actions/workflows/ci.yml/runs?branch=main&status=success&per_page=1`, '--jq', '.workflow_runs[0].head_sha'],
    { encoding: 'utf8', timeout: 60_000 },
  );
  return r.status === 0 ? r.stdout.trim() : null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env;
  const { e2e, raison } = decider({
    depot: process.cwd(),
    evenement: env.GITHUB_EVENT_NAME ?? '',
    ref: env.GITHUB_REF ?? '',
    avant: env.TRI_AVANT ?? '',
    derniereCiVerte: () => derniereCiVerteParGh(env.GITHUB_REPOSITORY ?? ''),
  });
  console.log(raison);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `e2e=${String(e2e)}\nraison=${raison}\n`);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${raison}\n\n`);
}
