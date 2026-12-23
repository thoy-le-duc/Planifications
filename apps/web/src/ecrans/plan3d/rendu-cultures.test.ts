/**
 * T122a — ce que le rendu des cultures dessine selon la caméra : le couvert en un seul maillage, les plants proches dans une enveloppe
 * de triangles, et rien de refait tant que la caméra ne bouge pas. three seul, sans navigateur ni WebGL.
 */
import { Mesh, PerspectiveCamera, type InstancedBufferGeometry } from 'three';
import type { DateCalendaire } from '@planif/core';
import { profilParDefaut, type DatesCroissance } from '@planif/core/croissance';
import { describe, expect, it } from 'vitest';
import { plantsDePlanche } from './plants.ts';
import { ENVELOPPE_PLANTS, RenduCultures } from './rendu-cultures.ts';
import { appliquerFiltres, FILTRES_TOUT, type Scene, type VolumeScene } from './scene.ts';

const d = (s: string): DateCalendaire => s as DateCalendaire;
const DATES: DatesCroissance = {
  miseEnPlace: { prevue: d('2027-05-01'), reelle: null },
  debutRecolte: { prevue: d('2027-07-01'), reelle: null },
  finRecolte: { prevue: d('2027-09-15'), reelle: null },
  arrachage: { prevue: d('2027-10-15'), reelle: null },
};
/** Triangles du couvert de 240 planches de 50 m vues d'ensemble, au plus. */
const COUVERT_MAX = { belle: 40_000, champ: 30_000 } as const;
const ESPECES = ['Tomate', 'Laitue', 'Carotte', 'Chou pommé'];

/** 240 planches de 50 m, quatre cultures : une grande ferme. */
function ferme(): { scene: Scene; plants: ReturnType<typeof plantsDePlanche>[] } {
  const volumes: VolumeScene[] = Array.from({ length: 240 }, (_, i) => ({ id: `p${String(i)}`, code: '', zoneId: 'z', x: 1.6 * (i % 50), z: 55 * Math.floor(i / 50), longueur: 50, largeur: 1, hauteur: 0.3, angle: Math.PI / 2, placee: true, couleur: '#2E7D32', cleFamille: null, culture: 'x', occupationId: `o${String(i)}` }));
  const plants = volumes.map((v, i) => {
    const espece = ESPECES[i % 4] ?? '';
    return plantsDePlanche({ volume: v, culture: { espece, profil: profilParDefaut(espece).profil, croissance: { sorte: 'annuelle', dates: DATES }, ecartementM: 0.3 }, jour: d('2027-08-02'), horsSol: false });
  });
  return { scene: { semaine: 0, libelleSemaine: 'S01', socles: [], volumes, batiments: [] }, plants };
}
function camera(y: number): PerspectiveCamera {
  const c = new PerspectiveCamera(40, 393 / 700, 0.1, 2000);
  c.position.set(40, y, -y);
  c.lookAt(40, 0, 0);
  c.updateMatrixWorld();
  return c;
}
const maillages = (r: RenduCultures): Mesh<InstancedBufferGeometry>[] => r.groupe.children.filter((o): o is Mesh<InstancedBufferGeometry> => o instanceof Mesh && o.visible && (o.geometry as InstancedBufferGeometry).instanceCount > 0 && !('isInstancedMesh' in o));
const triangles = (m: Mesh<InstancedBufferGeometry>): number => ((m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3) * m.geometry.instanceCount;

describe.each(['belle', 'champ'] as const)('T122a : rendu des cultures en « %s »', (qualite) => {
  const { scene, plants } = ferme();
  const r = new RenduCultures();
  r.fixerQualite(qualite);
  r.peupler(scene, appliquerFiltres(scene, FILTRES_TOUT), plants);

  it('de très loin : aucun plant, un seul maillage pour toute la ferme, sous son enveloppe', () => {
    // Première image : les silhouettes se préparent ; la suivante n'a plus que le couvert.
    r.suivre(camera(500), 700, 393);
    const b = r.suivre(camera(400), 700, 393);
    expect(b.plants).toBe(0);
    const m = maillages(r);
    expect(m.length).toBe(1);
    expect(m.reduce((s, x) => s + triangles(x), 0)).toBeLessThanOrEqual(COUVERT_MAX[qualite]);
  });

  it('de près : de vrais plants, les plus proches, jamais au-delà de l’enveloppe', () => {
    for (const y of [3, 8, 20, 45]) {
      const b = r.suivre(camera(y), 700, 393);
      // En « Champ », à 45 m de haut au-dessus de 240 planches, le couvert suffit.
      if (y < 45) expect(b.plants, `à ${String(y)} m`).toBeGreaterThan(0);
      const [, ...lots] = maillages(r);
      expect(lots.reduce((s, x) => s + triangles(x), 0), `à ${String(y)} m`).toBeLessThanOrEqual(ENVELOPPE_PLANTS[qualite].etroit);
    }
  });

  it('tourner autour d’un point ne change pas la portée des plants : rien ne respire', () => {
    const portees = Array.from({ length: 24 }, (_, i) => {
      const c = new PerspectiveCamera(40, 393 / 700, 0.1, 2000);
      const a = (i * Math.PI) / 12;
      c.position.set(40 + 18 * Math.cos(a), 14, 80 + 18 * Math.sin(a));
      c.lookAt(40, 0, 80);
      c.updateMatrixWorld();
      return r.suivre(c, 700, 393).portee;
    });
    expect(Math.min(...portees)).toBeGreaterThan(0);
    expect(Math.max(...portees) / Math.min(...portees)).toBeLessThan(1.001);
  });

  it('dans la zone de fondu, le couvert est en tronçons d’au plus 6 m', () => {
    const c = camera(20);
    const { portee } = r.suivre(c, 700, 393);
    const couvert = maillages(r)[0];
    const [iA, iB] = [couvert?.geometry.getAttribute('iA'), couvert?.geometry.getAttribute('iB')];
    if (couvert === undefined || iA === undefined || iB === undefined) throw new Error('couvert attendu');
    let vus = 0;
    for (let i = 0; i < couvert.geometry.instanceCount; i += 1) {
      const dist = Math.hypot(iA.getX(i) - c.position.x, c.position.y, iA.getZ(i) - c.position.z);
      if (dist > portee * 0.6 && dist < portee * 0.95) {
        vus += 1;
        expect(iB.getX(i)).toBeLessThanOrEqual(6.001);
      }
    }
    expect(vus).toBeGreaterThan(0);
  });

  it('la caméra immobile ne refait rien ; revenue au même endroit, elle retrouve les mêmes plants', () => {
    const a = r.suivre(camera(8), 700, 393);
    expect(r.suivre(camera(8), 700, 393)).toBe(a);
    r.suivre(camera(30), 700, 393);
    expect(r.suivre(camera(8), 700, 393)).toEqual(a);
  });
});
