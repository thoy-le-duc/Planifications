/** Tests d'acceptation T111 : publication « powersync » et flux des tables `arbre` et `surface_plan`, filtrés par ferme active. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ecartsPublicationFlux, tablesDesFlux, tablesPublieesPowerSync } from './test/publication-flux.ts';

const RACINE = fileURLToPath(new URL('../../../', import.meta.url));
const DOSSIER = `${RACINE}packages/db/migrations/`;
const NOUVELLES = ['arbre', 'surface_plan'];

const journal = JSON.parse(readFileSync(`${DOSSIER}meta/_journal.json`, 'utf8')) as { entries: { idx: number; tag: string }[] };
const migrations = [...journal.entries].sort((a, b) => a.idx - b.idx).map((e) => readFileSync(`${DOSSIER}${e.tag}.sql`, 'utf8'));
const regles = readFileSync(`${RACINE}powersync/sync-config.yaml`, 'utf8');

describe('T111 : publication et flux des arbres et des surfaces', () => {
  it('les migrations publient les deux tables', () => {
    expect(tablesPublieesPowerSync(migrations)).toEqual(expect.arrayContaining(NOUVELLES));
  });
  it('chacune a son flux, sans écart avec la publication', () => {
    expect(tablesDesFlux(regles).principales).toEqual(expect.arrayContaining(NOUVELLES));
    expect(ecartsPublicationFlux(tablesPublieesPowerSync(migrations), regles)).toEqual({ sansFlux: [], sansPublication: [] });
  });
  it.each(NOUVELLES)('%s : le flux ne descend que les lignes des fermes actives du membre', (table) => {
    expect(regles).toMatch(new RegExp(`SELECT \\* FROM ${table} WHERE ferme_id IN \\(SELECT ferme_id FROM fermes_actives\\)\\s*$`, 'm'));
  });
});
