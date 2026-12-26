/**
 * T162 — la lecture de la référence d'une pérenne est bornée : par un index existant, aux planches
 * de la plantation et aux récoltes depuis sa mise en place. Vrai SQLite, index de PowerSync.
 */
import { describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBasePowerSync, type SchemaJson } from './test/base-powersync.ts';
import { lireQuantite } from './quantite.ts';

const id = (n: number) => `0192f0c1-6263-7000-8000-${n.toString(16).padStart(12, '0')}`;
const FERME = id(1);
const ASPERGES = id(2);
const AUTRES = id(3);
const PLANCHE = id(4);
const AILLEURS = id(5);
const ESPECE = id(6);

describe('référence d’une pérenne sans campagne', () => {
  it('ne ramène que les récoltes de ses planches, sans parcourir le journal', async () => {
    const base = creerBasePowerSync(SCHEMA_LOCAL.toJSON() as SchemaJson);
    const inserer = (table: string, l: Readonly<Record<string, string | number | null>>) => {
      base.recevoir(`INSERT INTO ${table} (${Object.keys(l).join(', ')}) VALUES (${Object.keys(l).map(() => '?').join(', ')})`, Object.values(l));
    };
    for (const [pid, planche, n] of [[ASPERGES, PLANCHE, 10], [AUTRES, AILLEURS, 11]] as const) {
      inserer('plantation', { id: pid, ferme_id: FERME, espece_id: ESPECE, date_plantation: '2019-03-01', nombre_plants: 40 });
      inserer('occupation', { id: id(n), ferme_id: FERME, emplacement_id: planche, plantation_id: pid, prevu_du: '2019-03-01', prevu_au: '9999-12-31' });
    }
    let numero = 100;
    const recolte = (date: string, planche: string, quantite: number) => {
      inserer('evenement', { id: id(numero++), ferme_id: FERME, type: 'recolte', date, horodatage: `${date}T07:00:00.000Z`, emplacement_ids: JSON.stringify([planche]), detail: JSON.stringify({ quantite, unite: 'kg' }) });
    };
    recolte('2018-05-01', PLANCHE, 999);
    recolte('2025-05-01', PLANCHE, 12);
    for (let i = 0; i < 50; i++) recolte('2026-05-01', AILLEURS, 500);

    const porte = creerPorte(base, { utilisateurId: id(7) as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
    const lues: { sql: string; parametres: readonly unknown[]; lignes: number }[] = [];
    const lire = porte.lire.bind(porte);
    porte.lire = (async (sql: string, parametres: readonly unknown[] = []) => {
      const r = await lire(sql, parametres);
      lues.push({ sql, parametres, lignes: r.length });
      return r;
    }) as typeof porte.lire;

    const juger = await lireQuantite(porte, FERME, { cible: null, cibleId: ASPERGES, especeId: ESPECE, varieteId: null, espece: 'Asperge', variete: null, unite: 'kg', famille: null, emplacements: [{ id: PLANCHE as Id<'Emplacement'>, code: 'A', zone: '' }] }, '2026-07-15');
    expect(juger(120, 'kg')).toBeNull();
    expect(juger(121, 'kg')).not.toBeNull();

    const journal = lues.filter((l) => l.sql.includes('evenement'));
    expect(journal.reduce((n, l) => n + l.lignes, 0)).toBe(1);
    for (const l of journal) {
      const plan = base.plan(l.sql, l.parametres).join('\n');
      expect(plan).toContain('USING INDEX ps_data__evenement__');
      expect(plan).not.toContain('SCAN ps_data__evenement');
    }
    base.fermer();
  });
});
