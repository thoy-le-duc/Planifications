/**
 * T112, relecture critique : deux serres qui abritent la même zone, parente commune de la zone du module, résumé au format français.
 * Exemples fictifs.
 */
import { describe, expect, it } from 'vitest';
import { appliquerModule, defaireModule, regrouperEnModule, type BatimentPourModule, type FermePourModule, type ResultatModule } from './index.ts';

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
const accepte = (r: ResultatModule): Extract<ResultatModule, { ok: true }> => {
  if (!r.ok) throw new Error(r.refus);
  return r;
};

describe('T112 relecture : deux serres qui abritent la même zone', () => {
  it('refusé clairement, la zone est nommée (pas de doublon dans les zones)', () => {
    const ferme: FermePourModule = {
      batiments: [bat('a', 0, 0, { zoneId: 'zc' }), bat('b', 19.2, 0, { zoneId: 'zc' })],
      zones: [{ id: 'zc', nom: 'Commune', parentId: null }],
    };
    expect(refus(regrouperEnModule(ferme, ['a', 'b'], MODULE))).toMatch(/« Commune »/);
  });

  it('même chose quand la zone commune a des sous-zones', () => {
    const ferme: FermePourModule = {
      batiments: [bat('a', 0, 0, { zoneId: 'zc' }), bat('b', 19.2, 0, { zoneId: 'zc' })],
      zones: [{ id: 'zc', nom: 'Commune', parentId: null }, { id: 'c1', nom: 'C1', parentId: 'zc' }],
    };
    expect(refus(regrouperEnModule(ferme, ['a', 'b'], MODULE))).toMatch(/« Commune »/);
  });
});

describe('T112 relecture : la zone du module garde la parente commune des serres', () => {
  const zones = (pa: string | null, pb: string | null): FermePourModule['zones'] => [
    { id: 'site', nom: 'Site nord', parentId: null },
    { id: 'autre', nom: 'Site sud', parentId: null },
    { id: 'za', nom: 'A', parentId: pa },
    { id: 'zb', nom: 'B', parentId: pb },
  ];

  it('parente commune : la zone du module est rangée dessous, et annuler remet tout', () => {
    const ferme: FermePourModule = { batiments: [bat('a', 0, 0), bat('b', 19.2, 0)], zones: zones('site', 'site') };
    const r = accepte(regrouperEnModule(ferme, ['a', 'b'], MODULE));
    expect(r.zoneModule).toEqual({ id: 'zm', nom: 'Module', parentId: 'site' });
    const apres = appliquerModule(ferme, r);
    expect(apres.zones.find((z) => z.id === 'zm')?.parentId).toBe('site');
    const tri = (f: FermePourModule): string[] => f.zones.map((z) => `${z.id}:${String(z.parentId)}`).sort();
    expect(tri(defaireModule(apres, r))).toEqual(tri(ferme));
  });

  it('aucune parente : la zone du module n’en a pas', () => {
    const ferme: FermePourModule = { batiments: [bat('a', 0, 0), bat('b', 19.2, 0)], zones: zones(null, null) };
    expect(accepte(regrouperEnModule(ferme, ['a', 'b'], MODULE)).zoneModule.parentId).toBeNull();
  });

  it('parentes différentes (ou l’une sans parente) : refusé, la phrase le dit', () => {
    const ferme = (pa: string | null, pb: string | null): FermePourModule => ({ batiments: [bat('a', 0, 0), bat('b', 19.2, 0)], zones: zones(pa, pb) });
    expect(refus(regrouperEnModule(ferme('site', 'autre'), ['a', 'b'], MODULE))).toMatch(/parente/);
    expect(refus(regrouperEnModule(ferme('site', null), ['a', 'b'], MODULE))).toMatch(/parente/);
  });
});

describe('T112 relecture : nombres au format français dans le résumé et les refus', () => {
  it('allée de 4,7 m : une virgule, jamais de point', () => {
    const ferme: FermePourModule = {
      batiments: [bat('a', 0, 0), bat('b', 0, 44.7)],
      zones: [],
    };
    const r = accepte(regrouperEnModule(ferme, ['a', 'b'], MODULE));
    expect(r.resume).toContain('4,7');
    expect(r.resume).not.toMatch(/\d\.\d/);
  });

  it('orientation de −0,001° contre 90° : pas de « -0 » dans le refus', () => {
    const ferme: FermePourModule = { batiments: [bat('a', 0, 0, { orientationDeg: -0.001 }), bat('b', 19.2, 0, { orientationDeg: 90 })], zones: [] };
    const dit = refus(regrouperEnModule(ferme, ['a', 'b'], MODULE));
    expect(dit).toMatch(/orientation/);
    expect(dit).not.toMatch(/-0/);
    expect(dit).not.toMatch(/\d\.\d/);
  });
});
