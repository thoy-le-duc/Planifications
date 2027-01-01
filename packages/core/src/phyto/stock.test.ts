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
  creeLe: `${autres.date ?? '2027-03-01'}T08:00:00.000Z`,
  mouvementAnnuleId: null,
  ...autres,
});
const inventaire = (compte: number, date: string, autres: Partial<MouvementPhytoLu> = {}) => mouvement(compte, { motif: 'inventaire', date, ...autres });
const annulation = (de: MouvementPhytoLu, autres: Partial<MouvementPhytoLu> = {}) =>
  mouvement(0, { motif: 'annulation', produitPhytoId: de.produitPhytoId, unite: de.unite, date: '2027-03-30', mouvementAnnuleId: de.id, ...autres });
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
    expect(s).toMatchObject({ unite: 'L', reste: 4_520_000, nonComptes: [], mouvementsNonComptes: [] });
    expect(f('formaterStockPhyto')(4_520_000, 'L')).toBe('4,52 L');
  });

  it('achats et pertes s’additionnent ; un inventaire garde ce qui est compté et le calcul repart de lui', () => {
    expect(reste([mouvement(5), mouvement(-1.5)])).toBe(3_500_000);
    expect(reste([mouvement(5), mouvement(-1.5), inventaire(2, '2027-03-05')])).toBe(2_000_000);
    expect(reste([mouvement(5), inventaire(2, '2027-03-05'), mouvement(1, { date: '2027-03-08' }), mouvement(-0.25, { date: '2027-03-09' })], [traitement()])).toBe(2_270_000);
    expect(reste([mouvement(5), inventaire(0, '2027-03-05')])).toBe(0);
    expect(reste([inventaire(4, '2027-03-05')], [traitement()])).toBe(3_520_000);
  });

  it('achat ou traitement daté d’avant l’inventaire, noté après : déjà dans ce qui a été compté', () => {
    const tardif = { creeLe: '2027-03-20T08:00:00.000Z' };
    expect(reste([inventaire(4, '2027-03-15'), mouvement(5, { date: '2027-03-10', ...tardif })], [traitement({ horodatage: '2027-03-20T09:00:00.000Z' })])).toBe(4_000_000);
  });

  it('traitement avant le premier mouvement : ignoré ; le même jour, seulement s’il est saisi après', () => {
    const achat = mouvement(5, { date: '2027-03-10' });
    expect(reste([achat], [traitement({ date: '2027-03-09', horodatage: '2027-03-12T07:00:00.000Z' })])).toBe(5_000_000);
    expect(reste([achat], [traitement({ horodatage: '2027-03-10T07:59:00.000Z' })])).toBe(5_000_000);
    expect(reste([achat], [traitement({ horodatage: '2027-03-10T08:01:00.000Z' })])).toBe(4_520_000);
    expect(reste([achat], [traitement({ date: '2027-04-02' })])).toBe(4_520_000);
  });

  it('inventaire et traitement le même jour : selon l’ordre de saisie, quel que soit le format de l’instant', () => {
    const compte = inventaire(4, '2027-03-10', { creeLe: '2027-03-10T08:00:00.000Z' });
    // Saisi avant l'inventaire : déjà parti du bidon.
    expect(reste([mouvement(5), compte], [traitement({ horodatage: '2027-03-10T07:00:00.000Z' })])).toBe(4_000_000);
    expect(reste([mouvement(5), compte], [traitement({ horodatage: '2027-03-10T09:00:00.000Z' })])).toBe(3_520_000);
    // 08:30+01:00 = 07:30 UTC : avant, bien que le texte soit plus grand ; espace au lieu de T : après.
    expect(reste([compte], [traitement({ horodatage: '2027-03-10T08:30:00.000+01:00' })])).toBe(4_000_000);
    expect(reste([compte], [traitement({ horodatage: '2027-03-10 08:30:00.000000Z' })])).toBe(3_520_000);
  });

  it('un achat du jour de l’inventaire : compté dedans s’il est saisi avant, ajouté s’il est saisi après', () => {
    const compte = inventaire(4, '2027-03-10', { creeLe: '2027-03-10T08:00:00.000Z' });
    expect(reste([compte, mouvement(1, { date: '2027-03-10', creeLe: '2027-03-10T07:00:00.000Z' })])).toBe(4_000_000);
    expect(reste([compte, mouvement(1, { date: '2027-03-10', creeLe: '2027-03-10T09:00:00.000Z' })])).toBe(5_000_000);
  });

  it('plusieurs inventaires : le plus récent (date, puis instant, puis identifiant), jamais leur somme, dans tout ordre d’arrivée', () => {
    const a = inventaire(3, '2027-03-10', { creeLe: '2027-03-10T08:00:00.000Z' });
    const b = inventaire(2, '2027-03-10', { creeLe: '2027-03-10T08:05:00.000Z' });
    expect(reste([mouvement(5), a, b])).toBe(2_000_000);
    expect(reste([b, a, mouvement(5)])).toBe(2_000_000);
    const c = inventaire(7, '2027-03-10', { id: id(0xf01), creeLe: '2027-03-10T08:05:00.000Z' });
    const d = inventaire(9, '2027-03-10', { id: id(0xf02), creeLe: '2027-03-10T08:05:00.000Z' });
    expect(reste([c, d])).toBe(9_000_000);
    expect(reste([d, c])).toBe(9_000_000);
  });

  it('horloges de téléphone décalées : la date d’abord, le même résultat dans tout ordre', () => {
    // Un téléphone en avance d'un an compte le 5 ; un autre, en retard, compte le 10 et traite le 12.
    const avance = inventaire(3, '2027-03-05', { creeLe: '2028-03-05T08:00:00.000Z' });
    const retard = inventaire(6, '2027-03-10', { creeLe: '2026-03-10T08:00:00.000Z' });
    const t = traitement({ date: '2027-03-12', horodatage: '2026-03-12T07:00:00.000Z' });
    expect(reste([avance, retard], [t])).toBe(5_520_000);
    expect(reste([retard, avance], [t])).toBe(5_520_000);
  });

  it('inventaire annulé : le calcul repart du précédent, sinon des mouvements', () => {
    const premier = inventaire(4, '2027-03-05');
    const second = inventaire(1, '2027-03-08');
    expect(reste([mouvement(5), premier, second, annulation(second)])).toBe(4_000_000);
    expect(reste([mouvement(5), premier, second, annulation(second), annulation(premier)])).toBe(5_000_000);
  });

  it('achat annulé ; tout annulé : plus de stock ; premier mouvement annulé : le départ passe au suivant', () => {
    const a = mouvement(5);
    const b = mouvement(2, { date: '2027-03-15' });
    expect(reste([a, b, annulation(b)])).toBe(5_000_000);
    expect(stock([a, annulation(a)], [traitement()]).size).toBe(0);
    expect(reste([a, b, annulation(a)], [traitement()])).toBe(2_000_000);
  });

  it('double annulation : comme une seule ; annulation d’une annulation : sans effet', () => {
    const a = mouvement(5);
    const b = mouvement(2);
    const x = annulation(b);
    expect(reste([a, b, x, annulation(b)])).toBe(5_000_000);
    expect(reste([a, b, x, annulation(x)])).toBe(5_000_000);
  });

  it('annulation qui désigne un mouvement d’un autre produit ou inconnu (autre ferme) : sans effet', () => {
    const a = mouvement(5);
    const autre = mouvement(2, { produitPhytoId: SOUFRE });
    const s = stock([a, autre, annulation(autre, { produitPhytoId: BOUILLIE }), annulation(mouvement(9))]);
    expect(s.get(BOUILLIE)?.reste).toBe(5_000_000);
    expect(s.get(SOUFRE)?.reste).toBe(2_000_000);
  });

  it('unité : celle du premier mouvement non annulé ; l’autre unité n’est pas comptée, et c’est dit', () => {
    const litres = mouvement(5);
    const kilos = mouvement(3, { unite: 'kg', date: '2027-03-02' });
    expect(stock([kilos, litres]).get(BOUILLIE)).toMatchObject({ unite: 'L', reste: 5_000_000, mouvementsNonComptes: [kilos.id] });
    expect(stock([litres, kilos, annulation(litres)]).get(BOUILLIE)).toMatchObject({ unite: 'kg', reste: 3_000_000_000, mouvementsNonComptes: [] });
    // Un inventaire dans l'autre unité ne remet pas le stock à sa valeur.
    const faux = inventaire(9, '2027-03-09', { unite: 'kg' });
    expect(stock([litres, faux]).get(BOUILLIE)).toMatchObject({ reste: 5_000_000, mouvementsNonComptes: [faux.id] });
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

  it('traitement d’origine avant l’inventaire, corrigé après : garde l’instant d’origine, pas déduit', () => {
    const t = traitement({ horodatage: '2027-03-10T07:00:00.000Z' });
    const c = remplacement(t, 'correction', { horodatage: '2027-03-10T12:00:00.000Z', surfaceTraiteeM2: 600 });
    const compte = inventaire(4, '2027-03-10', { creeLe: '2027-03-10T08:00:00.000Z' });
    expect(reste([mouvement(5), compte], [t, c])).toBe(4_000_000);
    expect(reste([mouvement(5), compte], [c, t])).toBe(4_000_000);
    // Redaté après l'inventaire : il est déduit.
    expect(reste([mouvement(5), compte], [t, remplacement(t, 'correction', { date: '2027-03-11' })])).toBe(3_520_000);
  });

  it('non compté avant le dernier inventaire : réglé par lui, plus signalé', () => {
    const t = traitement({ surfaceTraiteeM2: 0 });
    expect(stock([mouvement(5), inventaire(4, '2027-03-20')], [t]).get(BOUILLIE)?.nonComptes).toEqual([]);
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
    mouvement_annule_id: null,
    cree_le: '2027-03-01T08:00:00.000Z',
    ...autres,
  });
  const valide = (l: Record<string, unknown>) => f('validerMouvementProduitPhyto')(l).ok;

  it.each([
    ['achat', {}],
    ['perte négative', { motif: 'perte', quantite: -0.25 }],
    ['inventaire à zéro', { motif: 'inventaire', quantite: 0 }],
    ['inventaire en kg, sans lot', { motif: 'inventaire', quantite: 1, unite: 'kg', numero_lot: null }],
    ['annulation désignée', { motif: 'annulation', quantite: 0, mouvement_annule_id: id(0x902) }],
    ['un microlitre', { quantite: 0.000001 }],
  ])('%s : acceptée', (_cas, autres) => {
    expect(valide(ligne(autres))).toBe(true);
  });

  it.each([
    ['quantité nulle', { quantite: 0 }],
    ['achat négatif', { quantite: -5 }],
    ['perte positive', { motif: 'perte' }],
    ['inventaire négatif', { motif: 'inventaire', quantite: -1 }],
    ['annulation sans cible', { motif: 'annulation', quantite: 0 }],
    ['annulation avec une quantité', { motif: 'annulation', quantite: 5, mouvement_annule_id: id(0x902) }],
    ['annulation d’elle-même', { motif: 'annulation', quantite: 0, mouvement_annule_id: id(0x900) }],
    ['cible sur un achat', { mouvement_annule_id: id(0x902) }],
    ['instant de création absent', { cree_le: null }],
    ['instant de création illisible', { cree_le: 'hier' }],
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
