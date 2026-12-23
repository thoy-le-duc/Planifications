/**
 * T122a (relecture) — une planche partagée : seule la partie cultivée se peuple, et deux cultures ensemble se voient toutes les deux.
 * La place vient de l'occupation (mètres ou pains, position si elle est saisie) ; sans position, un ordre stable. Pur.
 */
import type { DateCalendaire } from '@planif/core';
import { profilParDefaut } from '@planif/core/croissance';
import { describe, expect, it } from 'vitest';
import type { CultureLue, CulturesLues, PlaceLue } from './donnees-plants.ts';
import { partagesDeLaSemaine, segmentDe } from './partages.ts';
import type { Scene, VolumeScene } from './scene.ts';

const d = (s: string): DateCalendaire => s as DateCalendaire;
const volume = (autres: Partial<VolumeScene> = {}): VolumeScene => ({ id: 'p', code: 'P', zoneId: 'z', x: 0, z: 0, longueur: 30, largeur: 1, hauteur: 0.3, angle: 0, placee: true, couleur: '#2E7D32', cleFamille: null, culture: 'x', occupationId: 'a', ...autres });
const culture = (espece: string, du: string, au: string, place?: PlaceLue): CultureLue => ({
  espece,
  profil: profilParDefaut(espece).profil,
  ecartementM: 0.3,
  annuelle: { miseEnPlace: { prevue: d(du), reelle: null }, debutRecolte: { prevue: null, reelle: null }, finRecolte: { prevue: null, reelle: null }, arrachage: { prevue: d(au), reelle: null } },
  perenne: null,
  ...(place === undefined ? {} : { place }),
});
function parts(cultures: Record<string, CultureLue>, jour: string, v: VolumeScene = volume(), pains?: number): [string, number, number][] {
  const lues: CulturesLues = { parOccupation: new Map(Object.entries(cultures)), horsSol: new Set(), ...(pains === undefined ? {} : { pains: new Map([['p', pains]]) }) };
  const scene: Scene = { semaine: 0, libelleSemaine: '', socles: [], volumes: [v], batiments: [] };
  const m = partagesDeLaSemaine({ scene, occupations: new Map([['p', Object.keys(cultures)]]), cultures: lues, jour: d(jour), mode: 'realise' });
  return (m.get('p') ?? []).map((x) => [x.plants.semis?.espece ?? '', Math.round(x.de * 100) / 100, Math.round(x.a * 100) / 100]);
}
const metres = (quantite: number, positionM: number | null = null): PlaceLue => ({ unite: 'longueur', quantite, positionM });

describe('T122a : demi-planche', () => {
  it('une culture sur toute la planche, ou de place inconnue : aucun partage', () => {
    expect(parts({ a: culture('Laitue', '2027-05-01', '2027-08-01', metres(30)) }, '2027-06-07')).toEqual([]);
    expect(parts({ a: culture('Laitue', '2027-05-01', '2027-08-01') }, '2027-06-07')).toEqual([]);
  });

  it('15 m sur 30 : la moitié, depuis le début de la planche ou à sa position', () => {
    expect(parts({ a: culture('Laitue', '2027-05-01', '2027-08-01', metres(15)) }, '2027-06-07')).toEqual([['Laitue', 0, 15]]);
    expect(parts({ a: culture('Laitue', '2027-05-01', '2027-08-01', metres(15, 12)) }, '2027-06-07')).toEqual([['Laitue', 12, 27]]);
  });

  it('une gouttière se compte en pains', () => {
    expect(parts({ a: culture('Fraisier', '2027-05-01', '2027-08-01', { unite: 'pains', quantite: 10, positionM: null }) }, '2027-06-07', volume(), 40)).toEqual([['Fraisier', 0, 7.5]]);
  });
});

describe('T122a : deux cultures sur une planche', () => {
  const deux = { a: culture('Laitue', '2027-05-01', '2027-07-01', metres(15)), b: culture('Radis', '2027-05-20', '2027-08-15', metres(15)) };

  it('elles se voient toutes les deux, bout à bout', () => {
    expect(parts(deux, '2027-06-07')).toEqual([['Laitue', 0, 15], ['Radis', 15, 30]]);
  });

  it('l’ordre ne dépend ni de la culture que la scène montre, ni de l’ordre de lecture', () => {
    expect(parts({ b: deux.b, a: deux.a }, '2027-06-07', volume({ occupationId: 'b' }))).toEqual([['Laitue', 0, 15], ['Radis', 15, 30]]);
  });

  it('l’une arrachée, l’autre ne bouge pas', () => {
    expect(parts(deux, '2027-07-12', volume({ occupationId: 'b' }))).toEqual([['Radis', 15, 30]]);
  });

  it('la suivante prend la place libérée', () => {
    expect(parts({ ...deux, c: culture('Carotte', '2027-07-05', '2027-10-01', metres(15)) }, '2027-07-19', volume({ occupationId: 'b' }))).toEqual([['Carotte', 0, 15], ['Radis', 15, 30]]);
  });

  it('plus de cultures que de place : elles se partagent la planche, aucune ne disparaît', () => {
    expect(parts({ a: culture('Laitue', '2027-05-01', '2027-08-01', metres(30)), b: culture('Radis', '2027-05-10', '2027-08-01', metres(30)) }, '2027-06-07')).toEqual([['Laitue', 0, 15], ['Radis', 15, 30]]);
  });

  it('une succession sans recouvrement n’est pas un partage', () => {
    expect(parts({ a: culture('Laitue', '2027-05-01', '2027-06-09', metres(30)), b: culture('Radis', '2027-06-09', '2027-08-01', metres(30)) }, '2027-06-07')).toEqual([]);
  });
});

describe('T122a : le segment dans la scène', () => {
  it('il part du début de la planche et suit son cap', () => {
    const s = segmentDe(volume({ angle: Math.PI / 2, x: 10, z: 5 }), 0, 10);
    expect([s.x, s.z, s.longueur].map((n) => Math.round(n * 1000) / 1000)).toEqual([10, 15, 10]);
  });
});
