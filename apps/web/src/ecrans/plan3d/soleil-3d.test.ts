/**
 * T100 — ce que la vue 3D demande au soleil : l'instant montré (« Maintenant » ou curseur d'heure), le libellé du curseur,
 * le lieu de la ferme, et le repère de la lumière (plus de redessin si la lumière ne change pas).
 */
import { describe, expect, it } from 'vitest';
import { cleLumiere, instantAffiche, lieuDeLaFerme, libelleHeure, QUARTS_PAR_JOUR } from './soleil-3d.ts';

describe('curseur d’heure', () => {
  it('de 0 h à 24 h par pas de 15 minutes : 96 pas', () => {
    expect(QUARTS_PAR_JOUR).toBe(96);
  });

  it('libellé : « 6 h 00 », « 12 h 15 », « 24 h 00 »', () => {
    expect(libelleHeure(0)).toBe('0 h 00');
    expect(libelleHeure(24)).toBe('6 h 00');
    expect(libelleHeure(49)).toBe('12 h 15');
    expect(libelleHeure(96)).toBe('24 h 00');
  });
});

describe('instantAffiche', () => {
  it('« Maintenant » : l’instant réel', () => {
    expect(instantAffiche({ mode: 'maintenant', maintenantMs: 123_456_000 })).toBe(123_456_000);
  });

  it('curseur : l’heure de Paris du lundi de la semaine montrée (été : 12 h = 10 h UTC)', () => {
    expect(instantAffiche({ mode: 'curseur', lundi: '2026-07-13', quarts: 48 })).toBe(Date.parse('2026-07-13T10:00:00Z'));
  });

  it('curseur : la même heure d’un jour à l’autre, d’une semaine à l’autre, y compris à travers le changement d’heure', () => {
    expect(instantAffiche({ mode: 'curseur', lundi: '2026-03-23', quarts: 24 })).toBe(Date.parse('2026-03-23T05:00:00Z'));
    expect(instantAffiche({ mode: 'curseur', lundi: '2026-03-30', quarts: 24 })).toBe(Date.parse('2026-03-30T04:00:00Z'));
  });
});

describe('lieuDeLaFerme', () => {
  const DEFAUT = lieuDeLaFerme(null);
  it('l’origine du plan d’abord, puis la position de la ferme, puis un lieu par défaut en France', () => {
    expect(lieuDeLaFerme({ origine: { latitude: 44, longitude: 1.5 }, position: { latitude: 10, longitude: 10 } })).toEqual({ latitude: 44, longitude: 1.5 });
    expect(lieuDeLaFerme({ origine: null, position: { latitude: 43.5, longitude: 1.2 } })).toEqual({ latitude: 43.5, longitude: 1.2 });
    expect(lieuDeLaFerme({ origine: null, position: null })).toEqual(DEFAUT);
    expect(DEFAUT.latitude).toBeGreaterThan(41);
    expect(DEFAUT.latitude).toBeLessThan(51.5);
  });
});

describe('cleLumiere', () => {
  it('deux instants dont la lumière est la même donnent la même clé (aucun redessin), sinon une clé différente', () => {
    const lieu = { latitude: 44, longitude: 1.5 };
    const nuit1 = cleLumiere(lieu, Date.parse('2026-12-17T22:00:00Z'));
    const nuit2 = cleLumiere(lieu, Date.parse('2026-12-17T22:01:00Z'));
    const midi = cleLumiere(lieu, Date.parse('2026-12-17T11:00:00Z'));
    expect(nuit1).toBe(nuit2);
    expect(midi).not.toBe(nuit1);
  });
});
