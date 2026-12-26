// @vitest-environment happy-dom
/**
 * T183 — les 299 phrases du relecteur, écrites sans le code vérifié (./test/phrases-relecteur-arrachage.json). `vrai` : les
 * planches que la phrase dit arrachées, avec leur jour ; vide : rien en un tap. La réponse juste et les réponses fausses
 * n'arrachent rien, ou exactement cela. Une réponse fausse sur quatre ici, toutes dans le comparateur.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { fermerTout } from './test/ferme-perennes.ts';
import { TableArrachage } from './test/table-arrachage.ts';
import { alterees, lirePhrasesRelecteur, planchesArrachees } from './test/table-neuves.ts';

const PHRASES = lirePhrasesRelecteur(readFileSync(join(import.meta.dirname, 'test', 'phrases-relecteur-arrachage.json'), 'utf8'));
let table: TableArrachage;
beforeAll(async () => {
  table = await TableArrachage.creer();
});
afterAll(() => {
  fermerTout();
});

it('la table est entière', () => {
  expect(PHRASES).toHaveLength(299);
});
it.each(PHRASES.map((p, i) => [p.phrase, p, i] as const))('« %s »', (_, p, n) => {
  const vrai = JSON.stringify([...p.vrai].sort());
  const faux = [p.juste, ...alterees({ phrase: p.phrase, juste: p.juste, attendu: [] }).filter((_x, i) => (i + n) % 4 === 0)].flatMap((m) => {
    const { ecrit } = table.lire(p.phrase, m);
    // Une récolte de série inventée relève de T183b.
    return ecrit === null || planchesArrachees(ecrit).length === 0 || JSON.stringify(planchesArrachees(ecrit)) === vrai ? [] : [`${JSON.stringify(m)}\n  ${ecrit.join(' ; ')}`];
  });
  expect(faux.join('\n')).toBe('');
});
