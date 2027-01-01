// @vitest-environment happy-dom
/**
 * T183c (et T190) — une plantation ou un semis dicté autour du 1er janvier se range dans la bonne saison et la bonne
 * année, ou se demande : jamais 2026 en silence. Le 1er janvier 2027 est encore dans la semaine 53 de 2026.
 * La saison se juge sur le jour écrit ; la ferme a ses saisons 2026 et 2027.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TablePlantations, type Mots } from './test/table-plantations.ts';

const tables = new Map<string, TablePlantations>();
const JOURS = ['2026-12-31', '2027-01-01', '2027-01-03', '2027-01-04'] as const;
beforeAll(async () => {
  for (const jour of JOURS) tables.set(jour, await TablePlantations.creer(jour));
});
afterAll(() => {
  for (const t of tables.values()) t.b.fermer();
});

const salades = (plus: Mots = {}): Mots => ({ type: 'planter', espece: 'salade', zone: 'Jardin', planches: ['1'], temps: 'passe', ...plus });
const radis = (plus: Mots = {}): Mots => ({ type: 'semer', espece: 'radis', zone: 'E1', planches: ['4'], temps: 'passe', ...plus });
const venir = (quand: string): Mots => ({ temps: 'futur', quand });

function lire(jour: string, phrase: string, modele: Mots) {
  const t = tables.get(jour);
  if (t === undefined) throw new Error(jour);
  return t.lire(phrase, [modele]);
}
const ligne = (quoi: 'salades' | 'radis', date: string, jour: string): string => `${quoi === 'salades' ? 'plantation Salade J-01' : 'semis Radis P4'} ${date <= jour ? 'fait' : 'au plan'} ${date}`;

describe('un tap, dans la saison du jour écrit', () => {
  it.each<[string, string, 'salades' | 'radis', Mots, string]>([
    ['2026-12-31', 'planté des salades au jardin planche 1', 'salades', salades(), '2026-12-31'],
    ['2027-01-01', 'planté des salades au jardin planche 1', 'salades', salades(), '2027-01-01'],
    ['2027-01-03', 'planté des salades au jardin planche 1', 'salades', salades(), '2027-01-03'],
    ['2027-01-04', 'planté des salades au jardin planche 1', 'salades', salades(), '2027-01-04'],
    ['2027-01-01', 'semé des radis en E1 planche 4', 'radis', radis(), '2027-01-01'],
    ['2027-01-01', 'hier planté des salades au jardin planche 1', 'salades', salades({ decalageJours: -1 }), '2026-12-31'],
    ['2027-01-01', 'avant-hier semé des radis en E1 planche 4', 'radis', radis({ decalageJours: -2 }), '2026-12-30'],
    ['2027-01-03', 'hier semé des radis en E1 planche 4', 'radis', radis({ decalageJours: -1 }), '2027-01-02'],
    ['2027-01-04', 'hier planté des salades au jardin planche 1', 'salades', salades({ decalageJours: -1 }), '2027-01-03'],
    ['2026-12-31', 'demain je plante des salades au jardin planche 1', 'salades', salades(venir('demain')), '2027-01-01'],
    ['2026-12-31', 'lundi prochain je sème des radis en E1 planche 4', 'radis', radis(venir('lundi prochain')), '2027-01-04'],
    ['2027-01-01', 'lundi prochain je sème des radis en E1 planche 4', 'radis', radis(venir('lundi prochain')), '2027-01-04'],
    ['2026-12-31', 'la semaine prochaine je plante des salades au jardin planche 1', 'salades', salades(venir('la semaine prochaine')), '2027-01-04'],
    ['2027-01-01', 'la semaine prochaine je plante des salades au jardin planche 1', 'salades', salades(venir('la semaine prochaine')), '2027-01-04'],
  ])('%s, « %s »', (jour, phrase, quoi, modele, date) => {
    const lu = lire(jour, phrase, modele);
    expect([lu.ecrit, lu.saisons], lu.pourquoi.join(' ; ')).toEqual([[ligne(quoi, date, jour)], [date.slice(0, 4)]]);
  });
});

/** La bonne date (et sa saison), ou rien. */
function bonneOuDemandee(jour: string, phrase: string, quoi: 'salades' | 'radis', modele: Mots, dates: readonly string[]): void {
  const lu = lire(jour, phrase, modele);
  if (lu.ecrit === null) return;
  expect(dates.map((d) => [[ligne(quoi, d, jour)], [d.slice(0, 4)]])).toContainEqual([lu.ecrit, lu.saisons]);
}

describe('« semaine N » autour du 1er janvier : la bonne année, ou une question', () => {
  it.each<[string, string, Mots, readonly string[]]>([
    ['2027-01-01', 'semaine 15 je plante des salades au jardin planche 1', salades(venir('semaine 15')), ['2027-04-12']],
    ['2027-01-01', 'je plante des salades au jardin planche 1 en semaine 1', salades(venir('semaine 1')), ['2027-01-04']],
    ['2026-12-31', 'semaine 2 je plante des salades au jardin planche 1', salades(venir('semaine 2')), ['2027-01-11']],
    ['2027-01-04', 'semaine 15 je plante des salades au jardin planche 1', salades(venir('semaine 15')), ['2027-04-12']],
    ['2027-01-01', 'j’ai planté des salades au jardin planche 1 en semaine 52', salades({ quand: 'semaine 52' }), ['2026-12-21']],
    ['2027-01-04', 'j’ai planté des salades au jardin planche 1 en semaine 53', salades({ quand: 'semaine 53' }), ['2026-12-28']],
    ['2027-01-01', 'j’ai planté des salades au jardin planche 1 en semaine 1', salades({ quand: 'semaine 1' }), []],
    ['2027-01-01', 'j’ai planté des salades au jardin planche 1 en semaine 15', salades({ quand: 'semaine 15' }), ['2026-04-06']],
  ])('%s, « %s »', (jour, phrase, modele, dates) => {
    bonneOuDemandee(jour, phrase, 'salades', modele, dates);
  });
});

describe('l’assistant rend l’année d’avant : jamais écrite en silence', () => {
  it.each<[string, Mots]>([
    ['année 2026', { annee: 2026 }],
    ['« 1er janvier 2026 »', { quand: '1er janvier 2026' }],
    ['il y a un an', { decalageJours: -365 }],
    ['« semaine 1 »', { quand: 'semaine 1' }],
    ['« lundi »', { quand: 'lundi' }],
  ])('le 2027-01-01, %s', (_nom, plus) => {
    bonneOuDemandee('2027-01-01', 'planté des salades au jardin planche 1', 'salades', salades(plus), ['2027-01-01']);
  });
  it.each(JOURS)('le %s, une pérenne « ce matin » rendue en 2025 : le jour même, ou rien', (jour) => {
    const lu = lire(jour, 'planté des fraises planche 1 du tunnel 2 ce matin', { type: 'planter', espece: 'fraise', zone: 'Tunnel 2', planches: ['1'], temps: 'passe', annee: 2025 });
    expect([null, [`pérenne Fraise T2-P01 ${jour}`]]).toContainEqual(lu.ecrit);
  });
});
