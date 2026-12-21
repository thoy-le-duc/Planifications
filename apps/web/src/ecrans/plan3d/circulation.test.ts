/**
 * Tests d'acceptation T118 (règles 1, 2 et 7) : le moteur de trajets des véhicules décoratifs de la ferme.
 * Pur (ni React, ni three, ni Date, ni Math.random) : même graine, mêmes trajets.
 *
 * Contrat (circulation.ts) :
 *   `genererCirculation(entree, graine)` → `Circulation` { trajets, vehicules, route }
 *     entree     : { socles, volumes, batiments, chemins? } (une `Scene` convient) ;
 *     Trajet     : { id, sorte: 'chemin' | 'route' | 'magasin', boucle, points: {x, z}[], longueur (m) } ;
 *     Vehicule   : { id, sorte: 'tracteur' | 'voiture', trajet (id), vitesse (m/s), decalage (s), versMagasin, teinte (entier ≥ 0) } ;
 *     route      : le tracé de la route du bord (anneau fermé autour de la ferme), nul si la ferme est vide.
 *   `etatDuVehicule(circulation, vehicule, tempsS)` → { x, z, cap } (cap en radians : direction (sin cap, cos cap)).
 *
 * Règles : 2 à 4 tracteurs et 2 à 5 voitures selon la taille ; tracteur ≈ 3 m/s, voiture ≈ 8 m/s ; tracteurs sur les chemins s'il y
 * en a, voitures sur la route du bord ; à défaut de chemin, tout sur la route ; jamais dans une emprise de bâtiment, serre ou
 * planche ; une voiture fait l'aller-retour jusqu'au bâtiment « magasin » s'il existe ; le mouvement suit le temps écoulé.
 */
import { describe, expect, it } from 'vitest';
import { appelsCirculation, el, etatDuVehicule, genererCirculation, type Circulation, type EntreeCirculation, type Vehicule } from './circulation.ts';
import type { CheminScene, PointScene } from './scene.ts';

const dansRect = (p: PointScene, cx: number, cz: number, ex: number, ez: number, angle: number, marge = 0): boolean => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dx = (p.x - cx) * c - (p.z - cz) * s;
  const dz = (p.x - cx) * s + (p.z - cz) * c;
  return Math.abs(dx) < ex / 2 + marge && Math.abs(dz) < ez / 2 + marge;
};

function chemin(id: string, pts: readonly PointScene[], largeur = 3): CheminScene {
  return {
    id,
    nom: null,
    largeur,
    epaisseur: 0.02,
    segments: pts.slice(1).map((b, i) => {
      const a = el(pts, i);
      return { cx: (a.x + b.x) / 2, cz: (a.z + b.z) / 2, longueur: Math.hypot(b.x - a.x, b.z - a.z), angle: Math.atan2(b.x - a.x, b.z - a.z) };
    }),
  };
}

type Batiment = EntreeCirculation['batiments'][number];
const bat = (id: string, type: Batiment['type'], x: number, z: number, largeur: number, profondeur: number, angle = 0): Batiment => ({ id, nom: id, type, x, z, largeur, profondeur, angle });

function planches(n: number): EntreeCirculation['volumes'] {
  return Array.from({ length: n }, (_, i) => ({ x: 0, z: -30 + i * 6, longueur: 40, largeur: 1.2, angle: 0, placee: true }));
}

/** Une ferme d'environ 200 × 150 m : une zone de planches, une serre, un hangar, un magasin, deux chemins en équerre. */
function ferme(avecChemins: boolean, avecMagasin = true): EntreeCirculation {
  return {
    socles: [{ x: 0, z: 0, largeur: 60, profondeur: 80, angle: 0 }],
    volumes: planches(10),
    batiments: [
      bat('serre', 'serre_tunnel', -50, -20, 9, 30, 0.3),
      bat('hangar', 'hangar', -70, 45, 14, 10),
      ...(avecMagasin ? [bat('magasin', 'magasin', 70, 50, 12, 10)] : []),
    ],
    chemins: avecChemins
      ? [
          chemin('allee', [{ x: -90, z: -60 }, { x: 90, z: -60 }, { x: 90, z: 20 }]),
          chemin('traverse', [{ x: 35, z: -60 }, { x: 35, z: 70 }]),
        ]
      : [],
  };
}

const emprises = (e: EntreeCirculation): readonly ((p: PointScene) => boolean)[] => [
  ...e.batiments.map((b) => (p: PointScene) => dansRect(p, b.x, b.z, b.largeur, b.profondeur, b.angle)),
  ...e.volumes.filter((v) => v.placee).map((v) => (p: PointScene) => dansRect(p, v.x, v.z, v.longueur, v.largeur, v.angle)),
];

function echantillons(c: Circulation, v: Vehicule, duree = 900, pas = 0.25): { x: number; z: number; cap: number }[] {
  const r: { x: number; z: number; cap: number }[] = [];
  for (let t = 0; t <= duree; t += pas) r.push(etatDuVehicule(c, v, t));
  return r;
}

const distanceSegment = (p: PointScene, a: PointScene, b: PointScene): number => {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
};

describe('T118 : effectifs et vitesses', () => {
  it('2 à 4 tracteurs et 2 à 5 voitures, plus nombreux sur une grande ferme que sur une petite', () => {
    const grande = genererCirculation(ferme(true), 'ferme-1');
    const petiteEntree: EntreeCirculation = { socles: [], volumes: planches(2).map((v) => ({ ...v, longueur: 8 })), batiments: [], chemins: [] };
    const petite = genererCirculation(petiteEntree, 'ferme-1');
    for (const c of [grande, petite]) {
      const tracteurs = c.vehicules.filter((v) => v.sorte === 'tracteur').length;
      const voitures = c.vehicules.filter((v) => v.sorte === 'voiture').length;
      expect(tracteurs).toBeGreaterThanOrEqual(2);
      expect(tracteurs).toBeLessThanOrEqual(4);
      expect(voitures).toBeGreaterThanOrEqual(2);
      expect(voitures).toBeLessThanOrEqual(5);
    }
    expect(grande.vehicules.length).toBeGreaterThan(petite.vehicules.length);
  });

  it('tracteur ≈ 3 m/s, voiture ≈ 8 m/s', () => {
    const c = genererCirculation(ferme(true), 'ferme-1');
    for (const v of c.vehicules) {
      const [min, max] = v.sorte === 'tracteur' ? [2.5, 3.5] : [7, 9];
      expect(v.vitesse).toBeGreaterThanOrEqual(min);
      expect(v.vitesse).toBeLessThanOrEqual(max);
    }
  });

  it('le mouvement suit le temps écoulé : jamais plus loin que vitesse × durée, et continu', () => {
    const c = genererCirculation(ferme(true), 'ferme-1');
    for (const v of c.vehicules) {
      const dt = 0.1;
      let prec = etatDuVehicule(c, v, 0);
      let parcouru = 0;
      for (let t = dt; t <= 120; t += dt) {
        const e = etatDuVehicule(c, v, t);
        const d = Math.hypot(e.x - prec.x, e.z - prec.z);
        expect(d).toBeLessThanOrEqual(v.vitesse * dt * 1.001 + 1e-6);
        parcouru += d;
        prec = e;
      }
      // Un aller-retour court (la voiture du magasin) s'arrête longuement à ses bouts : il avance, sans parcourir la moitié du temps.
      expect(parcouru, `${v.id} avance`).toBeGreaterThan(v.versMagasin ? 20 : v.vitesse * 120 * 0.4);
    }
  });
});

describe('T118 : trajets sur les chemins, jamais dans une emprise', () => {
  it('chaque tracteur d’une ferme à chemins roule sur un chemin (à 5 cm de son axe)', () => {
    const e = ferme(true);
    const c = genererCirculation(e, 'ferme-1');
    const axes = (e.chemins ?? []).flatMap((ch) => ch.segments.map((g) => ({ a: { x: g.cx - (g.longueur / 2) * Math.sin(g.angle), z: g.cz - (g.longueur / 2) * Math.cos(g.angle) }, b: { x: g.cx + (g.longueur / 2) * Math.sin(g.angle), z: g.cz + (g.longueur / 2) * Math.cos(g.angle) } })));
    const tracteurs = c.vehicules.filter((v) => v.sorte === 'tracteur');
    expect(tracteurs.length).toBeGreaterThanOrEqual(2);
    for (const v of tracteurs) {
      expect(c.trajets.find((t) => t.id === v.trajet)?.sorte).toBe('chemin');
      for (const p of echantillons(c, v)) expect(Math.min(...axes.map((s) => distanceSegment(p, s.a, s.b)))).toBeLessThan(0.05);
    }
  });

  it('aucun véhicule, à aucun instant, dans l’emprise d’un bâtiment, d’une serre ou d’une planche', () => {
    for (const avecChemins of [true, false]) {
      for (const graine of ['a', 'ferme-1', 'zzz']) {
        const e = ferme(avecChemins);
        const c = genererCirculation(e, graine);
        const dedans = emprises(e);
        for (const v of c.vehicules) for (const p of echantillons(c, v, 600, 0.5)) expect(dedans.some((f) => f(p)), `${v.id} en (${String(p.x)}, ${String(p.z)})`).toBe(false);
      }
    }
  });

  it('un chemin qui traverse une planche ou un bâtiment n’est pas emprunté', () => {
    const e: EntreeCirculation = { ...ferme(false), chemins: [chemin('mauvais', [{ x: -90, z: 0 }, { x: 90, z: 0 }]), chemin('bon', [{ x: -90, z: -70 }, { x: 90, z: -70 }])] };
    const c = genererCirculation(e, 'ferme-1');
    const dedans = emprises(e);
    for (const v of c.vehicules) for (const p of echantillons(c, v, 600, 0.5)) expect(dedans.some((f) => f(p))).toBe(false);
    for (const v of c.vehicules.filter((x) => x.sorte === 'tracteur')) for (const p of echantillons(c, v, 300, 0.5)) expect(Math.abs(p.z + 70), 'tracteur sur le chemin sans obstacle').toBeLessThan(0.05);
  });
});

describe('T118 : déterminisme (graine fixe par ferme)', () => {
  it('même graine, mêmes trajets et mêmes véhicules ; autre graine, autre circulation', () => {
    const a = genererCirculation(ferme(true), 'ferme-1');
    const b = genererCirculation(ferme(true), 'ferme-1');
    expect(b).toEqual(a);
    const autre = genererCirculation(ferme(true), 'ferme-2');
    expect(autre).not.toEqual(a);
  });

  it('l’état d’un véhicule ne dépend que du temps (même instant, même position)', () => {
    const c = genererCirculation(ferme(true), 'ferme-1');
    const v = el(c.vehicules, 0);
    expect(etatDuVehicule(c, v, 123.4)).toEqual(etatDuVehicule(c, v, 123.4));
  });
});

describe('T118 : ferme sans chemin ni bâtiment', () => {
  it('sans chemin : tous les véhicules roulent sur la route du bord, hors de toute emprise, tout autour de la ferme', () => {
    const e = ferme(false);
    const c = genererCirculation(e, 'ferme-1');
    expect(c.vehicules.length).toBeGreaterThanOrEqual(4);
    expect(c.route).not.toBeNull();
    for (const v of c.vehicules) expect(c.trajets.find((t) => t.id === v.trajet)?.sorte).toMatch(/route|magasin/);
    // La route entoure la ferme : de part et d’autre de chaque emprise.
    const pts = c.route?.points ?? [];
    const xs = pts.map((p) => p.x);
    const zs = pts.map((p) => p.z);
    expect(Math.min(...xs)).toBeLessThan(-76);
    expect(Math.max(...xs)).toBeGreaterThan(76);
    expect(Math.min(...zs)).toBeLessThan(-33);
    expect(Math.max(...zs)).toBeGreaterThan(55);
  });

  it('ni chemin ni bâtiment : quelques véhicules sur la route du bord seulement', () => {
    const e: EntreeCirculation = { socles: [], volumes: planches(4), batiments: [], chemins: [] };
    const c = genererCirculation(e, 'ferme-1');
    expect(c.vehicules.length).toBeGreaterThanOrEqual(4);
    for (const v of c.vehicules) expect(c.trajets.find((t) => t.id === v.trajet)?.sorte).toBe('route');
    const dedans = emprises(e);
    for (const v of c.vehicules) for (const p of echantillons(c, v, 300, 0.5)) expect(dedans.some((f) => f(p))).toBe(false);
  });

  it('plan vide : aucun véhicule, aucune exception', () => {
    const c = genererCirculation({ socles: [], volumes: [], batiments: [], chemins: [] }, 'x');
    expect(c.vehicules).toEqual([]);
    expect(c.route).toBeNull();
  });

  it('des planches non placées ne comptent pas comme ferme', () => {
    const c = genererCirculation({ socles: [], volumes: planches(3).map((v) => ({ ...v, placee: false })), batiments: [], chemins: [] }, 'x');
    expect(c.vehicules).toEqual([]);
  });
});

describe('T118 : la voiture du magasin', () => {
  it('avec un bâtiment « magasin » : une voiture fait l’aller-retour jusqu’à lui, sans entrer dedans', () => {
    const e = ferme(true);
    const c = genererCirculation(e, 'ferme-1');
    const vers = c.vehicules.filter((v) => v.versMagasin);
    expect(vers.length).toBe(1);
    const v = el(vers, 0);
    expect(v.sorte).toBe('voiture');
    expect(c.trajets.find((t) => t.id === v.trajet)?.sorte).toBe('magasin');
    const m = e.batiments.find((b) => b.type === 'magasin');
    if (m === undefined) throw new Error('magasin absent');
    const proche = echantillons(c, v, 900, 0.25).map((p) => ({ p, dedans: dansRect(p, m.x, m.z, m.largeur, m.profondeur, m.angle), proche: dansRect(p, m.x, m.z, m.largeur, m.profondeur, m.angle, 5) }));
    expect(proche.some((x) => x.proche), 'arrive devant le magasin').toBe(true);
    expect(proche.some((x) => x.dedans)).toBe(false);
    expect(proche.some((x) => !x.proche), 'repart vers la route').toBe(true);
  });

  it('sans magasin : aucune voiture ne lui est dédiée', () => {
    const c = genererCirculation(ferme(true, false), 'ferme-1');
    expect(c.vehicules.some((v) => v.versMagasin)).toBe(false);
    expect(c.trajets.some((t) => t.sorte === 'magasin')).toBe(false);
  });

  it('sans chemin mais avec magasin : la voiture du magasin existe aussi', () => {
    const c = genererCirculation(ferme(false), 'ferme-1');
    expect(c.vehicules.filter((v) => v.versMagasin).length).toBe(1);
  });
});

describe('T118 : appels de dessin des véhicules (règle 3 : au plus 2 de plus)', () => {
  it('une géométrie instanciée par modèle : 2 appels au plus, 0 sans véhicule ou calque décoché', () => {
    const c = genererCirculation(ferme(true), 'ferme-1');
    expect(appelsCirculation(c, true)).toBeGreaterThanOrEqual(1);
    expect(appelsCirculation(c, true)).toBeLessThanOrEqual(2);
    expect(appelsCirculation(c, false)).toBe(0);
    expect(appelsCirculation(genererCirculation({ socles: [], volumes: [], batiments: [], chemins: [] }, 'x'), true)).toBe(0);
  });
});
