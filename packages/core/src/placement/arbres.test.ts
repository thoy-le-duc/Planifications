/** Tests d'acceptation T111, règles 1 et 2 : bornes exactes d'un arbre et d'une surface du plan. Contrat : ./test/contrat-arbres.ts. */
import { beforeAll, describe, expect, it } from 'vitest';
import { chargerArbres, type ModuleArbres } from './test/contrat-arbres.ts';

let m: ModuleArbres;
beforeAll(async () => {
  m = await chargerArbres();
});

const arbre = (autres: Record<string, unknown> = {}) => ({ x_m: 12.5, y_m: -40, rayon_m: 4, hauteur_m: 9, sorte: 'noyer', groupe: 'Rangée d’essai', ...autres });
const carre = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
const surface = (autres: Record<string, unknown> = {}) => ({ genre: 'bassin', nom: 'Bassin d’essai', contour: carre, ...autres });
/** Polygone régulier de n sommets, sans croisement. */
const rond = (n: number) => Array.from({ length: n }, (_, i) => ({ x: 100 * Math.cos((2 * Math.PI * i) / n), y: 100 * Math.sin((2 * Math.PI * i) / n) }));

describe('T111 : constantes', () => {
  it('sortes, genres, bornes et plafonds', () => {
    expect([...m.SORTES_ARBRE]).toEqual(['feuillu', 'conifere', 'fruitier', 'noyer', 'arbuste']);
    expect([...m.GENRES_SURFACE]).toEqual(['bassin', 'cour']);
    expect([m.ARBRE_RAYON_MIN_M, m.ARBRE_RAYON_MAX_M, m.ARBRE_HAUTEUR_MIN_M, m.ARBRE_HAUTEUR_MAX_M]).toEqual([0.3, 15, 0.5, 40]);
    expect([m.ARBRES_MAX_PAR_FERME, m.NOM_GROUPE_ARBRE_MAX, m.NOM_SURFACE_MAX, m.ELEMENTS_DECOR_MAX_PLAN]).toEqual([2000, 80, 80, 1000]);
  });
});

describe('T111 règle 1 : un arbre', () => {
  it('valide : rendu tel quel, groupe sans les espaces autour', () => {
    expect(m.validerArbre(arbre({ groupe: '  Haie ouest  ' }))).toEqual({ ok: true, valeur: arbre({ groupe: 'Haie ouest' }) });
  });
  it.each([
    ['absent', undefined],
    ['nul', null],
  ])('groupe %s : facultatif, rendu null', (_c, groupe) => {
    const r = m.validerArbre(arbre({ groupe }));
    expect(r.ok && r.valeur.groupe).toBeNull();
  });
  it.each([
    ['rayon_m', 0.3],
    ['rayon_m', 15],
    ['hauteur_m', 0.5],
    ['hauteur_m', 40],
    ['groupe', 'g'],
    ['groupe', 'g'.repeat(80)],
  ])('borne comprise : %s = %s', (champ, v) => {
    expect(m.validerArbre(arbre({ [champ]: v })).ok).toBe(true);
  });
  it.each([
    ['rayon_m', 0.299],
    ['rayon_m', 15.001],
    ['rayon_m', 0],
    ['rayon_m', -4],
    ['rayon_m', Number.NaN],
    ['rayon_m', '4'],
    ['rayon_m', undefined],
    ['hauteur_m', 0.499],
    ['hauteur_m', 40.001],
    ['hauteur_m', Number.POSITIVE_INFINITY],
    ['hauteur_m', null],
    ['sorte', 'palmier'],
    ['sorte', undefined],
    ['x_m', '12'],
    ['y_m', undefined],
    ['groupe', ''],
    ['groupe', '   '],
    ['groupe', 'g'.repeat(81)],
    ['groupe', 12],
    ['groupe', 'a\u0000b'],
  ])('refusé, champ désigné : %s = %s', (champ, v) => {
    const r = m.validerArbre(arbre({ [champ]: v }));
    expect(r.ok ? null : r.erreur.champ).toBe(champ);
    expect(r.ok ? '' : r.erreur.message).not.toBe('');
  });
  it('à 5 km de l’origine : permis ; au-delà : « trop_loin »', () => {
    expect(m.validerArbre(arbre({ x_m: 3000, y_m: 4000 })).ok).toBe(true);
    const r = m.validerArbre(arbre({ x_m: 3000, y_m: 4000.01 }));
    expect(r.ok ? null : r.erreur.code).toBe('trop_loin');
  });
  it.each([[null], [undefined], [12], ['arbre'], [[]]])('entrée %s : refusée sans exception', (v) => {
    expect(m.validerArbre(v).ok).toBe(false);
  });
});

describe('T111 règle 2 : une surface du plan (bassin, cour)', () => {
  it.each(['bassin', 'cour'])('%s valide : genre, nom sans espaces autour, contour', (genre) => {
    const r = m.validerSurfacePlan(surface({ genre, nom: '  Grande cour  ' }));
    expect(r.ok && [r.valeur.genre, r.valeur.nom, r.valeur.contour]).toEqual([genre, 'Grande cour', carre]);
  });
  it('contour en sens horaire : rendu en sens antihoraire, comme une zone', () => {
    const r = m.validerSurfacePlan(surface({ contour: [...carre].reverse() }));
    const c = r.ok ? r.valeur.contour : [];
    const aire = c.reduce((s, a, i) => s + a.x * (c[(i + 1) % c.length]?.y ?? 0) - (c[(i + 1) % c.length]?.x ?? 0) * a.y, 0) / 2;
    expect(aire).toBeCloseTo(100, 6);
  });
  it.each([3, 200])('%i points : accepté', (n) => {
    expect(m.validerSurfacePlan(surface({ contour: rond(n) })).ok).toBe(true);
  });
  it.each([
    ['2 points', rond(2)],
    ['201 points', rond(201)],
    ['un contour qui se croise', [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }]],
    ['trois points alignés', [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }]],
    ['un point à plus de 5 km', [{ x: 0, y: 0 }, { x: 5001, y: 0 }, { x: 0, y: 10 }]],
    ['un texte à la place du tableau', JSON.stringify(carre)],
  ])('%s : refusé, champ « contour »', (_c, contour) => {
    const r = m.validerSurfacePlan(surface({ contour }));
    expect(r.ok ? null : r.erreur.champ).toBe('contour');
  });
  it.each([
    ['genre', 'mare'],
    ['genre', undefined],
    ['nom', ''],
    ['nom', '   '],
    ['nom', undefined],
    ['nom', 'n'.repeat(81)],
  ])('refusé : %s = %s', (champ, v) => {
    const r = m.validerSurfacePlan(surface({ [champ]: v }));
    expect(r.ok ? null : r.erreur.champ).toBe(champ);
  });
  it('nom de 80 caractères : accepté', () => {
    expect(m.validerSurfacePlan(surface({ nom: 'n'.repeat(80) })).ok).toBe(true);
  });
});
