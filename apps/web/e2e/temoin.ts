/**
 * T153 — témoin de machine. Un calcul fixe, sans rapport avec l'appli, chronométré dans le
 * processus Node de Playwright (ni le navigateur ni son CPU ralenti) avant et après chaque essai
 * des fichiers de vitesse, puis écrit avec le résultat dans le résumé du job, vert ou rouge.
 * Il informe, il ne juge pas : aucun verdict ni aucune borne n'en dépend.
 */
import { appendFileSync } from 'node:fs';
import { basename } from 'node:path';
import { test } from '@playwright/test';

/** Environ 0,1 s sur une machine de CI : moins d'une seconde par essai, avant et après compris. */
export const TOURS_TEMOIN = 30_000_000;

/** Calcul entier fixe, sans allocation. Le résultat est rendu pour que la boucle ne soit pas élidée. */
export function calculTemoin(tours: number = TOURS_TEMOIN): number {
  let x = 0x2545f491;
  for (let i = 0; i < tours; i += 1) x = (Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) + i) | 0;
  return x;
}

export function chronometrerTemoin(maintenant: () => number = () => performance.now()): number {
  const debut = maintenant();
  const resultat = calculTemoin();
  const fin = maintenant();
  if (!Number.isInteger(resultat)) throw new Error('témoin : calcul faussé');
  return fin - debut;
}

export interface ReleveTemoin {
  readonly titre: string;
  readonly statut: string | undefined;
  readonly dureeMs: number;
  readonly avantMs: number;
  readonly apresMs: number;
  /** Message d'échec : il porte les mesures manquées. */
  readonly erreur: string | undefined;
}

const COULEURS_TERMINAL = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

export function ligneTemoin(r: ReleveTemoin): string {
  const verdict = r.statut === 'passed' ? 'vert' : `ROUGE (${r.statut ?? 'inconnu'})`;
  const ligne = `- témoin ${r.avantMs.toFixed(0)} → ${r.apresMs.toFixed(0)} ms · ${verdict} · ${(r.dureeMs / 1000).toFixed(1)} s · ${r.titre}`;
  if (r.erreur === undefined) return ligne;
  const erreur = r.erreur.replace(COULEURS_TERMINAL, '').replace(/\s+/g, ' ').trim();
  return `${ligne} : \`${erreur.slice(0, 300).replaceAll('`', "'")}\``;
}

/** À appeler au premier niveau d'un fichier de vitesse, avant ses essais. */
export function suivreTemoin(): void {
  const avant = new Map<string, number>();
  // Playwright exige un objet déstructuré en premier argument, même vide.
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, info) => {
    avant.set(info.testId, chronometrerTemoin());
  });
  // eslint-disable-next-line no-empty-pattern
  test.afterEach(({}, info) => {
    const avantMs = avant.get(info.testId);
    if (avantMs === undefined || info.status === 'skipped') return;
    const ligne = ligneTemoin({
      titre: `${basename(info.file)} › ${info.title}`,
      statut: info.status,
      dureeMs: info.duration,
      avantMs,
      apresMs: chronometrerTemoin(),
      erreur: info.status === 'passed' ? undefined : info.errors.map((e) => e.message ?? '').join(' '),
    });
    console.log(ligne);
    const resume = process.env.GITHUB_STEP_SUMMARY;
    if (resume) appendFileSync(resume, `${ligne}\n`);
  });
}
