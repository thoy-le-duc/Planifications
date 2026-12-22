/**
 * Tests d'acceptation T118 (règle 4) : les éclairages de nuit. Pur : ni React ni three.
 *
 * Contrat (eclairages.ts) :
 *   `genererEclairages(entree, route?)` → { lampadaires: { x, z }[], fenetres: { x, y, z, angle, largeur, hauteur }[] }
 *     entree : { socles, volumes, batiments, chemins? } (une `Scene` convient) ;
 *     route       : la route droite le long de la ferme (polyligne ouverte, T118 relecture), ou rien ;
 *     lampadaires : le long des chemins et de la route du bord, un tous les 25 à 40 m environ, posés au bord (jamais dans une emprise) ;
 *     fenetres    : sur les façades des bâtiments « volume » (magasin, hangar, local…), pas sur les serres ; `angle` = celui de la
 *                   façade (plan de la fenêtre), (x, z) au ras de la façade, `y` hauteur du centre.
 *   `eclairagesAllumes(lumiere)` : vrai de nuit, faux de jour (la lumière vient du soleil de T100 : heure réelle ou curseur).
 *   `feuxDuVehicule(sorte, etat)` → { phares: {x, y, z}[2], feux: {x, y, z}[2] } : phares devant, feux arrière derrière.
 *   `appelsEclairages(eclairages, allumes, vehiculesAllumes)` : appels de dessin des éclairages (2 au plus : émissifs et halos).
 */
import { describe, expect, it } from 'vitest';
import { instantAffiche, lieuDeLaFerme, positionQuantifiee, soleilA } from './soleil-3d.ts';
import { lumiereDe } from './lumiere.ts';
import { appelsEclairages, eclairagesAllumes, feuxDuVehicule, genererEclairages } from './eclairages.ts';
import { el, type EntreeCirculation } from './circulation.ts';
import type { CheminScene, PointScene } from './scene.ts';

const chemin = (id: string, pts: readonly PointScene[], largeur = 3): CheminScene => ({
  id,
  nom: null,
  largeur,
  epaisseur: 0.02,
  segments: pts.slice(1).map((b, i) => {
    const a = el(pts, i);
    return { cx: (a.x + b.x) / 2, cz: (a.z + b.z) / 2, longueur: Math.hypot(b.x - a.x, b.z - a.z), angle: Math.atan2(b.x - a.x, b.z - a.z) };
  }),
});

type Batiment = EntreeCirculation['batiments'][number];
const bat = (id: string, type: Batiment['type'], x: number, z: number, largeur: number, profondeur: number, angle = 0): Batiment => ({ id, nom: id, type, x, z, largeur, profondeur, angle });

const ENTREE: EntreeCirculation = {
  socles: [],
  volumes: [{ x: 0, z: 0, longueur: 20, largeur: 1.2, angle: 0, placee: true }],
  batiments: [bat('serre', 'serre_tunnel', -50, -20, 9, 30), bat('hangar', 'hangar', -70, 45, 14, 10), bat('magasin', 'magasin', 70, 50, 12, 10, 0.4)],
  chemins: [chemin('allee', [{ x: -90, z: -60 }, { x: 90, z: -60 }, { x: 90, z: 20 }])],
};

const dansRect = (p: PointScene, cx: number, cz: number, ex: number, ez: number, angle: number, marge = 0): boolean => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return Math.abs((p.x - cx) * c - (p.z - cz) * s) < ex / 2 + marge && Math.abs((p.x - cx) * s + (p.z - cz) * c) < ez / 2 + marge;
};

describe('T118 : éclairages allumés de nuit, éteints de jour (selon l’heure affichée)', () => {
  const lieu = lieuDeLaFerme(null);
  const lumiereA = (quarts: number) => lumiereDe(positionQuantifiee(soleilA(lieu, instantAffiche({ mode: 'curseur', lundi: '2026-12-21', quarts }))));

  it('22 h : allumés ; midi : éteints', () => {
    expect(eclairagesAllumes(lumiereA(88))).toBe(true);
    expect(eclairagesAllumes(lumiereA(48))).toBe(false);
  });

  it('3 h : allumés ; 15 h : éteints', () => {
    expect(eclairagesAllumes(lumiereA(12))).toBe(true);
    expect(eclairagesAllumes(lumiereA(60))).toBe(false);
  });
});

describe('T118 : lampadaires le long des chemins', () => {
  it('un tous les 25 à 40 m environ, au bord du chemin, hors de toute emprise', () => {
    const { lampadaires } = genererEclairages(ENTREE);
    // Le chemin fait 180 + 80 = 260 m : de 6 à 11 lampadaires.
    expect(lampadaires.length).toBeGreaterThanOrEqual(6);
    expect(lampadaires.length).toBeLessThanOrEqual(11);
    for (const l of lampadaires) {
      const sur = Math.min(Math.abs(l.z + 60) + (l.x <= 90 ? 0 : 1e9), Math.abs(l.x - 90) + (l.z >= -60 ? 0 : 1e9));
      expect(sur, `lampadaire (${String(l.x)}, ${String(l.z)}) au bord du chemin`).toBeLessThanOrEqual(3);
      for (const b of ENTREE.batiments) expect(dansRect(l, b.x, b.z, b.largeur, b.profondeur, b.angle)).toBe(false);
    }
    const d = lampadaires.slice(1).map((l, i) => Math.hypot(l.x - (lampadaires[i] as PointScene).x, l.z - (lampadaires[i] as PointScene).z));
    for (const x of d) expect(x).toBeLessThanOrEqual(42);
  });

  it('sans chemin ni route : aucun lampadaire', () => {
    expect(genererEclairages({ ...ENTREE, chemins: [] }).lampadaires).toEqual([]);
  });

  it('la route (droite, ouverte) est éclairée aussi : un lampadaire tous les 25 à 40 m, à 2 à 6 m de son axe', () => {
    const route: PointScene[] = [{ x: -120, z: 90 }, { x: 120, z: 90 }];
    const { lampadaires } = genererEclairages({ ...ENTREE, chemins: [] }, route);
    // 240 m de route : de 6 à 10 lampadaires, tous le long d'elle (pas de retour par la fermeture d'un anneau).
    expect(lampadaires.length).toBeGreaterThanOrEqual(6);
    expect(lampadaires.length).toBeLessThanOrEqual(10);
    for (const l of lampadaires) {
      expect(Math.abs(l.z - 90)).toBeGreaterThanOrEqual(2);
      expect(Math.abs(l.z - 90)).toBeLessThanOrEqual(6);
      expect(l.x).toBeGreaterThanOrEqual(-120);
      expect(l.x).toBeLessThanOrEqual(120);
    }
    const xs = lampadaires.map((l) => l.x).sort((p, q) => p - q);
    for (let i = 1; i < xs.length; i += 1) expect(el(xs, i) - el(xs, i - 1)).toBeLessThanOrEqual(42);
  });

  it('déterministe : même plan, mêmes éclairages', () => {
    expect(genererEclairages(ENTREE)).toEqual(genererEclairages(ENTREE));
  });
});

describe('T118 : fenêtres éclairées des bâtiments', () => {
  it('au moins deux fenêtres au magasin et au hangar, collées à leur façade, aucune sur la serre', () => {
    const { fenetres } = genererEclairages(ENTREE);
    const proches = (b: Batiment) => fenetres.filter((f) => dansRect(f, b.x, b.z, b.largeur, b.profondeur, b.angle, 0.6) && !dansRect(f, b.x, b.z, b.largeur, b.profondeur, b.angle, -0.05));
    expect(proches(el(ENTREE.batiments, 2)).length).toBeGreaterThanOrEqual(2);
    expect(proches(el(ENTREE.batiments, 1)).length).toBeGreaterThanOrEqual(2);
    const serre = el(ENTREE.batiments, 0);
    expect(fenetres.some((f) => dansRect(f, serre.x, serre.z, serre.largeur, serre.profondeur, serre.angle, 1))).toBe(false);
    for (const f of fenetres) {
      expect(f.y).toBeGreaterThan(0.5);
      expect(f.largeur).toBeGreaterThan(0);
      expect(f.hauteur).toBeGreaterThan(0);
    }
  });
});

describe('T118 : phares et feux des véhicules', () => {
  it('deux phares devant et deux feux arrière derrière, symétriques, à hauteur de véhicule', () => {
    for (const sorte of ['tracteur', 'voiture'] as const) {
      const cap = 0.7;
      const { phares, feux } = feuxDuVehicule(sorte, { x: 10, z: 20, cap });
      expect(phares).toHaveLength(2);
      expect(feux).toHaveLength(2);
      const avant = { x: Math.sin(cap), z: Math.cos(cap) };
      for (const p of phares) expect((p.x - 10) * avant.x + (p.z - 20) * avant.z).toBeGreaterThan(0.5);
      for (const f of feux) expect((f.x - 10) * avant.x + (f.z - 20) * avant.z).toBeLessThan(-0.5);
      const [a, b] = phares as [typeof phares[0], typeof phares[0]];
      expect((a.x + b.x) / 2).toBeCloseTo(10 + avant.x * ((a.x - 10) * avant.x + (a.z - 20) * avant.z), 6);
      for (const p of [...phares, ...feux]) {
        expect(p.y).toBeGreaterThan(0.2);
        expect(p.y).toBeLessThan(2.5);
      }
    }
  });
});

describe('T118 : appels de dessin des éclairages (règle 4 : au plus 2 de plus)', () => {
  it('émissifs et halos : 2 au plus, 0 le jour sauf les lampadaires et fenêtres éteints (un appel)', () => {
    const e = genererEclairages(ENTREE);
    expect(appelsEclairages(e, true, true)).toBe(2);
    expect(appelsEclairages(e, false, true)).toBe(1);
    expect(appelsEclairages({ lampadaires: [], fenetres: [] }, true, false)).toBe(0);
  });
});

describe('T118 : fenêtres sur les façades longues, quel que soit le sens du bâtiment', () => {
  // `largeur` : selon x local ; `profondeur` : selon z local (la longueur du bâtiment dans le plan).
  const cas: readonly [string, number, number][] = [['plus large que profond', 20, 8], ['plus profond que large', 8, 20]];
  it.each(cas)('bâtiment %s, tourné de 0,4 rad : au moins deux fenêtres par façade longue, aucune sur les petits côtés', (_, largeur, profondeur) => {
    const b = bat('h', 'hangar', 10, 20, largeur, profondeur, 0.4);
    const { fenetres } = genererEclairages({ ...ENTREE, batiments: [b], chemins: [] });
    const c = Math.cos(b.angle);
    const s = Math.sin(b.angle);
    // Coordonnées locales de chaque fenêtre : distance à l'axe x local et à l'axe z local.
    const locales = fenetres.map((f) => ({ dx: (f.x - b.x) * c - (f.z - b.z) * s, dz: (f.x - b.x) * s + (f.z - b.z) * c }));
    const longueSelonX = largeur > profondeur;
    // Façades longues : celles dont la normale est selon l'axe court.
    const surLongues = locales.filter((p) => (longueSelonX ? Math.abs(Math.abs(p.dz) - profondeur / 2) < 0.2 : Math.abs(Math.abs(p.dx) - largeur / 2) < 0.2));
    expect(surLongues.length, 'fenêtres sur les façades longues').toBe(fenetres.length);
    for (const signe of [1, -1]) {
      expect(surLongues.filter((p) => Math.sign(longueSelonX ? p.dz : p.dx) === signe).length, `façade longue ${String(signe)}`).toBeGreaterThanOrEqual(2);
    }
  });
});
