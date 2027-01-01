/** T196, relecture : précision, unités ajoutées, dose maximale des usages et par volume de bouillie. */
import { describe, expect, it } from 'vitest';
import { avertissementDose, avertissementUsage, calculerAVerser, formaterQuantite, type DemandeAVerser } from '../index.ts';

const ML = 1_000;
const L = 1_000_000;

const calcul = (d: Partial<DemandeAVerser>) => {
  const r = calculerAVerser({ dose: { valeur: 16, unite: 'L/ha' }, surfacesM2: [300], volumeLHa: null, cuveL: null, ...d });
  if (r.sorte !== 'calcul') throw new Error(`calcul attendu, reçu « ${r.sorte} »`);
  return r;
};
const lisible = (valeur: number, unite: string, surfacesM2: readonly number[], volumeLHa: number | null = null): string => {
  const r = calcul({ dose: { valeur, unite }, surfacesM2, volumeLHa });
  return formaterQuantite(r.produit, r.grandeur);
};

describe('unités ajoutées', () => {
  it.each([
    ['g/hL', 200, '30 g'],
    ['mL/hL', 200, '30 mL'],
    ['g/100 m²', 20, '60 g'],
    ['mL/100 m2', 20, '60 mL'],
    ['L/100m²', 2, '6 L'],
  ])('%s, %d sur 300 m² à 500 L/ha : %s', (unite, valeur, attendu) => {
    expect(lisible(valeur, unite, [300], 500)).toBe(attendu);
  });
});

describe('précision', () => {
  it('une dose à beaucoup de décimales n’est pas arrondie avant le calcul : 0,0015 mL/m² sur 1 000 m² = 1,5 mL', () => {
    expect(lisible(0.0015, 'mL/m²', [1_000])).toBe('1,5 mL');
    expect(lisible(0.0000004, 'L/m²', [10_000])).toBe('4 mL');
  });

  it('dès 1 mL ou 1 g : écart de moins de 1 %, jamais au-dessus, avec ou sans cuve', () => {
    for (const valeur of [0.0015, 0.37, 1.7, 16, 333.3333]) {
      for (const surface of [0.7, 3.33, 19.99, 300, 4_321.09]) {
        for (const cuveL of [null, 0.5, 10, 16]) {
          const exact = (valeur * surface * 1_000) / 10_000;
          if (exact < 1) continue;
          const r = calcul({ dose: { valeur, unite: 'L/ha' }, surfacesM2: [surface], volumeLHa: 700, cuveL });
          expect(r.produit).toBeLessThanOrEqual(exact * ML + 1e-6);
          expect(r.produit).toBeGreaterThan(exact * ML * 0.99);
          if (r.cuves === null) continue;
          const { pleines, pleine, derniere } = r.cuves;
          expect(pleines * (pleine?.produit ?? 0) + (derniere?.produit ?? 0)).toBe(r.produit);
        }
      }
    }
  });

  it('la bouillie d’une toute petite surface reste juste : 700 L/ha sur 0,027 m² = 1,89 mL', () => {
    expect(calcul({ surfacesM2: [0.027], volumeLHa: 700 }).bouillie).toBe(1_890);
  });

  it('trop peu dans chaque cuve pour être mesuré : pas de répartition, le total reste juste', () => {
    // 5 mL de produit dans 10 000 L, cuves de 10 L : 0,005 mL par cuve.
    const r = calcul({ dose: { valeur: 5, unite: 'mL/ha' }, surfacesM2: [10_000], volumeLHa: 10_000, cuveL: 10 });
    expect(r.produit).toBe(5 * ML);
    expect(r.cuves).toBeNull();
    expect(r.tropPeuParCuve).toBe(true);
    expect(r.bouillie).toBe(10_000 * L);
  });
});

describe('dose maximale par volume de bouillie face à une dose par hectare', () => {
  const ha = { valeur: 3, unite: 'L/ha' };
  it('volume connu : comparée, dans les deux sens', () => {
    // 1 L/hL à 500 L/ha = 5 L/ha.
    expect(avertissementDose({ valeur: 1, unite: 'L/hL' }, ha, 500)).toContain('3 L/ha');
    expect(avertissementDose({ valeur: 6, unite: 'L/ha' }, { valeur: 10, unite: 'mL/L' }, 500)).toContain('10 mL/L');
    expect(avertissementDose({ valeur: 4, unite: 'kg/ha' }, { valeur: 5, unite: 'g/L' }, 500)).not.toBeNull();
    expect(avertissementDose({ valeur: 2, unite: 'kg/ha' }, { valeur: 5, unite: 'g/L' }, 500)).toBeNull();
  });
  it('volume inconnu : rien', () => {
    expect(avertissementDose({ valeur: 6, unite: 'L/ha' }, { valeur: 10, unite: 'mL/L' })).toBeNull();
    expect(avertissementDose({ valeur: 6, unite: 'L/ha' }, { valeur: 10, unite: 'mL/L' }, null)).toBeNull();
  });
});

describe('dose maximale de l’usage e-phy', () => {
  const q = (valeur: number, unite = 'L/ha') => ({ valeur, unite });

  it('un usage : la culture et les deux chiffres, après conversion', () => {
    const texte = avertissementUsage('Tomate', q(4_000, 'mL/ha'), [q(3)], null);
    expect(texte).toContain('Tomate');
    expect(texte).toContain('4000 mL/ha');
    expect(texte).toContain('3 L/ha');
    expect(avertissementUsage('Tomate', q(3), [q(3)], null)).toBeNull();
  });

  it('plusieurs usages : au-dessus du plus élevé, ou « vérifiez l’usage » entre le plus bas et le plus élevé', () => {
    const doses = [q(2), q(5)];
    expect(avertissementUsage('Tomate', q(6), doses, null)).toContain('5 L/ha');
    expect(avertissementUsage('Tomate', q(6), doses, null)).toContain('au-dessus de la dose maximale');
    const entre = avertissementUsage('Tomate', q(3), doses, null);
    expect(entre).toContain('vérifiez l’usage');
    expect(entre).toContain('2 L/ha');
    expect(entre).not.toContain('au-dessus de la dose maximale');
    expect(avertissementUsage('Tomate', q(2), doses, null)).toBeNull();
  });

  it('un usage sans dose comparable : jamais « au-dessus du maximum », seulement « vérifiez l’usage »', () => {
    for (const autre of [null, q(1, 'L/q')]) {
      const texte = avertissementUsage('Tomate', q(6), [q(2), autre], null);
      expect(texte).toContain('vérifiez l’usage');
      expect(texte).not.toContain('au-dessus de la dose maximale');
    }
    expect(avertissementUsage('Tomate', q(6), [null], null)).toBeNull();
    expect(avertissementUsage('Tomate', q(6), [], null)).toBeNull();
  });
});
