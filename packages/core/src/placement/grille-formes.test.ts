/**
 * T127, règles du développeur en plus des tests d'acceptation (serre-un-batiment.test.ts) : tour d'une serre à cour ou à plusieurs
 * découpes, case occupée raccourcie, zone sur des chapelles inégales, refus qui nomment la serre, serre déjà regroupée. Exemples fictifs.
 */
import { describe, expect, it } from 'vitest';
import {
  casesDeSerre,
  contourDeSerre,
  dansLaSerre,
  empriseDeSerre,
  lireGrilleDetail,
  placeDansLaGrille,
  placeReduite,
  regrouperEnModule,
  type BatimentPourModule,
  type ExceptionDeCase,
  type GrilleSerre,
  type ResultatModule,
} from './index.ts';
import { GRILLE_GRANDE_SERRE, MESURES_GRANDE_SERRE } from './test/contrat-serre-un-batiment.ts';

const absente = (troncon: number, de: number, a = de): ExceptionDeCase => ({ troncon, chapelle_debut: de, chapelle_fin: a, debut_m: 0, longueur_m: 0 });
const courte = (troncon: number, chapelle: number, debut_m: number, longueur_m: number): ExceptionDeCase => ({ troncon, chapelle_debut: chapelle, chapelle_fin: chapelle, debut_m, longueur_m });
/** 4 chapelles de 10 m, 3 tronçons de 10 m, allées de 2 m : 40 × 34 m. */
const serre = (...exceptions: ExceptionDeCase[]): GrilleSerre => ({ longueurM: 34, largeurM: 40, nbChapelles: 4, nbTroncons: 3, largeurAlleeM: 2, grilleDetail: { troncons_m: [10, 10, 10], allees_m: [2, 2], exceptions } });
const GRANDE: GrilleSerre = { ...MESURES_GRANDE_SERRE, grilleDetail: GRILLE_GRANDE_SERRE };

const aire = (c: readonly { x: number; y: number }[]): number => c.reduce((t, a, i) => { const b = c[(i + 1) % c.length] ?? a; return t + (a.x * b.y - b.x * a.y) / 2; }, 0);
function dansPolygone(p: { x: number; y: number }, c: readonly { x: number; y: number }[]): boolean {
  let dedans = false;
  c.forEach((a, i) => { const b = c[(i + 1) % c.length] ?? a; if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) dedans = !dedans; });
  return dedans;
}

describe('T127 : le tour de l’emprise dit la même chose que « dans la serre »', () => {
  it.each<[string, GrilleSerre, number | null]>([
    ['la serre du ticket (un L à deux marches)', GRANDE, 8],
    ['une découpe au milieu du côté est', serre(absente(2, 4)), 8],
    ['une cour intérieure (fente d’épaisseur nulle)', serre(absente(2, 2, 3)), null],
    ['un peigne : deux découpes au nord, une à l’ouest', serre(absente(3, 2), absente(3, 4), absente(1, 1)), null],
    ['deux chapelles raccourcies par des bouts opposés', serre(courte(2, 2, 0, 4), courte(2, 3, 5, 5), absente(3, 1)), null],
  ])('%s', (_nom, s, sommets) => {
    const c = contourDeSerre(s);
    if (c === null) throw new Error('contour attendu');
    if (sommets !== null) expect(c).toHaveLength(sommets);
    // Sens antihoraire, et l'aire des bandes.
    const e = empriseDeSerre(s);
    const attendue = (e?.bandes ?? []).reduce((t, b) => t + (b.fin - b.debut) * (s.largeurM / (s.nbChapelles ?? 1)), 0);
    expect(aire(c)).toBeCloseTo(attendue, 6);
    expect((e?.parties ?? []).reduce((t, b) => t + (b.fin - b.debut) * (b.chapelleFin - b.chapelleDebut + 1) * (s.largeurM / (s.nbChapelles ?? 1)), 0)).toBeCloseTo(attendue, 6);
    // Une trame de points, jamais sur un bord.
    for (let i = 0; i < 37; i++) {
      for (let j = 0; j < 41; j++) {
        const p = { x: (i / 36 - 0.5) * s.largeurM * 1.05 + 0.0137, y: (j / 40 - 0.5) * s.longueurM * 1.05 + 0.0171 };
        expect(dansPolygone(p, c), JSON.stringify(p)).toBe(dansLaSerre(s, p));
      }
    }
  });
  it('grille simple, ou détail qui ne va pas avec le bâtiment : son rectangle', () => {
    expect(contourDeSerre({ ...GRANDE, grilleDetail: null })).toBeNull();
    expect(contourDeSerre({ ...GRANDE, longueurM: 300 })).toBeNull();
    expect(casesDeSerre({ ...GRANDE, longueurM: 300 }, []).cases).toHaveLength(26);
  });
  it('une valeur illisible n’a pas de forme, sans exception', () => {
    for (const v of ['{', 'null', '3', null, undefined, { troncons_m: [1] }, { troncons_m: [], allees_m: [], exceptions: [null] }]) expect(lireGrilleDetail(v)).toBeNull();
    expect(lireGrilleDetail(JSON.stringify(GRILLE_GRANDE_SERRE))).toEqual(GRILLE_GRANDE_SERRE);
  });
});

describe('T127 : une zone dans la serre découpée', () => {
  it('sur des chapelles inégales : la longueur qu’elles ont en commun, jamais dans la découpe', () => {
    expect(placeDansLaGrille(GRANDE, 9, 10, 2)).toEqual({ centre: { x: 24, y: 85 }, longueurM: 130.8, largeurM: 19.2 });
    expect(placeDansLaGrille(GRANDE, 10, 11, 2)).toBeNull();
    expect(placeDansLaGrille(serre(courte(2, 2, 0, 4), courte(2, 3, 5, 5)), 2, 3, 2)).toBeNull();
  });
  it('case occupée : raccourcie ou absente, elle perd de la place ; rallongée ou d’un autre tronçon, non', () => {
    const avec = (...exceptions: ExceptionDeCase[]): GrilleSerre => ({ ...GRANDE, grilleDetail: { ...GRILLE_GRANDE_SERRE, exceptions } });
    expect(placeReduite(GRANDE, avec(courte(2, 10, 60, 117.9)), 10, 10, 2)).toBe(true);
    expect(placeReduite(GRANDE, avec(absente(2, 10, 13)), 10, 10, 2)).toBe(true);
    expect(placeReduite(GRANDE, avec(courte(2, 10, 40, 137.9)), 10, 10, 2)).toBe(false);
    expect(placeReduite(GRANDE, avec(), 10, 10, 2)).toBe(false);
    expect(placeReduite(GRANDE, avec(courte(2, 10, 60, 117.9)), 1, 13, 1)).toBe(false);
    // Depuis une grille simple : la case tenait tout son tronçon.
    expect(placeReduite({ ...GRANDE, grilleDetail: null }, GRANDE, 10, 10, 2)).toBe(true);
  });
});

const bat = (id: string, x: number, y: number, extra: Partial<BatimentPourModule> = {}): BatimentPourModule => ({
  id, nom: id.toUpperCase(), centre: { x, y }, orientationDeg: 0, longueurM: 40, largeurM: 10, hauteurM: 5, nbChapelles: 1, nbTroncons: 1, largeurAlleeM: null, zoneId: null, ...extra,
});
const regrouper = (batiments: BatimentPourModule[], zones: Parameters<typeof regrouperEnModule>[0]['zones'] = []): ResultatModule =>
  regrouperEnModule({ batiments, zones }, batiments.map((b) => b.id), { nom: 'Module', batimentId: 'module', zoneId: 'zm' });
const refus = (r: ResultatModule): string => (r.ok ? 'accepté' : r.refus);

describe('T127 : un refus nomme la serre qui gêne', () => {
  it('une serre qui fait face à deux tronçons', () => {
    const dit = refus(regrouper([bat('a', 0, 0), bat('b', 0, 44), bat('longue', 10, 22, { longueurM: 84 })]));
    expect(dit).toMatch(/« LONGUE » fait face à la fois à « A » et à « B »/);
  });
  it('une serre à l’écart : un coin, ou une chapelle de vide', () => {
    expect(refus(regrouper([bat('a', 0, 0), bat('b', 10, 0), bat('seule', 20, 40)]))).toMatch(/« SEULE » ne touche pas/);
    expect(refus(regrouper([bat('a', 0, 0), bat('b', 10, 0), bat('seule', 30, 0)]))).toMatch(/« SEULE » ne touche pas.*vide/);
  });
  it('décalée d’un demi-mètre dans la largeur, même choisie la première', () => {
    expect(refus(regrouper([bat('x', 0.5, 44), bat('a', 0, 0), bat('b', 10, 0), bat('c', 10, 44, { largeurM: 10 })]))).toMatch(/« X »/);
  });
});

describe('T127 : regrouper encore', () => {
  it('une serre déjà regroupée garde ses zones sur leurs chapelles, quel que soit leur nom', () => {
    const module = bat('m', 0, 0, { largeurM: 30, nbChapelles: 3, zoneId: 'zm1' });
    const r = regrouper([module, bat('n', 0, 45, { largeurM: 30, longueurM: 50, nbChapelles: 3, zoneId: 'zn' })], [
      { id: 'zm1', nom: 'Module', parentId: null },
      { id: 'zn', nom: 'Nord', parentId: null },
      { id: 'large', nom: 'Z large', parentId: 'zm1', chapelleDebut: 1, chapelleFin: 2, troncon: 1 },
      { id: 'bout', nom: 'A bout', parentId: 'zm1', chapelleDebut: 3, chapelleFin: 3, troncon: 1 },
    ]);
    if (!r.ok) throw new Error(r.refus);
    expect(r.batiment).toMatchObject({ nbTroncons: 2, largeurAlleeM: 0, grilleDetail: { troncons_m: [40, 50], allees_m: [0], exceptions: [] } });
    expect(r.zones.map((z) => [z.id, z.chapelleDebut, z.chapelleFin, z.troncon])).toEqual([['large', 1, 2, 1], ['bout', 3, 3, 1], ['zn', 1, 3, 2]]);
  });
  it('l’aperçu dit la forme en clair', () => {
    const r = regrouper([bat('a', 0, 0), bat('b', 10, 0), bat('c', 0, 50, { longueurM: 50 })]);
    expect(r.ok && r.resume).toBe('3 serres : 2 chapelles, 2 tronçons de 40 et 50 m, allée de 5,00 m, découpe de 1 chapelle, 0 zone');
  });
});

// ── Relecture : les relevés ne tombent pas au centimètre ─────────────────────────────────────

/** Six morceaux au tronçon 1 (dont « Asperges 2 », chapelles 8 à 10, réglable), trois au tronçon 2, allée de 4,80 m. */
function releves(asperges2: { readonly y: number; readonly longueurM: number }): ResultatModule {
  const m: [string, number, number, number, number][] = [
    ['a1', 1, 7, -91.35, 118.1], ['asperges 2', 8, 3, asperges2.y, asperges2.longueurM], ['a3', 11, 3, -91.35, 118.1],
    ['k1', 1, 7, 61.45, 177.9], ['k2', 8, 3, 61.45, 177.9], ['k3', 11, 3, 61.45, 177.9],
  ];
  return regrouper(
    m.map(([id, debut, n, y, longueurM]) => bat(id, -62.4 + 9.6 * (debut - 1) + 4.8 * n, y, { longueurM, largeurM: Math.round(96 * n) / 10, nbChapelles: n, zoneId: `z ${id}` })),
    m.map(([id]) => ({ id: `z ${id}`, nom: id, parentId: null })),
  );
}

describe('T127 relecture : jusqu’à 20 cm du bord de l’allée, une chapelle la touche', () => {
  it.each<[string, { y: number; longueurM: number }]>([
    ['5 cm de plus sur un morceau', { y: -91.35, longueurM: 118.15 }],
    ['3 cm de moins sur un morceau', { y: -91.35, longueurM: 118.07 }],
    ['20 cm de moins, tous du côté de l’allée', { y: -91.45, longueurM: 117.9 }],
    ['un morceau posé 5 cm trop au nord', { y: -91.3, longueurM: 118.1 }],
  ])('%s : l’allée reste couverte partout, l’aperçu ne parle pas de chapelle raccourcie, la zone garde sa vraie place', (_nom, mesure) => {
    const r = releves(mesure);
    if (!r.ok) throw new Error(r.refus);
    const s = r.batiment;
    const nord = (y: number): number => y - s.centre.y;
    for (let c = 1; c <= 13; c++) {
      const x = -62.4 + 9.6 * (c - 0.5) - s.centre.x;
      for (const y of [-32.4, -32.2, -30, -27.6]) expect(dansLaSerre(s, { x, y: nord(y) }), `chapelle ${String(c)}, y ${String(y)}`).toBe(true);
    }
    expect(r.resume).not.toMatch(/raccourcie|découpe/);
    const place = placeDansLaGrille(s, 8, 10, 1);
    expect(place?.longueurM).toBeCloseTo(mesure.longueurM, 2);
    expect((place?.centre.y ?? 0) + s.centre.y).toBeCloseTo(mesure.y, 2);
  });
  it('25 cm de moins du côté de l’allée : vraiment raccourcie, l’allée est dehors devant ces trois chapelles seulement', () => {
    const r = releves({ y: -91.475, longueurM: 117.85 });
    if (!r.ok) throw new Error(r.refus);
    expect(r.resume).toMatch(/3 chapelles raccourcies/);
    for (let c = 1; c <= 13; c++) {
      expect(dansLaSerre(r.batiment, { x: -62.4 + 9.6 * (c - 0.5) - r.batiment.centre.x, y: -30 - r.batiment.centre.y }), `chapelle ${String(c)}`).toBe(c < 8 || c > 10);
    }
  });
});
