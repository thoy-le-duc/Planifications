/**
 * Tests d'acceptation T118 (règles 1, 2 et 7) : le moteur de trajets des véhicules décoratifs de la ferme.
 * Pur (ni React, ni three, ni Date, ni Math.random) : même graine, mêmes trajets.
 *
 * Contrat (circulation.ts) :
 *   `genererCirculation(entree, graine)` → `Circulation` { trajets, vehicules, route }
 *     entree     : { socles, volumes, batiments, chemins? } (une `Scene` convient) ;
 *     Trajet     : { id, sorte: 'chemin' | 'route' | 'magasin', boucle, points: {x, z}[], longueur (m) } ;
 *     Vehicule   : { id, sorte: 'tracteur' | 'voiture', trajet (id), vitesse (m/s), decalage (s), versMagasin, teinte (entier ≥ 0) } ;
 *     route      : T118 (relecture) : nulle dès que la ferme a des chemins utilisables (voitures et tracteurs roulent sur eux) ;
 *                  sans chemin, une simple route droite le long d'un seul côté (sud) de la ferme (`boucle` faux, deux points) ;
 *                  nulle si la ferme est vide.
 *     Trajet     : + `voie` (m) : décalage latéral à droite du sens de marche (deux voies si le chemin est assez large pour deux
 *                  véhicules, sinon 0 : une seule voie).
 *   `etatDuVehicule(circulation, vehicule, tempsS)` → { x, z, cap } (cap en radians : direction (sin cap, cos cap)).
 *   `etatVehiculeDans(circulation, vehicule, tempsS, sortie)` : même état, écrit dans `sortie` (aucune allocation par image).
 *   `cleCirculation(entree, graine)` : texte qui ne change que si les chemins, les emprises ou la graine changent (le moteur n'est
 *     relancé que dans ce cas).
 *   Marges : les chemins sont rognés à la demi-largeur du véhicule (+ sa voie) des bâtiments et des planches : un chemin qui finit
 *     contre une façade est raccourci, pas jeté ; les virages sont arrondis ; les véhicules sont agrandis (×1,4).
 *
 * Règles : 2 à 4 tracteurs et 2 à 5 voitures selon la taille ; tracteur ≈ 3 m/s, voiture ≈ 8 m/s ; tracteurs sur les chemins s'il y
 * en a, voitures sur la route du bord ; à défaut de chemin, tout sur la route ; jamais dans une emprise de bâtiment, serre ou
 * planche ; une voiture fait l'aller-retour jusqu'au bâtiment « magasin » s'il existe ; le mouvement suit le temps écoulé.
 */
import { describe, expect, it } from 'vitest';
import { appelsCirculation, cleCirculation, DIMENSIONS_VEHICULES, el, etatDuVehicule, etatVehiculeDans, genererCirculation, type Circulation, type EntreeCirculation, type Vehicule } from './circulation.ts';
import { coinsRectScene, type CheminScene, type PointScene } from './scene.ts';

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

const emprisesCoins = (e: EntreeCirculation): PointScene[] => [
  ...e.batiments.flatMap((b) => coinsRectScene(b.x, b.z, b.largeur, b.profondeur, b.angle)),
  ...e.volumes.flatMap((v) => coinsRectScene(v.x, v.z, v.longueur, v.largeur, v.angle)),
];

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
  it('chaque tracteur d’une ferme à chemins roule sur un chemin (dans sa largeur)', () => {
    const e = ferme(true);
    const c = genererCirculation(e, 'ferme-1');
    const axes = (e.chemins ?? []).flatMap((ch) => ch.segments.map((g) => ({ a: { x: g.cx - (g.longueur / 2) * Math.sin(g.angle), z: g.cz - (g.longueur / 2) * Math.cos(g.angle) }, b: { x: g.cx + (g.longueur / 2) * Math.sin(g.angle), z: g.cz + (g.longueur / 2) * Math.cos(g.angle) } })));
    const tracteurs = c.vehicules.filter((v) => v.sorte === 'tracteur');
    expect(tracteurs.length).toBeGreaterThanOrEqual(2);
    for (const v of tracteurs) {
      expect(c.trajets.find((t) => t.id === v.trajet)?.sorte).toBe('chemin');
      for (const p of echantillons(c, v)) expect(Math.min(...axes.map((s) => distanceSegment(p, s.a, s.b)))).toBeLessThan(1.5);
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

  it('un chemin qui traverse une planche ou un bâtiment est rogné : les véhicules restent à plus de 0,9 m des emprises', () => {
    const e: EntreeCirculation = { ...ferme(false), chemins: [chemin('mauvais', [{ x: -90, z: 0 }, { x: 90, z: 0 }]), chemin('bon', [{ x: -90, z: -70 }, { x: 90, z: -70 }])] };
    const c = genererCirculation(e, 'ferme-1');
    const rects = [
      ...e.batiments.map((b) => (p: PointScene) => dansRect(p, b.x, b.z, b.largeur, b.profondeur, b.angle, 0.9)),
      ...e.volumes.map((v) => (p: PointScene) => dansRect(p, v.x, v.z, v.longueur, v.largeur, v.angle, 0.9)),
    ];
    for (const v of c.vehicules) for (const p of echantillons(c, v, 600, 0.5)) expect(rects.some((f) => f(p)), `${v.id} en (${String(p.x)}, ${String(p.z)})`).toBe(false);
  });

  it('toutes les voitures et tous les tracteurs d’une ferme à chemins roulent sur eux : aucune route du bord', () => {
    const c = genererCirculation(ferme(true), 'ferme-1');
    expect(c.route).toBeNull();
    expect(c.trajets.some((t) => t.sorte === 'route')).toBe(false);
    for (const v of c.vehicules) expect(['chemin', 'magasin']).toContain(c.trajets.find((t) => t.id === v.trajet)?.sorte);
    expect(c.vehicules.filter((v) => v.sorte === 'voiture').length).toBeGreaterThanOrEqual(2);
  });
});

describe('T118 : marges, rognage, voies et virages des chemins', () => {
  const hangar = bat('hangar', 'hangar', -70, 45, 14, 10);

  it('un chemin qui finit contre une façade est rogné, pas jeté : le véhicule s’en approche sans passer sous 0,9 m', () => {
    // Le chemin traverse le hangar de part en part : seul le bout libre, côté ouest, reste emprunté.
    const e: EntreeCirculation = { socles: [], volumes: [], batiments: [hangar], chemins: [chemin('acces', [{ x: -100, z: 45 }, { x: -60, z: 45 }])] };
    const c = genererCirculation(e, 'g');
    const tracteurs = c.vehicules.filter((v) => v.sorte === 'tracteur');
    expect(tracteurs.length).toBeGreaterThanOrEqual(2);
    const xs = tracteurs.flatMap((v) => echantillons(c, v, 600, 0.25).map((p) => p.x));
    expect(Math.max(...xs), 'va jusqu’au bout libre').toBeGreaterThan(-79.5);
    expect(Math.max(...xs), 'sans toucher la façade (x = −77)').toBeLessThanOrEqual(-77 - 0.9 + 1e-6);
    expect(Math.min(...xs), 'et revient au large').toBeLessThan(-92);
  });

  it('un chemin longeant une planche à moins de 0,9 m est rogné le long d’elle', () => {
    const e: EntreeCirculation = { socles: [], volumes: [{ x: 0, z: 0, longueur: 40, largeur: 1.2, angle: 0, placee: true }], batiments: [], chemins: [chemin('rase', [{ x: -60, z: 1.2 }, { x: 60, z: 1.2 }])] };
    const c = genererCirculation(e, 'g');
    for (const v of c.vehicules) for (const p of echantillons(c, v, 600, 0.25)) expect(dansRect(p, 0, 0, 40, 1.2, 0, 0.9), `${v.id} en (${String(p.x)}, ${String(p.z)})`).toBe(false);
  });

  it('un chemin large offre deux voies (à droite du sens de marche, des deux côtés de l’axe) ; un chemin étroit, une seule', () => {
    const large: EntreeCirculation = { socles: [], volumes: [], batiments: [], chemins: [chemin('large', [{ x: -80, z: 0 }, { x: 80, z: 0 }], 8)] };
    const cl = genererCirculation(large, 'g');
    const trajetsLarges = cl.trajets.filter((t) => t.sorte === 'chemin');
    expect(trajetsLarges.length).toBeGreaterThan(0);
    for (const t of trajetsLarges) {
      expect(t.voie).toBeGreaterThanOrEqual(0.8);
      expect(t.voie).toBeLessThanOrEqual(3.2);
    }
    const lateraux = cl.vehicules.filter((v) => v.sorte === 'tracteur').flatMap((v) => echantillons(cl, v, 400, 0.5).map((p) => p.z));
    expect(Math.max(...lateraux), 'une voie d’un côté de l’axe').toBeGreaterThan(0.7);
    expect(Math.min(...lateraux), 'l’autre voie, au retour').toBeLessThan(-0.7);
    expect(Math.max(...lateraux.map(Math.abs)), 'jamais hors du chemin').toBeLessThan(4);

    const etroit: EntreeCirculation = { socles: [], volumes: [], batiments: [], chemins: [chemin('etroit', [{ x: -80, z: 0 }, { x: 80, z: 0 }], 3)] };
    const ce = genererCirculation(etroit, 'g');
    for (const t of ce.trajets.filter((x) => x.sorte === 'chemin')) expect(t.voie).toBe(0);
    for (const v of ce.vehicules.filter((x) => x.sorte === 'tracteur')) for (const p of echantillons(ce, v, 300, 0.5)) expect(Math.abs(p.z)).toBeLessThan(1e-6);
  });

  it('les virages sont lisses : un tracteur ne change jamais de direction de plus de 0,3 rad en 0,1 s', () => {
    const e: EntreeCirculation = { socles: [], volumes: [], batiments: [], chemins: [chemin('equerre', [{ x: -60, z: -60 }, { x: 60, z: -60 }, { x: 60, z: 60 }, { x: -20, z: 60 }])] };
    const c = genererCirculation(e, 'g');
    let virages = 0;
    for (const v of c.vehicules.filter((x) => x.sorte === 'tracteur')) {
      let prec: { x: number; z: number } | null = null;
      let dir: number | null = null;
      for (let t = 0; t <= 400; t += 0.1) {
        const p = etatDuVehicule(c, v, t);
        if (prec !== null) {
          const dx = p.x - prec.x;
          const dz = p.z - prec.z;
          if (Math.hypot(dx, dz) < 1e-4) dir = null;
          else {
            const d = Math.atan2(dx, dz);
            if (dir !== null) {
              const ecart = Math.abs(Math.atan2(Math.sin(d - dir), Math.cos(d - dir)));
              if (ecart > 0.02) virages += 1;
              expect(ecart, `${v.id} à ${t.toFixed(1)} s`).toBeLessThanOrEqual(0.3);
            }
            dir = d;
          }
        }
        prec = p;
      }
    }
    expect(virages, 'des virages ont bien été pris').toBeGreaterThan(0);
  });

  it('les véhicules sont agrandis : un tracteur de 2,4 à 3 m de large, une voiture d’au moins 5,4 m de long', () => {
    expect(DIMENSIONS_VEHICULES.tracteur.largeur).toBeGreaterThanOrEqual(2.4);
    expect(DIMENSIONS_VEHICULES.tracteur.largeur).toBeLessThanOrEqual(3);
    expect(DIMENSIONS_VEHICULES.voiture.longueur).toBeGreaterThanOrEqual(5.4);
  });

  it('proche de la vraie ferme : une route à l’ouest, une allée entre parcelles et bâtiments, des accès aux façades', () => {
    const e: EntreeCirculation = {
      socles: [{ x: 0, z: 0, largeur: 60, profondeur: 50, angle: 0 }],
      volumes: Array.from({ length: 12 }, (_, i) => ({ x: 0, z: -22 + i * 4, longueur: 50, largeur: 1.4, angle: 0, placee: true })),
      batiments: [bat('serre', 'serre_tunnel', -20, 55, 9, 32), bat('hangar', 'hangar', 20, 45, 20, 9), bat('magasin', 'magasin', 55, 40, 14, 9)],
      chemins: [
        chemin('route', [{ x: -48, z: -70 }, { x: -48, z: 90 }], 4),
        chemin('allee', [{ x: -48, z: 30 }, { x: 60, z: 30 }], 3),
        chemin('acces-hangar', [{ x: 20, z: 30 }, { x: 20, z: 45 }], 3),
        chemin('acces-magasin', [{ x: 55, z: 30 }, { x: 55, z: 40 }], 3),
      ],
    };
    const c = genererCirculation(e, 'vraie');
    expect(c.route).toBeNull();
    expect(c.vehicules.length).toBeGreaterThanOrEqual(4);
    const rects = [
      ...e.batiments.map((b) => (p: PointScene) => dansRect(p, b.x, b.z, b.largeur, b.profondeur, b.angle, 0.9)),
      ...e.volumes.map((v) => (p: PointScene) => dansRect(p, v.x, v.z, v.longueur, v.largeur, v.angle, 0.9)),
    ];
    for (const v of c.vehicules) for (const p of echantillons(c, v, 600, 0.5)) expect(rects.some((f) => f(p)), `${v.id} en (${String(p.x)}, ${String(p.z)})`).toBe(false);
    const m = el(e.batiments, 2);
    const vers = c.vehicules.find((v) => v.versMagasin);
    expect(vers, 'voiture du magasin').toBeDefined();
    if (vers === undefined) return;
    expect(echantillons(c, vers, 900, 0.25).some((p) => dansRect(p, m.x, m.z, m.largeur, m.profondeur, m.angle, 4))).toBe(true);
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
  it('sans chemin : une simple route droite le long d’un seul côté (le sud), pas un anneau ; tout y roule, hors de toute emprise', () => {
    const e = ferme(false);
    const c = genererCirculation(e, 'ferme-1');
    expect(c.vehicules.length).toBeGreaterThanOrEqual(4);
    expect(c.route).not.toBeNull();
    for (const v of c.vehicules) expect(c.trajets.find((t) => t.id === v.trajet)?.sorte).toMatch(/route|magasin/);
    const pts = c.route?.points ?? [];
    expect(c.route?.boucle).toBe(false);
    expect(pts.length).toBeGreaterThanOrEqual(2);
    const z0 = el(pts, 0).z;
    for (const p of pts) expect(p.z).toBeCloseTo(z0, 6);
    // Au sud (z grand) de toute emprise, à 8 à 20 m ; elle déborde la ferme de part et d’autre.
    const zMax = Math.max(...emprisesCoins(e).map((p) => p.z));
    expect(z0).toBeGreaterThan(zMax + 8);
    expect(z0).toBeLessThan(zMax + 20);
    const xs = pts.map((p) => p.x);
    expect(Math.min(...xs)).toBeLessThan(-77);
    expect(Math.max(...xs)).toBeGreaterThan(77);
    // Les voitures et tracteurs de la route restent dans sa bande (deux voies et demi-tours aux bouts).
    for (const v of c.vehicules) {
      if (c.trajets.find((t) => t.id === v.trajet)?.sorte !== 'route') continue;
      for (const p of echantillons(c, v, 300, 0.5)) expect(Math.abs(p.z - z0)).toBeLessThanOrEqual(5);
    }
  });

  it('ni chemin ni bâtiment : quelques véhicules sur la route seulement', () => {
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

  it('avec des chemins, la voiture du magasin part d’un chemin (premier point sur son axe) et s’arrête devant la façade', () => {
    const e = ferme(true);
    const c = genererCirculation(e, 'ferme-1');
    const v = el(c.vehicules.filter((x) => x.versMagasin), 0);
    const t = c.trajets.find((x) => x.id === v.trajet);
    expect(t?.sorte).toBe('magasin');
    const premier = el(t?.points ?? [], 0);
    const axes = (e.chemins ?? []).flatMap((ch) => ch.segments.map((g) => ({ a: { x: g.cx - (g.longueur / 2) * Math.sin(g.angle), z: g.cz - (g.longueur / 2) * Math.cos(g.angle) }, b: { x: g.cx + (g.longueur / 2) * Math.sin(g.angle), z: g.cz + (g.longueur / 2) * Math.cos(g.angle) } })));
    expect(Math.min(...axes.map((s) => distanceSegment(premier, s.a, s.b)))).toBeLessThan(0.05);
    const dernier = el(t?.points ?? [], (t?.points.length ?? 1) - 1);
    const m = e.batiments.find((b) => b.type === 'magasin');
    if (m === undefined) throw new Error('magasin absent');
    expect(dansRect(dernier, m.x, m.z, m.largeur, m.profondeur, m.angle, 5)).toBe(true);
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

describe('T118 : relance du moteur et allocations', () => {
  it('la clé ne change que si les chemins, les emprises ou la graine changent', () => {
    const e = ferme(true);
    const copie: EntreeCirculation = {
      socles: e.socles.map((s) => ({ ...s })),
      volumes: e.volumes.map((v) => ({ ...v, couleur: '#fff', culture: 'tomate', hauteur: 3, id: 'x' }) as (typeof v)),
      batiments: e.batiments.map((b) => ({ ...b, nom: `${b.nom} (renommé)` })),
      chemins: (e.chemins ?? []).map((c) => ({ ...c, nom: 'autre nom' })),
    };
    expect(cleCirculation(copie, 'g')).toBe(cleCirculation(e, 'g'));
    expect(cleCirculation(e, 'h')).not.toBe(cleCirculation(e, 'g'));
    const deplace: EntreeCirculation = { ...e, volumes: e.volumes.map((v, i) => (i === 3 ? { ...v, x: v.x + 1 } : v)) };
    expect(cleCirculation(deplace, 'g')).not.toBe(cleCirculation(e, 'g'));
    const autreChemin: EntreeCirculation = { ...e, chemins: [chemin('allee', [{ x: -90, z: -60 }, { x: 90, z: -61 }])] };
    expect(cleCirculation(autreChemin, 'g')).not.toBe(cleCirculation(e, 'g'));
    const sansPlacee: EntreeCirculation = { ...e, volumes: e.volumes.map((v) => ({ ...v, placee: false })) };
    expect(cleCirculation(sansPlacee, 'g')).not.toBe(cleCirculation(e, 'g'));
  });

  it('etatVehiculeDans écrit le même état que etatDuVehicule, dans l’objet donné', () => {
    const c = genererCirculation(ferme(true), 'ferme-1');
    const sortie = { x: 0, z: 0, cap: 0 };
    for (const v of c.vehicules) {
      for (const t of [0, 3.3, 41.7, 250]) {
        etatVehiculeDans(c, v, t, sortie);
        expect(sortie).toEqual(etatDuVehicule(c, v, t));
      }
    }
  });

  it('une grande ferme (540 segments, 300 planches) se calcule vite (borne large : 400 ms)', () => {
    const segs: PointScene[] = Array.from({ length: 541 }, (_, i) => ({ x: (i % 2) * 8 + Math.floor(i / 2) * 0.3, z: i * 1.5 }));
    const e: EntreeCirculation = {
      socles: [],
      volumes: Array.from({ length: 300 }, (_, i) => ({ x: 20 + (i % 20) * 6, z: Math.floor(i / 20) * 12, longueur: 30, largeur: 1.2, angle: 0, placee: true })),
      batiments: [bat('h', 'hangar', -40, 100, 14, 10)],
      chemins: [chemin('g', segs)],
    };
    const t0 = performance.now();
    const c = genererCirculation(e, 'g');
    expect(performance.now() - t0).toBeLessThan(400);
    expect(c.vehicules.length).toBeGreaterThanOrEqual(4);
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
