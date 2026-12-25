// @vitest-environment happy-dom
/**
 * T143b (contrôle final) — chaque mot de la phrase est utilisé par une ligne, ou vide de sens ; sinon « Valider »
 * attend une relecture. Les phrases du relecteur, ce qu'un modèle peut en rendre de travers, et le coût des ordinaires.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BancDicter } from './test/banc.tsx';
import { S } from './test/ferme-saisies.ts';
import { cas, ecrirait, F, m, preparerTable, T, verifierInvariant, type Mots } from './test/table-phrases.ts';

let b: BancDicter;
beforeAll(async () => {
  b = await preparerTable();
});
afterAll(() => {
  b.fermer();
});

const S4 = m('Success 4', 2, 'L/ha', 'thrips');

/** La phrase, et ce qu'un modèle en rend de travers : rien ne s'écrit. */
const BLOQUEES: readonly (readonly [string, ...Mots[]])[] = [
  ['tomates de E1 traitées à la bouillie et au Success 4, 2 litres hectare, contre les thrips', S4],
  ['tomates de E1 à la bouillie puis au Success 4, 2 litres hectare, contre les thrips', S4],
  ['tomates de E1 au savon et au Success 4, 2 litres hectare, contre les thrips', S4],
  ['tomates de E1 à la bordelaise et au Success 4, 2 litres hectare, contre les thrips', S4],
  ['Success 4 à 2 litres hectare contre les thrips sur les fraisiers et les tomates de E1', S4],
  ['Success 4 à 2 litres hectare contre les thrips sur les fraisiers et les pieds de tomate', { ...S4, zone: null }],
  ['Success 4 à 2 litres hectare contre les thrips sur les tomates de E1 et les poireaux', S4],
  ['Success 4 à 2 litres hectare plus un mouillant, tomates de E1, thrips', S4],
  ['Success 4 et un truc contre les thrips, 2 litres hectare, tomates de E1', S4],
  ['Success 4 à 2 litres hectare, tomates de E1, thrips et pucerons', S4],
  ['Success 4 à 2 litres hectare, tomates de E1 planche 1 et celle d’à côté, thrips', { ...S4, planches: ['1'] }],
  ['planche 1 au Success 4 et planche 2 à la bouillie bordelaise, tomates de E1, 2 kilos hectare, mildiou', m('Success 4', 2, 'kg/ha', 'mildiou', { planches: ['2'] }), m('bouillie bordelaise', 2, 'kg/ha', 'mildiou', { planches: ['1'] })],
  ['tomates au Success 4 2 litres hectare et fraises à la bouillie bordelaise 3 kilos hectare, botrytis', m('Success 4', 2, 'L/ha', 'botrytis', F), m('bouillie bordelaise', 3, 'kg/ha', 'botrytis')],
  // Le jour, et ce qui n'est pas fait.
  ['demain je traite les tomates de E1 au Success 4, 2 litres hectare, thrips', S4],
  ['il faut traiter les tomates de E1 au Success 4, 2 litres hectare, thrips', S4],
  ['il faudra traiter les tomates de E1 au Success 4, 2 litres hectare, thrips', S4],
  ['je n’ai pas traité les tomates de E1 au Success 4, 2 litres hectare, thrips', S4],
  ['je vais traiter les tomates de E1 au Success 4, 2 litres hectare, thrips', S4],
  ['je dois traiter les tomates de E1 au Success 4, 2 litres hectare, thrips', S4],
  ['pense à traiter les tomates de E1 au Success 4, 2 litres hectare, thrips', S4],
  ['on traitera les tomates de E1 au Success 4, 2 litres hectare, thrips', S4],
  ['lundi, les tomates de E1 au Success 4, 2 litres hectare, thrips', S4],
  ['traité mercredi les tomates de E1 au Success 4, 2 litres hectare, thrips', S4],
  ['traité la semaine dernière les tomates de E1 au Success 4, 2 litres hectare, thrips', S4],
  ['traité ce week-end les tomates de E1 au Success 4, 2 litres hectare, thrips', S4],
  ['traité hier et avant-hier les tomates de E1 au Success 4, 2 litres hectare, thrips', S4],
  ['traité l’autre jour les tomates de E1 au Success 4, 2 litres hectare, thrips', S4],
  // Nombres, longueurs, fractions.
  ['Success 4, dose max 3 litres hectare, j’ai mis 2, tomates de E1, thrips', m('Success 4', 3, 'L/ha', 'thrips')],
  ['Success 4, 2 litres hectare au lieu de 3 litres hectare, tomates de E1, thrips', S4],
  ['Success 4, 2 litres hectare, 15 mètres de long sur les tomates de E1, thrips', S4],
  ['Success 4, 2 litres hectare sur la moitié des tomates de E1, thrips', S4],
  ['Success 4, 2 litres hectare sur un tiers des tomates de E1, thrips', S4],
  ['Success 4, environ 2 litres hectare, tomates de E1, thrips', S4],
  ['Success 4, 2 litres hectare, tomates de E1, thrips, délai 3 jours', S4],
  // Traité et récolté.
  ['traité les tomates de E1 et les fraises au Success 4, 2 litres hectare, thrips, puis récolté 5 kilos de fraises', S4, { ...F, type: 'recolter', quantite: 5, unite: 'kg' }],
  ['traité les tomates de E1 au Success 4, 2 litres hectare, thrips, et récolté 5 kilos de tomates', S4, { ...T, type: 'recolter', quantite: 5, unite: 'kg' }],
  ['traité les tomates de E1 au Success 4, 2 litres hectare, thrips, et récolté 5 kilos de fraises', S4],
];

const JUSTES = [
  cas('avant-hier, tomates de E1 au Success 4, 2 litres hectare, thrips', S4, { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips', date: '2026-09-28' }),
  cas('traité ce matin les tomates de E1 au Success 4, 2 litres hectare, thrips', S4, { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips' }),
  cas('j’ai traité lundi les tomates de E1 au Success 4, 2 litres hectare, thrips', S4, { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips', date: '2026-09-28' }),
  cas('hier soir j’ai traité les tomates de E1 au Success 4, 2 litres hectare, thrips', S4, { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips', date: '2026-09-29' }),
  cas('traité il y a trois jours les tomates de E1 au Success 4, 2 litres hectare, thrips', S4, { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips', date: '2026-09-27' }),
  cas('traité le 25 septembre les tomates de E1 au Success 4, 2 litres hectare, thrips', S4, { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips', date: '2026-09-25' }),
  cas('Success 4 à zéro virgule deux litre hectare, tomates de E1, thrips', m('Success 4', 0.2, 'L/ha', 'thrips'), { produits: [S.success], doses: [[0.2, 'L/ha']], cible: 'thrips' }),
  cas('Success 4 à deux virgule cinq litres hectare, tomates de E1, thrips', m('Success 4', 2.5, 'L/ha', 'thrips'), { produits: [S.success], doses: [[2.5, 'L/ha']], cible: 'thrips' }),
  cas('planche 1 au Success 4 et planche 2 à la bouillie bordelaise, tomates de E1, 2 kilos hectare, mildiou', [m('Success 4', null, null, 'mildiou', { planches: ['1'] }), m('bouillie bordelaise', 2, 'kg/ha', 'mildiou', { planches: ['2'] })], { produits: [S.success, S.bordelaise], doses: [], cible: 'mildiou' }, false),
  cas('Success 4 à 2 litres hectare contre les thrips sur les fraisiers et les tomates de E1', [{ ...S4, ...F, produit: 'Success 4', dose: 2, doseUnite: 'L/ha', cible: 'thrips' }, S4], { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips', cultures: [S.sTomate, S.sFraise] }),
  cas('Success 4 à 2 litres hectare contre les thrips sur les pieds de tomate', { ...S4, zone: null }, { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips' }),
];

const TOUT: readonly Mots[] = [{ quand: 'hier' }, { quand: 'lundi' }, { decalageJours: -1 }, { decalageJours: -5 }, { decalageJours: null }, { temps: null }, { quand: 'le 3', decalageJours: null }];

describe('T143b : un mot inexpliqué bloque', () => {
  it.each(BLOQUEES.map(([phrase, ...modele]) => [phrase, modele] as const))('« %s »', (phrase, modele) => {
    expect(ecrirait(phrase, modele)).toBeNull();
  });
});

describe('T143b : la date vient de la phrase, pas du modèle', () => {
  it.each(JUSTES.map((c) => [c.phrase, c] as const))('« %s »', (_p, c) => {
    expect(ecrirait(c.phrase, c.juste) !== null, 'un tap, si le modèle est juste').toBe(c.unTap);
    verifierInvariant(c, c.juste);
    for (const p of TOUT) verifierInvariant(c, c.juste.map((x) => ({ ...x, ...p })));
  });
});

/** Vingt phrases complètes, comme on les dit au champ, avec un modèle juste. */
const ORDINAIRES: readonly (readonly [string, ...Mots[]])[] = [
  ['J’ai traité les tomates de E1 à la bouillie bordelaise ce matin, 2 kilos hectare, contre le mildiou', m('bouillie bordelaise', 2, 'kg/ha', 'mildiou')],
  ['traité les tomates de E1 au Success 4, 0,2 litre hectare, contre les thrips', m('Success 4', 0.2, 'L/ha', 'thrips')],
  ['hier j’ai passé du soufre mouillable sur les tomates de E1, 3 kilos à l’hectare, oïdium', m('soufre mouillable', 3, 'kg/ha', 'oïdium', { decalageJours: -1 })],
  ['j’ai mis de la bouillie bordelaise sur les fraises, 2 kilos hectare, botrytis', m('bouillie bordelaise', 2, 'kg/ha', 'botrytis', F)],
  ['traitement des fraises du tunnel 2 au savon noir, 30 grammes par litre, contre les pucerons', m('savon noir', 30, 'g/L', 'pucerons', { ...F, zone: 'Tunnel 2' })],
  ['bouillie bordelaise 2 kg 500 sur les tomates de E1 contre le mildiou', m('bouillie bordelaise', 2.5, 'kg', 'mildiou')],
  ['ce matin, Success 4 sur les tomates en E1, deux litres hectare, pour les thrips', S4],
  ['Paul a traité les fraises au Success 4 hier soir, 2 litres hectare, thrips', { ...S4, ...F, operateur: 'Paul', decalageJours: -1 }],
  ['pulvérisé du savon noir à 2 % sur mes tomates contre les pucerons', m('savon noir', 2, '%', 'pucerons', { zone: null })],
  ['j’ai traité E1 au soufre mouillable, 3 kilos hectare, oïdium', m('soufre mouillable', 3, 'kg/ha', 'oïdium', { espece: null })],
  ['traité les planches 1 et 2 de E1 au Success 4, 2 litres hectare, thrips', { ...S4, espece: null, planches: ['1', '2'] }],
  ['traité toutes les tomates à la bouillie bordelaise, 3 kilos hectare, mildiou', m('bouillie bordelaise', 3, 'kg/ha', 'mildiou', { zone: null })],
  ['bonjour, j’ai traité les tomates de E1 ce midi au Success 4 à 2 litres hectare contre les thrips, merci', S4],
  ['Success 4 à 2 litres hectare dans 300 litres d’eau sur les tomates de E1 contre les thrips', S4],
  ['lundi j’ai traité les tomates de E1 au Success 4, 2 litres par hectare, thrips', S4],
  ['tomates et fraises traitées à la bouillie bordelaise, 3 kilos hectare, botrytis', m('bouillie bordelaise', 3, 'kg/ha', 'botrytis', { zone: null }), m('bouillie bordelaise', 3, 'kg/ha', 'botrytis', F)],
  ['j’ai fait les tomates de E1 au soufre mouillable et à la bouillie bordelaise, 3 kilos hectare chacun, mildiou', m('soufre mouillable', 3, 'kg/ha', 'mildiou'), m('bouillie bordelaise', 3, 'kg/ha', 'mildiou')],
  ['Success 4 2 litres hectare et bouillie bordelaise 3 kilos hectare sur les tomates de E1, mildiou', m('Success 4', 2, 'L/ha', 'mildiou'), m('bouillie bordelaise', 3, 'kg/ha', 'mildiou')],
  ['traité 500 m² de tomates en E1 au Success 4, 2 litres hectare, thrips', { ...S4, surface: 500 }],
  ['traité la planche 1 de E1 avec du savon noir, 30 grammes par litre, contre les pucerons noirs', m('savon noir', 30, 'g/L', 'pucerons noirs', { espece: null, planches: ['1'] })],
];

it('le coût : au plus 2 phrases ordinaires sur 20 demandent plus d’un tap', () => {
  const demandent = ORDINAIRES.filter(([phrase, ...modele]) => ecrirait(phrase, modele) === null).map(([phrase]) => phrase);
  expect(ORDINAIRES).toHaveLength(20);
  expect(demandent.length, demandent.join('\n')).toBeLessThanOrEqual(2);
});

it('un mot inconnu glissé n’importe où dans une phrase ordinaire bloque toujours', () => {
  for (const [phrase, ...modele] of [...ORDINAIRES, ...JUSTES.map((c) => [c.phrase, ...c.juste] as const)]) {
    const mots = phrase.split(' ');
    for (let i = 0; i <= mots.length; i++) {
      const glissee = [...mots.slice(0, i), 'zorglub', ...mots.slice(i)].join(' ');
      expect(ecrirait(glissee, modele), glissee).toBeNull();
    }
    for (const suite of ['et les poireaux', 'et au savon', 'et à la bouillie', 'et E1 planche 4', 'et le tunnel 2 aussi', 'sauf au bout', 'puis au cuivre', 'ou presque']) {
      expect(ecrirait(`${phrase}, ${suite}`, modele), `${phrase}, ${suite}`).toBeNull();
    }
  }
});
