/**
 * T157, relecture critique B1 — une culture seulement prévue ne prouve pas le départ de celle d'avant, vraiment plantée :
 * la réserve porte sur la dernière culture réellement plantée. Et `suiviDesCultures` : ce que le journal dit d'une série.
 */
import { describe, expect, it } from 'vitest';
import type { Emplacement, Occupation } from '../domaine/index.ts';
import { occupationsReelles, suiviDesCultures, type SaisieDeCulture } from './occupations-reelles.ts';
import { placeLibre } from './place-libre.ts';

const planche = { id: 'p1', fermeId: 'f', supprimeLe: null, zoneId: 'z', code: 'P1', sorte: 'planche', longueurM: 30, largeurM: 0.8, actifDu: '2020-01-01', actifAu: null, remplace: [] } as unknown as Emplacement;
const occ = (serie: string, prevuDu: string, prevuAu: string, o: Record<string, unknown> = {}) =>
  ({ id: serie, fermeId: 'f', supprimeLe: null, emplacementId: 'p1', occupant: { sorte: 'serie', serieId: serie }, place: { unite: 'longueur', longueurM: 30 }, positionM: null, prevuDu, prevuAu, reel: null, ...o }) as unknown as Occupation;
const lire = (occupations: readonly Occupation[], aujourdhui = '2026-12-05') => occupationsReelles({ occupations, aujourdhui, emplacements: [planche] });
const tomate = occ('tomate', '2026-05-01', '2026-10-01', { reel: { du: '2026-05-01', au: null } });
const salade = occ('salade', '2026-10-01', '2026-11-30');
const libre = (o: readonly Occupation[]) => placeLibre(planche, o, { du: '2026-12-05', au: '2026-12-05' });

describe('T157 B1 : la réserve suit la dernière culture vraiment plantée', () => {
  it('tomate plantée, pas arrachée ; salade prévue ensuite, jamais notée : la tomate garde sa réserve', () => {
    expect(lire([tomate, salade]).map((o) => o.aVerifier === true)).toEqual([true, true]);
    expect(libre(lire([tomate, salade])).aVerifier).toBe(true);
    // « Jamais plantée » : la salade retirée, la planche n'est toujours pas dite libre sans réserve.
    expect(libre(lire([tomate])).aVerifier).toBe(true);
  });
  it('salade notée en place : la tomate est partie', () => {
    expect(lire([tomate, { ...salade, reel: { du: '2026-10-05', au: null } } as Occupation]).map((o) => o.aVerifier === true)).toEqual([false, true]);
  });
  it('rien de noté sur aucune : une seule réserve, sur la dernière', () => {
    expect(lire([occ('a', '2026-05-01', '2026-10-01'), salade]).map((o) => o.aVerifier === true)).toEqual([false, true]);
  });
});

describe('T157 : suivi d’une culture d’après son journal', () => {
  const saisie = (id: string, etape: SaisieDeCulture['etape'], date: string, s: Partial<SaisieDeCulture> = {}): SaisieDeCulture => ({ id, fermeId: 'f', serieId: 'a', type: etape === null ? 'recolte' : 'realise', etape, date, horodatage: `${date}T08:00:00Z`, emplacementIds: ['p1'], remplaceSorte: null, remplaceEvenementId: null, ...s });
  const a = occ('a', '2027-04-05', '2027-06-07');
  const suivi = (journal: readonly SaisieDeCulture[]) => suiviDesCultures([a], journal).get(a.id);
  it('jamais plantée : rien, une pépinière seule, ou une plantation annulée', () => {
    expect(suivi([])).toMatchObject({ plantee: false });
    expect(suivi([saisie('1', 'semis_pepiniere', '2027-03-01')])).toMatchObject({ plantee: false });
    expect(suivi([saisie('1', 'plantation', '2027-04-05'), saisie('2', 'plantation', '2027-04-05', { remplaceSorte: 'annulation', remplaceEvenementId: '1' })])).toMatchObject({ plantee: false });
    expect(suivi([saisie('1', 'plantation', '2027-04-05', { fermeId: 'voisine' })])).toMatchObject({ plantee: false });
  });
  it('plantée, semée, récoltée ou arrachée : elle a existé ; dernière récolte et arrachage dits', () => {
    for (const e of ['plantation', 'semis_direct', null, 'arrachage'] as const) expect(suivi([saisie('1', e, '2027-05-05')])).toMatchObject({ plantee: true });
    expect(suivi([saisie('1', null, '2027-06-20'), saisie('2', null, '2027-06-12')])).toEqual({ plantee: true, derniereRecolte: '2027-06-20', arracheeLe: null });
    expect(suivi([saisie('1', 'arrachage', '2027-06-01')])).toEqual({ plantee: true, derniereRecolte: null, arracheeLe: '2027-06-01' });
    expect(suivi([saisie('1', 'arrachage', '2027-06-01'), saisie('2', null, '2027-06-09')]), 'doute : pas arrachée').toEqual({ plantee: true, derniereRecolte: '2027-06-09', arracheeLe: null });
  });
});
