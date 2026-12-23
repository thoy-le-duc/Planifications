/**
 * T102 — jumeau 3D : des serres crédibles. Un tunnel de 40 m a 21 arceaux, une serre chapelle 3 × 2 en a 6, et
 * chaque détail décoratif (faîtières, lisses, porte de pignon) reste dans l'emprise du plan, au centimètre
 * (règle de T91 : rien d'inventé). La bâche s'éclaircit quand la caméra approche. Pur : le plan écrit à la main, la scène, sous Node.
 */
import { describe, expect, it } from 'vitest';
import type { BatimentPlan, Plan } from '../plan/calculs.ts';
import { detailAbri, opaciteBache, piecesDetail } from './detail-abris.ts';
import { versScene, type BatimentScene } from './scene.ts';

const batiment = (extra: Partial<BatimentPlan>): BatimentPlan => ({
  id: 'b',
  nom: 'Abri',
  type: 'serre_tunnel',
  longueurM: 40,
  largeurM: 9,
  hauteurM: 4,
  centre: { x: 20, y: 30 },
  orientationDeg: 0,
  zoneId: null,
  ...extra,
});

function scene(b: BatimentPlan): BatimentScene {
  const plan = {
    saison: { id: 's', nom: '2026', debut: '2026-01-05', fin: '2026-01-25' },
    semaines: [{ annee: 2026, semaine: 1, libelle: 'S01', lundi: '2026-01-05' }],
    semaineCourante: 0,
    lignes: [],
    batiments: [b],
  } as unknown as Plan;
  const r = versScene(plan, 0).batiments[0];
  if (r === undefined) throw new Error('bâtiment absent');
  return r;
}

const cm = (n: number): number => Math.round(n * 100);

describe('T102 : arceaux et chapelles', () => {
  it('un tunnel de 40 m a 21 arceaux, un arceau tous les 2 m, le dernier au pignon', () => {
    const b = scene(batiment({}));
    const d = detailAbri(b);
    expect(d.arceaux).toBe(21);
    expect(b.arceaux.at(-1)).toBeCloseTo(20, 9);
    expect(d.chapelles).toHaveLength(1);
  });

  it('une serre chapelle 3 × 2 (3 chapelles sur 2 tronçons) a 6 chapelles, chacune sur sa travée', () => {
    const b = scene(batiment({ type: 'serre_chapelle', largeurM: 28.8, longueurM: 60, nbChapelles: 3, nbTroncons: 2, largeurAlleeM: 4 }));
    const d = detailAbri(b);
    expect(d.chapelles).toHaveLength(6);
    // Trois chapelles de 9,60 m côte à côte sur chaque tronçon de 28 m, séparés par l'allée de 4 m.
    const troncons = [...new Set(d.chapelles.map((c) => cm(c.z0)))];
    expect(troncons).toHaveLength(2);
    for (const c of d.chapelles) expect(c.largeur).toBeCloseTo(9.6, 9);
    expect(cm(d.chapelles[0]?.z1 ?? 0)).toBe(cm(-30 + 28));
    expect(cm(d.chapelles[3]?.z0 ?? 0)).toBe(cm(-30 + 32));
  });

  it('une serre chapelle sans grille : une chapelle', () => {
    expect(detailAbri(scene(batiment({ type: 'serre_chapelle' }))).chapelles).toHaveLength(1);
  });

  it('un hangar : ni arceau, ni chapelle, ni pièce de détail', () => {
    const b = scene(batiment({ type: 'hangar' }));
    const d = detailAbri(b);
    expect(d.arceaux).toBe(0);
    expect(d.chapelles).toEqual([]);
    expect(d.pieces).toEqual([]);
  });
});

describe('T102 : emprise inchangée au centimètre', () => {
  const cas: readonly [string, BatimentPlan][] = [
    ['tunnel 40 × 9', batiment({})],
    ['tunnel court 1,5 × 2', batiment({ longueurM: 1.5, largeurM: 2, hauteurM: 2 })],
    ['serre 3 × 2', batiment({ type: 'serre_chapelle', largeurM: 28.8, longueurM: 60, nbChapelles: 3, nbTroncons: 2, largeurAlleeM: 4 })],
    ['serre module 6 × 3', batiment({ type: 'serre_chapelle', largeurM: 57.6, longueurM: 128.8, hauteurM: 5, nbChapelles: 6, nbTroncons: 3, largeurAlleeM: 4.4 })],
  ];
  it.each(cas)('%s : le détail couvre exactement la largeur et la longueur du plan, sans rien dépasser', (_nom, plan) => {
    const b = scene(plan);
    const d = detailAbri(b);
    expect(cm(d.emprise.largeur)).toBe(cm(plan.largeurM));
    expect(cm(d.emprise.profondeur)).toBe(cm(plan.longueurM));
    for (const p of d.pieces) {
      expect(cm(p.x + p.ex / 2), 'bord est').toBeLessThanOrEqual(cm(plan.largeurM / 2));
      expect(cm(p.x - p.ex / 2), 'bord ouest').toBeGreaterThanOrEqual(cm(-plan.largeurM / 2));
      expect(cm(p.z + p.ez / 2), 'bord nord').toBeLessThanOrEqual(cm(plan.longueurM / 2));
      expect(cm(p.z - p.ez / 2), 'bord sud').toBeGreaterThanOrEqual(cm(-plan.longueurM / 2));
      expect(p.y - p.ey / 2, 'sous le sol').toBeGreaterThanOrEqual(-1e-9);
      expect(p.y + p.ey / 2, 'au-dessus du faîtage').toBeLessThanOrEqual(plan.hauteurM + 0.05);
    }
  });

  it('piecesDetail pose les mêmes pièces en repère de scène, sans rien déplacer de la serre', () => {
    const b = scene(batiment({ orientationDeg: 30 }));
    const dedans = piecesDetail([b]);
    expect(dedans).toHaveLength(detailAbri(b).pieces.length);
    for (const p of dedans) {
      // Le centre de chaque pièce est dans le rectangle tourné de la serre.
      const dx = p.x - b.x;
      const dz = p.z - b.z;
      const lx = dx * Math.cos(b.angle) - dz * Math.sin(b.angle);
      const lz = dx * Math.sin(b.angle) + dz * Math.cos(b.angle);
      expect(Math.abs(lx)).toBeLessThanOrEqual(b.largeur / 2 + 1e-6);
      expect(Math.abs(lz)).toBeLessThanOrEqual(b.profondeur / 2 + 1e-6);
    }
  });
});

describe('T102 : pignons, portes, faîtières', () => {
  it('chaque chapelle a une faîtière et deux lisses ; chaque bout de serre une porte par chapelle', () => {
    const d = detailAbri(scene(batiment({ type: 'serre_chapelle', largeurM: 28.8, longueurM: 60, nbChapelles: 3, nbTroncons: 2, largeurAlleeM: 4 })));
    expect(d.pieces.filter((p) => p.sorte === 'faitiere')).toHaveLength(6);
    expect(d.pieces.filter((p) => p.sorte === 'lisse')).toHaveLength(12);
    expect(d.portes).toBe(6);
  });

  it('un tunnel : une porte à chaque pignon, plus étroite que le tunnel et plus basse que lui', () => {
    const b = scene(batiment({ largeurM: 5, hauteurM: 2.4 }));
    const d = detailAbri(b);
    const portes = d.pieces.filter((p) => p.sorte === 'porte');
    expect(portes).toHaveLength(2);
    expect(portes.map((p) => Math.sign(p.z)).sort()).toEqual([-1, 1]);
    for (const p of portes) {
      expect(p.ex).toBeLessThan(b.largeur);
      expect(p.ey).toBeLessThan(b.hauteur);
    }
  });
});

describe('T102 : la bâche s’éclaircit quand la caméra approche', () => {
  it('opacité pleine de loin, réduite de près, jamais nulle ni au-dessus de la base', () => {
    expect(opaciteBache(0.3, 200)).toBeCloseTo(0.3, 9);
    expect(opaciteBache(0.3, 3)).toBeLessThan(0.3);
    expect(opaciteBache(0.3, 3)).toBeGreaterThan(0.05);
    expect(opaciteBache(0.3, 0)).toBeGreaterThan(0);
  });
  it('croît avec la distance', () => {
    const o = [3, 8, 15, 30, 60].map((d) => opaciteBache(0.3, d));
    for (let i = 1; i < o.length; i += 1) expect(o[i] ?? 0).toBeGreaterThanOrEqual(o[i - 1] ?? 0);
  });
});

describe('T102 : la bâche fermée est une seule géométrie (un appel de dessin pour les bâches)', () => {
  it('demi-cylindre et deux bouts : les bouts sont aux pignons, tournés vers l’extérieur', async () => {
    const { geometrieBacheFermee } = await import('./formes.ts');
    const g = geometrieBacheFermee();
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    let nord = 0;
    let sud = 0;
    for (let i = 0; i < p.count; i += 1) {
      if (Math.abs(p.getZ(i) - 0.5) < 1e-9 && n.getZ(i) === 1) nord += 1;
      if (Math.abs(p.getZ(i) + 0.5) < 1e-9 && n.getZ(i) === -1) sud += 1;
    }
    expect(nord).toBe(12);
    expect(sud).toBe(12);
    expect(g.getIndex()?.count).toBe(10 * 6 + 2 * 30);
  });
});

describe('T122c (relecture) : dans la serre', () => {
  const CHEMIN = './detail-abris.ts';
  interface Dedans {
    piecesDetail(serres: readonly BatimentScene[], ouverte?: string | null): readonly { readonly x: number; readonly z: number; readonly ex: number; readonly ez: number }[];
    serreAutour(serres: readonly BatimentScene[], p: { readonly x: number; readonly y: number; readonly z: number }, abordsM: number): string | null;
  }

  it('portes ouvertes : le passage est libre, les battants restent dans l’emprise, le nombre de pièces ne change pas', async () => {
    const m = (await import(/* @vite-ignore */ CHEMIN)) as Dedans;
    const b = { ...scene(batiment({})), x: 0, z: 0, angle: 0 };
    const auPassage = (l: ReturnType<Dedans['piecesDetail']>) => l.filter((p) => Math.abs(p.z) + p.ez / 2 > b.profondeur / 2 - 0.2 && p.ez < 3 && Math.abs(p.x) - p.ex / 2 < 0.3);
    const [fermees, ouvertes] = [m.piecesDetail([b]), m.piecesDetail([b], b.id)];
    expect(auPassage(fermees)).toHaveLength(2);
    expect(auPassage(ouvertes)).toHaveLength(0);
    expect(m.piecesDetail([b], 'autre')).toEqual(fermees);
    expect(ouvertes).toHaveLength(fermees.length);
    for (const p of ouvertes) expect(Math.abs(p.z) + p.ez / 2).toBeLessThanOrEqual(b.profondeur / 2 + 1e-6);
  });

  it('la serre où l’on est, ou dont on approche ; vue d’en haut, aucune', async () => {
    const m = (await import(/* @vite-ignore */ CHEMIN)) as Dedans;
    const b = { ...scene(batiment({})), x: 10, z: 0, angle: 0.5 };
    expect(m.serreAutour([b], { x: 10, y: 1.65, z: 0 }, 0)).toBe('b');
    expect(m.serreAutour([b], { x: 10, y: 30, z: 0 }, 0)).toBeNull();
    const devantLaPorte = { x: 10 + 23 * Math.sin(0.5), y: 1.65, z: 23 * Math.cos(0.5) };
    expect(m.serreAutour([b], devantLaPorte, 0)).toBeNull();
    expect(m.serreAutour([b], devantLaPorte, 5)).toBe('b');
  });
});
