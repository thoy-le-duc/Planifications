/**
 * Tests d'acceptation T122a : ce qui pousse sur une planche, vu de loin (le couvert) et de près (les plants), calculé une fois par
 * semaine, sans caméra. Pur : ni React, ni three, ni horloge, ni hasard.
 *   règle 1 : rangs visibles, terre entre les rangs selon le stade ; règle 2 : passage continu ; règle 4 : le stade ;
 *   règle 6 : même planche, même aspect.
 */
import { ajouterJours, type DateCalendaire } from '@planif/core';
import { profilParDefaut, type DatesCroissance } from '@planif/core/croissance';
import { describe, expect, it } from 'vitest';
import { FLOTTANTS_PLANT, FLOTTANTS_TRONCON, hauteurSousBache, peuplementDe, plantsDuRang, poidsCouvert, poidsPlants, tronconsDe, type Peuplement } from './peuplement.ts';
import { plantsDePlanche } from './plants.ts';
import type { BatimentScene, VolumeScene } from './scene.ts';

const d = (s: string): DateCalendaire => s as DateCalendaire;
const PLANTATION = d('2027-05-01');
const DATES: DatesCroissance = {
  miseEnPlace: { prevue: PLANTATION, reelle: null },
  debutRecolte: { prevue: d('2027-07-01'), reelle: null },
  finRecolte: { prevue: d('2027-09-15'), reelle: null },
  arrachage: { prevue: d('2027-10-15'), reelle: null },
};
const volume = (autres: Partial<VolumeScene> = {}): VolumeScene => ({ id: 'p1', code: 'P1', zoneId: 'z', x: 10, z: -4, longueur: 30, largeur: 1.2, hauteur: 0.3, angle: 0.4, placee: true, couleur: '#2F80C9', cleFamille: null, culture: 'x', occupationId: 'o1', ...autres });

function peuplement(espece: string, jour: string, v: VolumeScene = volume(), ecartementM = 0.3): Peuplement {
  const plants = plantsDePlanche({ volume: v, culture: { espece, profil: profilParDefaut(espece).profil, croissance: { sorte: 'annuelle', dates: DATES }, ecartementM }, jour: d(jour), horsSol: false });
  const p = plants === null ? null : peuplementDe(plants, v);
  if (p === null) throw new Error('peuplement attendu');
  return p;
}
const plants = (p: Peuplement): number[] => p.rangs.flatMap((_, r) => Array.from(plantsDuRang(p, r)));

describe('T122a : une planche est peuplée sur toute sa longueur, en rangs', () => {
  it('à l’écartement réel, pas vingt plants étirés', () => {
    const p = peuplement('Laitue', '2027-07-10');
    const n = plantsDuRang(p, 0).length / FLOTTANTS_PLANT;
    expect(n).toBeGreaterThanOrEqual(95);
    expect(n).toBeLessThanOrEqual(101);
    expect(p.rangs.length).toBeGreaterThanOrEqual(2);
  });

  it('chaque plant est dans sa planche', () => {
    const v = volume();
    const f = plants(peuplement('Laitue', '2027-07-10', v));
    for (let i = 0; i < f.length; i += FLOTTANTS_PLANT) {
      const [dx, dz] = [(f[i] ?? 0) - v.x, (f[i + 2] ?? 0) - v.z];
      expect(Math.abs(dx * Math.cos(v.angle) - dz * Math.sin(v.angle))).toBeLessThanOrEqual(v.longueur / 2 + 1e-3);
      expect(Math.abs(dx * Math.sin(v.angle) + dz * Math.cos(v.angle))).toBeLessThanOrEqual(v.largeur / 2 + 1e-3);
    }
  });

  it('le couvert suit les mêmes rangs, bout à bout, sans trou', () => {
    const p = peuplement('Laitue', '2027-07-10');
    const t = tronconsDe(p, 12);
    expect(t.length % FLOTTANTS_TRONCON).toBe(0);
    let longueur = 0;
    for (let i = 0; i < t.length; i += FLOTTANTS_TRONCON) {
      expect(t[i + 4]).toBeLessThanOrEqual(12 + 1e-4);
      longueur += t[i + 4] ?? 0;
    }
    expect(longueur).toBeCloseTo(p.rangs.length * 30, 2);
  });
});

describe('T122a : la variation naturelle est stable', () => {
  it('même planche, même semaine : mêmes plants au bit près', () => {
    expect(plants(peuplement('Laitue', '2027-07-10'))).toEqual(plants(peuplement('Laitue', '2027-07-10')));
  });

  it('d’une semaine à l’autre, un plant garde sa place et son orientation', () => {
    const a = plants(peuplement('Laitue', '2027-06-10'));
    const b = plants(peuplement('Laitue', '2027-06-17'));
    expect(b.length).toBe(a.length);
    for (let i = 0; i < a.length; i += FLOTTANTS_PLANT) for (const k of [0, 2, 3]) expect(b[i + k]).toBe(a[i + k]);
  });

  it('les plants ne sont pas des copies : tailles et orientations varient', () => {
    const f = plants(peuplement('Laitue', '2027-07-10'));
    const colonne = (k: number): Set<number> => new Set(f.filter((_, i) => i % FLOTTANTS_PLANT === k));
    expect(colonne(3).size).toBeGreaterThan(20);
    expect(colonne(5).size).toBeGreaterThan(20);
  });

  it('deux planches différentes n’ont pas le même aspect', () => {
    expect(plants(peuplement('Laitue', '2027-07-10', volume({ id: 'p2' })))).not.toEqual(plants(peuplement('Laitue', '2027-07-10')));
  });
});

describe('T122a : le stade se voit', () => {
  it('la culture couvre de plus en plus la terre', () => {
    const couvertures = [7, 21, 35, 60].map((n) => peuplement('Laitue', ajouterJours(PLANTATION, n)).couverture);
    for (let i = 1; i < couvertures.length; i += 1) expect(couvertures[i] ?? 0).toBeGreaterThanOrEqual(couvertures[i - 1] ?? 1);
    expect(couvertures[0] ?? 1).toBeLessThan(0.6);
    expect(couvertures[3] ?? 0).toBeGreaterThan(0.8);
  });

  it('tomate : pas de fruit au départ, des fruits qui grossissent, mûrs à la récolte', () => {
    expect(peuplement('Tomate', '2027-05-10').tailleFruit).toBe(0);
    const formation = peuplement('Tomate', '2027-06-20');
    const recolte = peuplement('Tomate', '2027-07-20');
    expect(formation.tailleFruit).toBeGreaterThan(0);
    expect(formation.maturite).toBeLessThan(1);
    expect(recolte.tailleFruit).toBeGreaterThan(formation.tailleFruit);
    expect(recolte.maturite).toBe(1);
  });

  it('en fin de culture, le feuillage jaunit', () => {
    expect(peuplement('Tomate', '2027-10-10').feuille).not.toEqual(peuplement('Tomate', '2027-07-20').feuille);
  });

  it('une planche sans plant n’a pas de peuplement', () => {
    expect(plantsDePlanche({ volume: volume(), culture: null, jour: PLANTATION, horsSol: false })).toBeNull();
  });
});

describe('T122a : du couvert aux plants, sans saut', () => {
  it('à toute distance, l’un des deux est entier : jamais de trou dans la planche', () => {
    for (let x = 0; x <= 1.5; x += 0.01) expect(Math.max(poidsPlants(x), poidsCouvert(x)), x.toFixed(2)).toBeGreaterThan(0.99);
  });

  it('tout près, les plants seuls ; au-delà de la portée, le couvert seul ; entre les deux, aucun à-coup', () => {
    expect([poidsPlants(0), poidsCouvert(0)]).toEqual([1, 0]);
    expect([poidsPlants(1), poidsCouvert(1)]).toEqual([0, 1]);
    for (let x = 0; x < 1.2; x += 0.005) {
      expect(Math.abs(poidsPlants(x + 0.005) - poidsPlants(x))).toBeLessThan(0.08);
      expect(Math.abs(poidsCouvert(x + 0.005) - poidsCouvert(x))).toBeLessThan(0.08);
    }
  });
});

describe('T122a : les rangs de l’itinéraire', () => {
  it('trois rangs écrits dans la densité : trois rangs dans la planche, sans écart saisi', () => {
    const v = volume();
    const p = plantsDePlanche({ volume: v, culture: { espece: 'Batavia', profil: profilParDefaut('Batavia').profil, croissance: { sorte: 'annuelle', dates: DATES }, ecartementM: 0.3, rangsSemes: 3 }, jour: d('2027-07-10'), horsSol: false });
    const q = p === null ? null : peuplementDe(p, v);
    expect(q?.rangs.map((r) => r.dz.toFixed(2))).toEqual(['-0.40', '0.00', '0.40']);
  });
});

describe('T122a : sous une serre, les plants restent sous la bâche', () => {
  const tunnel = (autres: Partial<BatimentScene> = {}): BatimentScene => ({ id: 'b', nom: 'T', type: 'serre_tunnel', zoneId: 'z', x: 0, z: 0, largeur: 8, profondeur: 40, hauteur: 3.4, angle: 0, forme: 'tunnel', arceaux: [], nefs: 1, opacite: 0.2, couleur: '#FFFFFF', ...autres });
  const planche = (x: number): VolumeScene => volume({ x, z: 0, angle: Math.PI / 2, largeur: 1 });

  it('au milieu, presque toute la hauteur de la serre ; au bord, celle de l’arceau ; en plein champ, aucune limite', () => {
    const [milieu, bord] = [hauteurSousBache(planche(0), [tunnel()]), hauteurSousBache(planche(3), [tunnel()])];
    expect(milieu).toBeGreaterThan(3);
    expect(milieu).toBeLessThan(3.4);
    expect(bord).toBeLessThan(milieu - 0.5);
    expect(hauteurSousBache(planche(30), [tunnel()])).toBe(Infinity);
    expect(hauteurSousBache(planche(0), [tunnel({ forme: 'volume' })])).toBe(Infinity);
  });

  it('une tomate de 3 m au bord d’un tunnel s’arrête sous l’arceau', () => {
    const v = planche(3);
    const p = plantsDePlanche({ volume: v, culture: { espece: 'Tomate', profil: profilParDefaut('Tomate').profil, croissance: { sorte: 'annuelle', dates: DATES }, ecartementM: 0.5 }, jour: d('2027-08-20'), horsSol: false });
    if (p === null) throw new Error('plants attendus');
    const libre = hauteurSousBache(v, [tunnel()]);
    expect(peuplementDe(p, v)?.hauteurM ?? 0).toBeGreaterThan(libre);
    expect(peuplementDe(p, v, null, libre)?.hauteurM ?? 9).toBeLessThanOrEqual(libre);
  });
});
