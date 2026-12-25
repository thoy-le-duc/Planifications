/** T143b — les mots expliqués, le jour lu dans la phrase, et quel produit va où. */
import { describe, expect, it } from 'vitest';
import type { DateCalendaire } from '../dates/index.ts';
import { dateDeLaPhrase, Lecture, lemme, lieuxParProduit, partiesDites } from './index.ts';

const MERCREDI = '2026-09-30' as DateCalendaire;

describe('T143b : ce qui reste inexpliqué', () => {
  const reste = (phrase: string, ...noms: string[]) => {
    const l = new Lecture(phrase);
    for (const n of noms) l.nom(n);
    return l.reste().map((m) => m.texte);
  };
  it('un morceau se montre avec sa liaison, dans les mots de la phrase', () => {
    expect(reste('traité les tomates au savon et au Success 4', 'tomate', 'Success 4')).toEqual(['au savon']);
    expect(reste('Success 4 sur les fraisiers et les poireaux', 'Success 4', 'Fraise')).toEqual(['et les poireaux']);
    expect(reste('Success 4, plus un mouillant, tomates', 'Success 4', 'Tomate')).toEqual(['plus un mouillant']);
    expect(reste('bonjour, j’ai traité les pieds de tomate au Success 4, merci', 'Success 4', 'Tomate')).toEqual([]);
  });
  it.each([['fraisiers', 'fraise'], ['tomates', 'tomate'], ['poiriers', 'poire'], ['kiwis', 'kiwi']])('%s → %s', (mot, attendu) => {
    expect(lemme(mot)).toBe(attendu);
  });
  it('« sauf », « environ », « moitié », « ou » ne sont jamais vides de sens', () => {
    for (const mot of ['sauf', 'environ', 'moitié', 'ou', 'pas', 'max', 'délai', 'plus']) expect(reste(mot), mot).toEqual([mot]);
  });
  it('le geste d’un mot : le verbe d’avant, sinon celui d’après', () => {
    const p = 'les fraises traitées puis récolté 5 kilos';
    const l = new Lecture(p);
    expect([l.gesteA(p.indexOf('fraises')), l.gesteA(p.indexOf('5'))]).toEqual(['traiter', 'recolter']);
  });
});

describe('T143b : le jour, lu par le code (mercredi 30 septembre)', () => {
  it.each<[string, string, string | null, boolean]>([
    ['traité les tomates', '2026-09-30', null, false], ['avant-hier', '2026-09-28', null, false], ['ce matin', '2026-09-30', null, false], ['hier soir', '2026-09-29', null, false],
    ['j’ai traité lundi', '2026-09-28', null, false], ['j’ai traité lundi dernier', '2026-09-28', 'date_ambigue', false], ['lundi, les tomates', '2026-09-28', 'date_ambigue', false], ['traité le 25 septembre', '2026-09-25', null, false], ['traité le 12', '2026-09-12', null, false],
    ['traité il y a huit jours', '2026-09-23', null, false], ['traité vendredi 25', '2026-09-25', null, false], ['traité hier et avant-hier', '2026-09-30', 'date_ambigue', false], ['traité cette semaine', '2026-09-30', null, false],
    ['traité à 8 heures ce matin', '2026-09-30', null, false], ['j’ai fini de traiter ce matin', '2026-09-30', null, false],
  ])('« %s » : %s %s', (phrase, date, probleme, pasFait) => {
    const d = dateDeLaPhrase(phrase, MERCREDI);
    expect([d.probleme === 'date_ambigue' ? date : d.date, d.probleme, d.pasFait]).toEqual([date, probleme, pasFait]);
  });
  it.each(['demain je traite', 'il faut traiter', 'il faudra traiter', 'je n’ai pas traité', 'on n’a jamais traité', 'je vais traiter', 'je traiterai lundi', 'je dois traiter', 'penser à traiter', 'je traite les tomates', 'traité demain', 'à traiter'])('« %s » : pas fait', (phrase) => {
    expect(dateDeLaPhrase(phrase, MERCREDI).pasFait).toBe(true);
  });
  it('« 2 kilos » et « planche 3 » ne sont pas des dates', () => {
    expect(dateDeLaPhrase('traité la planche 3, 2 kilos', MERCREDI)).toMatchObject({ date: '2026-09-30', quand: null });
  });
});

describe('T143b : quel produit va où', () => {
  const lire = (...m: [string, 'produit' | 'lieu'][]) => Object.fromEntries(lieuxParProduit(m.map(([cle, sorte], debut) => ({ cle, sorte, debut }))));
  it('par paires quand la phrase alterne ; tout pour tous sinon', () => {
    expect(lire(['P1', 'lieu'], ['S', 'produit'], ['P2', 'lieu'], ['B', 'produit'])).toEqual({ S: ['P1'], B: ['P2'] });
    expect(lire(['S', 'produit'], ['P1', 'lieu'], ['B', 'produit'], ['P2', 'lieu'])).toEqual({ S: ['P1'], B: ['P2'] });
    expect(lire(['S', 'produit'], ['B', 'produit'], ['P1', 'lieu'], ['P2', 'lieu'])).toEqual({});
    expect(lire(['E1', 'lieu'], ['S', 'produit'], ['P1', 'lieu'], ['B', 'produit'], ['P2', 'lieu'])).toEqual({ S: ['E1', 'P1'], B: ['P1', 'P2'] });
  });
});

it('T143b : longueurs et fractions', () => {
  expect(['15 mètres de long', 'sur la moitié', 'un tiers des tomates', '500 mètres carrés', '500 m²', '20 m'].map((p) => partiesDites(p).map((x) => x.texte))).toEqual([['15 mètres de long'], ['sur la moitié'], ['un tiers'], [], [], ['20 m']]);
});
