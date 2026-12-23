/**
 * Tests d'acceptation T127 — la grande serre en un seul bâtiment, dans le cœur. Contrat : ./test/contrat-serre-un-batiment.ts.
 * Données fictives aux mesures du ticket.
 */
import { describe, expect, it } from 'vitest';
import * as placement from '@planif/core/placement';
import { GRILLE_GRANDE_SERRE, MESURES_GRANDE_SERRE, POINTS_DEDANS, POINTS_DEHORS, type GrilleDetail } from './test/contrat-serre-un-batiment.ts';

interface Pt { x: number; y: number }
interface Serre { longueurM: number; largeurM: number; nbChapelles: number; nbTroncons: number; largeurAlleeM: number | null; grilleDetail?: GrilleDetail | null }
interface Bat extends Serre { id: string; nom: string; centre: Pt; orientationDeg: number; hauteurM: number; zoneId: string | null }
interface Ferme { batiments: Bat[]; zones: { id: string; nom: string; parentId: string | null }[] }
interface Cree { batiment: Bat; zones: { id: string; chapelleDebut: number; chapelleFin: number; troncon: number }[]; batimentsRetires: string[] }
type Resultat = ({ ok: true } & Cree) | { ok: false; refus: string };

// Sans typage fort : `dansLaSerre` et `grilleDetail` n'existent pas encore, l'échec vient des assertions.
const api = placement as unknown as {
  dansLaSerre?: (s: Serre, p: Pt) => boolean;
  casesDeSerre(s: Serre, z: readonly object[]): { cases: { chapelle: number; troncon: number; id: string | null; centre: Pt; longueurM: number; largeurM: number }[]; sansCase: { id: string }[] };
  validerPlacement(e: object): { ok: true; valeur: Record<string, unknown> } | { ok: false; erreur: { message: string } };
  regrouperEnModule(f: Ferme, ids: readonly string[], m: object): Resultat;
  appliquerModule(f: Ferme, r: Cree): Ferme;
  defaireModule(f: Ferme, r: Cree): Ferme;
  rectanglesDeZones(r: Cree): { id: string; centre: Pt; longueurM: number; largeurM: number }[];
  depuisRepereZone(r: { centre: Pt; orientationDeg: number }, p: Pt): Pt;
};
const dans = (s: Serre, x: number, y: number): boolean => {
  if (api.dansLaSerre === undefined) throw new Error('@planif/core/placement doit exporter « dansLaSerre » (T127)');
  return api.dansLaSerre(s, { x, y });
};

const GRANDE: Serre = { ...MESURES_GRANDE_SERRE, grilleDetail: GRILLE_GRANDE_SERRE };

const ligne = (s: Serre, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  type: 'serre_chapelle',
  longueur_m: s.longueurM,
  largeur_m: s.largeurM,
  hauteur_m: 6,
  centre_x_m: 0,
  centre_y_m: 0,
  orientation_deg: 0,
  nb_chapelles: s.nbChapelles,
  nb_troncons: s.nbTroncons,
  largeur_allee_m: s.largeurAlleeM,
  grille_detail: s.grilleDetail ?? null,
  ...extra,
});
const valider = (s: Serre, extra: Record<string, unknown> = {}) => api.validerPlacement({ table: 'batiment', ligne: ligne(s, extra) });
const grilleValidee = (s: Serre): unknown => {
  const r = valider(s);
  if (!r.ok) throw new Error(r.erreur.message);
  return r.valeur.grille_detail ?? null;
};

/** 3 chapelles de 10 m, 3 tronçons de 10 m, allées de 2 m : 30 × 34 m. */
const petite = (exceptions: GrilleDetail['exceptions'], troncons = [10, 10, 10]): Serre => ({
  longueurM: 34, largeurM: 30, nbChapelles: 3, nbTroncons: 3, largeurAlleeM: 2, grilleDetail: { troncons_m: troncons, allees_m: [2, 2], exceptions },
});
const absente = (troncon: number, chapelle_debut: number, chapelle_fin = chapelle_debut) => ({ troncon, chapelle_debut, chapelle_fin, debut_m: 0, longueur_m: 0 });

describe('T127 : l’emprise réelle (« dans la serre »)', () => {
  it.each(POINTS_DEDANS)('dedans : %s', (_nom, x, y) => {
    expect(dans(GRANDE, x, y)).toBe(true);
  });
  it.each(POINTS_DEHORS)('dehors : %s', (_nom, x, y) => {
    expect(dans(GRANDE, x, y)).toBe(false);
  });
  it('grille simple, une seule case ou sans détail : le rectangle entier, bords compris', () => {
    const une: Serre = { longueurM: 40, largeurM: 9.6, nbChapelles: 1, nbTroncons: 1, largeurAlleeM: null };
    expect([dans(une, 0, 0), dans(une, 4.8, 20), dans(une, 4.81, 0), dans(une, 0, 20.01)]).toEqual([true, true, false, false]);
  });
  it('découpe au milieu d’un côté : la case et ses bouts d’allée sont dehors, le reste dedans', () => {
    const u = petite([absente(2, 1)]);
    expect(valider(u).ok).toBe(true);
    // Chapelle 1 (x = −10) : tronçon 2 et les deux allées qui le bordent sont dehors ; chapelle 2 : dedans.
    expect([dans(u, -10, 0), dans(u, -10, -6), dans(u, -10, 6), dans(u, -10, -12), dans(u, 0, -6), dans(u, 0, 0)]).toEqual([false, false, false, true, true, true]);
  });
});

describe('T127 : les cases de la serre du ticket', () => {
  it('23 cases présentes ; la chapelle 10 nord fait 130,80 m, alignée sur le bout ; aucune en 11 à 13 au tronçon 2', () => {
    const { cases } = api.casesDeSerre(GRANDE, []);
    expect(cases).toHaveLength(23);
    const c = (chapelle: number, troncon: number) => cases.find((x) => x.chapelle === chapelle && x.troncon === troncon);
    expect(c(1, 1)).toMatchObject({ longueurM: 118.1, largeurM: 9.6, centre: { x: -57.6, y: -91.35 } });
    expect(c(9, 2)).toMatchObject({ longueurM: 177.9, centre: { x: 19.2, y: 61.45 } });
    expect(c(10, 2)).toMatchObject({ longueurM: 130.8, centre: { x: 28.8, y: 85 } });
    expect([c(11, 2), c(12, 2), c(13, 2)]).toEqual([undefined, undefined, undefined]);
  });
  it('une zone posée sur une case absente n’a pas de place ; les zones sans chapelles ne remplissent que les cases présentes', () => {
    const r = api.casesDeSerre(GRANDE, [
      { id: 'hors', nom: 'Hors', chapelleDebut: 11, chapelleFin: 11, troncon: 2 },
      { id: 'kiwis', nom: 'Kiwis nord', chapelleDebut: 10, chapelleFin: 10, troncon: 2 },
    ]);
    expect(r.sansCase.map((z) => z.id)).toEqual(['hors']);
    expect(r.cases.filter((c) => c.id === 'kiwis')).toHaveLength(1);
  });
});

describe('T127 : validation de la grille', () => {
  it('la serre du ticket est acceptée et rendue telle quelle', () => {
    expect(grilleValidee(GRANDE)).toEqual(GRILLE_GRANDE_SERRE);
  });
  it('grille simple décrite en détail (trois tronçons égaux, une seule case) : normalisée à nulle', () => {
    expect(grilleValidee(petite([]))).toBeNull();
    expect(grilleValidee({ longueurM: 40, largeurM: 9.6, nbChapelles: 1, nbTroncons: 1, largeurAlleeM: null, grilleDetail: { troncons_m: [40], allees_m: [], exceptions: [] } })).toBeNull();
  });
  it('millimètres exacts : 0,1 + 0,2 font 0,3', () => {
    const s: Serre = { longueurM: 0.3, largeurM: 9.6, nbChapelles: 1, nbTroncons: 2, largeurAlleeM: 0, grilleDetail: { troncons_m: [0.1, 0.2], allees_m: [0], exceptions: [] } };
    expect(grilleValidee(s)).toEqual(s.grilleDetail);
  });
  const d = GRILLE_GRANDE_SERRE;
  it.each<[string, unknown, Record<string, unknown>?]>([
    ['somme différente de la longueur du bâtiment (1 mm)', d, { longueur_m: 300.801 }],
    ['nb_troncons qui ne suit pas les longueurs', d, { nb_troncons: 3 }],
    ['une allée de trop', { ...d, allees_m: [4.8, 0] }],
    ['plus fin que le millimètre', { ...d, troncons_m: [118.1005, 177.8995] }],
    ['cases qui se chevauchent', { ...d, exceptions: [...d.exceptions, absente(2, 13)] }],
    ['case raccourcie qui sort de son tronçon', { ...d, exceptions: [{ troncon: 1, chapelle_debut: 1, chapelle_fin: 1, debut_m: 10, longueur_m: 110 }] }],
    ['chapelle hors grille', { ...d, exceptions: [absente(2, 14)] }],
    ['détail sans nombre de chapelles', d, { nb_chapelles: null, nb_troncons: null, largeur_allee_m: null }],
    ['texte illisible', 'n’importe quoi'],
    ['objet incomplet', { troncons_m: [118.1, 177.9] }],
  ])('refus : %s', (_nom, grille_detail, extra) => {
    const r = valider(GRANDE, { grille_detail, ...extra });
    expect(r.ok).toBe(false);
  });
  it('refus : serre coupée en deux morceaux (chapelle du milieu absente partout)', () => {
    expect(valider(petite([absente(1, 2), absente(2, 2), absente(3, 2)])).ok).toBe(false);
  });
  it('refus : deux morceaux qui ne se touchent que par un coin', () => {
    const s: Serre = { longueurM: 20, largeurM: 20, nbChapelles: 2, nbTroncons: 2, largeurAlleeM: 0, grilleDetail: { troncons_m: [10, 10], allees_m: [0], exceptions: [absente(1, 2), absente(2, 1)] } };
    expect(valider(s).ok).toBe(false);
  });
});

// ── Regrouper ────────────────────────────────────────────────────────────────────────────────

const REPERE = { centre: { x: 200, y: -50 }, orientationDeg: 30 };

/** Les 10 bâtiments collés de la ferme (fictive), au cap 30° : nom, chapelles (début, nombre), y du centre et longueur dans la serre. */
const MORCEAUX: readonly (readonly [string, number, number, number, number, number])[] = [
  ['Pivoines 1', 1, 1, -91.35, 118.1, 1],
  ['Pivoines 2', 2, 1, -91.35, 118.1, 1],
  ['En attente', 3, 1, -91.35, 118.1, 1],
  ['Asperges 1', 4, 4, -91.35, 118.1, 1],
  ['Asperges 2', 8, 3, -91.35, 118.1, 1],
  ['Asperges 3', 11, 3, -91.35, 118.1, 1],
  ['Kiwis jaunes 1', 1, 3, 61.45, 177.9, 2],
  ['Kiwis jaunes 2', 4, 3, 61.45, 177.9, 2],
  ['Kiwis jaunes 3', 7, 3, 61.45, 177.9, 2],
  ['Kiwis jaunes 3 nord', 10, 1, 85, 130.8, 2],
];
function ferme(): Ferme {
  return {
    batiments: MORCEAUX.map(([nom, debut, n, y, longueurM], i) => ({
      id: `b${String(i)}`,
      nom,
      centre: api.depuisRepereZone(REPERE, { x: -62.4 + 9.6 * (debut - 1) + 4.8 * n, y }),
      orientationDeg: 30,
      longueurM,
      largeurM: Math.round(96 * n) / 10,
      hauteurM: 6,
      nbChapelles: n,
      nbTroncons: 1,
      largeurAlleeM: null,
      zoneId: `z${String(i)}`,
    })),
    zones: MORCEAUX.map(([nom], i) => ({ id: `z${String(i)}`, nom, parentId: null })),
  };
}
const regrouper = (f: Ferme): { ok: true } & Cree => {
  const r = api.regrouperEnModule(f, f.batiments.map((b) => b.id), { nom: 'Grande serre', batimentId: 'module', zoneId: 'z-module' });
  if (!r.ok) throw new Error(r.refus);
  return r;
};
const trier = <T extends { id: string }>(l: readonly T[]): T[] => [...l].sort((a, b) => (a.id < b.id ? -1 : 1));

describe('T127 : regrouper les dix bâtiments en une serre', () => {
  it('un bâtiment de 300,80 × 124,80 m avec sa grille détaillée et ses colonnes de compatibilité', () => {
    const b = regrouper(ferme()).batiment;
    expect(b).toMatchObject({ ...MESURES_GRANDE_SERRE, orientationDeg: 30 });
    expect(b.grilleDetail).toEqual(GRILLE_GRANDE_SERRE);
    expect(b.centre.x).toBeCloseTo(200, 2);
    expect(b.centre.y).toBeCloseTo(-50, 2);
  });
  it('les dix zones gardent leur identifiant et leur place au centimètre', () => {
    const r = regrouper(ferme());
    const rects = new Map(api.rectanglesDeZones(r).map((x) => [x.id, x]));
    expect([...rects.keys()].sort()).toEqual(ferme().zones.map((z) => z.id).sort());
    MORCEAUX.forEach(([nom, debut, n, y, longueurM, troncon], i) => {
      expect(r.zones.find((z) => z.id === `z${String(i)}`), nom).toMatchObject({ chapelleDebut: debut, chapelleFin: debut + n - 1, troncon });
      const x = rects.get(`z${String(i)}`);
      expect(x?.centre.x, nom).toBeCloseTo(-62.4 + 9.6 * (debut - 1) + 4.8 * n, 2);
      expect(x?.centre.y, nom).toBeCloseTo(y, 2);
      expect(x?.longueurM, nom).toBeCloseTo(longueurM, 2);
    });
  });
  it('annuler rend exactement les lignes d’avant', () => {
    const f = ferme();
    const r = regrouper(f);
    const defaite = api.defaireModule(api.appliquerModule(f, r), r);
    expect(trier(defaite.batiments)).toEqual(trier(ferme().batiments));
    expect(trier(defaite.zones)).toEqual(trier(ferme().zones));
  });
  it('trois tronçons égaux bout à bout : grille simple, sans détail', () => {
    const f: Ferme = {
      batiments: [0, 1, 2].map((i) => ({ id: `b${String(i)}`, nom: `S${String(i)}`, centre: { x: 0, y: i * 44.7 }, orientationDeg: 0, longueurM: 40, largeurM: 57.6, hauteurM: 6, nbChapelles: 6, nbTroncons: 1, largeurAlleeM: null, zoneId: null })),
      zones: [],
    };
    const b = regrouper(f).batiment;
    expect(b).toMatchObject({ longueurM: 129.4, nbTroncons: 3, largeurAlleeM: 4.7 });
    expect(b.grilleDetail ?? null).toBeNull();
  });
});
