/**
 * T120 — le temps en mois dans la 3D : libellé « avril 2027 · S15 », aller à un mois, passer la
 * dernière semaine d'une saison (31 décembre, année à 53 semaines, saison absente).
 */
import { describe, expect, it } from 'vitest';
import type { SaisonPlan } from '../plan/calculs.ts';
import { allerAuMois, bornesDuMois, indexDuLundi, libelleTemps, moisDeSemaine, moisDesSaisons, periodeDuMois, semaineVoisine } from './temps.ts';

const saison = (nom: string): SaisonPlan => ({ id: `id-${nom}`, nom, debut: `${nom}-01-01`, fin: `${nom}-12-31` });
const SAISONS = [saison('2027'), saison('2026')];
/** Les lundis d'une saison d'année civile, comme le plan (la première semaine peut commencer l'année d'avant). */
function lundis(premier: string, nombre: number): string[] {
  const [a, m, j] = premier.split('-').map(Number);
  return Array.from({ length: nombre }, (_, i) => new Date(Date.UTC(a ?? 0, (m ?? 1) - 1, (j ?? 1) + 7 * i)).toISOString().slice(0, 10));
}
const L2026 = lundis('2025-12-29', 53);
const L2027 = lundis('2026-12-28', 53);

describe('libellé en mois', () => {
  it('« avril 2027 · S15 » ; le mois d’une semaine est celui de son jeudi', () => {
    expect(libelleTemps('2027-04-12', 'S15')).toBe('avril 2027 · S15');
    expect(moisDeSemaine('2027-03-29')).toBe('2027-04');
  });

  it('semaine 53 à cheval sur le 31 décembre : décembre 2026', () => {
    expect(L2026.at(-1)).toBe('2026-12-28');
    expect(libelleTemps('2026-12-28', 'S53')).toBe('décembre 2026 · S53');
    expect(libelleTemps('2027-01-04', 'S01')).toBe('janvier 2027 · S01');
  });

  it('les bornes d’un mois, février bissextile compris', () => {
    expect(bornesDuMois('2027-04')).toEqual({ du: '2027-04-01', au: '2027-04-30' });
    expect(bornesDuMois('2028-02')).toEqual({ du: '2028-02-01', au: '2028-02-29' });
    expect(bornesDuMois('2026-12')).toEqual({ du: '2026-12-01', au: '2026-12-31' });
  });
});

describe('une semaine appartient au mois de son jeudi, liste comprise', () => {
  it('avril 2027 : du lundi 29 mars au dimanche 2 mai', () => {
    expect(periodeDuMois('2027-04')).toEqual({ du: '2027-03-29', au: '2027-05-02' });
  });

  it('décembre 2026 : jusqu’au 3 janvier, fin de la semaine 53', () => {
    expect(periodeDuMois('2026-12')).toEqual({ du: '2026-11-30', au: '2027-01-03' });
    expect(periodeDuMois('2027-01')).toEqual({ du: '2027-01-04', au: '2027-01-31' });
  });
});

describe('saisons non jointives (mars à octobre)', () => {
  const ete = (nom: string): SaisonPlan => ({ id: `id-${nom}`, nom, debut: `${nom}-03-01`, fin: `${nom}-10-31` });
  const ETES = [ete('2026'), ete('2027')];
  const E2026 = lundis('2026-02-23', 36);
  const E2027 = lundis('2027-03-01', 35);

  it('la flèche va à la saison suivante, ou à la fin de la précédente', () => {
    expect(semaineVoisine(ETES, 'id-2026', E2026, E2026.length - 1, 1)).toEqual({ sorte: 'semaine', saisonId: 'id-2027', lundi: '2027-03-01' });
    expect(semaineVoisine(ETES, 'id-2027', E2027, 0, -1)).toEqual({ sorte: 'semaine', saisonId: 'id-2026', lundi: E2026.at(-1) });
  });

  it('après la dernière, l’année qui n’a pas encore de saison', () => {
    expect(semaineVoisine(ETES, 'id-2027', E2027, E2027.length - 1, 1)).toEqual({ sorte: 'absente', annee: '2028' });
    expect(semaineVoisine(ETES, 'id-2026', E2026, 0, -1)).toEqual({ sorte: 'absente', annee: '2025' });
  });
});

describe('passer d’une semaine à l’autre, et d’une saison à l’autre', () => {
  it('dans la saison : la semaine d’à côté', () => {
    expect(semaineVoisine(SAISONS, 'id-2026', L2026, 10, 1)).toEqual({ sorte: 'semaine', saisonId: 'id-2026', lundi: L2026[11] });
  });

  it('après la S53 de 2026, la saison 2027 à la semaine qui suit (pas la même semaine deux fois)', () => {
    expect(semaineVoisine(SAISONS, 'id-2026', L2026, 52, 1)).toEqual({ sorte: 'semaine', saisonId: 'id-2027', lundi: '2027-01-04' });
  });

  it('avant la première semaine de 2027, la fin de 2026', () => {
    expect(semaineVoisine(SAISONS, 'id-2027', L2027, 0, -1)).toEqual({ sorte: 'semaine', saisonId: 'id-2026', lundi: '2026-12-21' });
  });

  it('saison suivante absente : dit quelle année manque', () => {
    expect(semaineVoisine(SAISONS, 'id-2027', L2027, L2027.length - 1, 1)).toEqual({ sorte: 'absente', annee: '2028' });
    expect(semaineVoisine(SAISONS, 'id-2026', L2026, 0, -1)).toEqual({ sorte: 'absente', annee: '2025' });
  });

  it('l’indice d’un lundi dans la saison ouverte ; hors de la saison, la semaine la plus proche', () => {
    expect(indexDuLundi(L2027, '2027-04-12')).toBe(15);
    expect(indexDuLundi(L2027, '2026-01-05')).toBe(0);
    expect(indexDuLundi(L2027, '2029-01-01')).toBe(52);
  });
});

describe('aller à un mois', () => {
  it('les mois des saisons, dans l’ordre, sans doublon', () => {
    const mois = moisDesSaisons(SAISONS);
    expect(mois).toHaveLength(24);
    expect(mois[0]).toBe('2026-01');
    expect(mois.at(-1)).toBe('2027-12');
  });

  it('avril 2027 depuis décembre 2026 : la saison 2027, à sa première semaine d’avril', () => {
    expect(allerAuMois(SAISONS, 'id-2026', '2027-04')).toEqual({ saisonId: 'id-2027', lundi: '2027-03-29' });
  });

  it('un mois sans saison : rien', () => {
    expect(allerAuMois(SAISONS, 'id-2026', '2028-04')).toBeNull();
  });
});
