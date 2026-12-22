/**
 * T122a — ce que le rendu des cultures dessine selon la caméra : le couvert en un seul maillage, les plants proches dans une enveloppe
 * de triangles, et rien de refait tant que la caméra ne bouge pas. three seul, sans navigateur ni WebGL.
 */
import { Mesh, PerspectiveCamera, type InstancedBufferGeometry } from 'three';
import type { DateCalendaire } from '@planif/core';
import { profilParDefaut, type DatesCroissance } from '@planif/core/croissance';
import { describe, expect, it } from 'vitest';
import { plantsDePlanche } from './plants.ts';
import { ENVELOPPE_COUVERT, ENVELOPPE_PLANTS, RenduCultures } from './rendu-cultures.ts';
import { appliquerFiltres, FILTRES_TOUT, type Scene, type VolumeScene } from './scene.ts';

const d = (s: string): DateCalendaire => s as DateCalendaire;
const DATES: DatesCroissance = {
  miseEnPlace: { prevue: d('2027-05-01'), reelle: null },
  debutRecolte: { prevue: d('2027-07-01'), reelle: null },
  finRecolte: { prevue: d('2027-09-15'), reelle: null },
  arrachage: { prevue: d('2027-10-15'), reelle: null },
};
const ESPECES = ['Tomate', 'Laitue', 'Carotte', 'Chou pommé'];

/** 200 planches de 50 m, quatre cultures : une grande ferme. */
function ferme(): { scene: Scene; plants: ReturnType<typeof plantsDePlanche>[] } {
  const volumes: VolumeScene[] = Array.from({ length: 200 }, (_, i) => ({ id: `p${String(i)}`, code: '', zoneId: 'z', x: 1.6 * (i % 50), z: 55 * Math.floor(i / 50), longueur: 50, largeur: 1, hauteur: 0.3, angle: Math.PI / 2, placee: true, couleur: '#2E7D32', cleFamille: null, culture: 'x', occupationId: `o${String(i)}` }));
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
const maillages = (r: RenduCultures): Mesh<InstancedBufferGeometry>[] => r.groupe.children.filter((o): o is Mesh<InstancedBufferGeometry> => o instanceof Mesh && o.visible && !('isInstancedMesh' in o));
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
    expect(m.reduce((s, x) => s + triangles(x), 0)).toBeLessThanOrEqual(ENVELOPPE_COUVERT[qualite] * 1.6);
  });

  it('de près : de vrais plants, les plus proches, jamais au-delà de l’enveloppe', () => {
    for (const y of [3, 8, 20, 45]) {
      const b = r.suivre(camera(y), 700, 393);
      expect(b.plants, `à ${String(y)} m`).toBeGreaterThan(0);
      const [, ...lots] = maillages(r);
      expect(lots.reduce((s, x) => s + triangles(x), 0), `à ${String(y)} m`).toBeLessThanOrEqual(ENVELOPPE_PLANTS[qualite].etroit);
    }
  });

  it('la caméra immobile ne refait rien ; revenue au même endroit, elle retrouve les mêmes plants', () => {
    const a = r.suivre(camera(8), 700, 393);
    expect(r.suivre(camera(8), 700, 393)).toBe(a);
    r.suivre(camera(30), 700, 393);
    expect(r.suivre(camera(8), 700, 393)).toEqual(a);
  });
});
