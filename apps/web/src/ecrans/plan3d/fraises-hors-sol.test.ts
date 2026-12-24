/**
 * Tests d'acceptation T146 — les fraises hors-sol : pains sous tunnel, gouttière vide, récolte
 * saisie (veille, lendemain, annulée, corrigée, plusieurs). Lecture seule, fonctions pures.
 */
import type { DateCalendaire } from '@planif/core';
import { describe, expect, it } from 'vitest';
import { plantsDeLaSemaine, supportsDe } from './deroule-plants.ts';
import { construireCultures, cultureAu, type CulturesLues, type LignesPlants } from './donnees-plants.ts';
import { barresDuSupport } from './palissage.ts';
import { plantsDePlanche, type PlantsPlanche, type VolumePlant } from './plants.ts';
import type { Scene, VolumeScene } from './scene.ts';

const d = (s: string): DateCalendaire => s as DateCalendaire;
const VIDE: LignesPlants = { occupations: [], campagnes: [], zones: [], emplacements: [] };

const occupation = { id: 'o1', emplacement_id: 'e1', serie_id: null, plantation_id: 'p1', prevu_du: '2027-03-01', prevu_au: '2028-03-01', reel_du: null, reel_au: null, p_plantation: '2027-03-01', p_arrachage: null, e_nom: 'Fraise', e_profil: null };
const campagne = { id: 'c1', plantation_id: 'p1', annee: 2027, debut_recolte_prevu: '2027-06-01', fin_recolte_prevue: '2027-07-31' };
const tunnel = { id: 'z1', zone_parente_id: null, type_abri: 'tunnel' };
const planche = (id: string, pains: number | null) => ({ id, zone_id: 'z1', sorte: 'planche', longueur_m: 30, nombre_pains: pains });
const recolte = (id: string, date: string, plus: Record<string, string | null> = {}) => ({ id, serie_id: null, campagne_id: 'c1', date, horodatage: `${date}T08:00:00Z`, remplace_sorte: null, remplace_evenement_id: null, emplacement_ids: '["e1"]', ...plus });

const lignes: LignesPlants = { ...VIDE, occupations: [occupation], campagnes: [campagne], zones: [tunnel], emplacements: [planche('e1', 30), planche('e2', null)] };
const volume: VolumePlant = { id: 'e1', x: 0, z: 0, longueur: 30, largeur: 0.8, angle: 0, couleur: '#888888' };

/** Les plants de la planche e1, semaine du lundi `lundi`, vus le jour `aujourdhui`. */
function vus(recoltes: ReturnType<typeof recolte>[], aujourdhui: string, lundi = '2027-06-07', nom = 'Fraise'): PlantsPlanche {
  const lues = construireCultures({ ...lignes, occupations: [{ ...occupation, e_nom: nom }], recoltes });
  const c = lues.parOccupation.get('o1');
  if (c === undefined) throw new Error('culture absente');
  const p = plantsDePlanche({ volume, culture: cultureAu(c, d(lundi)), jour: d(lundi), horsSol: lues.horsSol.has('e1'), aujourdhui: d(aujourdhui) });
  if (p === null) throw new Error('aucun plant');
  return p;
}

describe('T146 règle 1 : le hors-sol reconnu aux pains, quel que soit l’abri', () => {
  it('des pains sous un tunnel : hors-sol ; une planche nue au même endroit : non', () => {
    const { horsSol } = construireCultures(lignes);
    expect([...horsSol]).toEqual(['e1']);
    expect(vus([], '2027-06-07').surelevationM).toBeGreaterThan(0.5);
  });

  it('gouttière vide : son support, sans plante', () => {
    const lues = construireCultures({ ...VIDE, zones: [tunnel], emplacements: [{ id: 'g', zone_id: 'z1', sorte: 'gouttiere', longueur_m: 30, nombre_pains: null }, planche('e2', null)] });
    const v = (id: string): VolumeScene => ({ ...volume, id, occupationId: null }) as unknown as VolumeScene;
    const scene = { volumes: [v('g'), v('e2')] } as unknown as Scene;
    const plants = plantsDeLaSemaine({ scene, occupations: new Map(), cultures: lues, jour: d('2027-06-07'), mode: 'realise' });
    expect(plants).toEqual([null, null]);
    const supports = supportsDe(scene, plants, lues.horsSol);
    expect([...supports.keys()]).toEqual(['g']);
    expect(supports.get('g')).toBeGreaterThan(0.5);
  });

  it('vide, un support seulement sur des pains ou une gouttière, pas sur une planche nue d’une zone hors-sol', () => {
    const scene = { volumes: [{ ...volume, id: 'e1' }, { ...volume, id: 'e2' }] } as unknown as Scene;
    expect([...supportsDe(scene, [null, null], new Set(['e1', 'e2']), new Map([['e1', 30]])).keys()]).toEqual(['e1']);
  });

  it('une culture restée au sol sur un emplacement hors-sol : pas de support sous elle', () => {
    const p = vus([], '2027-06-07', '2027-06-07', 'Tomate');
    const scene = { volumes: [{ ...volume, occupationId: 'o1' }] } as unknown as Scene;
    expect(supportsDe(scene, [p], new Set(['e1'])).size).toBe(0);
    expect(supportsDe(scene, [vus([], '2027-06-07')], new Set(['e1'])).size).toBe(1);
  });

  it('le support : des sacs distincts sur des pieds, une ombre au sol', () => {
    const barres = barresDuSupport(volume, 1);
    const toutes = barres.flatMap((b) => Array.from({ length: b.n }, (_, i) => ({ y: b.matrices[16 * i + 13] ?? 0, couleur: [...b.couleurs.slice(3 * i, 3 * i + 3)].join() })));
    expect(toutes.some((q) => q.y < 0.1), 'ombre au sol').toBe(true);
    expect(toutes.filter((q) => q.y > 0.8).length, 'des sacs à hauteur de travail').toBeGreaterThanOrEqual(15);
    expect(new Set(toutes.map((q) => q.couleur)).size, 'sacs, métal et ombre se distinguent').toBeGreaterThanOrEqual(3);
    expect(toutes.length, 'peu de barres : le téléphone tient ses triangles').toBeLessThanOrEqual(80);
  });
});

describe('T146 règle 4 : la récolte saisie', () => {
  it('sans saisie : rien ne change', () => {
    expect(vus([], '2027-06-10').recolte).toEqual({ phase: 'a-recolter', maturite: 1 });
    expect(vus([], '2027-05-30', '2027-05-24').recolte.phase).toBe('fruits-en-formation');
  });

  it('la date réelle remplace la date prévue du début de récolte', () => {
    // Première cueillette le 21 juin : la semaine du 7, les fruits sont encore en formation.
    expect(vus([recolte('r1', '2027-06-21')], '2027-06-25').recolte.phase).toBe('fruits-en-formation');
    // En avance : le 20 mai, ils sont déjà rouges la semaine du 24.
    expect(vus([recolte('r1', '2027-05-20')], '2027-06-25', '2027-05-24').recolte.phase).toBe('a-recolter');
  });

  it('veille et lendemain', () => {
    const r = [recolte('r1', '2027-06-01'), recolte('r2', '2027-06-10')];
    expect(vus(r, '2027-06-09').recolte.phase).toBe('a-recolter');
    const apres = vus(r, '2027-06-11');
    expect(apres.recolte).toMatchObject({ phase: 'fruits-en-formation', maturite: 0.25 });
    expect(apres.fruitsParPlant, 'il reste des verts').toBeGreaterThan(0);
  });

  it('récolte annulée : comme si elle n’existait pas', () => {
    const r = [recolte('r1', '2027-06-01'), recolte('r2', '2027-06-10'), recolte('a', '2027-06-10', { remplace_sorte: 'annulation', remplace_evenement_id: 'r2', horodatage: '2027-06-10T09:00:00Z' })];
    expect(vus(r, '2027-06-11').recolte.phase).toBe('a-recolter');
  });

  it('récolte corrigée : sa nouvelle date compte', () => {
    const r = [recolte('r1', '2027-06-01'), recolte('r2', '2027-06-03'), recolte('k', '2027-06-10', { remplace_sorte: 'correction', remplace_evenement_id: 'r2', horodatage: '2027-06-10T09:00:00Z' })];
    expect(vus(r, '2027-06-10').recolte).toMatchObject({ phase: 'fruits-en-formation', maturite: 0 });
  });

  it('plusieurs récoltes : la dernière compte ; celle d’une autre planche ou d’une autre campagne, non', () => {
    const r = [recolte('r1', '2027-06-01'), recolte('r2', '2027-06-08'), recolte('autre', '2027-06-11', { emplacement_ids: '["e2"]' }), recolte('camp', '2027-06-11', { campagne_id: 'c9' })];
    expect(vus(r, '2027-06-11').recolte).toMatchObject({ phase: 'fruits-en-formation', maturite: 0.75 });
  });

  it('« Prévu seul » ignore les récoltes saisies', () => {
    const lues: CulturesLues = { ...construireCultures({ ...lignes, recoltes: [recolte('r1', '2027-06-10')] }), aujourdhui: d('2027-06-10') };
    const scene = { volumes: [{ ...volume, occupationId: 'o1' }] } as unknown as Scene;
    const e = { scene, occupations: new Map([['e1', ['o1']]]), cultures: lues, jour: d('2027-06-07') };
    expect(plantsDeLaSemaine({ ...e, mode: 'realise' })[0]?.recolte.phase).toBe('fruits-en-formation');
    expect(plantsDeLaSemaine({ ...e, mode: 'prevu' })[0]?.recolte.phase).toBe('a-recolter');
  });
});
