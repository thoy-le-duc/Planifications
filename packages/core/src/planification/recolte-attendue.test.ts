/** T168 — récolte attendue d'une série : rendement × mètres ou × plants, d'après son instantané. Jamais zéro ni une valeur inventée. */
import { describe, expect, it } from 'vitest';
import { attenduDeSerie, enEnviron, metresDeSerie, propositionRendement, recolteAttendue, recolteSurPrevu } from './recolte-attendue.ts';
import { quantiteEtonnante, rendementPerenne } from '../saisies/quantite-etonnante.ts';

const parMetre = (quantite: number) => ({ par: 'metre' as const, quantite, unite: 'kg' as const });
const parPlant = (quantite: number) => ({ par: 'plant' as const, quantite, unite: 'kg' as const });
const DENSITE = { facon: 'ecartement', rangsParPlanche: 2, ecartementSurRangCm: 50 };
const instantane = (rendementAttendu: unknown, plus: object = {}) => ({ mode: 'plant_achete', densite: DENSITE, margeSecurite: 10, rendementAttendu, ...plus });

describe('recolteAttendue', () => {
  it('3 kg/m sur 50 m : 150 kg', () => {
    expect(recolteAttendue(parMetre(3), 50, null)).toEqual({ quantite: 150, unite: 'kg' });
  });
  it('3 kg/plant pour 60 plants : 180 kg', () => {
    expect(recolteAttendue(parPlant(3), null, 60)).toEqual({ quantite: 180, unite: 'kg' });
  });
  it('en entiers : 0,1 kg/m sur 3 m fait 0,3 kg', () => {
    expect(recolteAttendue(parMetre(0.1), 3, null)?.quantite).toBe(0.3);
  });
  it('rendement absent, mètres ou plants manquants : rien, jamais zéro', () => {
    expect(recolteAttendue(null, 50, 60)).toBeNull();
    expect(recolteAttendue(parMetre(3), null, 60)).toBeNull();
    expect(recolteAttendue(parPlant(3), 50, null)).toBeNull();
    expect(recolteAttendue(parMetre(3), 0, null)).toBeNull();
  });
});

describe('attenduDeSerie (instantané)', () => {
  it('par mètre', () => {
    expect(attenduDeSerie({ parametres: instantane(parMetre(3)), metres: 50, nombrePlants: null }).attendu).toEqual({ quantite: 150, unite: 'kg' });
  });
  it('par plant, plants portés par la série : 60 plants, 180 kg', () => {
    expect(attenduDeSerie({ parametres: instantane(parPlant(3)), metres: null, nombrePlants: 60 }).attendu?.quantite).toBe(180);
  });
  it('par plant sur planches : les plants viennent de la densité (2 rangs, 50 cm, 15 m : 60 plants)', () => {
    const a = attenduDeSerie({ parametres: instantane(parPlant(3)), metres: 15, nombrePlants: null });
    expect(a.plants).toBe(60);
    expect(a.attendu?.quantite).toBe(180);
  });
  it('les plants dits à la plantation passent avant la densité, sans ceux restés sans place', () => {
    const p = instantane(parPlant(3), { plantsNotes: { nombre: 50, sansPlace: 10 } });
    expect(attenduDeSerie({ parametres: p, metres: 15, nombrePlants: null }).attendu?.quantite).toBe(120);
  });
  it('semis à la volée : aucun nombre de plants inventé', () => {
    const p = { mode: 'semis_direct', densite: { facon: 'volee', largeurSemeeCm: 80, doseGParM2: 2 }, rendementAttendu: parPlant(3) };
    const a = attenduDeSerie({ parametres: p, metres: 15, nombrePlants: null });
    expect(a.plants).toBeNull();
    expect(a.attendu).toBeNull();
  });
  it('rendement absent ou illisible : aucun', () => {
    for (const r of [null, undefined, { par: 'metre', quantite: 0, unite: 'kg' }, { par: 'metre', quantite: 3, unite: 'caisse' }, 'x']) {
      expect(attenduDeSerie({ parametres: instantane(r), metres: 50, nombrePlants: null })).toMatchObject({ rendement: null, attendu: null });
    }
    expect(attenduDeSerie({ parametres: 'x', metres: 50, nombrePlants: null }).attendu).toBeNull();
  });
});

describe('une seule règle avec la question de T162', () => {
  it('le seuil de la question part du même attendu', () => {
    const ref = { rendement: parMetre(3), metres: 30, plants: null, recoltes: [] };
    expect(recolteAttendue(ref.rendement, ref.metres, ref.plants)?.quantite).toBe(90);
    expect(quantiteEtonnante({ quantite: 271, unite: 'kg' }, ref)).toMatchObject({ attendu: 90 });
  });
});

describe('enEnviron', () => {
  it('arrondit et dit « environ »', () => {
    expect(enEnviron(150.4, 'kg')).toBe('environ 150 kg');
    expect(enEnviron(9.34, 'kg')).toBe('environ 9,3 kg');
    expect(enEnviron(120, 'botte')).toBe('environ 120 bottes');
    expect(enEnviron(0.3, 'kg')).toBe('environ 0,3 kg');
  });
});

describe('pérenne : le rendement réglé dans l’itinéraire', () => {
  const itineraire = (parametres: unknown, deLaFerme = true) => ({ deLaFerme, varieteId: null, parametres });
  it('sans paramètres de pérenne, un rendement par plant de l’itinéraire vaut par an', () => {
    expect(rendementPerenne([itineraire(instantane(parPlant(3)))], null)).toEqual(parPlant(3));
  });
  it('un rendement au mètre ne vaut pas pour une plantation ; deux qui divergent : aucun', () => {
    expect(rendementPerenne([itineraire(instantane(parMetre(3)))], null)).toBeNull();
    expect(rendementPerenne([itineraire(instantane(parPlant(3))), itineraire(instantane(parPlant(4)))], null)).toBeNull();
  });
});

describe('récolté sur prévu', () => {
  const kg = (quantite: number) => ({ quantite, unite: 'kg' as const });
  const bottes = (quantite: number) => ({ quantite, unite: 'botte' as const });
  it('« 580 kg sur environ 450 kg » : deux séries prévues, les récoltes additionnées en centièmes', () => {
    expect(recolteSurPrevu([kg(500), kg(79.9), kg(0.1)], [kg(200), kg(250)])).toEqual(['580 kg sur environ 450 kg']);
  });
  it('unités différentes jamais additionnées', () => {
    expect(recolteSurPrevu([kg(100), bottes(12)], [kg(90)])).toEqual(['100 kg sur environ 90 kg', '12 bottes']);
    expect(recolteSurPrevu([bottes(12)], [kg(90)])).toEqual(['rien de noté sur environ 90 kg', '12 bottes']);
  });
  it('sans prévu : le récolté seul ; rien de rien : aucune ligne', () => {
    expect(recolteSurPrevu([kg(12)], [])).toEqual(['12 kg']);
    expect(recolteSurPrevu([], [])).toEqual([]);
  });
});

describe('proposition en fin de culture', () => {
  const metre = parMetre(3);
  const obtenu = (quantite: number, unite: 'kg' | 'botte' = 'kg') => propositionRendement({ rendement: metre, metres: 30, plants: null, recoltes: [{ quantite, unite }] });
  it('117 kg sur 30 m pour 3 kg/m prévus : garder 3,9 kg/m', () => {
    expect(obtenu(117)).toEqual({ par: 'metre', quantite: 3.9, unite: 'kg' });
  });
  it('pas d’écart, rien de récolté, autre unité ou sans rendement : aucune proposition', () => {
    expect(obtenu(90)).toBeNull();
    expect(obtenu(90.5)).toBeNull();
    expect(obtenu(50, 'botte')).toBeNull();
    expect(propositionRendement({ rendement: metre, metres: 30, plants: null, recoltes: [] })).toBeNull();
    expect(propositionRendement({ rendement: null, metres: 30, plants: null, recoltes: [{ quantite: 5, unite: 'kg' }] })).toBeNull();
  });
});

describe('mètres d’une série : ceux occupés à un même moment', () => {
  const o = (du: string, au: string | null, metres = 30) => ({ metres, du, au });
  it('deux planches en même temps : 60 m', () => {
    expect(metresDeSerie([o('2027-04-01', '2027-07-01'), o('2027-04-01', '2027-07-01')], null)).toBe(60);
  });
  it('déplacée le 1er juin (l’ancienne libérée ce jour-là) : 30 m, pas 60', () => {
    expect(metresDeSerie([o('2027-04-01', '2027-06-01'), o('2027-06-01', '2027-07-01')], null)).toBe(30);
  });
  it('recouvrement à des dates différentes, sans longueur de série : on ne sait pas', () => {
    expect(metresDeSerie([o('2027-04-01', '2027-07-01'), o('2027-06-01', '2027-07-01')], null)).toBeNull();
  });
  it('la longueur de la série borne toujours', () => {
    expect(metresDeSerie([o('2027-04-01', '2027-07-01'), o('2027-06-01', '2027-07-01')], 30)).toBe(30);
    expect(metresDeSerie([], 30)).toBe(30);
    expect(metresDeSerie([], null)).toBeNull();
  });
});

describe('proposition : plusieurs unités récoltées', () => {
  it('100 kg et 20 bottes : rien n’est proposé, le chiffre serait faux', () => {
    const recoltes = [{ quantite: 100, unite: 'kg' as const }, { quantite: 20, unite: 'botte' as const }];
    expect(propositionRendement({ rendement: parMetre(3), metres: 30, plants: null, recoltes })).toBeNull();
  });
});
