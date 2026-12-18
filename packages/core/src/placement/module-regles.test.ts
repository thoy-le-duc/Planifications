/**
 * T112, règles du développeur en plus des tests d'acceptation (module.test.ts) : serre posée tête-bêche, zones sans case, zone sur
 * plusieurs tronçons, plafonds d'un bâtiment, tronçons différents côte à côte, identifiant du module déjà pris. Exemples fictifs.
 */
import { describe, expect, it } from 'vitest';
import { regrouperEnModule, type BatimentPourModule, type FermePourModule, type ResultatModule } from './index.ts';

const MODULE = { nom: 'Module', batimentId: 'm', zoneId: 'zm' };

const bat = (id: string, x: number, y: number, extra: Partial<BatimentPourModule> = {}): BatimentPourModule => ({
  id,
  nom: `Serre ${id}`,
  centre: { x, y },
  orientationDeg: 0,
  longueurM: 40,
  largeurM: 19.2,
  hauteurM: 5,
  nbChapelles: 2,
  nbTroncons: 1,
  largeurAlleeM: null,
  zoneId: `z${id}`,
  ...extra,
});

const refus = (r: ResultatModule): string => (r.ok ? 'accepté' : r.refus);

describe('T112 : règles en plus', () => {
  it('une serre posée tête-bêche (cap 180°) a le même axe : ses cases sont replacées par leur position réelle', () => {
    const ferme: FermePourModule = {
      batiments: [bat('a', 0, 0), bat('b', 0, 44, { orientationDeg: 180 })],
      zones: [
        { id: 'za', nom: 'A', parentId: null },
        { id: 'zb', nom: 'B', parentId: null },
        { id: 'b1', nom: 'B1', parentId: 'zb' },
        { id: 'b2', nom: 'B2', parentId: 'zb' },
      ],
    };
    const r = regrouperEnModule(ferme, ['a', 'b'], MODULE);
    if (!r.ok) throw new Error(r.refus);
    expect(r.batiment).toMatchObject({ nbChapelles: 2, nbTroncons: 2, largeurAlleeM: 4, orientationDeg: 0 });
    // Tête-bêche : la chapelle 1 de B (son x négatif) est à l'est, donc chapelle 2 du module.
    expect(r.zones.find((z) => z.id === 'b1')).toMatchObject({ chapelleDebut: 2, chapelleFin: 2, troncon: 2 });
    expect(r.zones.find((z) => z.id === 'b2')).toMatchObject({ chapelleDebut: 1, chapelleFin: 1, troncon: 2 });
    expect(r.zones.find((z) => z.id === 'za')).toMatchObject({ chapelleDebut: 1, chapelleFin: 2, troncon: 1 });
  });

  it('une serre qui a plus de zones que de cases : refusée, les zones en trop sont nommées', () => {
    const ferme: FermePourModule = {
      batiments: [bat('a', 0, 0), bat('b', 19.2, 0)],
      zones: [{ id: 'za', nom: 'A', parentId: null }, { id: 'zb', nom: 'B', parentId: null }, ...['A1', 'A2', 'A3'].map((nom) => ({ id: nom, nom, parentId: 'za' }))],
    };
    expect(refus(regrouperEnModule(ferme, ['a', 'b'], MODULE))).toMatch(/« A3 »/);
  });

  it('une zone sans sous-zone sur une serre à deux tronçons : refusée (une zone du module est sur un seul tronçon)', () => {
    const deux = { nbTroncons: 2, largeurAlleeM: 2 };
    const ferme: FermePourModule = {
      batiments: [bat('a', 0, 0, deux), bat('b', 19.2, 0, deux)],
      zones: [{ id: 'za', nom: 'A', parentId: null }, { id: 'zb', nom: 'B', parentId: null }],
    };
    expect(refus(regrouperEnModule(ferme, ['a', 'b'], MODULE))).toMatch(/tronçons/);
  });

  it('côte à côte avec des tronçons différents : refusé', () => {
    const ferme: FermePourModule = {
      batiments: [bat('a', 0, 0), bat('b', 19.2, 0, { nbTroncons: 2, largeurAlleeM: 2 })],
      zones: [{ id: 'za', nom: 'A', parentId: null }, { id: 'zb', nom: 'B', parentId: null }],
    };
    expect(refus(regrouperEnModule(ferme, ['a', 'b'], MODULE))).toMatch(/tronçons/);
  });

  it('un module plus large que 200 m : refusé avec la limite', () => {
    const large = { largeurM: 120, nbChapelles: 10 };
    const ferme: FermePourModule = { batiments: [bat('a', 0, 0, large), bat('b', 120, 0, large)], zones: [] };
    expect(refus(regrouperEnModule(ferme, ['a', 'b'], MODULE))).toMatch(/200 m/);
  });

  it('un identifiant de module déjà pris : refusé', () => {
    const ferme: FermePourModule = { batiments: [bat('a', 0, 0), bat('b', 19.2, 0)], zones: [{ id: 'zm', nom: 'X', parentId: null }] };
    expect(refus(regrouperEnModule(ferme, ['a', 'b'], MODULE))).toMatch(/identifiant/);
  });

  it('accolées côte à côte : un seul tronçon, pas d’allée, les zones sur leurs chapelles', () => {
    const ferme: FermePourModule = {
      batiments: [bat('a', 0, 0), bat('b', 19.2, 0)],
      zones: [{ id: 'za', nom: 'A', parentId: null }, { id: 'zb', nom: 'B', parentId: null }],
    };
    const r = regrouperEnModule(ferme, ['b', 'a'], MODULE);
    if (!r.ok) throw new Error(r.refus);
    expect(r.batiment).toMatchObject({ nbChapelles: 4, nbTroncons: 1, largeurAlleeM: null });
    expect(r.zones.map((z) => [z.id, z.chapelleDebut, z.chapelleFin])).toEqual([['za', 1, 2], ['zb', 3, 4]]);
    expect(r.resume).toBe('2 serres regroupées : 4 chapelles × 1 tronçon, 2 zones');
  });
});
