/**
 * Tests d'acceptation T97 — retirer un bâtiment, vider le plan : le calcul pur de ce qui est retiré et de ce qui est gardé
 * (docs/backlog/T97-retirer-plan.md, règles 1 à 5). Pur : des lignes et un jour, ni base ni réseau. Exemples fictifs.
 *
 * ── Contrat (à fournir dans packages/core/src/placement/retrait.ts, exporté par '@planif/core/placement') ──
 *
 *   calculerRetrait(ferme: FermePourRetrait, portee: PorteeRetrait, aujourdhui: string): Retrait      ('AAAA-MM-JJ')
 *
 *   FermePourRetrait (lignes NON supprimées de la ferme ouverte, repère et colonnes de la base, en camelCase) :
 *     batiments:   { id, nom, zoneId: string | null }[]
 *     zones:       { id, nom, parentId: string | null }[]
 *     planches:    { id, code, zoneId, sorte?: string }[]                 (TOUS les emplacements : planche, rang, gouttière)
 *     chemins:     { id }[],  points: { id, nom?: string }[]                            (points du plan)
 *     lieux:       { id, batimentId: string | null, pointId: string | null }[]   (lieux de rangement)
 *     places:      { id, lieuId, nom }[],  outils: { id, lieuId }[]          (places et outils actifs rangés dans un lieu)
 *     occupations: { emplacementId, serie: { id, statut } | null, plantation: { id, dateArrachage: string | null } | null }[]
 *                  (série ou plantation SUPPRIMÉE : null)
 *     assolements: { id, zoneId: string | null, emplacementId: string | null, saisonFin: string }[]
 *   PorteeRetrait = { sorte: 'batiment', batimentId } | { sorte: 'plan' }
 *
 *   Ce qui retient (règle 1, celles de verifierZoneVide et de « ce qui retient une planche », parcellaire/ecritures.ts) :
 *     - une planche : une occupation dont la série est 'prevue' ou 'en_cours', ou dont la plantation est en place (dateArrachage nulle ou
 *       après aujourd'hui) ; ou un assolement sur cette planche dont la saison finit à aujourd'hui ou après (saisonFin ≥ aujourd'hui) ;
 *     - une zone : un assolement sur la zone, même règle de saison ; une planche retenue dans la zone ; une sous-zone gardée.
 *     Une zone retenue n'emporte pas ses planches non retenues (elles sont retirées) ; ses ancêtres sont gardés.
 *
 *   Retrait :
 *     ordre:   { table, id }[]    table ∈ 'lieu_rangement' | 'emplacement' | 'batiment' | 'zone' | 'chemin' | 'point_plan' ; l'ordre d'écriture
 *              ACCEPTÉ par le serveur : tous les lieux, puis les planches, puis les bâtiments, puis les zones (sous-zones avant leur parente),
 *              puis les chemins, puis les points du plan ; dans un groupe, l'ordre des lignes de la ferme. Vide quand le lot est refusé.
 *     comptes: { batiments, zones, planches, chemins, points, lieux }   (nombres retirés)
 *     gardes:  { id, nom, raison }[]   les ZONES gardées, dans l'ordre de la ferme ; raison = ses séries, plantations et assolements retenants
 *              (« 2 séries », « 1 plantation », « 1 assolement », joints par « , », dans cet ordre, séries et plantations comptées sans doublon) ;
 *              une zone gardée seulement parce qu'elle contient d'autres zones gardées : « contient Manon 1, Manon 2 » (leurs noms)
 *     resume:  « 1 bâtiment, 1 zone, 2 planches, 3 chemins seront retirés » : les catégories non nulles, dans l'ordre bâtiments, zones, planches, chemins,
 *              points du plan, lieux de rangement ; pluriels accordés ; « Rien à retirer » quand il n'y a rien
 *     refus:   null, ou, au-delà de ECRITURES_MAX_PAR_LOT (500) lignes, « Trop d'éléments pour un seul retrait : retirez d'abord quelques serres
 *              une par une » (avec le compte : « 501 éléments »)
 *
 *   Un lieu de rangement qui contient encore des outils ou des places est RETENU (décision du chef) : il est gardé, avec le bâtiment qu'il range
 *   (et la zone que ce bâtiment abrite) ; le reste se retire normalement. `gardes` les liste aussi (ids distincts de ceux des zones) :
 *     - le lieu : nom = nom du bâtiment, puis « , » et le nom de sa place (ou de ses places, séparées par « , ») ; raison « 3 outils rangés » (ou, sans
 *       outil, « 1 place », « 2 places ») ;
 *     - le bâtiment : nom du bâtiment, raison « rangement de 3 outils » (ou « rangement de 1 place ») ;
 *     - un lieu posé sur un POINT du plan est retenu de même (nom = nom du point, puis la place), et retient son point : le point est gardé, raison
 *       « rangement de 2 outils » ;
 *     - la zone abritée : raison « abrite Hangar atelier ». Ses sous-zones et planches non retenues se retirent.
 *   L'ordre des `gardes` n'est pas fixé entre genres (les tests comparent sans l'ordre).
 *
 *   Retirer un bâtiment : le bâtiment, ses lieux de rangement, sa zone abritée, ses sous-zones et leurs planches, sauf le retenu ; rien d'autre
 *   (ni chemins, ni autres bâtiments). Vider le plan : tous les bâtiments, chemins, points, lieux, zones et planches, sauf le retenu.
 */
import { describe, expect, it } from 'vitest';
import { ECRITURES_MAX_PAR_LOT } from '@planif/core';
import { calculerRetrait, type FermePourRetrait } from '@planif/core/placement';

const AUJOURDHUI = '2026-12-14';
const vide = (): FermePourRetrait => ({ batiments: [], zones: [], planches: [], chemins: [], points: [], lieux: [], places: [], outils: [], occupations: [], assolements: [] });

/**
 * Une serre « Serre A » (b1, abrite zS) avec 2 zones : « A1 » (zA : planches A1-1, A1-2) et « A2 » (zB : planche A2-1) ; la planche A1-1 est
 * occupée par une série prévue (s1). Un lieu de rangement l1 sur la serre. À côté : un hangar b2 (lieu l2), un chemin, un point du plan.
 */
function serre(): FermePourRetrait {
  return {
    batiments: [{ id: 'b1', nom: 'Serre A', zoneId: 'zS' }, { id: 'b2', nom: 'Hangar', zoneId: null }],
    zones: [{ id: 'zS', nom: 'Serre A', parentId: null }, { id: 'zA', nom: 'A1', parentId: 'zS' }, { id: 'zB', nom: 'A2', parentId: 'zS' }],
    planches: [{ id: 'pA1', code: 'A1-1', zoneId: 'zA' }, { id: 'pA2', code: 'A1-2', zoneId: 'zA' }, { id: 'pB1', code: 'A2-1', zoneId: 'zB' }],
    chemins: [{ id: 'c1' }],
    points: [{ id: 'pt1' }],
    lieux: [{ id: 'l1', batimentId: 'b1', pointId: null }, { id: 'l2', batimentId: 'b2', pointId: null }],
    places: [],
    outils: [],
    occupations: [{ emplacementId: 'pA1', serie: { id: 's1', statut: 'prevue' }, plantation: null }],
    assolements: [],
  };
}
const ids = (r: ReturnType<typeof calculerRetrait>, table: string): string[] => r.ordre.filter((e) => e.table === table).map((e) => e.id);

describe('T97 : retirer un bâtiment (exemple chiffré du ticket)', () => {
  const r = (): ReturnType<typeof calculerRetrait> => calculerRetrait(serre(), { sorte: 'batiment', batimentId: 'b1' }, AUJOURDHUI);

  it('la serre, son lieu, la zone « A2 » et ses planches, et la planche libre « A1-2 » sont retirés ; « A1 » (série prévue sur A1-1) et la zone de la serre sont gardées', () => {
    expect(ids(r(), 'batiment')).toEqual(['b1']);
    expect(ids(r(), 'lieu_rangement')).toEqual(['l1']);
    expect(ids(r(), 'zone')).toEqual(['zB']);
    expect(ids(r(), 'emplacement').sort()).toEqual(['pA2', 'pB1']);
    expect(r().ordre).toHaveLength(5);
  });

  it('comptes : 1 bâtiment, 1 zone, 2 planches, 0 chemin, 0 point, 1 lieu ; rien du hangar, du chemin ni du point', () => {
    expect(r().comptes).toEqual({ batiments: 1, zones: 1, planches: 2, chemins: 0, points: 0, lieux: 1 });
    expect(ids(r(), 'chemin')).toEqual([]);
    expect(ids(r(), 'point_plan')).toEqual([]);
  });

  it('gardés : « A1 » pour sa série (« 1 série »), « Serre A » parce qu’elle contient « A1 »', () => {
    expect(r().gardes).toEqual([
      { id: 'zS', nom: 'Serre A', raison: 'contient A1' },
      { id: 'zA', nom: 'A1', raison: '1 série' },
    ]);
  });

  it('résumé : « 1 bâtiment, 1 zone, 2 planches, 1 lieu de rangement seront retirés » ; pas de refus', () => {
    expect(r().resume).toBe('1 bâtiment, 1 zone, 2 planches, 1 lieu de rangement seront retirés');
    expect(r().refus).toBeNull();
  });

  it('ordre d’écriture : lieux, planches, bâtiments, zones ; une planche avant sa zone, le bâtiment avant la zone qu’il abrite', () => {
    const tables = r().ordre.map((e) => e.table);
    expect(tables).toEqual(['lieu_rangement', 'emplacement', 'emplacement', 'batiment', 'zone']);
  });

  it('sans rien de retenu, la serre part entière : zone, sous-zones, planches, lieu et bâtiment ; l’ordre met les sous-zones avant leur parente', () => {
    const f = { ...serre(), occupations: [] };
    const res = calculerRetrait(f, { sorte: 'batiment', batimentId: 'b1' }, AUJOURDHUI);
    expect(res.comptes).toEqual({ batiments: 1, zones: 3, planches: 3, chemins: 0, points: 0, lieux: 1 });
    expect(res.gardes).toEqual([]);
    const zones = ids(res, 'zone');
    expect(zones.indexOf('zA')).toBeLessThan(zones.indexOf('zS'));
    expect(zones.indexOf('zB')).toBeLessThan(zones.indexOf('zS'));
    expect(res.resume).toBe('1 bâtiment, 3 zones, 3 planches, 1 lieu de rangement seront retirés');
  });

  it('un bâtiment sans zone (le hangar) : lui et son lieu seulement', () => {
    const res = calculerRetrait(serre(), { sorte: 'batiment', batimentId: 'b2' }, AUJOURDHUI);
    expect(res.ordre).toEqual([{ table: 'lieu_rangement', id: 'l2' }, { table: 'batiment', id: 'b2' }]);
    expect(res.gardes).toEqual([]);
  });
});

describe('T97 règle 1 : ce qui retient', () => {
  const retire = (f: FermePourRetrait): string[] => ids(calculerRetrait(f, { sorte: 'plan' }, AUJOURDHUI), 'emplacement');
  const avec = (occupations: FermePourRetrait['occupations'], assolements: FermePourRetrait['assolements'] = []): FermePourRetrait => ({
    ...vide(),
    zones: [{ id: 'z', nom: 'Z', parentId: null }],
    planches: [{ id: 'p', code: 'P1', zoneId: 'z' }, { id: 'q', code: 'P2', zoneId: 'z' }],
    occupations,
    assolements,
  });

  it.each([
    ['une série prévue', { emplacementId: 'p', serie: { id: 's', statut: 'prevue' }, plantation: null }],
    ['une série en cours', { emplacementId: 'p', serie: { id: 's', statut: 'en_cours' }, plantation: null }],
    ['une plantation sans date d’arrachage', { emplacementId: 'p', serie: null, plantation: { id: 'pl', dateArrachage: null } }],
    ['une plantation arrachée dans le futur', { emplacementId: 'p', serie: null, plantation: { id: 'pl', dateArrachage: '2027-01-15' } }],
  ] as const)('%s retient la planche : elle est gardée, l’autre est retirée', (_nom, occupation) => {
    expect(retire(avec([occupation]))).toEqual(['q']);
  });

  it.each([
    ['une série terminée', { emplacementId: 'p', serie: { id: 's', statut: 'terminee' }, plantation: null }],
    ['une série annulée', { emplacementId: 'p', serie: { id: 's', statut: 'annulee' }, plantation: null }],
    ['une série supprimée', { emplacementId: 'p', serie: null, plantation: null }],
    ['une plantation arrachée avant aujourd’hui', { emplacementId: 'p', serie: null, plantation: { id: 'pl', dateArrachage: '2026-05-01' } }],
  ] as const)('%s ne retient pas : l’historique reste en base, la planche est retirée', (_nom, occupation) => {
    expect(retire(avec([occupation])).sort()).toEqual(['p', 'q']);
  });

  it('un assolement d’une saison pas finie retient la planche ; celui d’une saison finie, non', () => {
    expect(retire(avec([], [{ id: 'a', zoneId: null, emplacementId: 'p', saisonFin: '2026-12-14' }]))).toEqual(['q']);
    expect(retire(avec([], [{ id: 'a', zoneId: null, emplacementId: 'p', saisonFin: '2026-12-13' }])).sort()).toEqual(['p', 'q']);
  });

  it('un assolement d’une saison pas finie sur la ZONE la garde (« 1 assolement »), ses planches non retenues sont retirées', () => {
    const r = calculerRetrait(avec([], [{ id: 'a', zoneId: 'z', emplacementId: null, saisonFin: '2099-12-31' }]), { sorte: 'plan' }, AUJOURDHUI);
    expect(r.gardes).toEqual([{ id: 'z', nom: 'Z', raison: '1 assolement' }]);
    expect(ids(r, 'zone')).toEqual([]);
    expect(ids(r, 'emplacement').sort()).toEqual(['p', 'q']);
  });

  it('les raisons : séries et plantations comptées sans doublon, dans l’ordre séries, plantations, assolements', () => {
    const f = avec(
      [
        { emplacementId: 'p', serie: { id: 's1', statut: 'prevue' }, plantation: null },
        { emplacementId: 'q', serie: { id: 's1', statut: 'prevue' }, plantation: null },
        { emplacementId: 'q', serie: { id: 's2', statut: 'en_cours' }, plantation: { id: 'pl', dateArrachage: null } },
      ],
      [{ id: 'a', zoneId: null, emplacementId: 'p', saisonFin: '2099-12-31' }],
    );
    expect(calculerRetrait(f, { sorte: 'plan' }, AUJOURDHUI).gardes).toEqual([{ id: 'z', nom: 'Z', raison: '2 séries, 1 plantation, 1 assolement' }]);
  });

  it('une zone gardée garde ses ancêtres sur plusieurs niveaux ; ses voisines sans rien de retenu partent', () => {
    const f: FermePourRetrait = {
      ...vide(),
      zones: [{ id: 'a', nom: 'Racine', parentId: null }, { id: 'b', nom: 'Milieu', parentId: 'a' }, { id: 'c', nom: 'Feuille', parentId: 'b' }, { id: 'd', nom: 'Voisine', parentId: 'a' }],
      planches: [{ id: 'p', code: 'F1', zoneId: 'c' }],
      occupations: [{ emplacementId: 'p', serie: { id: 's', statut: 'en_cours' }, plantation: null }],
    };
    const r = calculerRetrait(f, { sorte: 'plan' }, AUJOURDHUI);
    expect(r.gardes.map((g) => g.nom)).toEqual(['Racine', 'Milieu', 'Feuille']);
    expect(r.gardes.find((g) => g.nom === 'Feuille')?.raison).toBe('1 série');
    expect(r.gardes.find((g) => g.nom === 'Milieu')?.raison).toBe('contient Feuille');
    expect(ids(r, 'zone')).toEqual(['d']);
  });
});

describe('T97 règle 3 : vider le plan (ferme complète)', () => {
  const r = (): ReturnType<typeof calculerRetrait> => calculerRetrait(serre(), { sorte: 'plan' }, AUJOURDHUI);

  it('tous les bâtiments, chemins, points et lieux ; les zones et planches sauf le retenu', () => {
    expect(r().comptes).toEqual({ batiments: 2, zones: 1, planches: 2, chemins: 1, points: 1, lieux: 2 });
    expect(ids(r(), 'batiment').sort()).toEqual(['b1', 'b2']);
    expect(ids(r(), 'chemin')).toEqual(['c1']);
    expect(ids(r(), 'point_plan')).toEqual(['pt1']);
    expect(ids(r(), 'lieu_rangement').sort()).toEqual(['l1', 'l2']);
    expect(ids(r(), 'zone')).toEqual(['zB']);
    expect(ids(r(), 'emplacement').sort()).toEqual(['pA2', 'pB1']);
  });

  it('résumé « 2 bâtiments, 1 zone, 2 planches, 1 chemin, 1 point du plan, 2 lieux de rangement seront retirés »', () => {
    expect(r().resume).toBe('2 bâtiments, 1 zone, 2 planches, 1 chemin, 1 point du plan, 2 lieux de rangement seront retirés');
  });

  it('ordre : lieux, planches, bâtiments, zones, chemins, points du plan', () => {
    const groupes = r().ordre.map((e) => e.table).filter((t, i, tous) => tous.indexOf(t) === i);
    expect(groupes).toEqual(['lieu_rangement', 'emplacement', 'batiment', 'zone', 'chemin', 'point_plan']);
  });

  it('l’exemple du ticket : « 23 bâtiments, 41 zones, 237 planches, 3 chemins seront retirés »', () => {
    const f = vide();
    const grande: FermePourRetrait = {
      ...f,
      batiments: Array.from({ length: 23 }, (_x, i) => ({ id: `b${String(i)}`, nom: `Bâtiment ${String(i)}`, zoneId: null })),
      zones: Array.from({ length: 41 }, (_x, i) => ({ id: `z${String(i)}`, nom: `Zone ${String(i)}`, parentId: null })),
      planches: Array.from({ length: 237 }, (_x, i) => ({ id: `p${String(i)}`, code: `P${String(i)}`, zoneId: 'z0' })),
      chemins: Array.from({ length: 3 }, (_x, i) => ({ id: `c${String(i)}` })),
    };
    const res = calculerRetrait(grande, { sorte: 'plan' }, AUJOURDHUI);
    expect(res.resume).toBe('23 bâtiments, 41 zones, 237 planches, 3 chemins seront retirés');
    expect(res.refus).toBeNull();
    expect(res.ordre).toHaveLength(304);
  });

  it('les gardes de la ferme complète : « A1 » (« 1 série ») et « Serre A » (« contient A1 »)', () => {
    expect(r().gardes).toEqual([
      { id: 'zS', nom: 'Serre A', raison: 'contient A1' },
      { id: 'zA', nom: 'A1', raison: '1 série' },
    ]);
  });
});

describe('T97 : un plan vide', () => {
  it('rien à retirer : ordre vide, comptes à zéro, aucun gardé, pas de refus', () => {
    for (const portee of [{ sorte: 'plan' }] as const) {
      const r = calculerRetrait(vide(), portee, AUJOURDHUI);
      expect(r.ordre).toEqual([]);
      expect(r.comptes).toEqual({ batiments: 0, zones: 0, planches: 0, chemins: 0, points: 0, lieux: 0 });
      expect(r.gardes).toEqual([]);
      expect(r.resume).toBe('Rien à retirer');
      expect(r.refus).toBeNull();
    }
  });

  it('un plan fait seulement de zones gardées : rien à retirer, les gardées sont listées', () => {
    const f: FermePourRetrait = {
      ...vide(),
      zones: [{ id: 'z', nom: 'Z', parentId: null }],
      assolements: [{ id: 'a', zoneId: 'z', emplacementId: null, saisonFin: '2099-12-31' }],
    };
    const r = calculerRetrait(f, { sorte: 'plan' }, AUJOURDHUI);
    expect(r.ordre).toEqual([]);
    expect(r.gardes).toEqual([{ id: 'z', nom: 'Z', raison: '1 assolement' }]);
    expect(r.resume).toBe('Rien à retirer');
  });
});

describe('T97 règle 5 : au-delà de 500 écritures', () => {
  /** Un bâtiment, sa zone et `n` planches : n + 2 écritures. */
  const gros = (n: number): FermePourRetrait => ({
    ...vide(),
    batiments: [{ id: 'b', nom: 'Gros', zoneId: 'z' }],
    zones: [{ id: 'z', nom: 'Gros', parentId: null }],
    planches: Array.from({ length: n }, (_x, i) => ({ id: `p${String(i)}`, code: `P${String(i)}`, zoneId: 'z' })),
  });

  it('500 écritures (1 + 1 + 498) : permis', () => {
    expect(ECRITURES_MAX_PAR_LOT).toBe(500);
    const r = calculerRetrait(gros(498), { sorte: 'batiment', batimentId: 'b' }, AUJOURDHUI);
    expect(r.refus).toBeNull();
    expect(r.ordre).toHaveLength(500);
  });

  it('501 écritures : refusé avant d’écrire, avec le compte et la consigne, rien dans l’ordre d’écriture', () => {
    const r = calculerRetrait(gros(499), { sorte: 'batiment', batimentId: 'b' }, AUJOURDHUI);
    expect(r.refus).toContain('Trop d’éléments pour un seul retrait : retirez d’abord quelques serres une par une');
    expect(r.refus).toContain('501 éléments');
    expect(r.ordre).toEqual([]);
  });

  it('vider le plan compte aussi les lieux, chemins et points : 498 planches + zone + bâtiment + chemin = 501 refusé', () => {
    const f: FermePourRetrait = { ...gros(498), chemins: [{ id: 'c' }] };
    expect(calculerRetrait(f, { sorte: 'plan' }, AUJOURDHUI).refus).toContain('501 éléments');
  });
});

describe('T97 règle 6 : la ferme ouverte seulement', () => {
  it('un bâtiment qui n’est pas dans la ferme donnée : aucune ligne à retirer, pas d’exception', () => {
    const r = calculerRetrait(serre(), { sorte: 'batiment', batimentId: 'autre-ferme' }, AUJOURDHUI);
    expect(r.ordre).toEqual([]);
    expect(r.resume).toBe('Rien à retirer');
  });

  it('le calcul ne modifie pas la ferme donnée', () => {
    const f = serre();
    const avant = JSON.stringify(f);
    calculerRetrait(f, { sorte: 'plan' }, AUJOURDHUI);
    calculerRetrait(f, { sorte: 'batiment', batimentId: 'b1' }, AUJOURDHUI);
    expect(JSON.stringify(f)).toBe(avant);
  });
});

describe('T97 : un lieu de rangement qui contient des outils ou des places est retenu', () => {
  /** « Hangar atelier » (b), sa zone abritée « Hangar atelier » (z, une planche pz), son lieu l avec la place « mur nord » et 3 outils ; plus un hangar libre (b2, lieu l2 vide). */
  function atelier(): FermePourRetrait {
    return {
      ...vide(),
      batiments: [{ id: 'b', nom: 'Hangar atelier', zoneId: 'z' }, { id: 'b2', nom: 'Remise', zoneId: null }],
      zones: [{ id: 'z', nom: 'Hangar atelier', parentId: null }],
      planches: [{ id: 'pz', code: 'H1', zoneId: 'z' }],
      lieux: [{ id: 'l', batimentId: 'b', pointId: null }, { id: 'l2', batimentId: 'b2', pointId: null }],
      places: [{ id: 'pl', lieuId: 'l', nom: 'mur nord' }],
      outils: [{ id: 'o1', lieuId: 'l' }, { id: 'o2', lieuId: 'l' }, { id: 'o3', lieuId: 'l' }],
    };
  }
  const garde = (nom: string, raison: string): unknown => expect.objectContaining({ nom, raison });

  it('retirer le bâtiment : lui, son lieu et sa zone abritée sont gardés ; seule la planche de la zone est retirée', () => {
    const r = calculerRetrait(atelier(), { sorte: 'batiment', batimentId: 'b' }, AUJOURDHUI);
    expect(r.ordre).toEqual([{ table: 'emplacement', id: 'pz' }]);
    expect(r.comptes).toEqual({ batiments: 0, zones: 0, planches: 1, chemins: 0, points: 0, lieux: 0 });
    expect(r.gardes).toHaveLength(3);
    expect(r.gardes).toEqual(expect.arrayContaining([garde('Hangar atelier, mur nord', '3 outils rangés'), garde('Hangar atelier', 'rangement de 3 outils'), garde('Hangar atelier', 'abrite Hangar atelier')]));
  });

  it('vider le plan : l’atelier est gardé de même, la remise et son lieu vide sont retirés', () => {
    const r = calculerRetrait(atelier(), { sorte: 'plan' }, AUJOURDHUI);
    expect(r.ordre).toEqual([
      { table: 'lieu_rangement', id: 'l2' },
      { table: 'emplacement', id: 'pz' },
      { table: 'batiment', id: 'b2' },
    ]);
    expect(r.gardes).toHaveLength(3);
    expect(r.gardes).toEqual(expect.arrayContaining([garde('Hangar atelier, mur nord', '3 outils rangés'), garde('Hangar atelier', 'rangement de 3 outils')]));
  });

  it('un lieu qui ne contient que des places (aucun outil) est retenu aussi : « 1 place », « rangement de 1 place »', () => {
    const f = { ...atelier(), outils: [] };
    const r = calculerRetrait(f, { sorte: 'batiment', batimentId: 'b' }, AUJOURDHUI);
    expect(r.gardes).toEqual(expect.arrayContaining([garde('Hangar atelier, mur nord', '1 place'), garde('Hangar atelier', 'rangement de 1 place')]));
    expect(r.ordre).toEqual([{ table: 'emplacement', id: 'pz' }]);
  });

  it('un lieu vide (ni outil ni place) ne retient rien : retiré avec son bâtiment', () => {
    const f = { ...atelier(), places: [], outils: [] };
    const r = calculerRetrait(f, { sorte: 'batiment', batimentId: 'b' }, AUJOURDHUI);
    expect(r.gardes).toEqual([]);
    expect(r.comptes).toEqual({ batiments: 1, zones: 1, planches: 1, chemins: 0, points: 0, lieux: 1 });
  });

  it('un outil rangé ailleurs ne retient pas ce lieu', () => {
    const f = { ...atelier(), outils: [{ id: 'o1', lieuId: 'l2' }], places: [] };
    const r = calculerRetrait(f, { sorte: 'batiment', batimentId: 'b' }, AUJOURDHUI);
    expect(ids(r, 'lieu_rangement')).toEqual(['l']);
    expect(ids(r, 'batiment')).toEqual(['b']);
  });

  it('la zone abritée d’un bâtiment gardé garde ses ancêtres (« Cour ») : aucune zone n’est retirée', () => {
    const f: FermePourRetrait = {
      ...atelier(),
      zones: [{ id: 'zp', nom: 'Cour', parentId: null }, { id: 'z', nom: 'Hangar atelier', parentId: 'zp' }],
    };
    const r = calculerRetrait(f, { sorte: 'plan' }, AUJOURDHUI);
    expect(r.gardes.map((g) => g.nom)).toEqual(expect.arrayContaining(['Cour', 'Hangar atelier']));
    expect(ids(r, 'zone')).toEqual([]);
  });
});

describe('T97 : un lieu de rangement posé sur un point du plan', () => {
  /** Le point « Abri » (pt) a un lieu (lp) avec la place « étagère » et 2 outils ; un point libre « Robinet » (pt2) ; un chemin. */
  const abri = (): FermePourRetrait => ({
    ...vide(),
    points: [{ id: 'pt', nom: 'Abri' }, { id: 'pt2', nom: 'Robinet' }],
    chemins: [{ id: 'c' }],
    lieux: [{ id: 'lp', batimentId: null, pointId: 'pt' }],
    places: [{ id: 'pl', lieuId: 'lp', nom: 'étagère' }],
    outils: [{ id: 'o1', lieuId: 'lp' }, { id: 'o2', lieuId: 'lp' }],
  });

  it('vider le plan : le lieu et son point sont gardés (« rangement de 2 outils »), le point libre et le chemin sont retirés', () => {
    const r = calculerRetrait(abri(), { sorte: 'plan' }, AUJOURDHUI);
    expect(r.ordre).toEqual([{ table: 'chemin', id: 'c' }, { table: 'point_plan', id: 'pt2' }]);
    expect(r.comptes).toEqual({ batiments: 0, zones: 0, planches: 0, chemins: 1, points: 1, lieux: 0 });
    expect(r.gardes).toHaveLength(2);
    expect(r.gardes).toEqual(expect.arrayContaining([expect.objectContaining({ nom: 'Abri, étagère', raison: '2 outils rangés' }), expect.objectContaining({ nom: 'Abri', raison: 'rangement de 2 outils' })]));
  });

  it('un lieu de point sans outil ni place ne retient rien : le point part avec son lieu', () => {
    const f = { ...abri(), places: [], outils: [] };
    const r = calculerRetrait(f, { sorte: 'plan' }, AUJOURDHUI);
    expect(r.gardes).toEqual([]);
    expect(r.comptes).toEqual({ batiments: 0, zones: 0, planches: 0, chemins: 1, points: 2, lieux: 1 });
  });
});

describe('T97 : toutes les sortes d’emplacement (gouttières des fraises hors-sol)', () => {
  /** Une zone « Hors-sol » avec une gouttière libre (g1), une gouttière occupée par une série prévue (g2), un rang libre (r1) et une planche libre (p1). */
  const horsSol = (): FermePourRetrait => ({
    ...vide(),
    zones: [{ id: 'z', nom: 'Hors-sol', parentId: null }],
    planches: [
      { id: 'g1', code: 'G1', zoneId: 'z', sorte: 'gouttiere' },
      { id: 'g2', code: 'G2', zoneId: 'z', sorte: 'gouttiere' },
      { id: 'r1', code: 'R1', zoneId: 'z', sorte: 'rang' },
      { id: 'p1', code: 'P1', zoneId: 'z', sorte: 'planche' },
    ],
    occupations: [{ emplacementId: 'g2', serie: { id: 's', statut: 'prevue' }, plantation: null }],
  });

  it('vider le plan : la gouttière libre, le rang et la planche sont retirés ; la gouttière occupée est gardée avec sa zone (« 1 série »)', () => {
    const r = calculerRetrait(horsSol(), { sorte: 'plan' }, AUJOURDHUI);
    expect(ids(r, 'emplacement').sort()).toEqual(['g1', 'p1', 'r1']);
    expect(r.comptes.planches).toBe(3);
    expect(r.gardes).toEqual([{ id: 'z', nom: 'Hors-sol', raison: '1 série' }]);
    expect(ids(r, 'zone')).toEqual([]);
  });

  it('une gouttière occupée par une plantation en place, ou prévue dans une saison pas finie, est gardée de même ; terminée, elle part', () => {
    const f: FermePourRetrait = {
      ...horsSol(),
      occupations: [{ emplacementId: 'g1', serie: null, plantation: { id: 'pl', dateArrachage: null } }, { emplacementId: 'g2', serie: { id: 's', statut: 'terminee' }, plantation: null }],
      assolements: [{ id: 'a', zoneId: null, emplacementId: 'r1', saisonFin: '2099-12-31' }],
    };
    const r = calculerRetrait(f, { sorte: 'plan' }, AUJOURDHUI);
    expect(ids(r, 'emplacement').sort()).toEqual(['g2', 'p1']);
    expect(r.gardes).toEqual([{ id: 'z', nom: 'Hors-sol', raison: '1 plantation, 1 assolement' }]);
  });
});
