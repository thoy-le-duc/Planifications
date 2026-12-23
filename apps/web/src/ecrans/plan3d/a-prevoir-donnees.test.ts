/**
 * T120 — « À prévoir » lu sur la démo : en avril, des carottes, leurs grammes et leurs planches ;
 * des tomates à planter ; deux séries de carottes s'additionnent.
 */
import { describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, TABLES_LOCALES, type NomTableLocale, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { lignesDeLaDemo } from '../../demo/remplir.ts';
import { FERME_DEMO, UTILISATEUR_DEMO } from '../../demo/identite.ts';
import { lireAPrevoir } from './a-prevoir-donnees.ts';

async function avecDemo<T>(jour: string, travail: (porte: PorteDonnees) => Promise<T>): Promise<T> {
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  try {
    for (const [table, lignes] of lignesDeLaDemo(jour, new Date(`${jour}T09:00:00Z`))) {
      const colonnes = ['id', ...Object.keys(TABLES_LOCALES[table as NomTableLocale])];
      await base.writeTransaction(async (tx) => {
        for (const l of lignes) await tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, colonnes.map((c) => l[c] ?? null));
      });
    }
    return await travail(creerPorte(base, { utilisateurId: UTILISATEUR_DEMO as Id<'Utilisateur'>, fermeId: FERME_DEMO as Id<'Ferme'> }));
  } finally {
    base.fermer();
  }
}

describe('lireAPrevoir sur la démo', () => {
  it.each([['2026-12-22', '2027-04'], ['2027-05-10', '2028-04']])('le %s, avril (%s) : deux semis de carottes additionnés, en grammes, et des tomates à planter', async (jour, mois) => {
    const r = await avecDemo(jour, (porte) => lireAPrevoir(porte, FERME_DEMO, mois));
    const carottes = r.cultures.find((c) => c.culture === 'Carotte');
    expect(carottes, 'des carottes en avril').toBeDefined();
    const semis = r.operations.filter((o) => o.culture === 'Carotte');
    expect(semis).toHaveLength(2);
    expect(semis.every((o) => o.sorte === 'semis_direct' && (o.poidsDg ?? 0) > 0 && o.planches.length > 0 && o.date.startsWith(mois))).toBe(true);
    expect(carottes?.poidsDg).toBe(semis.reduce((t, o) => t + (o.poidsDg ?? 0), 0));
    const tomates = r.cultures.find((c) => c.culture === 'Tomate');
    expect(tomates?.mottesAPlanter ?? 0).toBeGreaterThan(0);
    expect(tomates?.plantsAAcheter).toBeUndefined();
    expect(r.operations.some((o) => o.culture === 'Tomate' && o.sorte === 'plantation')).toBe(true);
  });

  it('une autre ferme ne voit rien', async () => {
    const r = await avecDemo('2026-12-22', (porte) => lireAPrevoir(porte, '0192f0c1-ffff-7000-8000-000000000000', '2027-04'));
    expect(r.operations).toEqual([]);
  });
});
