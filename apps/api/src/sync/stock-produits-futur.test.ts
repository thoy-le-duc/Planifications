/** T195 : bornes de la date et de l'heure d'un mouvement de produit (téléphone mal réglé). */
import type { Id } from '@planif/core';
import { describe, expect, it } from 'vitest';
import { refusFutur } from './stock-produits.ts';

const ctx = { jourServeur: () => '2027-03-10', maintenant: () => new Date('2027-03-10T12:00:00.000Z') };
const fermeId = '0192f0c1-1950-7000-8000-000000000901' as Id<'Ferme'>;
const juger = (date: string, creeLe: string) => refusFutur({ date, creeLe, fermeId } as Parameters<typeof refusFutur>[0], ctx)?.motif ?? 'accepté';

describe('T195 : mouvement daté dans le futur', () => {
  it.each([
    ['le jour même', '2027-03-10', '2027-03-10T11:00:00.000Z', 'accepté'],
    ['très en retard (longtemps hors ligne)', '2026-01-10', '2026-01-10T11:00:00.000Z', 'accepté'],
    ['le lendemain (fuseau)', '2027-03-11', '2027-03-10T12:00:00.000Z', 'accepté'],
    ['le surlendemain', '2027-03-12', '2027-03-10T12:00:00.000Z', 'ecriture_invalide'],
    ['un comptage de l’an prochain', '2028-03-10', '2027-03-10T12:00:00.000Z', 'ecriture_invalide'],
    ['sept jours d’avance', '2027-03-10', '2027-03-17T12:00:00.000Z', 'accepté'],
    ['plus de sept jours d’avance', '2027-03-10', '2027-03-17T12:00:00.001Z', 'ecriture_invalide'],
  ])('%s', (_cas, date, creeLe, attendu) => {
    expect(juger(date, creeLe)).toBe(attendu);
  });
});
