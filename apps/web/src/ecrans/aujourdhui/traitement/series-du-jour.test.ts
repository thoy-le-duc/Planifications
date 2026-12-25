/** T143d — les séries en place un jour : la requête en IN rend les mêmes lignes que l'EXISTS d'avant (recopié ici), sur la grande ferme. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { SCHEMA_LOCAL } from '@planif/sync';
import { creerBasePowerSync, type BasePowerSync, type SchemaJson } from '../test/base-powersync.ts';
import { ecrireGrandeFerme, FERME_GRANDE } from '../test/grande-ferme.ts';
import { SQL_SERIES } from './donnees.ts';

const SQL_SERIES_EXISTS = `SELECT s.id AS cible FROM serie s JOIN espece e ON e.id = s.espece_id
  WHERE s.ferme_id = ? AND s.supprime_le IS NULL AND s.statut IN ('prevue', 'en_cours')
    AND EXISTS (SELECT 1 FROM occupation o WHERE o.serie_id = s.id AND o.supprime_le IS NULL
      AND coalesce(o.reel_du, o.prevu_du) <= ? AND coalesce(o.reel_au, o.prevu_au) >= ?)`;

let base: BasePowerSync;
beforeAll(async () => {
  base = creerBasePowerSync(SCHEMA_LOCAL.toJSON() as SchemaJson);
  await ecrireGrandeFerme(base, '2026-09-30');
}, 120_000);
afterAll(() => {
  base.fermer();
});

it('mêmes séries, ce jour-là et trois semaines après', async () => {
  for (const jour of ['2026-09-30', '2026-10-20']) {
    const ids = (l: readonly { readonly cible: string }[]) => l.map((x) => x.cible).sort();
    const avant = ids(await base.getAll(SQL_SERIES_EXISTS, [FERME_GRANDE, jour, jour]));
    expect(avant.length).toBeGreaterThan(0);
    expect(ids(await base.getAll(SQL_SERIES, [FERME_GRANDE, FERME_GRANDE, jour, jour]))).toEqual(avant);
  }
  expect(await base.getAll(SQL_SERIES, ['autre-ferme', 'autre-ferme', '2026-09-30', '2026-09-30'])).toEqual([]);
}, 120_000);
