/** T195, suites : ce que l'écran demande au cœur (raison d'un traitement non compté, traitement déjà compris). */
import { describe, expect, it } from 'vitest';
import { calculerStockPhyto, consommationPhyto, dejaDansLeStock, formaterStockPhyto, traitementsPourStock, type MouvementPhytoLu } from '@planif/core';

const id = (n: number) => `0192f0c1-1957-7000-8000-${n.toString(16).padStart(12, '0')}`;
const compte: MouvementPhytoLu = { id: id(1), produitPhytoId: id(9), date: '2027-03-10', quantite: 4, unite: 'L', motif: 'inventaire', creeLe: '2027-03-10T08:00:00.000Z', mouvementAnnuleId: null };

describe('T195 : ce qu’un traitement prend au stock', () => {
  it.each([
    ['16 L/ha sur 300 m²', 16, 'L/ha', 300, 480_000],
    ['dose par volume de bouillie', 1, 'L/hL', 300, 'volume'],
    ['surface inconnue', 16, 'L/ha', 0, 'surface'],
    ['kilos contre litres', 2, 'kg/ha', 300, 'grandeur'],
    ['unité inconnue', 2, 'bouchons', 300, 'unite'],
    ['dose nulle', 0, 'L/ha', 300, 'dose'],
  ] as const)('%s', (_cas, valeur, unite, surfaceTraiteeM2, attendu) => {
    expect(consommationPhyto({ dose: { valeur, unite }, surfaceTraiteeM2 }, 'L')).toBe(attendu);
  });

  it('traitement d’avant le dernier comptage : déjà compris ; le même jour, selon l’heure', () => {
    const s = calculerStockPhyto({ mouvements: [compte], traitements: [] })[0];
    if (s === undefined) throw new Error('stock absent');
    const a = (h: string) => Date.parse(`2027-03-10T${h}:00.000Z`);
    expect(dejaDansLeStock(s, '2027-03-09', a('20:00'))).toBe(true);
    expect(dejaDansLeStock(s, '2027-03-10', a('07:59'))).toBe(true);
    expect(dejaDansLeStock(s, '2027-03-10', a('08:01'))).toBe(false);
    expect(dejaDansLeStock(s, '2027-03-11', a('07:00'))).toBe(false);
  });

  it('les traitements d’une autre ferme du téléphone ne se comptent jamais', () => {
    const ligne = (fermeId: string, n: number) => ({
      id: id(n), ferme_id: fermeId, type: 'traitement', date: '2027-03-11', horodatage: '2027-03-11T07:00:00.000Z', remplace_sorte: null, remplace_evenement_id: null,
      detail: JSON.stringify({ produitPhytoId: id(9), dose: { valeur: 16, unite: 'L/ha' }, surfaceTraiteeM2: 300, recolteAutoriseeLe: '2027-03-14' }),
    });
    const lus = traitementsPourStock([ligne(id(20), 30), ligne(id(21), 31)], id(20));
    expect(lus.map((t) => t.id)).toEqual([id(30)]);
    expect(calculerStockPhyto({ mouvements: [compte], traitements: lus })[0]?.reste).toBe(3_520_000);
  });

  it('une quantité d’un microgramme s’écrit sans notation scientifique', () => {
    expect(formaterStockPhyto(1, 'kg')).toBe('0,000000001 kg');
    expect(formaterStockPhyto(-12_000_000, 'L')).toBe('−12 L');
  });
});
