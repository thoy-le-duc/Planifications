/**
 * Tests d'acceptation T146 (règle 4) — la récolte saisie se voit : juste après une cueillette les
 * fruits mûrs ont disparu (des verts et des fleurs restent), ils rougissent de nouveau en quelques
 * jours. Fraisier : début de récolte le 1er juin, fin le 31 juillet 2027.
 */
import { describe, expect, it } from 'vitest';
import { bornesCueillies, jourDeCueillette, JOURS_POUR_ROUGIR, recolteCueillie } from './cueillette.ts';
import { recolteA, type EtatRecolte } from './recolte.ts';
import type { DateCalendaire } from '../dates/index.ts';

const d = (s: string): DateCalendaire => s as DateCalendaire;
const repere = (j: string) => ({ prevue: d(j), reelle: null });
const dates = { miseEnPlace: repere('2027-03-01'), debutRecolte: repere('2027-06-01'), finRecolte: repere('2027-07-31'), arrachage: repere('2027-08-15') };
const etatAu = (j: DateCalendaire): EtatRecolte => recolteA(dates, j);
/** La semaine du lundi 7 juin 2027, vue le jour `aujourdhui`. */
const vu = (cueillettes: string[], aujourdhui: string, lundi = '2027-06-07', rougit = true): EtatRecolte => recolteCueillie(etatAu, cueillettes.map(d), d(lundi), d(aujourdhui), rougit);

describe('T146 : le jour auquel on regarde les fruits', () => {
  it('la semaine en cours : aujourd’hui ; une autre semaine : son dimanche', () => {
    expect(jourDeCueillette(d('2027-06-07'), d('2027-06-10'))).toBe('2027-06-10');
    expect(jourDeCueillette(d('2027-06-07'), d('2027-06-07'))).toBe('2027-06-07');
    expect(jourDeCueillette(d('2027-06-07'), d('2027-06-25'))).toBe('2027-06-13');
    expect(jourDeCueillette(d('2027-06-07'), d('2027-05-02'))).toBe('2027-06-13');
  });
});

describe('T146 : avant et après une cueillette', () => {
  it('sans saisie : rien ne change', () => {
    expect(vu([], '2027-06-10')).toEqual({ phase: 'a-recolter', maturite: 1 });
  });

  it('la veille de la cueillette : les fruits sont rouges', () => {
    expect(vu(['2027-06-10'], '2027-06-09')).toEqual({ phase: 'a-recolter', maturite: 1 });
  });

  it('le jour même : plus aucun fruit mûr, des verts et des fleurs', () => {
    expect(vu(['2027-06-10'], '2027-06-10')).toEqual({ phase: 'fruits-en-formation', maturite: 0, apresCueillette: true });
  });

  it('le lendemain : ils commencent à rougir', () => {
    expect(vu(['2027-06-10'], '2027-06-11')).toEqual({ phase: 'fruits-en-formation', maturite: 1 / JOURS_POUR_ROUGIR, apresCueillette: true });
  });

  it('quatre jours après : de nouveau rouges', () => {
    expect(JOURS_POUR_ROUGIR).toBe(4);
    expect(vu(['2027-06-07'], '2027-06-11')).toEqual({ phase: 'a-recolter', maturite: 1 });
    expect(vu(['2027-06-07'], '2027-06-10').phase).toBe('fruits-en-formation');
  });

  it('plusieurs cueillettes : la dernière à ce jour compte', () => {
    const passages = ['2027-06-03', '2027-06-09', '2027-06-07'];
    expect(vu(passages, '2027-06-10')).toEqual({ phase: 'fruits-en-formation', maturite: 0.25, apresCueillette: true });
    expect(vu(passages, '2027-06-08')).toEqual({ phase: 'fruits-en-formation', maturite: 0.25, apresCueillette: true });
  });

  it('une semaine passée se voit à son dimanche', () => {
    expect(vu(['2027-06-12'], '2027-06-25').maturite).toBe(0.25);
    expect(vu(['2027-06-07'], '2027-06-25').phase).toBe('a-recolter');
  });

  it('première cueillette de la saison saisie un jeudi : le lundi, encore en formation, le jeudi prime', () => {
    const tot = { ...dates, debutRecolte: { prevue: d('2027-06-01'), reelle: d('2027-06-10') } };
    expect(recolteCueillie((j) => recolteA(tot, j), [d('2027-06-10')], d('2027-06-07'), d('2027-06-10'), true)).toEqual({ phase: 'fruits-en-formation', maturite: 0, apresCueillette: true });
  });

  it('une culture qui ne rougit pas (autre que la fraise) garde sa phase ; une récolte finie reste finie', () => {
    expect(vu(['2027-06-10'], '2027-06-10', '2027-06-07', false)).toEqual({ phase: 'a-recolter', maturite: 1 });
    expect(vu(['2027-06-10'], '2027-09-02', '2027-08-30')).toEqual({ phase: 'aucune', maturite: 0 });
  });
});

describe('T146 (relecture) : les récoltes réelles bornent la période prévue, sans excès', () => {
  const bornes = (debut: string | null, fin: string | null, cueillettes: string[]) => bornesCueillies(debut === null ? null : d(debut), fin === null ? null : d(fin), cueillettes.map(d));

  it('sans récolte : les dates prévues', () => {
    expect(bornes('2027-06-01', '2027-07-31', [])).toEqual({ debut: '2027-06-01', fin: '2027-07-31' });
  });

  it('une première récolte en avance avance le début, de 28 jours au plus', () => {
    expect(bornes('2027-06-01', '2027-07-31', ['2027-05-20']).debut).toBe('2027-05-20');
    expect(bornes('2027-06-01', '2027-07-31', ['2027-01-15']).debut).toBe('2027-05-04');
  });

  it('une première récolte tardive (ou saisie tard) ne recule jamais le début', () => {
    expect(bornes('2027-06-01', '2027-07-31', ['2027-06-21']).debut).toBe('2027-06-01');
  });

  it('sans début prévu : la première récolte', () => {
    expect(bornes(null, null, ['2027-06-09', '2027-06-03'])).toEqual({ debut: '2027-06-03', fin: null });
  });

  it('récoltée après la fin prévue : rouges jusqu’au dernier jour récolté plus les jours de rougissement, pas au-delà', () => {
    expect(bornes('2027-06-01', '2027-07-31', ['2027-06-10', '2027-08-10']).fin).toBe('2027-08-15');
    expect(bornes('2027-06-01', '2027-07-31', ['2027-07-30']).fin).toBe('2027-07-31');
  });
});
