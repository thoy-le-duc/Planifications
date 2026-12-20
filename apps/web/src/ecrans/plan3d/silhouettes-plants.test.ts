/**
 * T102 — des plants qui ressemblent à ce qui pousse : une silhouette par grande famille (feuilles, fruits palissés, racines,
 * fraisiers rampants), une seule géométrie par silhouette (instanciée), plus détaillée en « Belle » qu'en « Champ ».
 * three seul, sans navigateur ni WebGL.
 */
import { describe, expect, it } from 'vitest';
import { FORMES_PLANT } from '@planif/core/croissance';
import { geometriePlant, trianglesDe } from './geometries-plants.ts';
import { RenduPlants } from './plants-rendu.ts';
import { FAMILLES_SILHOUETTE, familleDeSilhouette, TRIANGLES_BELLE, TRIANGLES_PAR_FORME, FORMES } from './plants.ts';

describe('T102 : une silhouette par grande famille', () => {
  it('les quatre grandes familles couvrent chaque forme exactement une fois', () => {
    expect(Object.keys(FAMILLES_SILHOUETTE).sort()).toEqual(['feuilles', 'fraisiers', 'fruits-palisses', 'racines']);
    const toutes = Object.values(FAMILLES_SILHOUETTE).flat();
    expect([...toutes].sort()).toEqual([...FORMES_PLANT].sort());
    for (const f of FORMES_PLANT) expect(FAMILLES_SILHOUETTE[familleDeSilhouette(f)]).toContain(f);
  });
});

describe('T102 : une seule géométrie par silhouette', () => {
  it.each(FORMES)('forme %s : le rendu rend toujours la même géométrie, celle de son InstancedMesh', (forme) => {
    const r = new RenduPlants();
    expect(r.geometrie(forme)).toBe(r.geometrie(forme));
    r.liberer();
  });

  it('deux formes ont deux géométries distinctes, jamais une par plant', () => {
    const r = new RenduPlants();
    const g = FORMES.map((f) => r.geometrie(f));
    expect(new Set(g).size).toBe(FORMES.length);
    r.liberer();
  });

  it('en « Belle », la même règle : une géométrie par forme, distincte de celle de « Champ »', () => {
    const r = new RenduPlants();
    const champ = r.geometrie('rosette');
    r.fixerQualite('belle');
    const belle = r.geometrie('rosette');
    expect(belle).not.toBe(champ);
    expect(r.geometrie('rosette')).toBe(belle);
    r.liberer();
  });
});

describe('T102 : « Belle » ajoute du détail, « Champ » garde la silhouette simple', () => {
  it.each(FORMES)('forme %s : plus de triangles en Belle, annoncés comme dessinés, dans 1 m × 1 m', (forme) => {
    const champ = geometriePlant(forme);
    const belle = geometriePlant(forme, 'belle');
    expect(trianglesDe(champ)).toBe(TRIANGLES_PAR_FORME[forme]);
    expect(trianglesDe(belle)).toBe(TRIANGLES_BELLE[forme]);
    expect(trianglesDe(belle)).toBeGreaterThan(trianglesDe(champ));
    // Pas plus de deux fois la silhouette simple : l'enveloppe de triangles de la scène tient.
    expect(trianglesDe(belle)).toBeLessThanOrEqual(2 * trianglesDe(champ));
    const p = belle.getAttribute('position');
    for (let i = 0; i < p.count; i += 1) {
      expect(p.getY(i)).toBeGreaterThanOrEqual(-1e-9);
      expect(p.getY(i)).toBeLessThanOrEqual(1 + 1e-6);
      expect(Math.abs(p.getX(i))).toBeLessThanOrEqual(0.5 + 1e-6);
      expect(Math.abs(p.getZ(i))).toBeLessThanOrEqual(0.5 + 1e-6);
    }
  });
});
