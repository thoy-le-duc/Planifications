/**
 * T195 : les mouvements de stock et ceux des produits de traitement partagent un flux (plafond de PowerSync, T111).
 * Règles ÉVALUÉES par le vrai évaluateur : aucune des deux tables ne perd de ligne, chacune reste à sa ferme.
 */
import { readFileSync } from 'node:fs';
import { DEFAULT_HYDRATION_STATE, SqlSyncRules } from '@powersync/service-sync-rules';
import { describe, expect, it } from 'vitest';

const YAML = readFileSync(new URL('../../../powersync/sync-config.yaml', import.meta.url), 'utf8');

/** Les lignes envoyées pour une ligne de la base : dans quel seau, avec quelles données. */
function envoyees(table: string, ligne: Readonly<Record<string, string | number | null>>): { seau: string; table: string; donnees: unknown }[] {
  const h = SqlSyncRules.fromYaml(YAML, { defaultSchema: 'public', throwOnError: true }).config.hydrate({ hydrationState: DEFAULT_HYDRATION_STATE, sqlite: null });
  const resultats: readonly unknown[] = h.evaluateRow({ sourceTable: { connectionTag: 'default', schema: 'public', name: table }, record: ligne });
  return (resultats as readonly { bucket: string; table: string; data: unknown }[]).map((r) => ({ seau: r.bucket, table: r.table, donnees: r.data }));
}

describe('T195 : un flux, deux tables', () => {
  it.each(['mouvement_stock', 'mouvement_produit_phyto'])('%s : chaque ligne part une fois, entière, dans le seau de sa ferme', (table) => {
    const ligne = (ferme: string) => ({ id: 'm1', ferme_id: ferme, quantite: 3.5, motif: 'x' });
    const [a, b] = [envoyees(table, ligne('fA')), envoyees(table, ligne('fB'))];
    expect(a).toEqual([{ seau: expect.stringContaining('["fA"]') as unknown, table, donnees: ligne('fA') }]);
    expect(b).toEqual([{ seau: expect.stringContaining('["fB"]') as unknown, table, donnees: ligne('fB') }]);
    expect(a[0]?.seau).not.toBe(b[0]?.seau);
  });

  it('les deux tables d’une ferme sont dans le même seau ; une ligne sans ferme ne part pas', () => {
    expect(envoyees('mouvement_produit_phyto', { id: 'm', ferme_id: 'fA' })[0]?.seau).toBe(envoyees('mouvement_stock', { id: 'm', ferme_id: 'fA' })[0]?.seau);
    expect(envoyees('mouvement_produit_phyto', { id: 'm', ferme_id: null })).toEqual([]);
  });
});
