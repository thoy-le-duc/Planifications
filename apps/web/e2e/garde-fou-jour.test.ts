/**
 * T190 — le défaut du 4 janvier 2027 ne revient pas sans être vu : tout essai qui ouvre la ferme de T07 placée (saisons
 * à dates fixes) fige son jour, dans la page et dans Node. Chaque ouverture de la page d'amorçage est vérifiée, pas
 * seulement le fichier. Lu dans les sources : aucune passe de navigateur en plus.
 *
 * Ce qu'il NE voit PAS :
 *   - les autres jeux à dates : T07 en 2D (`amorcer.html` sans paramètre : plan, export, cultures finies…), qui
 *     calcule son attendu à la date du jour comme l'appli et était vert au 4 janvier ; `serie` et `asperges` (saisons
 *     2023, 2026, 2027 : à revoir avant 2028) ; la ferme du jour et la démo, calculées depuis la date (vue-3d-plants et
 *     trois essais de la démo cassaient en janvier) ;
 *   - un essai dont la page d'amorçage serait ouverte autrement que par `page.goto(…amorcer.html…)`, ou un attendu de
 *     Node qui lirait la date sous une autre forme que `jourLocal(new Date())`.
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
      const lignes = source.split('\n');
      const ouvertures = lignes.flatMap((l, i) => (/page\.goto\(.*amorcer\.html/.test(l) ? [i] : []));
      expect(ouvertures.length, `${nom} ouvre la page d’amorçage`).toBeGreaterThan(0);
      for (const i of ouvertures) {
        const avant = lignes.slice(Math.max(0, i - 3), i).join('\n');
        expect(/\bfigerJour\(page\b|page\.clock\.setFixedTime\(new Date\(/.test(avant), `${nom}, ligne ${String(i + 1)} : le jour de la page est figé juste avant (figerJour, ./jour-essais.ts)`).toBe(true);
      }
      expect(source.match(/jourLocal\(new Date\(\)\)/g) ?? [], `${nom} calcule l’attendu à JOUR_ESSAIS`).toEqual([]);
      // instrumenter3d décale aussi Date : sans jour, il remet celui de la machine.
      expect(source.match(/instrumenter3d\(page\)/g)?.length ?? 0, `${nom} : instrumenter3d(page, JOUR_ESSAIS) sur la ferme de T07`).toBeLessThanOrEqual(nom === 'vue-3d-jumeau.e2e.ts' ? 1 : 0);
    });
  }
});
