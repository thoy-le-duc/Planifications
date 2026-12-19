/**
 * T112b — la 3D pose les zones d'une serre-module sur leurs chapelles (docs/backlog/T112b-module-enregistre.md, critère « Asperges 1
 * couvre les chapelles 4 à 7 dans l'éditeur et la 3D »). Pur : le plan, puis les bandes de la scène, sous Node.
 *
 * Grande serre : 13 chapelles de 9,6 m (124,8 m de large), 40 m de long, centre (0 ; 0), cap 0° : la chapelle k est centrée à
 * x = −62,4 + 9,6 × (k − 0,5). « Asperges 1 » (chapelles 4 à 7) : une seule bande de 38,4 m, centrée à x = −62,4 + 9,6 × 5 = −14,4.
 */
import { describe, expect, it } from 'vitest';
import type { BatimentPlan, SousZonePlan } from '../plan/calculs.ts';
import { construirePlan } from '../plan/calculs.ts';
import { bandesDesSerres } from './bandes-scene.ts';
import { PETITE_FERME, SAISON_2026, Z } from '../plan/test/petite-ferme.ts';

const GRANDE: BatimentPlan = {
  id: 'b-grande',
  nom: 'Grande serre',
  type: 'serre_chapelle',
  longueurM: 40,
  largeurM: 124.8,
  hauteurM: 6,
  centre: { x: 0, y: 0 },
  orientationDeg: 0,
  zoneId: 'z-grande',
  nbChapelles: 13,
  nbTroncons: 1,
};
const sz = (id: string, nom: string, debut?: number, fin?: number, troncon?: number): SousZonePlan => ({
  id,
  nom,
  parenteId: 'z-grande',
  ...(debut === undefined ? {} : { chapelleDebut: debut, chapelleFin: fin ?? debut, troncon: troncon ?? null }),
});
const bandes = (zones: readonly SousZonePlan[]) => bandesDesSerres(new Map([['z-grande', GRANDE]]), zones);

describe('T112b : une zone du module sur plusieurs chapelles, d’un tenant', () => {
  const zones = [sz('pivoines', 'Pivoines', 1, 2), sz('attente', 'Attente', 3), sz('a1', 'Asperges 1', 4, 7), sz('a2', 'Asperges 2', 8, 10), sz('a3', 'Asperges 3', 11, 13)];

  it('« Asperges 1 » est une seule bande des chapelles 4 à 7 : 38,4 m de large, centrée à x = −14,4', () => {
    const a1 = bandes(zones).filter((b) => b.id === 'a1');
    expect(a1).toHaveLength(1);
    expect(a1[0]).toMatchObject({ chapelle: 4, chapelleFin: 7, troncon: 1, nom: 'Asperges 1' });
    expect(a1[0]?.largeur).toBeCloseTo(38.4, 6);
    expect(a1[0]?.x).toBeCloseTo(-14.4, 6);
    expect(a1[0]?.profondeur).toBeCloseTo(40, 6);
  });

  it('cinq bandes pour cinq zones, chacune un id, aucune case vide, de l’ouest à l’est', () => {
    const b = bandes(zones);
    expect(b.map((x) => x.id)).toEqual(['pivoines', 'attente', 'a1', 'a2', 'a3']);
    expect(b.map((x) => x.rang)).toEqual([1, 2, 3, 4, 5]);
    expect(b.every((x) => x.total === 5)).toBe(true);
    expect(b.find((x) => x.id === 'attente')?.chapelleFin).toBeUndefined();
  });

  it('une chapelle libre reste une case vide, à sa place', () => {
    const b = bandes([sz('pivoines', 'Pivoines', 1, 2), sz('a1', 'Asperges 1', 4, 7)]);
    const vide = b.find((x) => x.chapelle === 3);
    expect(vide).toMatchObject({ nom: '', rang: 0 });
    expect(vide?.largeur).toBeCloseTo(9.6, 6);
  });

  it('zones d’avant (sans colonnes) : une case chacune dans l’ordre des noms, comme T88', () => {
    const b = bandes([sz('b', 'B'), sz('a', 'A')]);
    expect(b.filter((x) => x.nom !== '').map((x) => [x.id, x.chapelle])).toEqual([
      ['a', 1],
      ['b', 2],
    ]);
  });
});

describe('T112b : le plan lit les chapelles et le tronçon des sous-zones', () => {
  it('une sous-zone qui les a les porte ; une zone d’avant n’a pas ces clés', () => {
    const zones = PETITE_FERME.zone.map((z) => (z.id === Z.chapelle1 ? { ...z, chapelle_debut: 4, chapelle_fin: 7, troncon: 2 } : z));
    const plan = construirePlan({ ...PETITE_FERME, zone: zones }, { saison: SAISON_2026, aujourdhui: '2026-06-10' });
    const c1 = plan.sousZones?.find((s) => s.id === Z.chapelle1);
    const c2 = plan.sousZones?.find((s) => s.id === Z.chapelle2);
    expect(c1).toMatchObject({ chapelleDebut: 4, chapelleFin: 7, troncon: 2 });
    expect(c2 === undefined ? [] : Object.keys(c2)).not.toContain('chapelleDebut');
  });
});
