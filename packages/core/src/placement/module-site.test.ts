/**
 * T112, contre-relecture : les deux cas du ticket (serre à légumes, grande serre) quand les zones des serres sont rangées sous une zone
 * « Site » (comme l'import T95 peut en créer) : la zone du module y reste, annuler remet tout ; le résumé donne l'allée au centimètre
 * (« 4,70 m »). Exemples fictifs.
 */
import { describe, expect, it } from 'vitest';
import { appliquerModule, defaireModule, regrouperEnModule, type BatimentPourModule, type FermePourModule, type ModuleCree, type ResultatModule } from './index.ts';

const MODULE = { nom: 'Module', batimentId: 'm', zoneId: 'zm' };
const SITE = { id: 'site', nom: 'Site', parentId: null };

const bat = (id: string, x: number, y: number, longueurM: number, nbChapelles: number): BatimentPourModule => ({
  id,
  nom: `Serre ${id}`,
  centre: { x, y },
  orientationDeg: 0,
  longueurM,
  largeurM: nbChapelles * 9.6,
  hauteurM: 6,
  nbChapelles,
  nbTroncons: 1,
  largeurAlleeM: null,
  zoneId: `z${id}`,
});

/** F, M, E bout à bout (41,5 m, 4,70 m d'écart), six cases chacune, zones abritées sous « Site ». */
function legumes(): FermePourModule {
  const lettres = ['F', 'M', 'E'];
  return {
    batiments: lettres.map((l, t) => bat(l, 100, t * 46.2, 41.5, 6)),
    zones: [
      SITE,
      ...lettres.flatMap((l) => [
        { id: `z${l}`, nom: `Serre ${l}`, parentId: 'site' },
        ...[1, 2, 3, 4, 5, 6].map((c) => ({ id: `z${l}${String(c)}`, nom: `${l}${String(c)}`, parentId: `z${l}` })),
      ]),
    ],
  };
}

/** Pivoines (2), attente (1), asperges (4, 3, 3) côte à côte, zones sous « Site ». */
function grande(): FermePourModule {
  const defs: [string, number, number][] = [['p', 2, 0], ['a', 1, 19.2], ['s1', 4, 28.8], ['s2', 3, 67.2], ['s3', 3, 96]];
  return {
    batiments: defs.map(([id, n, ouest]) => bat(id, ouest + (n * 9.6) / 2, 20, 40, n)),
    zones: [SITE, ...defs.map(([id]) => ({ id: `z${id}`, nom: id, parentId: 'site' }))],
  };
}

const accepte = (r: ResultatModule): ModuleCree => {
  if (!r.ok) throw new Error(r.refus);
  return r;
};
const tri = (f: FermePourModule): string[] => [...f.batiments.map((b) => b.id), ...f.zones.map((z) => `${z.id}:${String(z.parentId)}`)].sort();

describe('T112 : les deux cas du ticket sous une zone « Site »', () => {
  it('serre à légumes : module sous « Site », 18 zones dessous, annuler remet tout', () => {
    const ferme = legumes();
    const r = accepte(regrouperEnModule(ferme, ['F', 'M', 'E'], MODULE));
    expect(r.zoneModule.parentId).toBe('site');
    expect(r.zones).toHaveLength(18);
    expect([...r.zonesRetirees].sort()).toEqual(['zE', 'zF', 'zM']);
    const apres = appliquerModule(ferme, r);
    expect(apres.zones.find((z) => z.id === 'zm')?.parentId).toBe('site');
    expect(apres.zones.filter((z) => z.parentId === 'zm')).toHaveLength(18);
    expect(tri(defaireModule(apres, r))).toEqual(tri(ferme));
  });

  it('grande serre : module sous « Site », 5 zones sur leurs chapelles, annuler remet tout', () => {
    const ferme = grande();
    const r = accepte(regrouperEnModule(ferme, ['p', 'a', 's1', 's2', 's3'], MODULE));
    expect(r.zoneModule.parentId).toBe('site');
    expect(r.zones.find((z) => z.id === 'zs1')).toMatchObject({ chapelleDebut: 4, chapelleFin: 7, parentId: 'zm' });
    const apres = appliquerModule(ferme, r);
    expect(apres.zones.filter((z) => z.parentId === 'zm').map((z) => z.id).sort()).toEqual(['za', 'zp', 'zs1', 'zs2', 'zs3']);
    expect(tri(defaireModule(apres, r))).toEqual(tri(ferme));
  });

  it('le résumé donne l’allée avec deux décimales : « 4,70 m »', () => {
    expect(accepte(regrouperEnModule(legumes(), ['F', 'M', 'E'], MODULE)).resume).toContain('allées de 4,70 m');
  });
});
