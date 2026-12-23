/**
 * T122c (règles 1, 2, 5) — à hauteur d'homme : se poser dans l'allée, avancer sans traverser ni sol,
 * ni paroi, ni bâtiment, entrer et sortir des serres par les pignons, voler sans rien traverser.
 * Contrat : ./test/contrat-allee.ts.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { BatimentMonde, DonneesMonde, ModuleAllee, PlancheMonde, PointSol, PoseVue, Regard } from './test/contrat-allee.ts';
import { projeter, tourner } from './test/projection.ts';

const CHEMIN = './allee.ts';
let m: ModuleAllee;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleAllee;
});

const planche = (id: string, x: number, z: number, plus: Partial<PlancheMonde> = {}): PlancheMonde => ({ id, zoneId: 'z', x, z, longueur: 30, largeur: 1, angle: 0, haut: 0.3, ...plus });
const batiment = (plus: Partial<BatimentMonde> = {}): BatimentMonde => ({ id: 'b', zoneId: null, x: 0, z: 0, largeur: 8, profondeur: 40, hauteur: 3.2, angle: 0, forme: 'tunnel', nefs: 1, ...plus });

/** Repère local d'un rectangle tourné (inverse de la rotation de three). */
const local = (r: { readonly x: number; readonly z: number; readonly angle: number }, p: PointSol): PointSol => tourner(p.x - r.x, p.z - r.z, -r.angle);
const surPlanche = (v: PlancheMonde, p: PointSol): boolean => {
  const l = local(v, p);
  return Math.abs(l.x) < v.longueur / 2 && Math.abs(l.z) < v.largeur / 2;
};
const dansBatiment = (b: BatimentMonde, p: PointSol): boolean => {
  const l = local(b, p);
  return Math.abs(l.x) < b.largeur / 2 && Math.abs(l.z) < b.profondeur / 2;
};
const ecartCap = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** Marche longue dans une direction, un petit pas à la fois comme au doigt. */
function marcher(monde: unknown, de: PointSol, cap: number, metres: number): PointSol[] {
  const chemin = [de];
  let p = de;
  for (let i = 0; i < metres / 0.05; i += 1) {
    p = m.avancer(monde, p, Math.sin(cap) * 0.05, Math.cos(cap) * 0.05);
    chemin.push(p);
  }
  return chemin;
}

/** Une petite ferme : plein champ, un tunnel tourné avec ses planches, un hangar. */
const ANGLE = 0.6;
const TUNNEL = batiment({ id: 'tunnel', zoneId: 't1', x: 40, z: 10, angle: ANGLE });
const HANGAR = batiment({ id: 'hangar', x: -30, z: 0, largeur: 10, profondeur: 14, hauteur: 5, forme: 'volume' });
const dansTunnel = (i: number, haut = 0.3): PlancheMonde => {
  const p = tourner(-2.4 + i * 1.6, 0, ANGLE);
  return planche(`t${String(i)}`, TUNNEL.x + p.x, TUNNEL.z + p.z, { zoneId: 't1', angle: ANGLE + Math.PI / 2, haut });
};
const FERME: DonneesMonde = {
  planches: [...[0, 1, 2, 3].map((i) => planche(`c${String(i)}`, 0, i * 1.5)), ...[0, 1, 2, 3].map((i) => dansTunnel(i, i === 2 ? 2 : 0.3))],
  batiments: [TUNNEL, HANGAR],
};

/** Le regard posé devant une planche ; l'absence d'abord fait échouer le test. */
function devant(monde: unknown, id: string, cap: number): Regard {
  const r = m.regardPlanche(monde, id, cap);
  if (r === null) throw new Error('aucun abord');
  return r;
}

describe('T122c : où l’on se pose', () => {
  it.each(FERME.planches.map((v) => v.id))('planche %s : dans le passe-pied, à 1,65 m, la planche au milieu de l’écran', (id) => {
    const monde = m.mondeDe(FERME);
    const v = FERME.planches.find((x) => x.id === id);
    if (v === undefined) throw new Error('planche absente');
    for (const cap of [0, 1.5, 3, -2]) {
      const r = m.regardPlanche(monde, id, cap);
      if (r === null) throw new Error('aucun abord');
      for (const autre of FERME.planches) expect(surPlanche(autre, r), `sur la planche ${autre.id}`).toBe(false);
      expect(dansBatiment(HANGAR, r)).toBe(false);
      expect(dansBatiment(TUNNEL, r), 'du bon côté de la bâche').toBe(id.startsWith('t'));
      const l = local(v, r);
      expect(Math.abs(l.z), 'juste à côté').toBeLessThan(v.largeur / 2 + 1.3);
      expect(Math.abs(l.x)).toBeLessThan(v.longueur / 2);
      const pose = m.poseDe(monde, r);
      expect(pose.position.y).toBeCloseTo(1.65, 5);
      const ecran = projeter(pose, pose.champ ?? 40, 393 / 780, { x: v.x, y: 0.2, z: v.z });
      expect(ecran.profondeur).toBeGreaterThan(0);
      expect(Math.abs(ecran.x)).toBeLessThan(0.6);
      expect(Math.abs(ecran.y)).toBeLessThan(0.6);
    }
  });

  it('on arrive dans le sens où l’on regardait : jamais plus d’un quart de tour', () => {
    const monde = m.mondeDe(FERME);
    for (const cap of [0.4, 1.2, 2.5, -0.7, -2.2]) expect(ecartCap(m.regardPlanche(monde, 'c1', cap)?.cap ?? Infinity, cap)).toBeLessThan(Math.PI / 2 + 0.3);
  });

  it('passe-pied d’un seul côté, l’autre planche collée : on se met du côté libre', () => {
    const colles = [planche('a', 0, 0), planche('b', 0, 1), planche('c', 0, 2.4)];
    const r = m.regardPlanche(m.mondeDe({ planches: colles, batiments: [] }), 'b', 0);
    expect(r?.z).toBeGreaterThan(1.5);
    expect(r?.z).toBeLessThan(1.9);
  });

  it('collée des deux côtés : en bout de planche, sur aucun plant ; planche inconnue : rien', () => {
    const colles = [planche('a', 0, 0), planche('b', 0, 1), planche('c', 0, 2)];
    const monde = m.mondeDe({ planches: colles, batiments: [] });
    const r = m.regardPlanche(monde, 'b', 0);
    if (r === null) throw new Error('aucun abord');
    for (const v of colles) expect(surPlanche(v, r)).toBe(false);
    expect(m.regardPlanche(monde, 'zzz', 0)).toBeNull();
  });

  it('une zone sous serre : à l’intérieur, dans une allée ; une serre vide aussi', () => {
    for (const d of [FERME, { ...FERME, planches: [] }]) {
      const r = m.regardZone(m.mondeDe(d), 't1', 1);
      if (r === null) throw new Error('aucun abord');
      expect(dansBatiment(TUNNEL, r)).toBe(true);
      for (const v of d.planches) expect(surPlanche(v, r)).toBe(false);
    }
  });

  it('planche contre la bâche : on se met à l’intérieur, jamais derrière la paroi', () => {
    const b = batiment({ largeur: 9 });
    const bord = { angle: Math.PI / 2, haut: 0.3, largeur: 0.8 };
    const monde = m.mondeDe({ planches: [planche('bord', -3.85, 0, bord), planche('voisine', -2.75, 0, bord)], batiments: [b] });
    for (const cap of [0, 2, -2]) {
      const r = devant(monde, 'bord', cap);
      expect(r.x).toBeGreaterThan(-3.45);
      expect(r.x).toBeLessThan(-3.15);
    }
  });

  it('sous un tunnel de 1,5 m de haut, la tête reste sous la bâche', () => {
    const bas = batiment({ hauteur: 1.5 });
    const monde = m.mondeDe({ planches: [], batiments: [bas] });
    expect(m.hauteurOeil(monde, { x: 0, z: 0 })).toBeLessThan(1.5);
    expect(m.hauteurOeil(monde, { x: 20, z: 0 })).toBeCloseTo(1.65, 5);
  });
});

describe('T122c : avancer', () => {
  it('dans tous les sens et longtemps : jamais dans le hangar, jamais à travers la bâche', () => {
    const monde = m.mondeDe(FERME);
    for (let k = 0; k < 24; k += 1) {
      const cap = (k * Math.PI) / 12;
      for (const id of ['c1', 't1']) {
        const de = m.regardPlanche(monde, id, cap);
        if (de === null) throw new Error('aucun abord');
        let avant: PointSol = de;
        for (const p of marcher(monde, de, cap, 90)) {
          expect(dansBatiment(HANGAR, p)).toBe(false);
          if (dansBatiment(TUNNEL, avant) !== dansBatiment(TUNNEL, p)) {
            // Entrer ou sortir : par un pignon, à hauteur de porte (le milieu de la nef).
            const l = local(TUNNEL, p);
            expect(Math.abs(Math.abs(l.z) - TUNNEL.profondeur / 2), 'par un pignon').toBeLessThan(0.2);
            expect(Math.abs(l.x), 'par la porte').toBeLessThan(0.8);
          }
          avant = p;
        }
      }
    }
  });

  it('sous la serre, on sort par le bout, même en visant à côté de la porte, et on rentre de même', () => {
    const monde = m.mondeDe({ planches: [], batiments: [batiment()] });
    const dehors = marcher(monde, { x: 2.5, z: 0 }, 0, 30).at(-1);
    expect(dehors?.z).toBeGreaterThan(21);
    const dedans = marcher(monde, { x: -2.5, z: 25 }, Math.PI, 15).at(-1);
    expect(dedans?.z).toBeLessThan(18);
  });

  it('serre à deux chapelles : on passe de l’une à l’autre, une porte à chaque bout de chacune', () => {
    const b = batiment({ largeur: 16, nefs: 2, forme: 'chapelles' });
    const monde = m.mondeDe({ planches: [], batiments: [b] });
    expect(marcher(monde, { x: -4, z: 0 }, Math.PI / 2, 8).at(-1)?.x).toBeCloseTo(4, 1);
    for (const x of [-4, 4]) expect(marcher(monde, { x, z: 0 }, 0, 30).at(-1)?.z).toBeGreaterThan(21);
  });

  it('contre un mur, de biais, on glisse le long ; de face, on s’arrête devant', () => {
    const monde = m.mondeDe({ planches: [], batiments: [HANGAR] });
    const biais = marcher(monde, { x: -20, z: 0 }, -Math.PI / 2 + 0.6, 12).at(-1);
    expect(biais?.z).toBeGreaterThan(5);
    const face = marcher(monde, { x: -20, z: 0 }, -Math.PI / 2, 12).at(-1);
    expect(face?.x).toBeGreaterThan(-25);
    expect(face?.x).toBeLessThan(-24);
  });

  it('une planche basse s’enjambe, une culture haute se longe', () => {
    const de = { x: 0, z: 0 };
    const bas = m.mondeDe({ planches: [planche('a', 0, 2)], batiments: [] });
    expect(marcher(bas, de, 0, 4).at(-1)?.z).toBeCloseTo(4, 1);
    const haut = m.mondeDe({ planches: [planche('a', 0, 2, { haut: 2 })], batiments: [] });
    expect(marcher(haut, de, 0, 4).at(-1)?.z).toBeLessThan(1.5);
    expect(marcher(haut, de, 0.8, 8).at(-1)?.x).toBeGreaterThan(4);
  });

  it('les cultures ont poussé autour de nous (autre semaine) : on en sort, sans être bloqué', () => {
    const monde = m.mondeDe({ planches: [planche('a', 0, 0, { haut: 2 })], batiments: [] });
    const sorties = [0, Math.PI].map((cap) => Math.abs(marcher(monde, { x: 0, z: 0.1 }, cap, 4).at(-1)?.z ?? 0));
    expect(Math.max(...sorties)).toBeGreaterThan(1);
  });

  it('passe-pied de 20 cm entre deux cultures hautes : on avance quand même', () => {
    const monde = m.mondeDe({ planches: [planche('a', 0, 0, { haut: 2 }), planche('b', 0, 1.2, { haut: 2 })], batiments: [] });
    expect(marcher(monde, { x: -10, z: 0.6 }, Math.PI / 2, 8).at(-1)?.x).toBeGreaterThan(-3);
  });

  it('on ne se perd pas dans la prairie : on reste aux abords de la ferme', () => {
    const p = marcher(m.mondeDe(FERME), { x: 0, z: -5 }, Math.PI, 400).at(-1);
    expect(Math.hypot(p?.x ?? Infinity, p?.z ?? Infinity)).toBeLessThan(150);
  });
});

describe('T122c : descendre et remonter', () => {
  const haut: PoseVue = { position: { x: 0, y: 60, z: 70 }, cible: { x: 5, y: 0, z: 5 } };
  const capDe = (p: PoseVue): number => Math.atan2(p.cible.x - p.position.x, p.cible.z - p.position.z);

  it('départ et arrivée exacts, jamais sous le sol, le regard tourne sans à-coup', () => {
    const monde = m.mondeDe(FERME);
    const regard = devant(monde, 'c1', capDe(haut));
    const sol = m.poseDe(monde, regard);
    for (const [a, b] of [[haut, sol], [sol, haut]] as const) {
      const t = m.trajet(monde, a, b, 600);
      expect(t.dureeMs).toBe(600);
      expect(t.au(600)).toEqual(b);
      expect(t.au(0).position).toEqual(a.position);
      let avant = t.au(0);
      for (let e = 10; e <= 600; e += 10) {
        const p = t.au(e);
        expect(p.position.y).toBeGreaterThan(1.6);
        const v = (q: PoseVue) => {
          const d = [q.cible.x - q.position.x, q.cible.y - q.position.y, q.cible.z - q.position.z] as const;
          const n = Math.hypot(...d);
          return d.map((x) => x / n);
        };
        const [u, w] = [v(avant), v(p)];
        const angle = Math.acos(Math.min(1, u.reduce((s, x, i) => s + x * (w[i] ?? 0), 0)));
        expect(angle, `à ${String(e)} ms`).toBeLessThan(0.1);
        avant = p;
      }
    }
  });

  it('animations réduites : aucun vol, on y est tout de suite', () => {
    const monde = m.mondeDe(FERME);
    const sol = m.poseDe(monde, devant(monde, 'c1', 0));
    const t = m.trajet(monde, haut, sol, 0);
    expect(t.dureeMs).toBe(0);
    expect(t.au(0)).toEqual(sol);
  });

  it('un bâtiment sur le chemin, ou une paroi d’une allée à l’autre : saut direct, rien n’est traversé', () => {
    const monde = m.mondeDe(FERME);
    const pose = (id: string): PoseVue => m.poseDe(monde, devant(monde, id, 0));
    expect(m.trajet(monde, pose('c1'), pose('t1'), 600).dureeMs).toBe(0);
    expect(m.trajet(monde, pose('c1'), pose('c2'), 600).dureeMs).toBe(600);
    const derriere: PoseVue = { position: { x: -45, y: 1.65, z: 0 }, cible: { x: -40, y: 1.65, z: 0 } };
    expect(m.trajet(monde, { position: { x: -10, y: 2, z: 0 }, cible: { x: -40, y: 1, z: 0 } }, derriere, 600).dureeMs).toBe(0);
  });
});

describe('T122c : toucher une planche à hauteur d’homme', () => {
  it('le feuillage d’une culture haute répond pour sa planche, pas la planche derrière ; un bâtiment cache', () => {
    const planches = [planche('tomates', 0, 3, { haut: 2 }), planche('salades', 0, 6)];
    const monde = m.mondeDe({ planches, batiments: [batiment({ id: 'mur', x: 0, z: -10, largeur: 30, profondeur: 4, forme: 'volume' })] });
    const oeil = { x: 0, y: 1.65, z: 0 };
    expect(m.plancheVisee(monde, oeil, { x: 0, y: -0.1, z: 1 })).toBe('tomates');
    expect(m.plancheVisee(monde, oeil, { x: 0, y: 0.3, z: 1 })).toBeNull();
    const derriere = m.mondeDe({ planches: [planche('cachee', 0, -14, { haut: 1.5 })], batiments: [batiment({ x: 0, z: -10, largeur: 30, profondeur: 4, forme: 'volume' })] });
    expect(m.plancheVisee(derriere, oeil, { x: 0, y: -0.02, z: -1 })).toBeNull();
  });
});

describe('T122c (relecture) : où l’on se pose, cas difficiles', () => {
  const debout = { angle: Math.PI / 2, largeur: 0.8 };
  /** Le meilleur temps de cinq essais (ms) : la machine partagée ne compte pas. */
  const chrono = (f: () => void): number =>
    Math.min(
      ...Array.from({ length: 5 }, () => {
        const t = performance.now();
        f();
        return performance.now() - t;
      }),
    );

  it('serre de 200 m vide, ou 240 planches collées : moins de 16 ms, et un poste utile', () => {
    const longue = batiment({ id: 's', zoneId: 's', largeur: 60, profondeur: 200, hauteur: 5, forme: 'chapelles', nefs: 6 });
    const vide = m.mondeDe({ planches: [], batiments: [longue] });
    expect(chrono(() => m.regardZone(vide, 's', 0))).toBeLessThan(16);
    expect(m.regardZone(vide, 's', 0)).not.toBeNull();
    const collees = Array.from({ length: 240 }, (_, i) => planche(`p${String(i)}`, -28 + (i % 60) * 0.8 + 0.4, -75 + Math.floor(i / 60) * 50, { ...debout, longueur: 50, zoneId: 's' }));
    const pleine = m.mondeDe({ planches: collees, batiments: [longue] });
    for (const id of ['p0', 'p90', 'p239']) {
      expect(chrono(() => m.regardPlanche(pleine, id, 0)), id).toBeLessThan(16);
      expect(dansBatiment(longue, devant(pleine, id, 0))).toBe(true);
    }
  });

  it('passe-pied de 10 cm : au bout de la planche, qui file devant soi', () => {
    const planches = Array.from({ length: 9 }, (_, i) => planche(`p${String(i)}`, i * 0.9, 0, debout));
    const monde = m.mondeDe({ planches, batiments: [] });
    for (const cap of [0, Math.PI]) {
      const r = devant(monde, 'p4', cap);
      for (const v of planches) expect(surPlanche(v, r)).toBe(false);
      expect(Math.abs(r.x - 3.6)).toBeLessThan(0.5);
      expect(Math.abs(r.z)).toBeLessThan(17);
      expect(ecartCap(r.cap, cap), 'on regarde vers la planche, sans demi-tour').toBeLessThan(0.5);
    }
  });

  it('aucune place nulle part : un poste quand même, sous la serre, plutôt que rien', () => {
    const b = batiment({ largeur: 8, profondeur: 30 });
    const planches = Array.from({ length: 10 }, (_, i) => planche(`p${String(i)}`, -3.6 + i * 0.8, 0, { ...debout, longueur: 30 }));
    const monde = m.mondeDe({ planches, batiments: [b] });
    for (const v of planches) expect(dansBatiment(b, devant(monde, v.id, 0)), v.id).toBe(true);
  });

  it('culture haute : au bord opposé du passe-pied, le regard file le long du rang (pas le nez dans une grappe)', () => {
    const monde = m.mondeDe({ planches: [planche('tomates', 0, 0, { haut: 2, largeur: 0.8 }), planche('vide', 0, 1.1, { haut: 0.1, largeur: 0.8 })], batiments: [batiment({ x: 0, z: -4, largeur: 40, profondeur: 6, forme: 'volume' })] });
    const r = devant(monde, 'tomates', Math.PI / 2);
    expect(r.z, 'contre la planche voisine, sans marcher dessus').toBeGreaterThan(0.55);
    expect(r.z).toBeLessThan(0.7);
    expect(ecartCap(r.cap, Math.PI / 2), 'presque le long du rang').toBeLessThan(0.09);
  });

  it('planche de rive : on la regarde depuis l’intérieur, même si le côté de la bâche est plus large', () => {
    const b = batiment({ largeur: 10 });
    const monde = m.mondeDe({ planches: [planche('rive', -3.3, 0, debout), planche('voisine', -2.2, 0, debout)], batiments: [b] });
    for (const cap of [0, 1.5, 3, -1.5]) expect(devant(monde, 'rive', cap).x).toBeGreaterThan(-2.9);
  });
});

describe('T122c (relecture) : le toit d’une serre', () => {
  it('descendre dessous ou en remonter : un fondu court, jamais une pose à travers la bâche', () => {
    const monde = m.mondeDe(FERME);
    const haut: PoseVue = { position: { x: 0, y: 60, z: 70 }, cible: { x: 40, y: 0, z: 10 } };
    const sol = m.poseDe(monde, devant(monde, 't1', 0));
    for (const [a, b] of [[haut, sol], [sol, haut]] as const) {
      const t = m.trajet(monde, a, b, 600);
      expect(t.fondu).toBe(true);
      expect(t.dureeMs).toBeGreaterThan(100);
      expect(t.dureeMs).toBeLessThanOrEqual(400);
      for (let e = 0; e <= t.dureeMs; e += 10) expect([a, b]).toContainEqual(t.au(e));
      expect(t.au(t.dureeMs)).toEqual(b);
      // Animations réduites : ni vol ni fondu.
      const net = m.trajet(monde, a, b, 0);
      expect(net.dureeMs).toBe(0);
      expect(net.fondu ?? false).toBe(false);
    }
    expect(m.trajet(monde, haut, m.poseDe(monde, devant(monde, 'c1', 0)), 600).fondu ?? false).toBe(false);
  });
});
