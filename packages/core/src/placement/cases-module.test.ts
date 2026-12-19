/**
 * Tests d'acceptation T112b — `casesDeSerre` lit les chapelles et le tronçon d'une zone quand ils sont posés
 * (docs/backlog/T112b-module-enregistre.md, périmètre `packages/core/src/placement/`). Pur : mètres, repère du bâtiment.
 *
 * ── Contrat (cases.ts et bandes.ts, exporté par '@planif/core/placement') ───────────────────────────────
 *
 *   SousZoneDeSerre = { id; nom; chapelleDebut?: number | null; chapelleFin?: number | null; troncon?: number | null }
 *     chapelles et tronçon comptés de 1 (chapelle 1 côté x négatif, tronçon 1 côté y négatif), les noms que `regrouperEnModule` écrit déjà.
 *   casesDeSerre(serre, sousZones) :
 *     - une sous-zone qui a ses chapelles (début et fin) occupe CHAQUE case de ces chapelles, sur son tronçon (le tronçon 1 si `troncon`
 *       est absent ou nul) : le même `id` et le même `nom` sur chacune des cases couvertes ;
 *     - une sous-zone sans chapelles ni tronçon (null ou absents : une zone d'avant T112b) garde le rangement de T88 : les cases encore
 *       libres, dans l'ordre naturel des noms, tronçon par tronçon ;
 *     - une sous-zone dont la place est déjà prise par une autre zone, ou hors de la grille (chapelle au-delà de nb_chapelles, tronçon
 *       au-delà de nb_troncons), n'a pas de case : elle est dans `sansCase`, avec l'avertissement habituel ;
 *     - le rangement ne dépend plus de l'ordre des noms pour les zones qui portent leurs colonnes.
 *   Grille nulle (aucune des trois colonnes du bâtiment) : T86/T88 inchangés, les colonnes de la zone sont ignorées.
 */
import { describe, expect, it } from 'vitest';
import { casesDeSerre, regrouperEnModule, type GrilleSerre } from '@planif/core/placement';

interface SousZone {
  readonly id: string;
  readonly nom: string;
  readonly chapelleDebut?: number | null;
  readonly chapelleFin?: number | null;
  readonly troncon?: number | null;
}
interface CaseLue {
  readonly chapelle: number;
  readonly troncon: number;
  readonly id: string | null;
  readonly nom: string | null;
}
interface Resultat {
  readonly cases: readonly CaseLue[];
  readonly sansCase: readonly { readonly id: string }[];
  readonly avertissement: string | null;
}
// Le type de `casesDeSerre` ne connaît pas encore les colonnes : on l'appelle sans typage fort, l'échec doit venir des assertions.
const cases = (serre: GrilleSerre, zones: readonly SousZone[]): Resultat => (casesDeSerre as unknown as (s: GrilleSerre, z: readonly SousZone[]) => Resultat)(serre, zones);
const ids = (r: Resultat, chapelle: number, troncon = 1): string | null => r.cases.find((c) => c.chapelle === chapelle && c.troncon === troncon)?.id ?? null;
const z = (id: string, nom: string, debut?: number, fin?: number, troncon?: number): SousZone => ({ id, nom, chapelleDebut: debut ?? null, chapelleFin: fin ?? debut ?? null, troncon: troncon ?? null });

/** Grande serre : 13 chapelles de 9,6 m, 40 m de long, un tronçon. */
const GRANDE: GrilleSerre = { longueurM: 40, largeurM: 124.8, nbChapelles: 13, nbTroncons: 1, largeurAlleeM: 0 };
/** Serre à légumes regroupée : 6 chapelles × 3 tronçons, allée de 4,70 m (module de 133,9 m, ticket T112). */
const LEGUMES: GrilleSerre = { longueurM: 133.9, largeurM: 57.6, nbChapelles: 6, nbTroncons: 3, largeurAlleeM: 4.7 };

describe('T112b : une zone sur plusieurs chapelles (grande serre)', () => {
  const zones = [z('pivoines', 'Pivoines', 1, 2), z('attente', 'Attente', 3), z('a1', 'Asperges 1', 4, 7), z('a2', 'Asperges 2', 8, 10), z('a3', 'Asperges 3', 11, 13)];

  it('« Asperges 1 » = chapelles 4 à 7 : les quatre cases portent son id et son nom', () => {
    const r = cases(GRANDE, zones);
    expect(r.cases).toHaveLength(13);
    for (const c of [4, 5, 6, 7]) expect(r.cases.find((x) => x.chapelle === c), `chapelle ${String(c)}`).toMatchObject({ id: 'a1', nom: 'Asperges 1', troncon: 1 });
    expect(r.cases.filter((x) => x.id === 'a1')).toHaveLength(4);
  });

  it('pivoines 1-2, attente 3, asperges 2 en 8-10, asperges 3 en 11-13 : les 13 cases sont pleines, sans avertissement', () => {
    const r = cases(GRANDE, zones);
    expect(r.cases.map((c) => c.id)).toEqual(['pivoines', 'pivoines', 'attente', 'a1', 'a1', 'a1', 'a1', 'a2', 'a2', 'a2', 'a3', 'a3', 'a3']);
    expect(r.sansCase).toEqual([]);
    expect(r.avertissement).toBeNull();
  });

  it('l’ordre des noms ne compte plus : les mêmes zones données à l’envers tombent aux mêmes cases', () => {
    const a = cases(GRANDE, zones);
    const b = cases(GRANDE, [...zones].reverse());
    expect(b.cases.map((c) => c.id)).toEqual(a.cases.map((c) => c.id));
  });

  it('une chapelle laissée sans zone reste une case vide (id et nom nuls)', () => {
    const r = cases(GRANDE, [z('pivoines', 'Pivoines', 1, 2), z('a1', 'Asperges 1', 4, 7)]);
    expect(r.cases.find((c) => c.chapelle === 3)).toMatchObject({ id: null, nom: null });
    expect(r.cases.find((c) => c.chapelle === 8)).toMatchObject({ id: null, nom: null });
  });
});

describe('T112b : serre à légumes regroupée, F, M et E restent sur leur tronçon', () => {
  const lettres = ['F', 'M', 'E'] as const;
  // Les noms E1…E6 passent avant F1…F6 dans l'ordre naturel : sans les colonnes, E tomberait au tronçon 1.
  const zones = lettres.flatMap((l, t) => [1, 2, 3, 4, 5, 6].map((c) => z(`z-${l}${String(c)}`, `${l}${String(c)}`, c, c, t + 1)));

  it('F au tronçon 1, M au tronçon 2, E au tronçon 3, chapelle par chapelle (18 cases pleines)', () => {
    const r = cases(LEGUMES, zones);
    expect(r.cases).toHaveLength(18);
    expect(r.cases.every((c) => c.id !== null)).toBe(true);
    lettres.forEach((l, t) => {
      for (let c = 1; c <= 6; c++) expect(ids(r, c, t + 1), `${l}${String(c)}`).toBe(`z-${l}${String(c)}`);
    });
    expect(r.avertissement).toBeNull();
  });
});

describe('T112b : zones d’avant la mise à jour et zones du module sur la même serre', () => {
  it('colonnes nulles ou absentes : rangement de T88 inchangé (ordre naturel des noms, tronçon par tronçon)', () => {
    const anciennes: SousZone[] = [{ id: 'b', nom: 'B' }, { id: 'a', nom: 'A', chapelleDebut: null, chapelleFin: null, troncon: null }];
    const r = cases({ longueurM: 40, largeurM: 19.2, nbChapelles: 2, nbTroncons: 1, largeurAlleeM: 0 }, anciennes);
    expect(r.cases.map((c) => c.id)).toEqual(['a', 'b']);
  });

  it('une zone sans colonnes prend une case encore libre, sans voler celle d’une zone du module', () => {
    const r = cases(GRANDE, [z('a1', 'Asperges 1', 1, 4), { id: 'vieille', nom: 'Vieille zone' }]);
    expect(r.cases.filter((c) => c.id === 'a1').map((c) => c.chapelle)).toEqual([1, 2, 3, 4]);
    expect(r.cases.find((c) => c.id === 'vieille')?.chapelle).toBe(5);
  });

  it('grille nulle sur le bâtiment : les colonnes de la zone sont ignorées (une bande par sous-zone, T86)', () => {
    const r = cases({ longueurM: 40, largeurM: 19.2 }, [z('a1', 'A1', 4, 7), z('a2', 'A2', 1, 1)]);
    expect(r.cases.map((c) => c.id)).toEqual(['a1', 'a2']);
  });
});

describe('T112b : places déjà prises ou hors de la grille', () => {
  it('deux zones sur la même case : la première (ordre des noms) la garde, l’autre est sans case et signalée', () => {
    const r = cases(GRANDE, [z('p', 'Pivoines', 1, 3), z('q', 'Pivoines bis', 3, 4)]);
    expect(ids(r, 3)).toBe('p');
    expect(r.sansCase.map((s) => s.id)).toEqual(['q']);
    expect(r.avertissement).toBe('1 zone n’a pas de place dans la serre.');
  });

  it.each<[string, SousZone]>([
    ['chapelle au-delà de la grille (12 à 14 sur 13)', z('h', 'Hors', 12, 14)],
    ['tronçon au-delà de la grille (2 sur 1)', z('h', 'Hors', 1, 2, 2)],
  ])('%s : sans case, avertissement, les autres zones restent en place', (_cas, hors) => {
    const r = cases(GRANDE, [z('p', 'Pivoines', 1, 2), hors]);
    expect(r.sansCase.map((s) => s.id)).toEqual(['h']);
    expect(r.avertissement).toBe('1 zone n’a pas de place dans la serre.');
    expect(ids(r, 1)).toBe('p');
    expect(r.cases.some((c) => c.id === 'h')).toBe(false);
  });

  it('colonnes illisibles (début > fin, 0, décimal) : sans case, jamais d’exception', () => {
    const r = cases(GRANDE, [z('p', 'Pivoines', 1, 2), { id: 'i1', nom: 'I1', chapelleDebut: 7, chapelleFin: 4 }, { id: 'i2', nom: 'I2', chapelleDebut: 0, chapelleFin: 2 }, { id: 'i3', nom: 'I3', chapelleDebut: 1.5, chapelleFin: 2 }]);
    expect(r.sansCase.map((s) => s.id).sort()).toEqual(['i1', 'i2', 'i3']);
    expect(ids(r, 1)).toBe('p');
  });
});

describe('T112b : ce que regrouperEnModule écrit, casesDeSerre le relit à l’identique (aller-retour)', () => {
  interface Bat { id: string; nom: string; centre: { x: number; y: number }; orientationDeg: number; longueurM: number; largeurM: number; hauteurM: number; nbChapelles: number | null; nbTroncons: number | null; largeurAlleeM: number | null; zoneId: string | null }
  interface ZoneFerme { id: string; nom: string; parentId: string | null }

  it('serre à légumes F, M, E regroupée : 18 zones, chacune dans la case que le cœur lui a donnée', () => {
    const batiments: Bat[] = [];
    const zones: ZoneFerme[] = [];
    (['F', 'M', 'E'] as const).forEach((l, t) => {
      batiments.push({ id: `b-${l}`, nom: `Serre ${l}`, centre: { x: 100, y: t * 46.2 }, orientationDeg: 0, longueurM: 41.5, largeurM: 57.6, hauteurM: 6, nbChapelles: 6, nbTroncons: 1, largeurAlleeM: null, zoneId: `z-${l}` });
      zones.push({ id: `z-${l}`, nom: `Serre ${l}`, parentId: null });
      for (let c = 1; c <= 6; c++) zones.push({ id: `z-${l}${String(c)}`, nom: `${l}${String(c)}`, parentId: `z-${l}` });
    });
    const r = regrouperEnModule({ batiments, zones }, ['b-E', 'b-F', 'b-M'], { nom: 'Serre à légumes', batimentId: 'b-module', zoneId: 'z-module' });
    if (!r.ok) throw new Error(`refus inattendu : ${r.refus}`);
    const noms = new Map(zones.map((x) => [x.id, x.nom]));
    const lues = r.zones.map((x): SousZone => ({ id: x.id, nom: noms.get(x.id) ?? '', chapelleDebut: x.chapelleDebut, chapelleFin: x.chapelleFin, troncon: x.troncon }));
    const b = r.batiment;
    const lu = cases({ longueurM: b.longueurM, largeurM: b.largeurM, nbChapelles: b.nbChapelles, nbTroncons: b.nbTroncons, largeurAlleeM: b.largeurAlleeM }, lues);
    expect(lu.cases).toHaveLength(18);
    expect(lu.sansCase).toEqual([]);
    for (const l of ['F', 'M', 'E']) for (let c = 1; c <= 6; c++) {
      const attendu = r.zones.find((x) => x.id === `z-${l}${String(c)}`);
      const case_ = lu.cases.find((x) => x.id === `z-${l}${String(c)}`);
      expect(case_, `${l}${String(c)}`).toMatchObject({ chapelle: attendu?.chapelleDebut, troncon: attendu?.troncon });
    }
    expect(lu.cases.find((x) => x.id === 'z-F1')).toMatchObject({ chapelle: 1, troncon: 1 });
    expect(lu.cases.find((x) => x.id === 'z-E6')).toMatchObject({ chapelle: 6, troncon: 3 });
  });
});
