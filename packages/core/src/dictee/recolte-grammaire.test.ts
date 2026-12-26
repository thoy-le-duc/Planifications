import { describe, expect, it } from 'vitest';
import { comprendreRecolte, type ObjetRecolte } from './recolte-grammaire.ts';

const NOMS = { zones: ['E1', 'Jardin', 'Serre 1', 'Tunnel 2'], especes: ['Tomate', 'Radis', 'Carotte', 'Salade'], varietes: [{ nom: 'Capriccio', espece: 'Tomate' }] };
const lire = (t: string) => comprendreRecolte(t, NOMS);
const enClair = (o: ObjetRecolte): string => [o.quantite, o.unite, o.espece, o.variete, o.zone, o.numeros?.join('+'), o.cote && `${String(o.cote.nombre)} ${o.cote.cote}`, o.jour === null ? null : 'jour'].filter((x) => x != null).join(' ');
const dits = (t: string): readonly string[] | null => lire(t)?.objets.map(enClair) ?? null;

describe('T183b : la grammaire des récoltes', () => {
  it.each([
    ['récolté 3 kilos de tomates en E1 planche 1 hier', ['3 kg Tomate E1 1 jour']],
    ['tomates E1 12 kilos', ['12 kg Tomate E1']],
    ['récolté 30 salades au jardin', ['30 Salade Jardin']],
    ['planches 1, 2 et 3, 5 kilos de tomates', ['5 kg Tomate 1+2+3']],
    ['lundi 12 bottes de radis', ['12 botte Radis jour']],
    ['4 kilos de tomates sur P1 et P2', ['4 kg Tomate 1+2']],
    ['ramassé 4 kilos de tomates Capriccio sur les 2 planches de droite', ['4 kg Tomate Capriccio 2 droite']],
    ['hier 6 kilos de carottes et 9 kilos de tomates', ['6 kg Carotte jour', '9 kg Tomate jour']],
    ['5 kilos de tomates en E1 planche 1 et 3 kilos planche 2', ['5 kg Tomate E1 1', '3 kg Tomate E1 2']],
    ['hier 20 kilos de tomates et ce matin 25', ['20 kg Tomate jour', '25 kg Tomate jour']],
    ['au jardin, 6 kilos de carottes, 12 pièces de salades', ['6 kg Carotte Jardin', '12 piece Salade Jardin']],
    ['récolté des tomates', ['Tomate']],
  ])('« %s »', (phrase, attendu) => {
    expect(dits(phrase)).toEqual(attendu);
  });

  it.each([
    'jeté 5 kilos de tomates', 'environ 5 kilos de tomates', 'plus de 5 kilos de tomates', 'j’ai plus récolté 5 kilos de tomates', '5 à 6 kilos de tomates', '3 kilos 50 de tomates', '12, non, 15 kilos de tomates', 'une trentaine de salades', '10 kilos de tomates et de radis',
    '10 kilos de tomates ou de radis', '5 kilos de tomates en E1 sauf la planche 2', '5 kilos de tomates en E1 et au jardin', 'lundi et mardi 5 kilos de tomates', 'cette semaine 5 kilos de tomates', 'j’ai 5 kilos de tomates', '5 kilos dans les tomates', 'serre 1 500 grammes de tomates', '5 kilos de tomates, 12 kilos', 'récolté 0 kilo de tomates',
    'récolté 5 kilos de tomates ?', 'on récolte 5 kilos de tomates', 'cueillir', 'coupé les tomates', 'en E1 planche 1, 5 kilos de tomates et 3 bottes de radis', '5 kilos de tomates, planche 1, 3 bottes de radis',
  ])('« %s » : pas compris, ou de deux façons', (phrase) => {
    expect(lire(phrase)).toBeNull();
  });

  it('« récolte » et « récolter » : compris, mais « C’est fait ? »', () => {
    expect([lire('récolter 5 kilos de tomates')?.incertain, lire('récolte 5 kilos de tomates')?.incertain, lire('récolte de tomates : 5 kilos')?.incertain, lire('j’ai recolte 5 kilos de tomates')?.incertain]).toEqual([true, true, false, false]);
  });

  it('un seul jour dit au milieu : on ne sait pas s’il vaut pour les deux', () => {
    expect(lire('5 kilos de tomates hier et 3 kilos de carottes')).toMatchObject({ jours: 1, objets: [{ jour: {} }, { jour: null }] });
    expect(lire('hier 5 kilos de tomates. 3 kilos de carottes')).toMatchObject({ jours: 1, objets: [{ jour: {} }, { jour: null }] });
    expect(lire('5 kilos de tomates et ramassé 3 kilos de carottes hier')).toMatchObject({ jours: 1, objets: [{ jour: null }, { jour: {} }] });
  });
});
