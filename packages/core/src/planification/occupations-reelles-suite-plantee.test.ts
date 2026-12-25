/**
 * T157, retour du chef : trop d'alertes. Une culture suivante notée en place prouve que la précédente est partie ;
 * et une série déplacée après sa plantation reste plantée.
 */
import { describe, expect, it } from 'vitest';
import type { Emplacement, Occupation } from '../domaine/index.ts';
import { detecterConflits } from './conflits.ts';
import { occupationsReelles, type SaisieDeCulture } from './occupations-reelles.ts';
import { periodeOccupation } from './occupations.ts';

const planche = { id: 'p1', fermeId: 'f', supprimeLe: null, zoneId: 'z', code: 'P1', sorte: 'planche', longueurM: 30, largeurM: 0.8, actifDu: '2020-01-01', actifAu: null, remplace: [] } as unknown as Emplacement;
const occ = (serie: string, prevuDu: string, prevuAu: string, o: Record<string, unknown> = {}) =>
  ({ id: serie, fermeId: 'f', supprimeLe: null, emplacementId: 'p1', occupant: { sorte: 'serie', serieId: serie }, place: { unite: 'longueur', longueurM: 30 }, positionM: null, prevuDu, prevuAu, reel: null, ...o }) as unknown as Occupation;
const saisie = (serieId: string, etape: SaisieDeCulture['etape'], date: string, s: Partial<SaisieDeCulture> = {}): SaisieDeCulture => ({ id: `${serieId}-${etape ?? 'r'}-${date}`, fermeId: 'f', serieId, type: etape === null ? 'recolte' : 'realise', etape, date, horodatage: `${date}T08:00:00Z`, emplacementIds: ['p1'], remplaceSorte: null, remplaceEvenementId: null, ...s });
const lire = (occupations: readonly Occupation[], journal: readonly SaisieDeCulture[], aujourdhui = '2027-06-20') => occupationsReelles({ occupations, journal, aujourdhui, emplacements: [planche] });

describe('T157 : une culture suivante notée en place prouve l’arrachage', () => {
  const a = occ('a', '2027-04-05', '2027-06-07');
  it.each(['plantation', 'semis_direct'] as const)('%s avant la fin prévue : la précédente finit la veille, sans alerte ni conflit', (etape) => {
    const r = lire([a, occ('b', '2027-06-08', '2027-08-01')], [saisie('b', etape, '2027-05-28')]);
    const [avant] = r;
    // Intervalle [du, au[ : libre le 28, donc occupée jusqu'au 27 compris.
    expect(avant === undefined ? null : periodeOccupation(avant)).toEqual({ du: '2027-04-05', au: '2027-05-28' });
    expect(avant?.aVerifier).toBeUndefined();
    expect(avant?.arracheeLe, 'déduit, pas noté').toBeUndefined();
    expect(detecterConflits(planche, r)).toEqual([]);
  });

  it('plantée après la fin prévue : la fin prévue reste, sans alerte', () => {
    const [r] = lire([a, occ('b', '2027-06-08', '2027-08-01')], [saisie('b', 'plantation', '2027-06-15')]);
    expect(r === undefined ? null : periodeOccupation(r).au).toBe('2027-06-07');
    expect(r?.aVerifier).toBeUndefined();
  });

  it('même tronçon : elle est partie ; tronçon voisin : rien n’est prouvé', () => {
    const moitie = (serie: string, positionM: number, du: string, au: string) => occ(serie, du, au, { place: { unite: 'longueur', longueurM: 10 }, positionM });
    const j = [saisie('b', 'plantation', '2027-05-28')];
    const [meme] = lire([moitie('a', 0, '2027-04-05', '2027-06-07'), moitie('b', 5, '2027-06-08', '2027-08-01')], j);
    expect(meme).toMatchObject({ reel: { au: '2027-05-28' } });
    expect(meme?.aVerifier).toBeUndefined();
    const [voisin] = lire([moitie('a', 0, '2027-04-05', '2027-06-07'), moitie('b', 10, '2027-06-08', '2027-08-01')], j);
    expect(voisin?.aVerifier).toBe(true);
    expect(voisin === undefined ? null : periodeOccupation(voisin).au).toBe('2027-06-07');
  });

  it('fin prévue encore à venir : le conflit reste, rien ne s’efface en silence', () => {
    const r = lire([a, occ('b', '2027-06-08', '2027-08-01')], [saisie('b', 'plantation', '2027-05-28')], '2027-05-30');
    expect(r[0] === undefined ? null : periodeOccupation(r[0]).au).toBe('2027-06-07');
    expect(detecterConflits(planche, r).map((c) => c.sorte)).toEqual(['chevauchement']);
  });

  it('plantation notée sur la mauvaise planche : la culture en place reste visible, en conflit ; l’erreur annulée, tout redevient comme avant', () => {
    const [enPlace, erreur] = [occ('a', '2027-04-05', '2027-06-07'), occ('b', '2027-05-10', '2027-07-15')];
    const journal = [saisie('a', 'plantation', '2027-04-05'), saisie('b', 'plantation', '2027-05-10')];
    const r = lire([enPlace, erreur], journal, '2027-05-12');
    expect(r[0]).toMatchObject({ id: 'a', reel: { du: '2027-04-05', au: null } });
    expect(detecterConflits(planche, r)).toMatchObject([{ sorte: 'chevauchement', du: '2027-05-10', au: '2027-06-07' }]);
    const annulee = [...journal, saisie('b', 'plantation', '2027-05-10', { id: 'x', remplaceSorte: 'annulation', remplaceEvenementId: 'b-plantation-2027-05-10' })];
    expect(lire([enPlace], annulee, '2027-05-12')).toEqual(lire([enPlace], journal.slice(0, 1), '2027-05-12'));
  });

  it('plantation suivante annulée après coup : la précédente redevient « à vérifier », jusqu’à sa fin prévue', () => {
    const b = occ('b', '2027-06-08', '2027-08-01');
    const p = saisie('b', 'plantation', '2027-05-28');
    expect(lire([a, b], [p])[0]?.aVerifier).toBeUndefined();
    const [r] = lire([a, b], [p, saisie('b', 'plantation', '2027-05-28', { id: 'x', remplaceSorte: 'annulation', remplaceEvenementId: p.id })]);
    expect(r?.aVerifier).toBe(true);
    expect(r === undefined ? null : periodeOccupation(r).au).toBe('2027-06-07');
  });

  it('plantation annulée, ou d’une autre ferme : elle ne prouve rien', () => {
    const b = occ('b', '2027-06-08', '2027-08-01');
    const p = saisie('b', 'plantation', '2027-05-28');
    for (const j of [[p, saisie('b', 'plantation', '2027-05-28', { id: 'x', remplaceSorte: 'annulation', remplaceEvenementId: p.id })], [{ ...p, fermeId: 'voisine' }]]) expect(lire([a, b], j)[0]?.aVerifier).toBe(true);
  });
});

describe('T157 : série déplacée après sa plantation', () => {
  it('plantée sur P9, déplacée sur P1 : elle est plantée, du jour noté ; P9 n’est plus la sienne', () => {
    const [r] = lire([occ('a', '2027-04-05', '2027-06-07')], [saisie('a', 'plantation', '2027-04-10', { emplacementIds: ['p9'] })], '2027-05-01');
    expect(r).toMatchObject({ emplacementId: 'p1', reel: { du: '2027-04-10' } });
  });
  it('arrachage noté sur P9 seule, puis déplacée : la planche d’aujourd’hui n’est pas libérée sans le dire', () => {
    const [r] = lire([occ('a', '2027-04-05', '2027-06-07')], [saisie('a', 'arrachage', '2027-05-10', { emplacementIds: ['p9'] })], '2027-05-20');
    expect(r?.arracheeLe).toBeUndefined();
    expect(r === undefined ? null : periodeOccupation(r).au).toBe('2027-06-07');
  });
  it('plantée sur une de ses deux planches seulement : l’autre n’est pas dite plantée', () => {
    const r = lire([occ('a', '2027-04-05', '2027-06-07'), { ...occ('a', '2027-04-05', '2027-06-07'), id: 'a2', emplacementId: 'p2' } as unknown as Occupation], [saisie('a', 'plantation', '2027-04-10')], '2027-05-01');
    expect(r[0]?.reel?.du).toBe('2027-04-10');
    expect(r[1]?.reel).toBeNull();
  });
});
