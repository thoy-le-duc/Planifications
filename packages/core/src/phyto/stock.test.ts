/**
 * Tests d'acceptation T195 — le stock de produits de traitement, calcul pur
 * (docs/backlog/T195-stock-produits.md). Contrat : ./test/contrat-stock.ts.
 */
import { describe, expect, it } from 'vitest';
import * as coeur from '@planif/core';
import type { ModuleStockPhyto, MouvementPhytoLu, StockProduit, TraitementStock } from './test/contrat-stock.ts';

function f<N extends keyof ModuleStockPhyto>(nom: N): ModuleStockPhyto[N] {
  const m = coeur as unknown as Record<string, unknown>;
  if (typeof m[nom] !== 'function') throw new Error(`@planif/core n’exporte pas encore ${nom} (T195)`);
  return m[nom] as ModuleStockPhyto[N];
}

const id = (n: number) => `0192f0c1-1950-7000-8000-${n.toString(16).padStart(12, '0')}`;
const BOUILLIE = id(1);
const SOUFRE = id(2);

let n = 100;
const mouvement = (quantite: number, autres: Partial<MouvementPhytoLu> = {}): MouvementPhytoLu => ({
  id: id(n++),
  produitPhytoId: BOUILLIE,
  date: '2027-03-01',
  quantite,
  unite: 'L',
  motif: quantite > 0 ? 'achat' : 'perte',
  ...autres,
});
const traitement = (autres: Partial<TraitementStock> = {}): TraitementStock => ({
  id: id(n++),
  horodatage: '2027-03-10T07:00:00.000Z',
  date: '2027-03-10',
  remplaceSorte: null,
  remplaceEvenementId: null,
  produitPhytoId: BOUILLIE,
  dose: { valeur: 16, unite: 'L/ha' },
  surfaceTraiteeM2: 300,
  ...autres,
});
const remplacement = (de: TraitementStock, sorte: 'correction' | 'annulation', autres: Partial<TraitementStock> = {}): TraitementStock => ({
  ...de,
  id: id(n++),
  horodatage: '2027-03-11T07:00:00.000Z',
  remplaceSorte: sorte,
  remplaceEvenementId: de.id,
  ...autres,
});

function stock(mouvements: readonly MouvementPhytoLu[], traitements: readonly TraitementStock[] = []): Map<string, StockProduit> {
  return new Map(f('calculerStockPhyto')({ mouvements, traitements }).map((s) => [s.produitPhytoId, s]));
}
const reste = (m: readonly MouvementPhytoLu[], t: readonly TraitementStock[] = [], produit = BOUILLIE) => stock(m, t).get(produit)?.reste;

describe('T195 : reste = mouvements − consommation calculée', () => {
  it('exemple du ticket : achat de 5 L, puis 16 L/ha sur 300 m² → 4,52 L', () => {
    const s = stock([mouvement(5)], [traitement()]).get(BOUILLIE);
    expect(s).toMatchObject({ unite: 'L', reste: 4_520_000, nonComptes: [] });
    expect(f('formaterStockPhyto')(4_520_000, 'L')).toBe('4,52 L');
  });

  it('achat, perte, inventaire : somme des mouvements', () => {
    expect(reste([mouvement(5), mouvement(-1.5), mouvement(0.25, { motif: 'inventaire' }), mouvement(-0.5, { motif: 'inventaire' })])).toBe(3_250_000);
  });

  it('traitement avant le premier mouvement : ignoré ; le jour même et après : décompté', () => {
    const achat = mouvement(5, { date: '2027-03-10' });
    expect(reste([achat], [traitement({ date: '2027-03-09' })])).toBe(5_000_000);
    expect(reste([achat], [traitement({ date: '2027-03-10' })])).toBe(4_520_000);
    expect(reste([achat], [traitement({ date: '2027-04-02' })])).toBe(4_520_000);
  });

  it('le premier mouvement est le plus ancien par sa date, pas par l’ordre reçu', () => {
    expect(reste([mouvement(1, { date: '2027-03-20' }), mouvement(5, { date: '2027-03-01' })], [traitement()])).toBe(5_520_000);
  });

  it('chaque produit a son premier mouvement ; un produit sans mouvement n’a pas de stock', () => {
    const s = stock([mouvement(5)], [traitement({ produitPhytoId: SOUFRE })]);
    expect(s.get(SOUFRE)).toBeUndefined();
    expect(s.get(BOUILLIE)?.reste).toBe(5_000_000);
    expect(stock([], [traitement()]).size).toBe(0);
  });

  it('traitement annulé : rendu au stock', () => {
    const t = traitement();
    expect(reste([mouvement(5)], [t, remplacement(t, 'annulation')])).toBe(5_000_000);
  });

  it('corrigé : la dose, puis la surface', () => {
    const t = traitement();
    expect(reste([mouvement(5)], [t, remplacement(t, 'correction', { dose: { valeur: 10, unite: 'L/ha' } })])).toBe(4_700_000);
    expect(reste([mouvement(5)], [t, remplacement(t, 'correction', { surfaceTraiteeM2: 600 })])).toBe(4_040_000);
  });

  it('corrigé : le produit (rendu à l’un, pris à l’autre)', () => {
    const t = traitement();
    const s = stock([mouvement(5), mouvement(2, { produitPhytoId: SOUFRE })], [t, remplacement(t, 'correction', { produitPhytoId: SOUFRE })]);
    expect(s.get(BOUILLIE)?.reste).toBe(5_000_000);
    expect(s.get(SOUFRE)?.reste).toBe(1_520_000);
  });

  it('redaté avant le premier mouvement : n’est plus décompté ; redaté après : l’est', () => {
    const t = traitement();
    expect(reste([mouvement(5)], [t, remplacement(t, 'correction', { date: '2027-02-15' })])).toBe(5_000_000);
    const ancien = traitement({ date: '2027-02-15' });
    expect(reste([mouvement(5)], [ancien, remplacement(ancien, 'correction', { date: '2027-03-12' })])).toBe(4_520_000);
  });

  it('annulé puis ressaisi (rétabli) : compté une seule fois', () => {
    const t = traitement();
    expect(reste([mouvement(5)], [t, remplacement(t, 'annulation'), traitement({ horodatage: '2027-03-12T07:00:00.000Z' })])).toBe(4_520_000);
  });

  it('plusieurs cultures en une saisie (un événement par culture) : tout est sorti', () => {
    expect(reste([mouvement(5)], [traitement({ surfaceTraiteeM2: 300 }), traitement({ surfaceTraiteeM2: 200 })])).toBe(4_200_000);
  });

  it('L et mL, kg et g : mêmes grandeurs', () => {
    expect(reste([mouvement(5)], [traitement({ dose: { valeur: 5, unite: 'mL/m²' }, surfaceTraiteeM2: 100 })])).toBe(4_500_000);
    const kg = { unite: 'kg', produitPhytoId: SOUFRE } as const;
    const g = traitement({ produitPhytoId: SOUFRE, dose: { valeur: 500, unite: 'g/ha' }, surfaceTraiteeM2: 1000 });
    expect(reste([mouvement(2, kg)], [g], SOUFRE)).toBe(1_950_000_000);
    const parHa = traitement({ produitPhytoId: SOUFRE, dose: { valeur: 2, unite: 'kg/ha' }, surfaceTraiteeM2: 1000 });
    expect(reste([mouvement(2, kg)], [parHa], SOUFRE)).toBe(1_800_000_000);
  });

  it.each([
    ['dose par hectolitre', { dose: { valeur: 200, unite: 'mL/hL' } }],
    ['surface inconnue', { surfaceTraiteeM2: 0 }],
    ['masse contre un stock en volume', { dose: { valeur: 2, unite: 'kg/ha' } }],
    ['unité inconnue', { dose: { valeur: 2, unite: 'doses' } }],
  ])('%s : pas décompté, compté à part', (_cas, autres) => {
    const t = traitement(autres);
    expect(stock([mouvement(5)], [t, traitement()]).get(BOUILLIE)).toMatchObject({ reste: 4_520_000, nonComptes: [t.id] });
  });

  it('non compté : seulement les traitements en vigueur et depuis le premier mouvement', () => {
    const annule = traitement({ surfaceTraiteeM2: 0 });
    const avant = traitement({ surfaceTraiteeM2: 0, date: '2027-01-05' });
    expect(stock([mouvement(5)], [annule, remplacement(annule, 'annulation'), avant]).get(BOUILLIE)?.nonComptes).toEqual([]);
  });

  it('reste négatif : dit tel quel, jamais ramené à zéro', () => {
    expect(reste([mouvement(0.2)], [traitement()])).toBe(-280_000);
    expect(f('formaterStockPhyto')(-280_000, 'L')).toMatch(/^[-−]0,28 L$/);
    expect(f('formaterStockPhyto')(0, 'L')).toBe('0 L');
    expect(f('formaterStockPhyto')(2_500_000_000, 'kg')).toBe('2,5 kg');
  });

  it('exactitude en entiers : dix achats de 0,1 L font 1 L ; 0,3 − 0,1 − 0,2 fait 0', () => {
    expect(reste(Array.from({ length: 10 }, () => mouvement(0.1)))).toBe(1_000_000);
    expect(reste([mouvement(0.3), mouvement(-0.1), mouvement(-0.2)])).toBe(0);
    const petits = Array.from({ length: 100 }, () => traitement({ dose: { valeur: 0.1, unite: 'L/ha' }, surfaceTraiteeM2: 100 }));
    expect(reste([mouvement(1)], petits)).toBe(900_000);
  });
});

describe('T195 : inventaire', () => {
  it('écrit l’écart entre ce qui est compté et ce qui est affiché', () => {
    expect(f('quantiteInventaire')(4_520_000, 4)).toBe(-0.52);
    expect(f('quantiteInventaire')(4_520_000, 5)).toBe(0.48);
    expect(f('quantiteInventaire')(-280_000, 1)).toBe(1.28);
    expect(f('quantiteInventaire')(1_000_000, 0)).toBe(-1);
  });

  it('compté = affiché : rien à écrire', () => {
    expect(f('quantiteInventaire')(4_520_000, 4.52)).toBeNull();
    expect(f('quantiteInventaire')(0, 0)).toBeNull();
  });
});

describe('T195 : règles d’une ligne mouvement_produit_phyto', () => {
  const ligne = (autres: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: id(0x900),
    ferme_id: id(0x901),
    produit_phyto_id: BOUILLIE,
    date: '2027-03-01',
    quantite: 5,
    unite: 'L',
    motif: 'achat',
    numero_lot: 'L2027-03',
    note: null,
    cree_le: '2027-03-01T08:00:00.000Z',
    ...autres,
  });
  const valide = (l: Record<string, unknown>) => f('validerMouvementProduitPhyto')(l).ok;

  it.each([
    ['achat', {}],
    ['perte négative', { motif: 'perte', quantite: -0.25 }],
    ['inventaire en moins', { motif: 'inventaire', quantite: -1 }],
    ['inventaire en plus, en kg, sans lot', { motif: 'inventaire', quantite: 1, unite: 'kg', numero_lot: null }],
    ['un microlitre', { quantite: 0.000001 }],
  ])('%s : acceptée', (_cas, autres) => {
    expect(valide(ligne(autres))).toBe(true);
  });

  it.each([
    ['quantité nulle', { quantite: 0 }],
    ['achat négatif', { quantite: -5 }],
    ['perte positive', { motif: 'perte' }],
    ['motif inconnu', { motif: 'recolte' }],
    ['unité inconnue', { unite: 'mL' }],
    ['quantité en texte', { quantite: '5' }],
    ['quantité infinie', { quantite: Number.POSITIVE_INFINITY }],
    ['sept décimales', { quantite: 0.0000001 }],
    ['un million', { quantite: 1_000_000 }],
    ['date impossible', { date: '2027-02-30' }],
    ['date absente', { date: null }],
    ['produit absent', { produit_phyto_id: null }],
    ['sans ferme', { ferme_id: null }],
    ['lot trop long', { numero_lot: 'x'.repeat(101) }],
    ['note trop longue', { note: 'x'.repeat(501) }],
    ['colonne inconnue', { modifie_le: '2027-03-01T08:00:00.000Z' }],
  ])('%s : refusée', (_cas, autres) => {
    expect(valide(ligne(autres))).toBe(false);
  });
});
