/**
 * Tests d'acceptation T103 — la ferme vit : chauffage en marche → lueur chaude dans la serre (plus visible la nuit) ;
 * voile tiré → voile visible. Rien sans état saisi. Partie pure (plan3d/vivante.ts).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { BatimentScene, OuverturesBatiment } from './scene.ts';

interface ModuleVivante {
  lueursChauffage(batiments: readonly BatimentScene[]): readonly { readonly id: string; readonly x: number; readonly z: number; readonly angle: number; readonly largeur: number; readonly profondeur: number }[];
  voilesTires(batiments: readonly BatimentScene[]): readonly { readonly id: string; readonly x: number; readonly y: number; readonly z: number }[];
  opaciteLueur(nuit: boolean): number;
}

const CHEMIN_VIVANTE = './vivante.ts';
let m: ModuleVivante;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN_VIVANTE)) as ModuleVivante;
});

const AUCUNE: OuverturesBatiment = { lateraux: false, faitage: false, portes: false, chauffage: false, voile: false };
const serre = (id: string, ouvertures?: Partial<OuverturesBatiment>): BatimentScene => ({
  id,
  nom: id,
  type: 'serre_tunnel',
  zoneId: `z-${id}`,
  x: 10,
  z: -4,
  largeur: 8,
  profondeur: 30,
  hauteur: 3.5,
  angle: 0.2,
  forme: 'tunnel',
  arceaux: [],
  nefs: 1,
  opacite: 0.2,
  couleur: '#ffffff',
  ...(ouvertures === undefined ? {} : { ouvertures: { ...AUCUNE, ...ouvertures } }),
});

describe('T103 : lueur du chauffage', () => {
  it('chauffage en marche : une lueur dans la serre, à sa place et à sa taille', () => {
    const l = m.lueursChauffage([serre('a', { chauffage: true })]);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ id: 'a', x: 10, z: -4, angle: 0.2, largeur: 8, profondeur: 30 });
  });

  it('chauffage éteint, état inconnu (aucune ouverture posée) ou autre équipement seul : aucune lueur', () => {
    expect(m.lueursChauffage([serre('a', { chauffage: false }), serre('b'), serre('c', { lateraux: true, voile: true })])).toEqual([]);
  });

  it('seules les serres chauffées ont une lueur', () => {
    expect(m.lueursChauffage([serre('a', { chauffage: true }), serre('b', { portes: true }), serre('c', { chauffage: true })]).map((x) => x.id)).toEqual(['a', 'c']);
  });

  it('la lueur est plus visible la nuit que le jour, et reste présente le jour', () => {
    expect(m.opaciteLueur(true)).toBeGreaterThan(m.opaciteLueur(false));
    expect(m.opaciteLueur(false)).toBeGreaterThan(0);
    expect(m.opaciteLueur(true)).toBeLessThanOrEqual(1);
  });
});

describe('T103 : voile tiré', () => {
  it('voile en place : un voile sous la bâche, plus bas que le faîtage ; sinon aucun', () => {
    const v = m.voilesTires([serre('a', { voile: true }), serre('b', { chauffage: true }), serre('c')]);
    expect(v.map((x) => x.id)).toEqual(['a']);
    expect(v[0]?.y).toBeGreaterThan(0);
    expect(v[0]?.y).toBeLessThan(3.5);
  });
});
