/** T143 — la ferme des questions (cœur, ../../../../../../packages/core/src/outils/test/ferme-questions.ts) dans une base locale. */
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../../packages/sync/src/test/base-memoire.ts';
import { fermeQuestions, ORDRE, Q } from '../../../../../../packages/core/src/outils/test/ferme-questions.ts';

export async function creerBaseQuestions(): Promise<{ readonly base: BaseMemoire; readonly porte: PorteDonnees }> {
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  const lignes = fermeQuestions();
  await base.writeTransaction(async (tx) => {
    for (const table of ORDRE) {
      for (const l of lignes[table] ?? []) {
        const c = Object.keys(l);
        const connues = new Set(['id', ...(SCHEMA_LOCAL.tables.find((t) => t.name === table)?.columns.map((x) => x.name) ?? [])]);
        const gardees = c.filter((x) => connues.has(x));
        await tx.execute(`INSERT INTO ${table} (${gardees.join(', ')}) VALUES (${gardees.map(() => '?').join(', ')})`, gardees.map((x) => l[x] ?? null));
      }
    }
  });
  const porte = creerPorte(base, { utilisateurId: Q.utilisateur as Id<'Utilisateur'>, fermeId: Q.ferme as Id<'Ferme'>, maintenant: () => new Date('2026-06-10T08:00:00Z') });
  return { base, porte };
}
