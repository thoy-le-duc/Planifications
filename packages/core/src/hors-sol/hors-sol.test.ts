/**
 * Tests d'acceptation T152, cœur — déclarer des planches en gouttière (hors-sol) sans rien perdre
 * (docs/backlog/T152-planche-en-gouttiere.md, règles 1, 2 et 5).
 *
 * ── Contrat (exporté par @planif/core) ───────────────────────────────────────────────────────
 *
 * preparerDeclarationHorsSol({ emplacements, pains, occupations, aujourdhui })
 *   - emplacements : ceux que l'on déclare (planche, rang, ou gouttière déjà en défaut) ;
 *   - pains : nombre de pains choisi, par id d'emplacement (proposé par `painsParDefaut`) ;
 *   - occupations : toutes celles de ces emplacements ;
 *   → { ok: true, emplacements: [{ id, nombrePains }], occupations: [{ id, nombrePlaces }] }
 *     (les occupations à convertir seulement : en cours et à venir, ni passées ni supprimées ;
 *     elles perdent leur longueur et leur position)
 *   → { ok: false, message } : phrase en français qui nomme le code de la planche.
 *   Une occupation est passée quand sa période effective (réel compris) est finie au plus tard
 *   aujourd'hui. Sa part de pains : longueur ÷ longueur de la planche × pains, en entiers
 *   (arrondi à l'unité inférieure ou supérieure, 1 au moins) ; à aucune date la somme ne dépasse
 *   le nombre de pains, et les longueurs égales à la planche donnent tous les pains.
 *
 * gouttieresSansPlaces(emplacements, occupations, aujourdhui) → ids des gouttières qui portent au
 *   moins une occupation en cours ou à venir comptée en mètres.
 */
import { describe, expect, it } from 'vitest';
import { detecterConflits, type Emplacement, type Occupation } from '../index.ts';

interface Declaration {
  readonly emplacements: readonly Emplacement[];
  readonly pains: Readonly<Record<string, number>>;
  readonly occupations: readonly Occupation[];
  readonly aujourdhui: string;
}
type Resultat =
  | { readonly ok: true; readonly emplacements: readonly { readonly id: string; readonly nombrePains: number }[]; readonly occupations: readonly { readonly id: string; readonly nombrePlaces: number }[] }
  | { readonly ok: false; readonly message: string };
interface Module {
  preparerDeclarationHorsSol(d: Declaration): Resultat;
  gouttieresSansPlaces(e: readonly Emplacement[], o: readonly Occupation[], aujourdhui: string): readonly string[];
}
const m = (await import('../index.ts')) as unknown as Module;

const AUJOURDHUI = '2026-12-24';

const planche = (id: string, longueurM = 30, sorte: 'planche' | 'rang' = 'planche'): Emplacement =>
  ({ id, fermeId: 'f', supprimeLe: null, zoneId: 'z', code: id.toUpperCase(), longueurM, largeurM: 0.8, actifDu: '2026-01-01', actifAu: null, remplace: [], placementXM: null, placementYM: null, orientationDeg: null, sorte }) as unknown as Emplacement;

const gouttiere = (id: string, nombrePains = 30): Emplacement => ({ ...planche(id), sorte: 'gouttiere', nombrePains, nombrePlaces: null }) as unknown as Emplacement;

interface Options {
  readonly sur?: string;
  readonly du?: string;
  readonly au?: string;
  readonly reel?: { du: string; au: string | null } | null;
  readonly supprimee?: boolean;
  readonly occupant?: unknown;
  readonly positionM?: number | null;
}
const occupation = (id: string, longueurM: number, o: Options = {}): Occupation =>
  ({
    id,
    fermeId: 'f',
    supprimeLe: o.supprimee === true ? '2026-12-01T00:00:00.000Z' : null,
    emplacementId: o.sur ?? 'p1',
    occupant: o.occupant ?? { sorte: 'serie', serieId: `s-${id}` },
    place: { unite: 'longueur', longueurM },
    positionM: o.positionM ?? null,
    prevuDu: o.du ?? '2026-09-01',
    prevuAu: o.au ?? '2027-07-01',
    reel: o.reel ?? null,
  }) as unknown as Occupation;

function declarer(occupations: readonly Occupation[], pains = 30, emplacements: readonly Emplacement[] = [planche('p1')]): Resultat {
  return m.preparerDeclarationHorsSol({ emplacements, pains: Object.fromEntries(emplacements.map((e) => [e.id, pains])), occupations, aujourdhui: AUJOURDHUI });
}

function places(r: Resultat): Record<string, number> {
  if (!r.ok) throw new Error(`refusé : ${r.message}`);
  return Object.fromEntries(r.occupations.map((o) => [o.id, o.nombrePlaces]));
}

describe('T152 : mètres → pains et places, en entiers', () => {
  it('planche de 30 m occupée en entier, 30 pains : 30 places ; la planche porte 30 pains', () => {
    const r = declarer([occupation('a', 30)]);
    expect(places(r)).toEqual({ a: 30 });
    expect(r.ok && r.emplacements).toEqual([{ id: 'p1', nombrePains: 30 }]);
  });

  it('planche de 29,6 m occupée en entier, 30 pains : toute la gouttière', () => {
    expect(places(declarer([occupation('a', 29.6)], 30, [planche('p1', 29.6)]))).toEqual({ a: 30 });
  });

  it('deux séries de 10 m et 20 m : 10 et 20 places ; avec 27 pains : 9 et 18', () => {
    const o = [occupation('a', 10), occupation('b', 20, { positionM: 10 })];
    expect(places(declarer(o))).toEqual({ a: 10, b: 20 });
    expect(places(declarer(o, 27))).toEqual({ a: 9, b: 18 });
  });

  it('trois séries de 10 m sur 10 pains : des entiers, chacun 3 ou 4, 10 au plus en tout', () => {
    const p = places(declarer([occupation('a', 10), occupation('b', 10), occupation('c', 10)], 10));
    for (const n of Object.values(p)) expect([3, 4]).toContain(n);
    expect(Object.values(p)).toHaveLength(3);
    expect(Object.values(p).reduce((t, n) => t + n, 0)).toBeLessThanOrEqual(10);
  });

  it('1 m sur 30 m avec 10 pains : au moins 1 place', () => {
    expect(places(declarer([occupation('a', 1)], 10))).toEqual({ a: 1 });
  });

  it('deux cultures qui se suivent ne s’additionnent pas : 30 puis 30', () => {
    const o = [occupation('a', 30, { du: '2026-09-01', au: '2027-03-01' }), occupation('b', 30, { du: '2027-03-01', au: '2027-09-01' })];
    expect(places(declarer(o))).toEqual({ a: 30, b: 30 });
  });

  it('après conversion, place libre et conflits sont justes : ni surcharge ni dépassement', () => {
    const o = [occupation('a', 10), occupation('b', 20, { positionM: 10 })];
    const p = places(declarer(o));
    const apres = o.map((x) => ({ ...x, place: { unite: 'places', nombrePlaces: p[x.id] ?? 0 }, positionM: null }) as unknown as Occupation);
    expect(detecterConflits(gouttiere('p1'), apres)).toEqual([]);
    const encore = { ...occupation('c', 1), place: { unite: 'places', nombrePlaces: 1 } } as unknown as Occupation;
    expect(detecterConflits(gouttiere('p1'), [...apres, encore]).map((c) => c.sorte)).toContain('surcharge');
  });

  it('plantation pérenne sur la planche (sans fin) : convertie elle aussi', () => {
    const p = occupation('a', 30, { du: '2024-03-01', au: '9999-12-31', reel: { du: '2024-03-01', au: null }, occupant: { sorte: 'plantation', plantationId: 'pl' } });
    expect(places(declarer([p]))).toEqual({ a: 30 });
  });

  it('les occupations passées et supprimées gardent leur trace : jamais dans la conversion', () => {
    const o = [
      occupation('passee', 30, { du: '2025-03-01', au: '2025-07-01' }),
      occupation('finie-tot', 30, { du: '2026-09-01', au: '2027-07-01', reel: { du: '2026-09-01', au: '2026-12-01' } }),
      occupation('supprimee', 30, { supprimee: true }),
      occupation('a', 30),
    ];
    expect(places(declarer(o))).toEqual({ a: 30 });
  });

  it('prévue passée mais toujours en place (réel sans fin, plantation) : convertie', () => {
    const p = occupation('a', 30, { du: '2024-03-01', au: '9999-12-31', occupant: { sorte: 'plantation', plantationId: 'pl' } });
    expect(places(declarer([p]))).toEqual({ a: 30 });
  });

  it('plusieurs planches d’un coup : chacune son compte', () => {
    const r = declarer([occupation('a', 30), occupation('b', 15, { sur: 'p2' })], 30, [planche('p1'), planche('p2')]);
    expect(places(r)).toEqual({ a: 30, b: 15 });
    expect(r.ok && r.emplacements.map((e) => e.id)).toEqual(['p1', 'p2']);
  });

  it('planche vide : la planche seule', () => {
    expect(places(declarer([]))).toEqual({});
  });

  it('gouttière déjà en défaut (occupation en mètres) : même conversion', () => {
    expect(places(declarer([occupation('a', 15)], 30, [gouttiere('p1')]))).toEqual({ a: 15 });
  });
});

describe('T152 : les cas impossibles sont refusés, avec une phrase claire', () => {
  const refus = (r: Resultat): string => {
    expect(r.ok).toBe(false);
    return r.ok ? '' : r.message;
  };

  it('plus de cultures en même temps que de pains', () => {
    const message = refus(declarer([occupation('a', 10), occupation('b', 10), occupation('c', 10)], 2));
    expect(message).toMatch(/P1/);
    expect(message).toMatch(/pains/);
  });

  it.each([0, -1, 2.5, Number.NaN])('nombre de pains %s', (n) => {
    expect(refus(declarer([], n))).toMatch(/pains/);
  });

  it('planche déjà surchargée (20 m + 20 m sur 30 m) : jamais au-delà de la capacité', () => {
    expect(refus(declarer([occupation('a', 20), occupation('b', 20)]))).toMatch(/P1/);
  });

  it('bâche ou couverture en cours sur la planche (le téléphone ne la modifie pas)', () => {
    expect(refus(declarer([occupation('a', 30, { occupant: { sorte: 'couverture', evenementId: 'e' } })]))).toMatch(/bâche|couverture/i);
  });
});

describe('T152 règle 5 : les gouttières déjà cultivées sans places', () => {
  it('signalée : une occupation en cours en mètres ; pas signalées : en places, passée, vide, planche', () => {
    const enPlaces = { ...occupation('b', 1, { sur: 'g2' }), place: { unite: 'places', nombrePlaces: 30 } } as unknown as Occupation;
    const ids = m.gouttieresSansPlaces(
      [gouttiere('g1'), gouttiere('g2'), gouttiere('g3'), gouttiere('g4'), planche('p1')],
      [occupation('a', 30, { sur: 'g1' }), enPlaces, occupation('c', 30, { sur: 'g3', du: '2025-03-01', au: '2025-07-01' }), occupation('d', 30)],
      AUJOURDHUI,
    );
    expect(ids).toEqual(['g1']);
  });
});
