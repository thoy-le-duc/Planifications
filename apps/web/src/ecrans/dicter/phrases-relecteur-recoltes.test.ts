// @vitest-environment happy-dom
/**
 * T183b — les 493 phrases du relecteur, puis 87 (./test/phrases-relecteur-recoltes*.json), écrites pour éprouver la grammaire :
 * fourchettes, chiffres douteux, transcriptions fausses, phrases du champ. Jugées comme le banc, un cas par phrase.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { lirePhrasesSeries, TableSeries } from './test/table-recoltes-series.ts';

const lire = (nom: string) => lirePhrasesSeries(readFileSync(join(import.meta.dirname, 'test', nom), 'utf8'));
const PHRASES = [...lire('phrases-relecteur-recoltes.json'), ...lire('phrases-relecteur-recoltes-2.json')];
let table: TableSeries;
beforeAll(async () => {
  table = await TableSeries.creer();
});
afterAll(() => {
  table.b.fermer();
});

it('la table est entière', () => {
  expect(PHRASES).toHaveLength(493 + 87);
});
it.each(PHRASES.map((p) => [p.classe, p.phrase, p] as const))('%s : « %s »', (_c, _p, p) => {
  const fautes = table.fautes(p, true);
  expect(fautes.length, `${String(fautes.length)} fautes\n${fautes.slice(0, 12).join('\n')}`).toBe(0);
});
