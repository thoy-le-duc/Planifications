// @vitest-environment happy-dom
/** T183b — les phrases neuves du développeur (./test/table-recoltes-neuves.ts), jugées comme le banc : un cas par phrase. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { PHRASES_NEUVES_SERIES } from './test/table-recoltes-neuves.ts';
import { TableSeries } from './test/table-recoltes-series.ts';

let table: TableSeries;
beforeAll(async () => {
  table = await TableSeries.creer();
});
afterAll(() => {
  table.b.fermer();
});

it.each(PHRASES_NEUVES_SERIES.map((p) => [p.classe, p.phrase, p] as const))('%s : « %s »', (_c, _p, p) => {
  const fautes = table.fautes(p);
  expect(fautes.length, `${String(fautes.length)} fautes\n${fautes.slice(0, 12).join('\n')}`).toBe(0);
});
