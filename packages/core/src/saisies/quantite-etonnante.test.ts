/**
 * T162 — récolte : une question quand la quantité étonne (docs/backlog/T162-quantite-etonnante.md).
 * Les exemples chiffrés des règles 2 et 3, à la limite exacte.
 */
import { describe, expect, it } from 'vitest';
import { questionQuantite, quantiteEtonnante, rendementPerenne, SEUILS_QUANTITE, type RecolteConnue, type ReferenceQuantite } from '../index.ts';

const kg = (quantite: number, dansLeTotal = true): RecolteConnue => ({ quantite, unite: 'kg', dansLeTotal });
/** 3 kg/m sur 30 m : 90 kg attendus. */
const SERIE: ReferenceQuantite = { rendement: { par: 'metre', quantite: 3, unite: 'kg' }, metres: 30, plants: null, recoltes: [] };
const SANS: ReferenceQuantite = { rendement: null, metres: 30, plants: null, recoltes: [] };
const juger = (quantite: number, ref: ReferenceQuantite, unite: RecolteConnue['unite'] = 'kg') => quantiteEtonnante({ quantite, unite }, ref);

describe('les seuils, en un seul endroit', () => {
  it('3 fois l’attendu, 10 fois la plus grosse', () => {
    expect(SEUILS_QUANTITE).toEqual({ foisAttendu: 3, foisPlusGrosse: 10 });
  });
});

describe('règle 2 : total, saisie comprise, au-delà de 3 fois l’attendu', () => {
  it('3 kg/m sur 30 m : 270 kg rien, 271 kg question', () => {
    expect(juger(270, SERIE)).toBeNull();
    expect(juger(270.01, SERIE)).not.toBeNull();
    expect(juger(271, SERIE)).toEqual({ sorte: 'attendu', total: 271, attendu: 90 });
  });
  it('le total compte les récoltes déjà notées', () => {
    const ref = { ...SERIE, recoltes: [kg(200), kg(60)] };
    expect(juger(10, ref)).toBeNull();
    expect(juger(11, ref)).toEqual({ sorte: 'attendu', total: 271, attendu: 90 });
  });
  it('une récolte hors du total (autre année) n’y entre pas', () => {
    expect(juger(270, { ...SERIE, recoltes: [kg(500, false)] })).toBeNull();
  });
  it('une autre unité n’entre pas dans le total', () => {
    expect(juger(270, { ...SERIE, recoltes: [{ quantite: 500, unite: 'botte', dansLeTotal: true }] })).toBeNull();
  });
  it('par plant : 1,5 kg × 40 plants, 180 kg rien, 180,01 kg question', () => {
    const ref: ReferenceQuantite = { rendement: { par: 'plant', quantite: 1.5, unite: 'kg' }, metres: null, plants: 40, recoltes: [] };
    expect(juger(180, ref)).toBeNull();
    expect(juger(180.01, ref)).toEqual({ sorte: 'attendu', total: 180.01, attendu: 60 });
  });
  it('en centièmes, jamais en virgule flottante : 0,1 + 0,2 + 0,6 fait exactement 3 × 0,3', () => {
    const ref: ReferenceQuantite = { rendement: { par: 'metre', quantite: 0.1, unite: 'kg' }, metres: 3, plants: null, recoltes: [kg(0.1), kg(0.2)] };
    expect(juger(0.6, ref)).toBeNull();
    expect(juger(0.61, ref)).not.toBeNull();
  });
  it('un rendement par mètre sans mètres, ou par plant sans plants : pas utilisable', () => {
    expect(juger(100_000, { ...SERIE, metres: null })).toBeNull();
    expect(juger(100_000, { ...SERIE, rendement: { par: 'plant', quantite: 1, unite: 'kg' }, plants: null })).toBeNull();
  });
});

describe('règle 2 précisée : on demande quand CETTE saisie franchit le seuil', () => {
  /** 90 kg attendus, 275 kg déjà notés, plus grosse cueillette 40 kg. */
  const depassee = { ...SERIE, recoltes: [kg(40), kg(40), kg(40), kg(40), kg(40), kg(40), kg(35)] };
  it('total déjà au-delà : 45 kg rien, 400 kg rien, 401 kg question (règle 3)', () => {
    expect(juger(45, depassee)).toBeNull();
    expect(juger(400, depassee)).toBeNull();
    expect(juger(401, depassee)).toEqual({ sorte: 'record', plusGrosse: 40 });
  });
  it('total d’avant à 270 kg tout juste : la saisie qui franchit demande', () => {
    expect(juger(0.01, { ...SERIE, recoltes: [kg(270)] })).toEqual({ sorte: 'attendu', total: 270.01, attendu: 90 });
  });
  it('franchi par une ligne précédente de la même dictée : règle 3 de même', () => {
    expect(quantiteEtonnante({ quantite: 45, unite: 'kg' }, { ...SERIE, recoltes: [kg(40)] }, [{ quantite: 250, unite: 'kg' }])).toBeNull();
  });
});

describe('règle 3 : sans rendement utilisable, au-delà de 10 fois la plus grosse', () => {
  const ref = { ...SANS, recoltes: [kg(12), kg(3)] };
  it('12 kg au plus : 120 kg rien, 120,01 kg question', () => {
    expect(juger(120, ref)).toBeNull();
    expect(juger(120.01, ref)).toEqual({ sorte: 'record', plusGrosse: 12 });
  });
  it('rendement dans une autre unité : la plus grosse dans l’unité de la saisie', () => {
    const autre: ReferenceQuantite = { ...SERIE, recoltes: [{ quantite: 12, unite: 'botte', dansLeTotal: true }] };
    expect(juger(120, autre, 'botte')).toBeNull();
    expect(juger(121, autre, 'botte')).toEqual({ sorte: 'record', plusGrosse: 12 });
  });
  it('la plus grosse vaut même hors du total (autre année)', () => {
    expect(juger(121, { ...SANS, recoltes: [kg(12, false)] })).toEqual({ sorte: 'record', plusGrosse: 12 });
  });
  it('aucune référence : aucune question', () => {
    expect(juger(100_000, SANS)).toBeNull();
    expect(juger(100_000, { ...SANS, recoltes: [{ quantite: 1, unite: 'piece', dansLeTotal: true }] })).toBeNull();
  });
});

describe('la question', () => {
  it('« 800 kg de carotte sur 30 m : c’est bien ça ? »', () => {
    const e = juger(800, SERIE);
    if (e === null) throw new Error('question attendue');
    const q = questionQuantite({ quantite: 800, unite: 'kg' }, 'Carotte', SERIE, e);
    expect(q.question).toBe('800 kg de carotte sur 30 m : c’est bien ça ?');
    expect(q.detail).toBe('Avec elle, 800 kg récoltés, pour 90 kg attendus.');
  });
  it('élision, nom au singulier (jamais de pluriel inventé) et plants', () => {
    const ref: ReferenceQuantite = { rendement: null, metres: null, plants: 40, recoltes: [kg(1)] };
    const dite = (espece: string) => questionQuantite({ quantite: 20.5, unite: 'kg' }, espece, ref, { sorte: 'record', plusGrosse: 1 }).question;
    expect(dite('Asperge')).toBe('20,5 kg d’asperge sur 40 plants : c’est bien ça ?');
    expect(dite('Chou pointu')).toBe('20,5 kg de chou pointu sur 40 plants : c’est bien ça ?');
    expect(dite('Pomme de terre')).toBe('20,5 kg de pomme de terre sur 40 plants : c’est bien ça ?');
    expect(dite('Chou-fleur')).toBe('20,5 kg de chou-fleur sur 40 plants : c’est bien ça ?');
    expect(dite('Radis')).toBe('20,5 kg de radis sur 40 plants : c’est bien ça ?');
    expect(questionQuantite({ quantite: 200, unite: 'botte' }, 'Radis', SANS, { sorte: 'record', plusGrosse: 12 })).toEqual({
      question: '200 bottes de radis sur 30 m : c’est bien ça ?',
      detail: 'La plus grosse récolte notée jusqu’ici : 12 bottes.',
    });
  });
});

describe('rendement d’une pérenne : celui des itinéraires de son espèce, sans rien inventer', () => {
  const it_ = (deLaFerme: boolean, varieteId: string | null, quantite: number | null) => ({
    deLaFerme,
    varieteId,
    parametres: { perenne: { rendementParPlantParAn: quantite === null ? null : { par: 'plant', quantite, unite: 'kg' } } },
  });
  const attendu = (quantite: number) => ({ par: 'plant', quantite, unite: 'kg' });
  it('la ferme avant la bibliothèque, la variété avant l’espèce', () => {
    expect(rendementPerenne([it_(false, null, 1), it_(true, null, 2), it_(true, 'v', 3), it_(true, 'autre', 9)], 'v')).toEqual(attendu(3));
    expect(rendementPerenne([it_(false, null, 1), it_(true, null, 2)], 'v')).toEqual(attendu(2));
    expect(rendementPerenne([it_(false, null, 1), it_(true, null, null)], null)).toEqual(attendu(1));
  });
  it('deux itinéraires qui ne disent pas pareil, aucun, ou illisible : pas de rendement', () => {
    expect(rendementPerenne([it_(true, null, 1), it_(true, null, 2)], null)).toBeNull();
    expect(rendementPerenne([], null)).toBeNull();
    expect(rendementPerenne([{ deLaFerme: true, varieteId: null, parametres: 'x' }], null)).toBeNull();
  });
});
