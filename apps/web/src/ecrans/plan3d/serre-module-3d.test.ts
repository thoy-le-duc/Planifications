/**
 * T108 — 3D : les chapelles d'une serre sont celles de sa grille (T88), jamais déduites de la largeur ; poteaux sur les lignes
 * entre chapelles et à chaque travée sur la longueur (la travée = la largeur d'allée) ; la serre-module a sa structure verte.
 * Serre à légumes : 128,8 × 57,6 m, 6 chapelles de 9,60 m, 3 tronçons de (128,8 − 2 × 4,4) / 3 = 40 m, allées de 4,40 m.
 * Pur : le plan écrit à la main, puis la scène, sous Node.
 */
import { describe, expect, it } from 'vitest';
import type { BatimentPlan, Plan } from '../plan/calculs.ts';
import { TEINTE_STRUCTURE_MODULE } from './structure-serre.ts';
import { versScene, type BatimentScene } from './scene.ts';

/** Les champs de T108, toujours posés par versScene (optionnels dans le type pour les maquettes des autres tests). */
type Serre = BatimentScene & Required<Pick<BatimentScene, 'lignesPoteaux' | 'rangeesPoteaux' | 'gouttieres' | 'serreModule' | 'allees'>>;

const serre = (extra: Partial<BatimentPlan>): BatimentPlan => ({
  id: 'sv',
  nom: 'Serre à légumes',
  type: 'serre_chapelle',
  longueurM: 128.8,
  largeurM: 57.6,
  hauteurM: 5,
  centre: { x: 50, y: 30 },
  orientationDeg: 0,
  zoneId: null,
  ...extra,
});

function batimentScene(b: BatimentPlan): Serre {
  const plan = {
    saison: { id: 's', nom: '2026', debut: '2026-01-05', fin: '2026-01-25' },
    semaines: [{ annee: 2026, semaine: 1, libelle: 'S01', lundi: '2026-01-05' }],
    semaineCourante: 0,
    lignes: [],
    batiments: [b],
  } as unknown as Plan;
  const r = versScene(plan, 0).batiments[0];
  if (r?.lignesPoteaux === undefined || r.rangeesPoteaux === undefined || r.gouttieres === undefined || r.serreModule === undefined || r.allees === undefined) throw new Error('bâtiment incomplet');
  return { ...r, lignesPoteaux: r.lignesPoteaux, rangeesPoteaux: r.rangeesPoteaux, gouttieres: r.gouttieres, serreModule: r.serreModule, allees: r.allees };
}

const GRILLE = { nbChapelles: 6, nbTroncons: 3, largeurAlleeM: 4.4 } as const;
const pas = (v: readonly number[]): number[] => v.slice(1).map((x, i) => x - (v[i] ?? 0));

describe('T108 : les chapelles sont celles de la grille', () => {
  it('6 × 3 sur 57,6 m : 6 chapelles de 9,60 m, 5 lignes de poteaux intérieures', () => {
    const b = batimentScene(serre(GRILLE));
    expect(b.nefs).toBe(6);
    expect(b.largeur / b.nefs).toBeCloseTo(9.6, 9);
    expect(b.lignesPoteaux).toHaveLength(5);
    b.lignesPoteaux.forEach((x, i) => { expect(x).toBeCloseTo(-28.8 + 9.6 * (i + 1), 9); });
  });

  it('le nombre de chapelles suit la grille, pas la largeur', () => {
    expect(batimentScene(serre({ nbChapelles: 3, nbTroncons: 1 })).nefs).toBe(3);
    expect(batimentScene(serre({ nbChapelles: 12, nbTroncons: 1, largeurM: 20 })).nefs).toBe(12);
  });

  it('une serre sans grille : une seule nef, quelle que soit sa largeur, et aucun poteau', () => {
    for (const largeurM of [3, 9, 30, 57.6, 200]) {
      const b = batimentScene(serre({ largeurM }));
      expect(b.nefs, String(largeurM)).toBe(1);
      expect(b.lignesPoteaux).toEqual([]);
      expect(b.rangeesPoteaux).toEqual([]);
      expect(b.serreModule).toBe(false);
    }
  });

  it('un tunnel ou un volume garde une nef et pas de poteau', () => {
    for (const type of ['serre_tunnel', 'hangar'] as const) {
      const b = batimentScene(serre({ type, ...GRILLE }));
      expect(b.nefs).toBe(1);
      expect(b.rangeesPoteaux).toEqual([]);
    }
  });
});

describe('T108 : poteaux sur la longueur, une travée = la largeur d’allée', () => {
  const b = batimentScene(serre(GRILLE));
  const demi = 128.8 / 2;
  const troncons = [
    [-demi, -demi + 40],
    [-demi + 44.4, -demi + 84.4],
    [-demi + 88.8, demi],
  ] as const;

  it('chaque tronçon : travées égales d’environ 4,40 m, du début à la fin, sans rangée collée à une autre', () => {
    for (const [debut, fin] of troncons) {
      const dedans = b.rangeesPoteaux.filter((z) => z >= debut - 1e-6 && z <= fin + 1e-6);
      expect(dedans[0]).toBeCloseTo(debut, 9);
      expect(dedans.at(-1)).toBeCloseTo(fin, 9);
      expect(dedans).toHaveLength(10);
      const ecarts = pas(dedans);
      for (const e of ecarts) {
        expect(e).toBeCloseTo(40 / 9, 2);
        expect(e).toBeGreaterThan(4.4 / 2);
        expect(e).toBeLessThanOrEqual(4.4 * 1.1);
      }
    }
    // Aucun écart entre rangées voisines sous la moitié de la travée, allées comprises.
    for (const e of pas(b.rangeesPoteaux)) expect(e).toBeGreaterThan(4.4 / 2);
  });

  it('aucun poteau au milieu d’une allée : les rangées sont dans un tronçon', () => {
    const aMilieu = b.rangeesPoteaux.filter((z) => troncons.every(([d, f]) => z < d - 1e-6 || z > f + 1e-6));
    expect(aMilieu).toEqual([]);
    expect(b.rangeesPoteaux.some((z) => z > troncons[0][1] + 1e-6 && z < troncons[1][0] - 1e-6)).toBe(false);
  });

  it('chaque allée est bordée de deux rangées distantes de la largeur d’allée', () => {
    for (const [i, [, fin]] of troncons.slice(0, 2).entries()) {
      const suivant = troncons[i + 1]?.[0] ?? NaN;
      expect(suivant - fin).toBeCloseTo(4.4, 9);
      expect(b.rangeesPoteaux.some((z) => Math.abs(z - fin) < 1e-6)).toBe(true);
      expect(b.rangeesPoteaux.some((z) => Math.abs(z - suivant) < 1e-6)).toBe(true);
    }
  });

  it('un seul tronçon, sans allée (travée nulle) : seulement les deux bouts de la serre', () => {
    const un = batimentScene(serre({ nbChapelles: 4, nbTroncons: 1 }));
    expect(un.lignesPoteaux).toHaveLength(3);
    expect(un.rangeesPoteaux).toEqual([-demi, demi]);
  });
});

describe('T108 : allées visibles, parois, garde-fous', () => {
  it('les allées entre tronçons sont données (centre et largeur), une de moins que de tronçons', () => {
    const b = batimentScene(serre(GRILLE));
    expect(b.largeurAllee).toBeCloseTo(4.4, 9);
    expect(b.allees).toHaveLength(2);
    expect(b.allees[0]).toBeCloseTo(-64.4 + 40 + 2.2, 9);
    expect(b.allees[1]).toBeCloseTo(-64.4 + 84.4 + 2.2, 9);
    expect(batimentScene(serre({ nbChapelles: 4, nbTroncons: 1 })).allees).toEqual([]);
    expect(batimentScene(serre({})).allees).toEqual([]);
  });

  it('pièces : poteaux sur les deux parois et chaque ligne, gouttières, un sol d’allée de teinte distincte par allée', async () => {
    const { piecesDeStructure } = await import('./structure-serre.ts');
    const b = batimentScene(serre(GRILLE));
    const pieces = piecesDeStructure([b]);
    const poteaux = pieces.filter((p) => p.ey > 1);
    expect(poteaux).toHaveLength((5 + 2) * b.rangeesPoteaux.length);
    const sols = pieces.filter((p) => p.ey < 0.1 && p.ez === 4.4);
    expect(sols).toHaveLength(2);
    expect(new Set(sols.map((p) => p.teinte)).size).toBe(1);
    expect(sols[0]?.teinte).not.toBe(TEINTE_STRUCTURE_MODULE);
    for (const p of poteaux) expect(Math.min(p.ex, p.ez)).toBeGreaterThanOrEqual(0.3);
  });

  it('allée plus large qu’un tronçon : une travée par tronçon, aucune rangée aberrante', () => {
    const b = batimentScene(serre({ nbChapelles: 2, nbTroncons: 3, largeurAlleeM: 40, longueurM: 128.8 }));
    // tronçons de (128,8 − 80) / 3 = 16,27 m, travée de 40 m : une seule travée, rangées aux deux bouts.
    expect(b.rangeesPoteaux).toHaveLength(6);
    for (const z of b.rangeesPoteaux) expect(Math.abs(z)).toBeLessThanOrEqual(64.4 + 0.01);
  });

  it('allée minuscule : pas d’explosion du nombre de rangées', () => {
    const b = batimentScene(serre({ nbChapelles: 2, nbTroncons: 3, largeurAlleeM: 0.01 }));
    expect(b.rangeesPoteaux.length).toBeLessThanOrEqual(3 * 61);
  });

  it('nombre de tronçons ou de chapelles incohérent : une nef, rien d’autre', () => {
    for (const extra of [{ nbChapelles: 2, nbTroncons: 2.5 }, { nbChapelles: 2.5, nbTroncons: 2 }, { nbChapelles: 2, nbTroncons: 0 }, { nbChapelles: 2, nbTroncons: 3, largeurAlleeM: 100 }]) {
      const b = batimentScene(serre({ ...extra, largeurAlleeM: extra.largeurAlleeM ?? 4.4 }));
      expect(b.nefs).toBe(1);
      expect(b.rangeesPoteaux).toEqual([]);
      expect(b.allees).toEqual([]);
    }
  });
});

describe('T108 : la serre-module', () => {
  it('une serre en grille de plusieurs chapelles : structure verte et gouttières entre les chapelles', () => {
    const b = batimentScene(serre(GRILLE));
    expect(b.serreModule).toBe(true);
    expect(b.gouttieres).toHaveLength(7);
    expect(b.gouttieres[0]).toBeCloseTo(-28.8, 9);
    expect(b.gouttieres.at(-1)).toBeCloseTo(28.8, 9);
    const [r, g, bl] = [(TEINTE_STRUCTURE_MODULE >> 16) & 255, (TEINTE_STRUCTURE_MODULE >> 8) & 255, TEINTE_STRUCTURE_MODULE & 255];
    expect(g).toBeGreaterThan(r);
    expect(g).toBeGreaterThan(bl);
  });

  it('une seule chapelle en grille ou sans grille : pas une serre-module', () => {
    expect(batimentScene(serre({ nbChapelles: 1, nbTroncons: 1 })).serreModule).toBe(false);
    expect(batimentScene(serre({})).serreModule).toBe(false);
    expect(batimentScene(serre({})).gouttieres).toEqual([]);
  });
});

describe('T108 : pièces dessinées', () => {
  it('un poteau par croisement ligne × rangée, une gouttière par ligne de chapelle, un seul maillage', async () => {
    const { piecesDeStructure } = await import('./structure-serre.ts');
    const b = batimentScene(serre(GRILLE));
    const pieces = piecesDeStructure([b]);
    expect(pieces).toHaveLength((b.lignesPoteaux.length + 2) * b.rangeesPoteaux.length + 7 + 2);
    expect(piecesDeStructure([batimentScene(serre({}))])).toEqual([]);
  });
});
