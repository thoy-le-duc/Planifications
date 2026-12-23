/**
 * T112b — règles de la fiche « Regrouper en un module » (./regrouper-module.tsx) que l'écran ajoute au cœur : l'aperçu, le refus d'une zone
 * abritante qui porte encore des planches ou un historique, l'ordre du lot, et les planches placées qui gardent leur place sur le terrain.
 * Pur, sous Node ; la lecture de la ferme sur une base mémoire (isolement entre fermes).
 *
 * Deux serres de 41,5 × 57,6 m (6 chapelles de 9,6 m), bout à bout au cap 0°, 4,70 m d'écart : F centrée en (100 ; 0), M en (100 ; 46,2).
 * Module : 87,7 m de long, centré en (100 ; 23,1). Une planche de F1 posée en (−24 ; 10) dans le repère de F est en (76 ; 10) sur le terrain,
 * donc en (−24 ; −13,1) dans le repère du module.
 */
import { describe, expect, it } from 'vitest';
import { regrouperEnModule, type ModuleCree } from '@planif/core/placement';
import { SCHEMA_LOCAL } from '@planif/sync';
import { creerBaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { apercuDuModule, changementsDuModule, lireFermePourRegrouper, refusDesZonesRetirees, type FermePourRegrouper } from './regrouper-module.tsx';

const serre = (id: string, y: number) => ({
  id,
  nom: `Serre ${id}`,
  type: 'serre_chapelle',
  centre: { x: 100, y },
  orientationDeg: 0,
  longueurM: 41.5,
  largeurM: 57.6,
  hauteurM: 6,
  nbChapelles: 6,
  nbTroncons: 1,
  largeurAlleeM: null,
  zoneId: `z${id}`,
});

function ferme(extra: Partial<FermePourRegrouper> = {}): FermePourRegrouper {
  return {
    serres: [serre('F', 0), serre('M', 46.2)],
    zones: [
      { id: 'zF', nom: 'Serre F', parentId: null },
      { id: 'zM', nom: 'Serre M', parentId: null },
      ...[1, 2, 3, 4, 5, 6].flatMap((c) => [
        { id: `zF${String(c)}`, nom: `F${String(c)}`, parentId: 'zF' },
        { id: `zM${String(c)}`, nom: `M${String(c)}`, parentId: 'zM' },
      ]),
    ],
    planches: [{ id: 'p1', zoneId: 'zF1', placement: { x: -24, y: 10, orientation_deg: 0 } }],
    zonesAvecHistorique: new Set(),
    ...extra,
  };
}

function module(f: FermePourRegrouper): ModuleCree {
  const r = regrouperEnModule({ batiments: f.serres, zones: f.zones }, ['F', 'M'], { nom: 'Serre à légumes', batimentId: 'b-mod', zoneId: 'z-mod' });
  if (!r.ok) throw new Error(r.refus);
  return r;
}

describe('T112b : aperçu', () => {
  it('serres, chapelles × tronçons, zones, puis les allées', () => {
    expect(apercuDuModule(module(ferme()))).toBe('2 serres regroupées : 6 chapelles × 2 tronçons, 12 zones ; allées de 4,70 m.');
  });
});

describe('T112b : jamais de planche sans zone', () => {
  it('une zone abritante sans planche ni historique : pas de refus', () => {
    const f = ferme();
    expect(refusDesZonesRetirees(f, module(f))).toBeNull();
  });

  it('une planche directement sur « Serre M » : refus qui parle de planche', () => {
    const f = ferme({ planches: [{ id: 'p9', zoneId: 'zM', placement: null }] });
    expect(refusDesZonesRetirees(f, module(f))).toMatch(/« Serre M ».*planche/);
  });

  it('un assolement sur « Serre F » (historique) : refus aussi', () => {
    const f = ferme({ zonesAvecHistorique: new Set(['zF']) });
    expect(refusDesZonesRetirees(f, module(f))).toMatch(/« Serre F ».*historique/);
  });
});

describe('T112b : le lot du regroupement', () => {
  const f = ferme();
  const lot = changementsDuModule(f, module(f), '2026-12-19T08:00:00.000Z');

  it('ordre : zone du module, module, zones gardées, planches recalées, serres retirées, zones retirées', () => {
    const sortes = lot.map((c) => `${c.sorte}${c.sorte === 'origine' ? '' : `:${c.id}`}`);
    expect(sortes.slice(0, 2)).toEqual(['zone_creation:z-mod', 'batiment:b-mod']);
    expect(sortes.slice(-4)).toEqual(['batiment:F', 'batiment:M', 'zone_creation:zF', 'zone_creation:zM']);
    expect(sortes.indexOf('emplacement:p1')).toBeGreaterThan(sortes.lastIndexOf('zone_creation:zM6'));
  });

  it('le module : sa grille, sa zone, ses dimensions au millimètre', () => {
    const b = lot.find((c) => c.sorte === 'batiment' && c.id === 'b-mod');
    expect(b?.sorte === 'batiment' ? b.valeurs : null).toMatchObject({ type: 'serre_chapelle', nb_chapelles: 6, nb_troncons: 2, largeur_allee_m: 4.7, longueur_m: 87.7, largeur_m: 57.6, centre_x_m: 100, centre_y_m: 23.1, zone_id: 'z-mod' });
  });

  it('chaque zone gardée passe sous la zone du module avec sa chapelle et son tronçon (M au tronçon 2)', () => {
    const m3 = lot.find((c) => c.sorte === 'zone_creation' && c.id === 'zM3');
    expect(m3?.sorte === 'zone_creation' ? m3.valeurs : null).toEqual({ zone_parente_id: 'z-mod', chapelle_debut: 3, chapelle_fin: 3, troncon: 2 });
  });

  it('la planche placée de F1 garde sa place sur le terrain : (−24 ; 10) dans F devient (−24 ; −13,1) dans le module', () => {
    const p = lot.find((c) => c.sorte === 'emplacement' && c.id === 'p1');
    expect(p?.sorte === 'emplacement' ? p.placement : null).toEqual({ x: -24, y: -13.1, orientation_deg: 0 });
  });
});

describe('T112b : la fiche ne lit que la ferme ouverte', () => {
  it('les serres et les zones d’une autre ferme rangée dans la même base n’y entrent pas', async () => {
    const b = creerBaseMemoire(SCHEMA_LOCAL);
    try {
      const horo = "'2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', NULL";
      for (const [ferme, z, bat] of [
        ['f1', 'z1', 'b1'],
        ['f2', 'z2', 'b2'],
      ] as const) {
        b.recevoir(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'Serre', NULL, 'serre', ${horo})`, [z, ferme]);
        b.recevoir(
          `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, nb_chapelles, cree_le, modifie_le, supprime_le)
           VALUES (?, ?, 'Serre', 'serre_chapelle', 40, 9.6, 4, 0, 0, 0, ?, 1, ${horo})`,
          [bat, ferme, z],
        );
      }
      const lue = await lireFermePourRegrouper({ lire: <T,>(sql: string, p: readonly unknown[]) => Promise.resolve(b.lireDirect<T>(sql, p)) }, 'f1');
      expect(lue.serres.map((s) => s.id)).toEqual(['b1']);
      expect(lue.zones.map((z) => z.id)).toEqual(['z1']);
    } finally {
      b.fermer();
    }
  });
});

describe('T127 relecture : les équipements d’abri réglés sur les serres regroupées', () => {
  const avec = (F: readonly string[] | null, M: readonly string[] | null): FermePourRegrouper => ({ ...ferme(), abris: new Map([['zF', { typeAbri: 'serre', equipementsAbri: F }], ['zM', { typeAbri: 'serre', equipementsAbri: M }]]) }) as unknown as FermePourRegrouper;
  const equipements = (f: FermePourRegrouper): unknown => {
    const creation = changementsDuModule(f, module(f), '2026-10-25T08:00:00.000Z').find((c) => c.sorte === 'zone_creation' && c.id === 'z-mod');
    return creation?.sorte === 'zone_creation' ? (creation.valeurs as { equipements_abri?: unknown }).equipements_abri : undefined;
  };
  it('tous identiques : repris sur la serre regroupée, l’aperçu n’en parle pas', () => {
    const f = avec(['ouvrants_lateraux', 'portes'], ['portes', 'ouvrants_lateraux']);
    expect(equipements(f)).toEqual(['ouvrants_lateraux', 'portes']);
    expect(apercuDuModule(module(f), f)).not.toMatch(/équipements/i);
  });
  it('différents : laissés vides, l’aperçu le dit', () => {
    const f = avec(['ouvrants_lateraux'], ['portes']);
    expect(equipements(f)).toBeUndefined();
    expect(apercuDuModule(module(f), f)).toMatch(/équipements.*à régler/i);
  });
  it('réglés sur une seule des deux serres : différents aussi, sauf s’ils valent ceux par défaut de l’autre', () => {
    expect(apercuDuModule(module(avec(['portes'], null)), avec(['portes'], null))).toMatch(/équipements.*à régler/i);
    expect(apercuDuModule(module(avec(null, null)), avec(null, null))).not.toMatch(/équipements/i);
  });
  it('lus sur les zones de la ferme ouverte seulement', async () => {
    const b = creerBaseMemoire(SCHEMA_LOCAL);
    b.recevoir(`INSERT INTO zone (id, ferme_id, nom, type_abri, equipements_abri, supprime_le) VALUES ('z1', 'f1', 'A', 'serre', '["portes"]', NULL), ('z2', 'f2', 'B', 'serre', '["portes"]', NULL)`, []);
    const lue = await lireFermePourRegrouper({ lire: (sql, p) => b.getAll(sql, p) }, 'f1');
    b.fermer();
    expect([...((lue as unknown as { abris: Map<string, unknown> }).abris).entries()]).toEqual([['z1', { typeAbri: 'serre', equipementsAbri: ['portes'] }]]);
  });
});
