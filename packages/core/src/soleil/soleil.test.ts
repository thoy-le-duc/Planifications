/**
 * T100 — position du soleil, lever et coucher, heure de Paris. Exemples chiffrés du ticket
 * (latitude 44° N, longitude 1,5° E). Tout en UTC, sans fuseau du système.
 */
import { describe, expect, it } from 'vitest';
import { estDateValide, type DateCalendaire } from '../dates/index.ts';
import { decalageParisMinutes, heureParis, instantUtcDepuisParis, leverCoucher, positionSoleil } from './index.ts';

const LAT = 44;
const LON = 1.5;
const MIN = 60_000;

function jour(s: string): DateCalendaire {
  if (!estDateValide(s)) throw new Error(`date invalide ${s}`);
  return s;
}

/** Cherche, minute par minute sur la journée UTC, l'instant où le soleil est le plus haut. */
function midiSolaire(j: string): { instantUtc: number; hauteurDeg: number; azimutDeg: number } {
  const debut = Date.parse(`${j}T00:00:00Z`);
  let meilleur = { instantUtc: debut, hauteurDeg: -90, azimutDeg: 0 };
  for (let m = 0; m < 1440; m += 1) {
    const instantUtc = debut + m * MIN;
    const p = positionSoleil({ latitude: LAT, longitude: LON, instantUtc });
    if (p.hauteurDeg > meilleur.hauteurDeg) meilleur = { instantUtc, ...p };
  }
  return meilleur;
}

describe('positionSoleil', () => {
  it('21 juin 2026, midi solaire : hauteur 69,4° ± 0,5°, azimut 180° ± 1°', () => {
    const m = midiSolaire('2026-06-21');
    expect(Math.abs(m.hauteurDeg - 69.4)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(m.azimutDeg - 180)).toBeLessThanOrEqual(1);
  });

  it('21 décembre 2026, midi solaire : hauteur 22,6° ± 0,5°', () => {
    const m = midiSolaire('2026-12-21');
    expect(Math.abs(m.hauteurDeg - 22.6)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(m.azimutDeg - 180)).toBeLessThanOrEqual(1);
  });

  it('le matin le soleil est à l’est, le soir à l’ouest', () => {
    const matin = positionSoleil({ latitude: LAT, longitude: LON, instantUtc: Date.parse('2026-06-21T06:00:00Z') });
    const soir = positionSoleil({ latitude: LAT, longitude: LON, instantUtc: Date.parse('2026-06-21T18:00:00Z') });
    expect(matin.azimutDeg).toBeGreaterThan(60);
    expect(matin.azimutDeg).toBeLessThan(120);
    expect(soir.azimutDeg).toBeGreaterThan(240);
    expect(soir.azimutDeg).toBeLessThan(300);
  });

  it('à minuit UTC en plein été, le soleil est sous l’horizon', () => {
    const p = positionSoleil({ latitude: LAT, longitude: LON, instantUtc: Date.parse('2026-06-21T00:00:00Z') });
    expect(p.hauteurDeg).toBeLessThan(0);
  });

  it('l’azimut reste dans [0, 360[', () => {
    for (let h = 0; h < 24; h += 1) {
      const { azimutDeg } = positionSoleil({ latitude: LAT, longitude: LON, instantUtc: Date.parse('2026-03-20T00:00:00Z') + h * 3_600_000 });
      expect(azimutDeg).toBeGreaterThanOrEqual(0);
      expect(azimutDeg).toBeLessThan(360);
    }
  });
});

describe('leverCoucher', () => {
  it('durée du jour le 21 juin 2026 : 15 h 26 ± 10 min', () => {
    const r = leverCoucher({ latitude: LAT, longitude: LON, jour: jour('2026-06-21') });
    if (r.sorte !== 'normal') throw new Error('jour normal attendu');
    const minutes = (r.coucherUtc - r.leverUtc) / MIN;
    expect(Math.abs(minutes - (15 * 60 + 26))).toBeLessThanOrEqual(10);
  });

  it('durée du jour le 21 décembre 2026 : 8 h 57 ± 10 min', () => {
    const r = leverCoucher({ latitude: LAT, longitude: LON, jour: jour('2026-12-21') });
    if (r.sorte !== 'normal') throw new Error('jour normal attendu');
    const minutes = (r.coucherUtc - r.leverUtc) / MIN;
    expect(Math.abs(minutes - (8 * 60 + 57))).toBeLessThanOrEqual(10);
  });

  it('à l’équinoxe (20 mars 2026), le lever est à l’est : azimut 90° ± 2°', () => {
    const r = leverCoucher({ latitude: LAT, longitude: LON, jour: jour('2026-03-20') });
    if (r.sorte !== 'normal') throw new Error('jour normal attendu');
    const p = positionSoleil({ latitude: LAT, longitude: LON, instantUtc: r.leverUtc });
    expect(Math.abs(p.azimutDeg - 90)).toBeLessThanOrEqual(2);
    const c = positionSoleil({ latitude: LAT, longitude: LON, instantUtc: r.coucherUtc });
    expect(Math.abs(c.azimutDeg - 270)).toBeLessThanOrEqual(2);
  });

  it('le lever est avant le midi solaire, le coucher après', () => {
    const r = leverCoucher({ latitude: LAT, longitude: LON, jour: jour('2026-06-21') });
    if (r.sorte !== 'normal') throw new Error('jour normal attendu');
    const m = midiSolaire('2026-06-21').instantUtc;
    expect(r.leverUtc).toBeLessThan(m);
    expect(r.coucherUtc).toBeGreaterThan(m);
  });

  it('jour polaire en été et nuit polaire en hiver au-delà du cercle polaire', () => {
    expect(leverCoucher({ latitude: 80, longitude: 15, jour: jour('2026-06-21') }).sorte).toBe('jour_polaire');
    expect(leverCoucher({ latitude: 80, longitude: 15, jour: jour('2026-12-21') }).sorte).toBe('nuit_polaire');
  });
});

describe('heure de Paris (table des changements d’heure, sans fuseau du système)', () => {
  it('passage à l’heure d’été 2026 : dimanche 29 mars à 01:00 UTC', () => {
    expect(decalageParisMinutes(Date.parse('2026-03-29T00:59:00Z'))).toBe(60);
    expect(decalageParisMinutes(Date.parse('2026-03-29T01:00:00Z'))).toBe(120);
  });

  it('retour à l’heure d’hiver 2026 : dimanche 25 octobre à 01:00 UTC', () => {
    expect(decalageParisMinutes(Date.parse('2026-10-25T00:59:00Z'))).toBe(120);
    expect(decalageParisMinutes(Date.parse('2026-10-25T01:00:00Z'))).toBe(60);
  });

  it('plein hiver +1 h, plein été +2 h', () => {
    expect(decalageParisMinutes(Date.parse('2026-01-15T12:00:00Z'))).toBe(60);
    expect(decalageParisMinutes(Date.parse('2026-07-15T12:00:00Z'))).toBe(120);
  });

  it('heureParis donne le jour et les minutes de Paris', () => {
    expect(heureParis(Date.parse('2026-07-15T22:30:00Z'))).toEqual({ jour: '2026-07-16', minutes: 30 });
    expect(heureParis(Date.parse('2026-01-15T11:00:00Z'))).toEqual({ jour: '2026-01-15', minutes: 12 * 60 });
  });

  it('instantUtcDepuisParis : 12 h de Paris vaut 10 h UTC l’été, 11 h UTC l’hiver ; 24 h = minuit du lendemain', () => {
    expect(instantUtcDepuisParis(jour('2026-07-15'), 12 * 60)).toBe(Date.parse('2026-07-15T10:00:00Z'));
    expect(instantUtcDepuisParis(jour('2026-01-15'), 12 * 60)).toBe(Date.parse('2026-01-15T11:00:00Z'));
    expect(instantUtcDepuisParis(jour('2026-01-15'), 24 * 60)).toBe(Date.parse('2026-01-15T23:00:00Z'));
  });
});

describe('calendrier interne (même résultat que le module des dates)', () => {
  it('heureParis retrouve le jour de Paris sur toute l’année 2026 et autour du 29 février 2028', () => {
    for (const [instant, attendu] of [
      ['2026-01-01T00:00:00Z', '2026-01-01'],
      ['2026-12-31T23:30:00Z', '2027-01-01'],
      ['2028-02-28T23:30:00Z', '2028-02-29'],
      ['2028-02-29T23:30:00Z', '2028-03-01'],
      ['2100-02-28T12:00:00Z', '2100-02-28'],
    ] as const) {
      expect(heureParis(Date.parse(instant)).jour).toBe(attendu);
    }
  });
});
