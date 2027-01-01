/**
 * Tests d'acceptation T196 — quantité de produit à verser, volume de bouillie et cuves.
 * Unités : volumes en microlitres, masses en microgrammes, entiers ; surface en m².
 */
import { describe, expect, it } from 'vitest';
import { avertissementDose, calculerAVerser, formaterQuantite, type DemandeAVerser } from '../index.ts';

const ML = 1_000;
const L = 1_000_000;
const G = 1_000_000;

const demande = (d: Partial<DemandeAVerser>): DemandeAVerser => ({ dose: { valeur: 16, unite: 'L/ha' }, surfacesM2: [300], volumeLHa: null, cuveL: null, ...d });
const calcul = (d: Partial<DemandeAVerser>) => {
  const r = calculerAVerser(demande(d));
  if (r.sorte !== 'calcul') throw new Error(`calcul attendu, reçu « ${r.sorte} »`);
  return r;
};
const lisible = (valeur: number, unite: string, surfacesM2: readonly number[] = [300]): string => {
  const r = calcul({ dose: { valeur, unite }, surfacesM2 });
  return formaterQuantite(r.produit, r.grandeur);
};

describe('T196 : les exemples du ticket, mot pour mot', () => {
  it('16 L/ha sur 300 m² = 480 mL', () => {
    const r = calcul({});
    expect(r).toMatchObject({ grandeur: 'volume', produit: 480 * ML, bouillie: null, cuves: null });
    expect(formaterQuantite(r.produit, r.grandeur)).toBe('480 mL');
  });

  it('500 L/ha sur 300 m² = 15 L', () => {
    const r = calcul({ volumeLHa: 500 });
    expect(r.bouillie).toBe(15 * L);
    expect(formaterQuantite(15 * L, 'volume')).toBe('15 L');
    expect(r.cuves).toBeNull();
  });

  it('cuve de 10 L : 320 mL pour 10 L, puis 160 mL pour 5 L', () => {
    const r = calcul({ volumeLHa: 500, cuveL: 10 });
    expect(r.cuves).toEqual({ pleines: 1, pleine: { bouillie: 10 * L, produit: 320 * ML }, derniere: { bouillie: 5 * L, produit: 160 * ML } });
    expect(r.produit).toBe(480 * ML);
  });
});

describe('T196 : unités', () => {
  it.each([
    ['L/ha', 2, '60 mL'],
    ['l / ha', 2, '60 mL'],
    ['kg/ha', 80, '2,4 kg'],
    ['g/ha', 500, '15 g'],
    ['mL/ha', 500, '15 mL'],
    ['g/m²', 2, '600 g'],
    ['g/m2', 2, '600 g'],
    ['mL/m²', 1.5, '450 mL'],
    ['L/m²', 2, '600 L'],
    ['g/10 m²', 2, '60 g'],
    ['mL /10 m2', 1, '30 mL'],
    ['L/10m²', 1, '30 L'],
  ])('%s, %d sur 300 m² : %s', (unite, valeur, attendu) => {
    expect(lisible(valeur, unite)).toBe(attendu);
  });

  it.each([
    ['L/hL', 0.2, '30 mL'],
    ['kg/hL', 0.3, '45 g'],
    ['mL/L', 2, '30 mL'],
    ['g/L', 5, '75 g'],
  ])('dose par volume de bouillie %s, %d sur 15 L : %s', (unite, valeur, attendu) => {
    const r = calcul({ dose: { valeur, unite }, volumeLHa: 500 });
    expect(formaterQuantite(r.produit, r.grandeur)).toBe(attendu);
  });

  it('par hectolitre avec une cuve : 0,25 L/hL, 800 L/ha sur 250 m² (20 L), cuve de 16 L', () => {
    const r = calcul({ dose: { valeur: 0.25, unite: 'L/hL' }, surfacesM2: [250], volumeLHa: 800, cuveL: 16 });
    expect(r.cuves).toEqual({ pleines: 1, pleine: { bouillie: 16 * L, produit: 40 * ML }, derniere: { bouillie: 4 * L, produit: 10 * ML } });
    expect(r.produit).toBe(50 * ML);
  });

  it('par hectolitre sans volume de bouillie : pas de chiffre', () => {
    expect(calculerAVerser(demande({ dose: { valeur: 0.2, unite: 'L/hL' }, cuveL: 10 })).sorte).toBe('volume');
  });

  it.each(['L/q', 'g/plant', 'diffuseurs/ha', 'g/m3', 'g/hL', '%', 'L', 'kg', 'litres à l’hectare', 'L/ha/an', ''])('unité « %s » : pas de chiffre', (unite) => {
    expect(calculerAVerser(demande({ dose: { valeur: 2, unite } })).sorte).toBe('unite');
  });
});

describe('T196 : surface et dose', () => {
  it.each([[[]], [[0]], [[300, 0]], [[Number.NaN]]])('surface inconnue %j : pas de quantité', (surfacesM2) => {
    expect(calculerAVerser(demande({ surfacesM2 })).sorte).toBe('surface');
  });

  it.each([0, -1, Number.NaN])('dose %d : pas de quantité', (valeur) => {
    expect(calculerAVerser(demande({ dose: { valeur, unite: 'L/ha' } })).sorte).toBe('dose');
  });

  it('plusieurs cultures : le total des surfaces enregistrées (24 + 40 m² à 16 L/ha = 102 mL)', () => {
    expect(calcul({ surfacesM2: [24, 40] }).produit).toBe(102_400);
    expect(formaterQuantite(102_400, 'volume')).toBe('102,4 mL');
  });

  it('volume ou cuve nuls ou illisibles : comme non saisis', () => {
    expect(calcul({ volumeLHa: 0, cuveL: 10 })).toMatchObject({ bouillie: null, cuves: null });
    expect(calcul({ volumeLHa: 500, cuveL: 0 })).toMatchObject({ bouillie: 15 * L, cuves: null });
    expect(calcul({ volumeLHa: Number.NaN, cuveL: Number.NaN })).toMatchObject({ bouillie: null, cuves: null });
  });
});

describe('T196 : très petites surfaces et arrondis', () => {
  it('1,2 m² à 16 L/ha = 1,92 mL', () => {
    expect(lisible(16, 'L/ha', [1.2])).toBe('1,92 mL');
  });

  it('jamais un arrondi au-dessus : 1 L/ha sur 12,34 m² (1,234 mL) dit 1,23 mL', () => {
    expect(lisible(1, 'L/ha', [12.34])).toBe('1,23 mL');
    // 3 L/ha sur 333,33 m² = 99,999 mL : 99,9 mL, jamais 100.
    expect(lisible(3, 'L/ha', [333.33])).toBe('99,9 mL');
  });

  it('trop peu pour être mesuré : « moins de 0,01 g »', () => {
    expect(lisible(1, 'g/ha', [1])).toBe('moins de 0,01 g');
  });

  it('bouillie d’une petite surface : 500 L/ha sur 3 m² = 150 mL, sans cuve pleine', () => {
    const r = calcul({ surfacesM2: [3], volumeLHa: 500, cuveL: 10 });
    expect(r.bouillie).toBe(150 * ML);
    expect(r.cuves).toEqual({ pleines: 0, pleine: null, derniere: { bouillie: 150 * ML, produit: 4_800 } });
  });

  it('formats lisibles', () => {
    expect(formaterQuantite(480 * ML, 'volume')).toBe('480 mL');
    expect(formaterQuantite(1_250 * ML, 'volume')).toBe('1,25 L');
    expect(formaterQuantite(35 * G, 'masse')).toBe('35 g');
    expect(formaterQuantite(2_400 * G, 'masse')).toBe('2,4 kg');
  });
});

describe('T196 : cuves', () => {
  it('cuves qui tombent juste : 30 L en cuves de 10 L, trois pleines et pas de dernière', () => {
    const r = calcul({ surfacesM2: [600], volumeLHa: 500, cuveL: 10 });
    expect(r.cuves).toEqual({ pleines: 3, pleine: { bouillie: 10 * L, produit: 320 * ML }, derniere: null });
    expect(r.produit).toBe(960 * ML);
  });

  it('une seule cuve, juste pleine', () => {
    const r = calcul({ surfacesM2: [200], volumeLHa: 500, cuveL: 10 });
    expect(r.cuves).toEqual({ pleines: 1, pleine: { bouillie: 10 * L, produit: 320 * ML }, derniere: null });
  });

  it('la somme des cuves fait exactement le total, aucune cuve au-dessus de la dose', () => {
    for (const surface of [7, 123.45, 300, 999.99, 4_321]) {
      for (const cuveL of [3, 10, 16, 600]) {
        const r = calcul({ dose: { valeur: 1.7, unite: 'L/ha' }, surfacesM2: [surface], volumeLHa: 700, cuveL });
        if (r.cuves === null || r.bouillie === null) throw new Error('cuves attendues');
        const { pleines, pleine, derniere } = r.cuves;
        expect(pleines * (pleine?.produit ?? 0) + (derniere?.produit ?? 0)).toBe(r.produit);
        expect(pleines * (pleine?.bouillie ?? 0) + (derniere?.bouillie ?? 0)).toBe(r.bouillie);
        for (const c of [pleine, derniere]) {
          if (c === null) continue;
          // produit / bouillie de la cuve ≤ dose / volume à l'hectare.
          expect(c.produit * 700).toBeLessThanOrEqual(c.bouillie * 1.7 + 1e-6);
          for (const v of [c.produit, c.bouillie]) expect(Number.isInteger(v)).toBe(true);
        }
      }
    }
  });
});

describe('T196 : dose maximale comparée après conversion sûre', () => {
  it.each([
    [{ valeur: 4_000, unite: 'mL/ha' }, { valeur: 3, unite: 'L/ha' }],
    [{ valeur: 1, unite: 'g/m²' }, { valeur: 3, unite: 'kg/ha' }],
    [{ valeur: 2, unite: 'mL/L' }, { valeur: 0.1, unite: 'L/hL' }],
    [{ valeur: 4, unite: 'mL/10 m²' }, { valeur: 3, unite: 'L/ha' }],
  ])('%j au-dessus de %j : les deux chiffres', (dose, max) => {
    const texte = avertissementDose(dose, max);
    expect(texte).toContain(`${String(max.valeur).replace('.', ',')} ${max.unite}`);
    expect(texte).toContain(dose.unite);
  });

  it.each([
    [{ valeur: 3_000, unite: 'mL/ha' }, { valeur: 3, unite: 'L/ha' }],
    [{ valeur: 4, unite: 'kg/ha' }, { valeur: 3, unite: 'L/ha' }],
    [{ valeur: 400, unite: 'mL/L' }, { valeur: 3, unite: 'L/ha' }],
    [{ valeur: 5_000, unite: 'g/q' }, { valeur: 3, unite: 'kg/ha' }],
  ])('%j et %j : à la limite ou non comparable, rien', (dose, max) => {
    expect(avertissementDose(dose, max)).toBeNull();
  });
});
