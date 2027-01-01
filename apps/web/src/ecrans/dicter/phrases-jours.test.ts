// @vitest-environment happy-dom
/** T143d (contre-relecture) — le jour de chaque geste vient de la phrase, lu par le code ; un jour inventé ou échangé par le modèle se demande. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { BancDicter } from './test/banc.tsx';
import type { Mots } from './test/table-phrases.ts';
import { ecrit, messages, preparerTableTerrain } from './test/table-terrain.ts';

const R = (o: Mots = {}): Mots => ({ type: 'recolter', espece: 'fraise', zone: 'Tunnel 2', planches: ['1'], quantite: 3, unite: 'kg', temps: 'passe', ...o });
const RT = (o: Mots = {}): Mots => R({ espece: 'tomate', zone: 'E1', quantite: 2, ...o });
const I = (vanne: string, duree: number): Mots => ({ type: 'irriguer', vanne, duree, temps: 'passe' });
const P = (o: Mots = {}): Mots => ({ type: 'planter', espece: 'radis', zone: 'E1', planches: ['3'], temps: 'passe', ...o });
const T = (o: Mots = {}): Mots => ({ type: 'traiter', espece: 'tomate', zone: 'E1', produit: 'Success 4', dose: 2, doseUnite: 'L/ha', cible: 'thrips', temps: 'passe', ...o });
const TF = T({ espece: 'fraise', zone: 'Tunnel 2', produit: 'bouillie bordelaise', doseUnite: 'kg/ha', cible: 'botrytis', planches: ['1'] });
const SUCCESS = 'au Success 4 2 litres hectare thrips';
const DEUX = 'récolté 3 kilos de fraises planche 1 du tunnel 2 hier et 2 kilos de tomates planche 1 de E1 ce matin';

/** null : demandé. */
const PHRASES: readonly (readonly [phrase: string, modele: readonly Mots[], attendu: readonly string[] | null])[] = [
  [DEUX, [R({ quand: 'hier' }), RT({ quand: 'ce matin' })], ['récolte 3 kg fraises T2-P01 2026-09-29', 'récolte 2 kg tomates P1 2026-09-30']],
  [DEUX, [R({ quand: 'ce matin' }), RT({ quand: 'hier' })], null],
  ['récolté 3 kilos de fraises planche 1 du tunnel 2', [R({ decalageJours: -1 })], null],
  ['récolté 3 kilos de fraises planche 1 du tunnel 2 l’autre jour', [R({ quand: 'hier' })], null],
  ['planté des radis en E1 planche 3 hier', [P({ decalageJours: -1 })], ['serie P3 2026-09-29']],
  // T183c : aucun jour dit, c'est aujourd'hui ; l'écart est annoncé (essai plus bas).
  ['planté des radis en E1 planche 3', [P({ decalageJours: -1 })], ['serie P3 2026-09-30']],
  ['planté des radis en E1 planche 3', [P({ annee: 2019 })], null],
  ['planté des radis en E1 planche 3 après le compost', [P()], ['serie P3 2026-09-30']],
  ['planté des radis en E1 planche 3, après du compost', [P()], null],
  [`arrosé la 12 20 minutes hier traité les tomates de E1 ${SUCCESS}`, [I('12', 20), T()], null],
  [`récolté 3 kilos de fraises planche 1 du tunnel 2 hier traité les tomates de E1 ${SUCCESS}`, [R({ quand: 'hier' }), T()], null],
  [`vendredi matin arrosé la 12 20 minutes vendredi soir traité les tomates de E1 ${SUCCESS}`, [I('12', 20), T()], ['irrigation V12 20 min 2026-09-25', 'traitement Success 2 L/ha tomates P1+P2 thrips 2026-09-25']],
  ['Vendredi, arrosé la 12 20 minutes, arrosé la 13 30 minutes', [I('12', 20), I('13', 30)], ['irrigation V12 20 min 2026-09-25', 'irrigation V13 30 min 2026-09-25']],
  ['Vendredi arrosé la 12 20 minutes. Arrosé la 13 30 minutes.', [I('12', 20), I('13', 30)], null],
  [`Vendredi arrosé la 12 20 minutes ; traité les tomates de E1 ${SUCCESS}`, [I('12', 20), T()], null],
  ['Vendredi arrosé la 12 20 minutes. Récolté 3 kilos de fraises planche 1 du tunnel 2.', [I('12', 20), R({ quand: 'vendredi' })], null],
  // Une planche sans zone est à la culture nommée à côté d'elle.
  [`traité les tomates ${SUCCESS}, et les fraises planche 1 à la bouillie bordelaise, 2 kilos hectare, botrytis`, [T(), TF], ['traitement Success 2 L/ha tomates P1+P2 thrips 2026-09-30', 'traitement bordelaise 2 kg/ha fraises T2-P01 botrytis 2026-09-30']],
  // Une nature dite qu'aucune ligne ne porte.
  ['pucerons et mildiou sur les tomates de E1, mildiou sur les fraises du tunnel 2', [{ type: 'observer', espece: 'tomate', zone: 'E1', nature: 'ravageur', temps: 'passe' }, { type: 'observer', espece: 'fraise', zone: 'Tunnel 2', nature: 'maladie', temps: 'passe' }], null],
];

let b: BancDicter;
beforeAll(async () => {
  b = await preparerTableTerrain();
});
afterAll(() => {
  b.fermer();
});

for (const [phrase, modele, attendu] of PHRASES) {
  it(`${phrase} (${modele.map((m) => JSON.stringify(m.quand ?? m.decalageJours ?? m.annee ?? null)).join(', ')}) : ${attendu === null ? 'demandé' : 'écrit'}`, () => {
    expect(ecrit(phrase, modele)?.map((x) => `${x.quoi} ${x.date}`) ?? null).toEqual(attendu);
  });
}

it('T183c : « planté des radis en E1 planche 3 », rendu hier : écrit aujourd’hui, et l’écart est annoncé', () => {
  expect(messages('planté des radis en E1 planche 3', [P({ decalageJours: -1 })]).join(' ')).toMatch(/L’assistant avait compris autre chose : le 29\/09/);
});
