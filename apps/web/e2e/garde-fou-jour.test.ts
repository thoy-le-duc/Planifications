/**
 * T190 — le défaut du 4 janvier 2027 ne revient pas sans être vu : tout essai qui ouvre la ferme de T07 placée (saisons
 * à dates fixes) fige son jour, dans la page et dans Node. Lu dans les sources : aucune passe de navigateur en plus.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const jeux = readdirSync(import.meta.dirname)
  .filter((f) => f.endsWith('.e2e.ts'))
  .map((nom) => ({ nom, source: readFileSync(join(import.meta.dirname, nom), 'utf8') }))
  .filter((j) => j.source.includes('t07-place'));

describe('T190 : un essai sur la ferme de T07 placée ne dépend pas du jour', () => {
  it('la règle voit bien les essais connus', () => {
    for (const attendu of ['vue-3d.e2e.ts', 'vue-3d-filtres.e2e.ts', 'vue-3d-camera.e2e.ts', 'sans-saison.e2e.ts']) expect(jeux.map((j) => j.nom), attendu).toContain(attendu);
  });

  for (const { nom, source } of jeux) {
    it(`${nom} : jour figé, jamais la date de la machine`, () => {
      expect(/\bfigerJour\(page\b|page\.clock\.setFixedTime\(new Date\('/.test(source), `${nom} fige le jour de la page (figerJour, ./jour-essais.ts)`).toBe(true);
      expect(source.match(/jourLocal\(new Date\(\)\)/g) ?? [], `${nom} calcule l’attendu à JOUR_ESSAIS`).toEqual([]);
      // instrumenter3d décale aussi Date : sans jour, il remet celui de la machine.
      expect(source.match(/instrumenter3d\(page\)/g)?.length ?? 0, `${nom} : instrumenter3d(page, JOUR_ESSAIS) sur la ferme de T07`).toBeLessThanOrEqual(nom === 'vue-3d-jumeau.e2e.ts' ? 1 : 0);
    });
  }
});
