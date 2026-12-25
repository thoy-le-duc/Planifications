/**
 * Tests d'acceptation T144 — remplir des planches avec un nombre de plants (cœur, pur).
 * La cohérence avec la « place libre » de T143 est dans ./remplissage-place-libre.test.ts.
 *
 * ── Contrat : packages/core/src/planification/remplissage.ts ─────────────────────────────────
 *
 * densiteEnPlants(parametres)  — instantané d'itinéraire (objet) →
 *   { facon: 'rangs', rangs, ecartementCm } | { facon: 'pains', plantsParPain } (contenants :
 *   trousParContenant × plantsParTrou, 1 si absent) | { facon: 'manque', manque: [...] } parmi
 *   'rangs', 'ecartement', 'plants_par_pain'. Jamais de valeur devinée.
 *
 * remplir({ demandes: [{ cle, plants }], densite, planches: [{ emplacement, occupations }], periode: { du, au } })
 *   Planches remplies DANS L'ORDRE DONNÉ, chacune depuis son début, trous compris ; les demandes
 *   (variétés) l'une à la suite de l'autre. `au` est le jour où la culture s'en va (non compris),
 *   comme une occupation. Calculs en centimètres entiers. Plants d'un morceau libre =
 *   partie entière(longueur ÷ écartement) × rangs ; un reste ne passe jamais à la suite. Dernier
 *   morceau : longueur = plafond(plants restants ÷ rangs) × écartement. Occupations supprimées
 *   ignorées ; une occupation sans position est rangée comme aujourd'hui (au plus bas libre parmi
 *   celles présentes en même temps) ; une place illisible : la planche n'offre rien.
 *   → { placements: [{ cle, emplacementId, unite: 'cm'|'pains', positionCm (null en pains),
 *       quantite (cm ou pains), plants }] dans l'ordre de remplissage,
 *       manquants: [{ cle, plants }] (rien si tout rentre),
 *       restes: [{ emplacementId, unite, libre, inutilisable }] pour chaque planche donnée :
 *       libre = ce qui reste non pris après remplissage ; inutilisable = part de ce reste en
 *       morceaux plus courts qu'un écartement,
 *       ecartes: identifiants des emplacements de la mauvaise sorte (gouttière pour des rangs,
 *       planche pour des pains) ou hors service }.
 *
 * bandePlanche(emplacement, occupations, jour) → morceaux de la planche ce jour-là, dans l'ordre :
 *   { sorte: 'pris', deCm, aCm, occupationId } | { sorte: 'libre', deCm, aCm, du, au } où `du` est
 *   la dernière fin de culture sur ce morceau (null : aucune) et `au` le prochain début (null : aucun).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Emplacement, Occupation } from '../domaine/index.ts';
import { charger } from './test/charger-t144.ts';

type Densite = { facon: 'rangs'; rangs: number; ecartementCm: number } | { facon: 'pains'; plantsParPain: number } | { facon: 'manque'; manque: string[] };
interface Placement {
  cle: string;
  emplacementId: string;
  unite: 'cm' | 'pains';
  positionCm: number | null;
  quantite: number;
  plants: number;
}
interface Remplissage {
  placements: Placement[];
  manquants: { cle: string; plants: number }[];
  restes: { emplacementId: string; unite: string; libre: number; inutilisable: number }[];
  ecartes: string[];
}
interface Module {
  densiteEnPlants: (p: unknown) => Densite;
  remplir: (d: unknown) => Remplissage;
  bandePlanche: (e: Emplacement, o: readonly Occupation[], jour: string) => unknown[];
}

let m: Module;
beforeAll(async () => {
  m = await charger<Module>('../remplissage.ts', 'le remplissage des planches', ['densiteEnPlants', 'remplir', 'bandePlanche']);
});

const planche = (id: string, longueurM = 40, autres: Record<string, unknown> = {}): Emplacement =>
  ({ id, fermeId: 'f', supprimeLe: null, zoneId: 'z', code: id.toUpperCase(), sorte: 'planche', longueurM, largeurM: 0.8, actifDu: '2020-01-01', actifAu: null, remplace: [], placementXM: null, placementYM: null, orientationDeg: null, ...autres }) as unknown as Emplacement;
const gouttiere = (id: string, pains: number): Emplacement => planche(id, pains, { sorte: 'gouttiere', nombrePains: pains, nombrePlaces: null });

let n = 0;
function occ(emplacementId: string, metres: number, positionM: number | null, du: string, au: string, autres: Record<string, unknown> = {}): Occupation {
  n += 1;
  return { id: `o${String(n)}`, fermeId: 'f', supprimeLe: null, emplacementId, occupant: { sorte: 'serie', serieId: `s${String(n)}` }, place: { unite: 'longueur', longueurM: metres }, positionM, prevuDu: du, prevuAu: au, reel: null, ...autres } as unknown as Occupation;
}
const pains = (emplacementId: string, nombre: number, du: string, au: string): Occupation => occ(emplacementId, 1, null, du, au, { place: { unite: 'places', nombrePlaces: nombre } });

const PERIODE = { du: '2027-05-03', au: '2027-09-06' };
const UN_RANG: Densite = { facon: 'rangs', rangs: 1, ecartementCm: 50 };
const P = ['p1', 'p2', 'p3', 'p4'];
const quatre = (longueur = 40, occupations: Occupation[] = []) => P.map((id) => ({ emplacement: planche(id, longueur), occupations: occupations.filter((o) => o.emplacementId === id) }));
const remplir = (plants: number, planches: unknown, densite: Densite = UN_RANG): Remplissage => m.remplir({ demandes: [{ cle: 'a', plants }], densite, planches, periode: PERIODE });
const resume = (r: Remplissage) => r.placements.map((p) => [p.emplacementId, p.positionCm, p.quantite, p.plants]);
const libres = (r: Remplissage) => r.restes.map((x) => [x.emplacementId, x.libre, x.inutilisable]);

describe('T144 : de l’itinéraire aux plants', () => {
  it('rangs et écartement lus ; contenants : plants par pain', () => {
    expect(m.densiteEnPlants({ densite: { facon: 'ecartement', rangsParPlanche: 2, ecartementSurRangCm: 50 } })).toEqual({ facon: 'rangs', rangs: 2, ecartementCm: 50 });
    expect(m.densiteEnPlants({ densite: { facon: 'contenants', trousParContenant: 12 } })).toEqual({ facon: 'pains', plantsParPain: 12 });
    expect(m.densiteEnPlants({ densite: { facon: 'contenants', trousParContenant: 6, plantsParTrou: 2 } })).toEqual({ facon: 'pains', plantsParPain: 12 });
  });

  it('écartement ou rangs absents : demandés, jamais devinés', () => {
    const manque = (p: unknown) => {
      const d = m.densiteEnPlants(p);
      return d.facon === 'manque' ? [...d.manque].sort() : d;
    };
    expect(manque({ densite: { facon: 'ecartement', rangsParPlanche: 2 } })).toEqual(['ecartement']);
    expect(manque({ densite: { facon: 'ecartement', ecartementSurRangCm: 50 } })).toEqual(['rangs']);
    expect(manque({ densite: { facon: 'volee', largeurSemeeCm: 75, doseGParM2: 2 } })).toEqual(['ecartement', 'rangs']);
    expect(manque({ densite: { facon: 'lineaire', rangsParPlanche: 4, grainesParMetre: 60 } })).toEqual(['ecartement']);
    expect(manque({})).toEqual(['ecartement', 'rangs']);
    expect(manque({ densite: { facon: 'contenants' } })).toEqual(['plants_par_pain']);
    expect(manque({ densite: { facon: 'ecartement', rangsParPlanche: 0, ecartementSurRangCm: -5 } })).toEqual(['ecartement', 'rangs']);
  });
});

describe('T144 : plants → planches', () => {
  it('exemple de la règle 1 : 300 plants à 50 cm sur des planches de 40 m', () => {
    const r = remplir(300, quatre());
    expect(resume(r)).toEqual([['p1', 0, 4000, 80], ['p2', 0, 4000, 80], ['p3', 0, 4000, 80], ['p4', 0, 3000, 60]]);
    expect(r.manquants).toEqual([]);
    expect(libres(r)).toEqual([['p1', 0, 0], ['p2', 0, 0], ['p3', 0, 0], ['p4', 1000, 0]]);
  });

  it('planches de 41,3 m : 82 par planche, les 30 cm perdus dits comme tels, rien ne passe à la suivante', () => {
    const r = remplir(300, quatre(41.3));
    expect(resume(r)).toEqual([['p1', 0, 4100, 82], ['p2', 0, 4100, 82], ['p3', 0, 4100, 82], ['p4', 0, 2700, 54]]);
    expect(libres(r)).toEqual([['p1', 30, 30], ['p2', 30, 30], ['p3', 30, 30], ['p4', 1430, 0]]);
  });

  it('centimètres entiers : 8,2 m à 20 cm font 41 plants, pas 40', () => {
    const r = remplir(100, [{ emplacement: planche('p1', 8.2), occupations: [] }], { facon: 'rangs', rangs: 1, ecartementCm: 20 });
    expect(resume(r)).toEqual([['p1', 0, 820, 41]]);
    expect(r.manquants).toEqual([{ cle: 'a', plants: 59 }]);
  });

  it('2 rangs, 301 plants : un rang plus court d’un plant, la longueur comptée sur le plus long', () => {
    const deux: Densite = { facon: 'rangs', rangs: 2, ecartementCm: 50 };
    expect(resume(remplir(301, [{ emplacement: planche('p1', 80), occupations: [] }], deux))).toEqual([['p1', 0, 7550, 301]]);
    expect(resume(remplir(301, quatre(), deux))).toEqual([['p1', 0, 4000, 160], ['p2', 0, 3550, 141]]);
  });

  it('l’ordre du groupe est suivi, et changer l’ordre change le remplissage', () => {
    const planches = quatre();
    expect(resume(remplir(100, [...planches].reverse()))).toEqual([['p4', 0, 4000, 80], ['p3', 0, 1000, 20]]);
  });

  it('groupe insuffisant : le nombre exact qui ne rentre pas, rien de tronqué en silence', () => {
    const r = remplir(360, quatre());
    expect(r.placements.reduce((s, p) => s + p.plants, 0)).toBe(320);
    expect(r.manquants).toEqual([{ cle: 'a', plants: 40 }]);
    expect(remplir(5, []).manquants).toEqual([{ cle: 'a', plants: 5 }]);
  });

  it('deux variétés à la suite sur une planche ; la seconde part du premier mètre libre', () => {
    const r = m.remplir({ demandes: [{ cle: 'a', plants: 100 }, { cle: 'b', plants: 60 }, { cle: 'c', plants: 5 }], densite: UN_RANG, planches: quatre().slice(0, 2), periode: PERIODE });
    expect(r.placements.map((p) => [p.cle, p.emplacementId, p.positionCm, p.quantite, p.plants])).toEqual([
      ['a', 'p1', 0, 4000, 80],
      ['a', 'p2', 0, 1000, 20],
      ['b', 'p2', 1000, 3000, 60],
    ]);
    expect(r.manquants).toEqual([{ cle: 'c', plants: 5 }]);
  });
});

describe('T144 : la place libre sur toute la durée de la culture', () => {
  const sur = (occupations: Occupation[], plants = 80) => remplir(plants, [{ emplacement: planche('p1'), occupations }]);

  it('trou au milieu : les deux morceaux, chacun en plants entiers', () => {
    const r = sur([occ('p1', 10.2, 10, '2027-04-05', '2027-07-05')]);
    // 0 → 10 m : 20 plants ; 20,2 → 40 m (19,8 m) : 39 plants, 30 cm perdus.
    expect(resume(r)).toEqual([['p1', 0, 1000, 20], ['p1', 2020, 1950, 39]]);
    expect(r.manquants).toEqual([{ cle: 'a', plants: 21 }]);
    expect(libres(r)).toEqual([['p1', 30, 30]]);
  });

  it('une culture qui arrive APRÈS la plantation mais avant la fin prend sa place', () => {
    expect(resume(sur([occ('p1', 20, 0, '2027-08-30', '2027-11-01')]))).toEqual([['p1', 2000, 2000, 40]]);
  });

  it('partie le jour de la plantation, ou arrivée le jour de la fin : elle ne gêne pas', () => {
    expect(resume(sur([occ('p1', 40, 0, '2027-03-01', PERIODE.du), occ('p1', 40, 0, PERIODE.au, '2027-12-01')]))).toEqual([['p1', 0, 4000, 80]]);
    expect(sur([occ('p1', 40, 0, '2027-03-01', '2027-05-04')]).placements).toEqual([]);
  });

  it('les dates réelles priment ; une occupation supprimée (annulation) ne compte pas', () => {
    const finie = occ('p1', 40, 0, '2027-03-01', '2027-07-01', { reel: { du: '2027-03-01', au: '2027-05-01' } });
    const annulee = occ('p1', 40, 0, '2027-05-01', '2027-07-01', { supprimeLe: 1 });
    expect(resume(sur([finie, annulee]))).toEqual([['p1', 0, 4000, 80]]);
  });

  it('séries sans position : rangées depuis le début ; deux qui se suivent partagent leur place', () => {
    expect(resume(sur([occ('p1', 15, null, '2027-04-01', '2027-06-01'), occ('p1', 15, null, '2027-06-01', '2027-08-01')]))).toEqual([['p1', 1500, 2500, 50]]);
    expect(resume(sur([occ('p1', 15, null, '2027-04-01', '2027-08-01'), occ('p1', 15, null, '2027-05-01', '2027-08-01')]))).toEqual([['p1', 3000, 1000, 20]]);
    // Autour d'une culture placée.
    expect(resume(sur([occ('p1', 10, 0, '2027-04-01', '2027-08-01'), occ('p1', 10, null, '2027-04-01', '2027-08-01')]))).toEqual([['p1', 2000, 2000, 40]]);
  });

  it('une place illisible (mètres sur une gouttière, pains sur une planche) : rien n’est offert', () => {
    expect(sur([pains('p1', 3, '2027-04-01', '2027-08-01')]).placements).toEqual([]);
    const g = m.remplir({ demandes: [{ cle: 'a', plants: 12 }], densite: { facon: 'pains', plantsParPain: 12 }, planches: [{ emplacement: gouttiere('g1', 30), occupations: [occ('g1', 10, null, '2027-04-01', '2027-08-01')] }], periode: PERIODE });
    expect(g.placements).toEqual([]);
    expect(g.manquants).toEqual([{ cle: 'a', plants: 12 }]);
  });

  it('planche retirée pendant la culture ou supprimée : écartée', () => {
    const r = remplir(80, [{ emplacement: planche('p1', 40, { actifAu: '2027-08-01' }), occupations: [] }, { emplacement: planche('p2', 40, { supprimeLe: 1 }), occupations: [] }, { emplacement: planche('p3'), occupations: [] }]);
    expect(resume(r)).toEqual([['p3', 0, 4000, 80]]);
    expect([...r.ecartes].sort()).toEqual(['p1', 'p2']);
  });
});

describe('T144 : gouttières, en pains et plants par pain', () => {
  const DENSITE: Densite = { facon: 'pains', plantsParPain: 12 };
  const go = (plants: number, planches: unknown): Remplissage => m.remplir({ demandes: [{ cle: 'a', plants }], densite: DENSITE, planches, periode: PERIODE });

  it('301 plants : 26 pains ; la suivante reçoit ce qui ne tient pas ; jamais de position', () => {
    expect(resume(go(301, [{ emplacement: gouttiere('g1', 100), occupations: [] }]))).toEqual([['g1', null, 26, 301]]);
    const r = go(301, [{ emplacement: gouttiere('g1', 30), occupations: [pains('g1', 10, '2027-04-01', '2027-08-01')] }, { emplacement: gouttiere('g2', 4), occupations: [] }]);
    expect(resume(r)).toEqual([['g1', null, 20, 240], ['g2', null, 4, 48]]);
    expect(r.manquants).toEqual([{ cle: 'a', plants: 13 }]);
  });

  it('une planche ne reçoit pas de pains, une gouttière pas de rangs : écartées', () => {
    const mixte = [{ emplacement: planche('p1'), occupations: [] }, { emplacement: gouttiere('g1', 10), occupations: [] }];
    expect(go(12, mixte).ecartes).toEqual(['p1']);
    expect(remplir(10, mixte).ecartes).toEqual(['g1']);
  });
});

describe('T144 : la bande d’une planche, prise et libre avec les dates', () => {
  it('« 10 m libres du 3 mars au 12 juillet »', () => {
    const a = occ('p1', 30, 0, '2027-02-01', '2027-09-01');
    const avant = occ('p1', 10, 30, '2027-01-04', '2027-03-03');
    const apres = occ('p1', 10, 30, '2027-07-12', '2027-10-01');
    expect(m.bandePlanche(planche('p1'), [a, avant, apres], '2027-04-05')).toEqual([
      { sorte: 'pris', deCm: 0, aCm: 3000, occupationId: a.id },
      { sorte: 'libre', deCm: 3000, aCm: 4000, du: '2027-03-03', au: '2027-07-12' },
    ]);
  });

  it('planche vide : libre sans dates ; culture sans position : rangée depuis le début', () => {
    expect(m.bandePlanche(planche('p1'), [], '2027-04-05')).toEqual([{ sorte: 'libre', deCm: 0, aCm: 4000, du: null, au: null }]);
    const o = occ('p1', 15, null, '2027-02-01', '2027-09-01');
    expect(m.bandePlanche(planche('p1'), [o], '2027-04-05')).toEqual([
      { sorte: 'pris', deCm: 0, aCm: 1500, occupationId: o.id },
      { sorte: 'libre', deCm: 1500, aCm: 4000, du: null, au: null },
    ]);
  });
});

describe('T144 : vitesse sur une grande ferme', () => {
  it('400 planches et 4 000 occupations : réparti en moins de 100 ms', () => {
    const planches = Array.from({ length: 400 }, (_, i) => {
      const id = `g${String(i)}`;
      return { emplacement: planche(id), occupations: Array.from({ length: 10 }, (_, k) => occ(id, 5, k < 5 ? k * 5 : null, `202${String(k % 8)}-03-01`, `202${String(k % 8)}-10-01`)) };
    });
    const t0 = Date.now();
    const r = remplir(20_000, planches);
    expect(Date.now() - t0).toBeLessThan(100);
    expect(r.placements.length).toBeGreaterThan(200);
  });
});
