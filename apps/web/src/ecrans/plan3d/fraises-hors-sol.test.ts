/**
 * Tests d'acceptation T146 — les fraises hors-sol : pains sous tunnel, gouttière vide, récolte
 * saisie (veille, lendemain, annulée, corrigée, plusieurs). Lecture seule, fonctions pures.
 */
import type { DateCalendaire } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';
import { InstancedMesh, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { plantsDeLaSemaine, supportsDe } from './deroule-plants.ts';
import { construireCultures, cultureAu, suivreCultures, type CulturesLues, type LignesPlants } from './donnees-plants.ts';
import { appliquerFiltres, FILTRES_TOUT } from './scene.ts';
import { barresDuSupport } from './palissage.ts';
import { RenduCultures } from './rendu-cultures.ts';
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

  it('la date réelle avance le début de récolte, sans jamais le reculer', () => {
    // Relecture : une première récolte saisie le 21 juin ne change pas la semaine du 7.
    expect(vus([recolte('r1', '2027-06-21')], '2027-06-25').recolte.phase).toBe('a-recolter');
    // En avance : le 20 mai, ils sont déjà rouges la semaine du 24.
    expect(vus([recolte('r1', '2027-05-20')], '2027-06-25', '2027-05-24').recolte.phase).toBe('a-recolter');
  });

  it('récoltée après la fin prévue : pas de fruits rouges sans fin', () => {
    const r = [recolte('r1', '2027-06-01'), recolte('r2', '2027-08-04')];
    expect(vus(r, '2027-08-08', '2027-08-02').recolte.phase).not.toBe('aucune');
    expect(vus(r, '2027-09-30', '2027-08-16').recolte.phase).toBe('aucune');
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

  it('plantation arrachée (T142) : la lecture tient, plus rien après l’arrachage ; supprimée, ses récoltes sont ignorées', () => {
    const r = [recolte('r1', '2027-06-01'), recolte('r2', '2027-06-10')];
    const arrachee = construireCultures({ ...lignes, occupations: [{ ...occupation, p_arrachage: '2027-06-20' }], recoltes: r }).parOccupation.get('o1');
    if (arrachee === undefined) throw new Error('culture absente');
    const semaine = d('2027-06-21');
    expect(plantsDePlanche({ volume, culture: cultureAu(arrachee, semaine), jour: semaine, horsSol: true, aujourdhui: d('2027-06-25') })).toBeNull();
    expect(construireCultures({ ...lignes, occupations: [], recoltes: r }).parOccupation.size).toBe(0);
  });

  it('« Prévu seul » ignore les récoltes saisies', () => {
    const lues: CulturesLues = { ...construireCultures({ ...lignes, recoltes: [recolte('r1', '2027-06-10')] }), aujourdhui: d('2027-06-10') };
    const scene = { volumes: [{ ...volume, occupationId: 'o1' }] } as unknown as Scene;
    const e = { scene, occupations: new Map([['e1', ['o1']]]), cultures: lues, jour: d('2027-06-07') };
    expect(plantsDeLaSemaine({ ...e, mode: 'realise' })[0]?.recolte.phase).toBe('fruits-en-formation');
    expect(plantsDeLaSemaine({ ...e, mode: 'prevu' })[0]?.recolte.phase).toBe('a-recolter');
  });
});

describe('T146 (relecture) : une seule lecture des récoltes, de la période affichée', () => {
  it('à l’ouverture : les récoltes lues une fois, depuis la période, corrections et annulations comprises', async () => {
    const lectures: { sql: string; parametres: readonly unknown[] }[] = [];
    const porte = {
      lire: (sql: string, parametres: readonly unknown[]) => {
        lectures.push({ sql, parametres });
        return Promise.resolve([]);
      },
      surveiller: (r: { sql: string; parametres: readonly unknown[] }, rappel: (l: never[]) => void) => {
        lectures.push(r);
        rappel([]);
        return () => undefined;
      },
    } as unknown as PorteDonnees;
    let recues = 0;
    await suivreCultures(porte, 'f', d('2027-01-04'), () => (recues += 1));
    const recoltes = lectures.filter((l) => l.sql.includes('FROM evenement'));
    expect(recoltes).toHaveLength(1);
    expect(recoltes[0]?.sql).toMatch(/date >= \?/);
    expect(recoltes[0]?.sql).toContain('remplace_sorte IS NOT NULL');
    expect(recoltes[0]?.parametres).toEqual(['f', '2027-01-04']);
    expect(recues).toBe(1);
  });
});

describe('T146 (relecture) : le support suit la largeur de la planche', () => {
  it('une planche élargie refait son support', () => {
    const r = new RenduCultures();
    const camera = new PerspectiveCamera(40, 393 / 700, 0.1, 2000);
    camera.position.set(3, 5, 5);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const largeurs = (largeur: number): number[] => {
      const scene = { semaine: 0, libelleSemaine: 'S01', socles: [], batiments: [], volumes: [{ ...volume, largeur, hauteur: 0.3, occupationId: null, cleFamille: null, culture: null, placee: true }] } as unknown as Scene;
      r.peupler(scene, appliquerFiltres(scene, FILTRES_TOUT), [null], new Map(), new Map([['e1', 1]]));
      r.suivre(camera, 700, 393);
      const m = r.groupe.children.find((o): o is InstancedMesh => o instanceof InstancedMesh);
      if (m === undefined) throw new Error('aucune barre');
      return [...m.instanceMatrix.array.slice(0, 16 * m.count)];
    };
    const etroite = largeurs(0.5);
    expect(largeurs(1.2)).not.toEqual(etroite);
  });
});
