/** T143b (relecture critique) — unités, quantités et planches relues dans la phrase ; mélanges et produits presque pareils. */
import { describe, expect, it } from 'vitest';
import { dosesSansUnite, memeQuantite, partiesProduit, planchesDansPhrase, produitsNonRepris, quantitesDites, rapprocherNom, uniteDite } from './index.ts';

describe('T143b : une unité se lit en entier, ou se demande', () => {
  it.each([
    ['g/L', 'g/L'], ['mL/L', 'mL/L'], ['kg/L', 'kg/L'], ['L/ha', 'L/ha'], ['kg/ha', 'kg/ha'], ['g/hL', 'g/hL'], ['L/hL', 'L/hL'], ['l/l', 'L/L'], ['%', '%'],
    ['grammes par litre', 'g/L'], ['millilitres par litre', 'mL/L'], ['kilos par litre', 'kg/L'], ['litres par hectare', 'L/ha'], ['litres à l’hectare', 'L/ha'], ['kilos à l’hectare', 'kg/ha'], ['kilos hectare', 'kg/ha'], ['grammes par hectolitre', 'g/hL'], ['litres par hecto', 'L/hL'], ['g au litre', 'g/L'], ['grammes litre', 'g/L'], ['pour cent', '%'],
    ['kilos', 'kg'], ['l', 'L'], ['grammes', 'g'],
  ])('« %s » → %s', (dit, lue) => {
    expect(uniteDite(dit)).toBe(lue);
  });
  it.each(['g l', 'sachets', 'kilos par planche', 'kg de cuivre par hectare', 'g/truc', 'litre/', ''])('« %s » : pas certaine, null', (dit) => {
    expect(uniteDite(dit)).toBeNull();
  });
});

describe('T143b : les quantités de la phrase, avec leur suite', () => {
  it.each<[string, number | null, string]>([
    ['2 kg 500 de soufre', 2.5, 'kg'], ['2 kg 500 grammes', 2.5, 'kg'], ['2 kilos et demi', 2.5, 'kg'], ['2 kilos 5', 2.5, 'kg'], ['deux kilos', 2, 'kg'], ['un demi kilo', 0.5, 'kg'], ['200 grammes', 200, 'g'],
    ['2,5 kg/ha', 2.5, 'kg/ha'], ['2 kilos hectare', 2, 'kg/ha'], ['30 grammes par litre', 30, 'g/L'], ['30 g/L', 30, 'g/L'], ['2 kilos et demi à l’hectare', 2.5, 'kg/ha'], ['2 kilos 50', null, 'kg'], ['1 200 g', 1200, 'g'], ['0,3 %', 0.3, '%'],
  ])('« %s »', (phrase, valeur, unite) => {
    expect(quantitesDites(phrase).map((q) => [q.valeur, q.unite])).toEqual([[valeur, unite]]);
  });
  it.each<[string, number | null, string]>([
    ['2 kg 500 ce matin', 2.5, 'kg'], ['2 kilos 5 hier soir', 2.5, 'kg'], ['2 kilos 5 à l’hectare', 2.5, 'kg/ha'], ['2 kilos 5 bidule', null, 'kg'], ['2 kg 500 contre le mildiou', 2.5, 'kg'], ['2 kilos 500 l’après-midi', 2.5, 'kg'],
    ['2 kilos 5 passages', 2, 'kg'], ['2 kilos 8 heures', 2, 'kg'], ['2 kilos 12 avril', 2, 'kg'], ['200 grammes hecto', 200, 'g/hL'], ['20 grammes pour 10 litres', 20, 'g pour 10 litres'], ['1 litre 5', 1.5, 'L'], ['planche 2 200 grammes', null, 'g'], ['3 g/are', 3, 'g/are'],
  ])('suite et liaison : « %s »', (phrase, valeur, unite) => {
    expect(quantitesDites(phrase).map((q) => [q.valeur, q.unite])).toEqual([[valeur, unite]]);
  });
  it('le chiffre d’un nom de produit n’est pas dans la quantité ; « dose 2 » se lit sans unité', () => {
    expect(quantitesDites('success 4 200 grammes', ['Success 4']).map((q) => [q.valeur, q.unite])).toEqual([[200, 'g']]);
    expect([dosesSansUnite('success 4 dose 2 mildiou', ['Success 4']), dosesSansUnite('success 4 contre les pucerons', ['Success 4']), dosesSansUnite('dose 2 kilos')]).toEqual([[2], [], []]);
  });
  it('une planche, une zone ou une date ne sont pas des quantités', () => {
    expect(quantitesDites('traité E1 planches 1 à 4 le 12 avril, 3 rangs')).toEqual([]);
    expect(quantitesDites('2 kilos sur la planche 5').map((q) => q.valeur)).toEqual([2]);
    expect(quantitesDites('2 kilos 5 planches').map((q) => q.valeur)).toEqual([2]);
  });
  it.each<[number, string, string, boolean]>([
    [200, 'g', '200 grammes', true], [0.2, 'kg', '200 grammes', true], [200, 'kg', '200 grammes', false], [2, 'kg', '2 kg 500', false], [2.5, 'kg', '2 kg 500', true], [2, 'kg', '2 kilos et demi', false],
    [30, 'g', '30 g/L', false], [30, 'g/L', '30 g/L', true], [2, 'kg/ha', '2 kilos', false], [2, 'kg', '2 kilos hectare', false], [2.5, 'kg', '2 kilos 50', false],
  ])('%d %s contre « %s » : %s', (valeur, unite, phrase, meme) => {
    expect(quantitesDites(phrase).some((q) => memeQuantite({ valeur, unite }, q))).toBe(meme);
  });
});

describe('T143b : les planches de la phrase', () => {
  const lues = (phrase: string) => planchesDansPhrase(phrase, ['E1', 'Tunnel 2']).map((p) => [p.numero, p.zone]);
  it.each<[string, [number, string | null][]]>([
    ['traité E1 planches 1 et 2', [[1, 'E1'], [2, 'E1']]],
    ['planches 1 à 4 de E1', [[1, 'E1'], [2, 'E1'], [3, 'E1'], [4, 'E1']]],
    ['planches 1, 3 et cinq', [[1, null], [3, null], [5, null]]],
    ['E1 planches 1 et 2, Tunnel 2 planche 1', [[1, 'E1'], [2, 'E1'], [1, 'Tunnel 2']]],
    ['E1 P1 et P2', [[1, 'E1'], [2, 'E1']]],
    ['E1 de P1 à P3', [[1, 'E1'], [2, 'E1'], [3, 'E1']]],
    ['rangs 3 et 4', [[3, null], [4, null]]],
    ['planche 1 et 2 kilos de soufre', [[1, null]]],
    ['planches 1 et 2 de E1 et 3 de Tunnel 2', [[1, 'E1'], [2, 'E1'], [3, 'Tunnel 2']]],
    ['planche 1 et la 2', [[1, null], [2, null]]],
    ['planches 1 et 2, 2 kilos hectare', [[1, null], [2, null]]],
    ['planche 1 et 2,5 kilos', [[1, null]]],
    ['E1 planches 1-3', [[1, 'E1'], [2, 'E1'], [3, 'E1']]],
    ['planche 1 de E1 et 2 kilos', [[1, 'E1']]],
    ['traité E1 et Tunnel 2', []],
  ])('« %s »', (phrase, attendues) => {
    expect(lues(phrase)).toEqual(attendues);
  });
});

const P = [
  { id: 'su', nom: 'Success 4' }, { id: 'bb', nom: 'Bouillie bordelaise RSR' }, { id: 'bs', nom: 'Bouillie sulfocalcique' }, { id: 'ta', nom: 'Topas A' }, { id: 'tb', nom: 'Topas B' }, { id: 'dp', nom: 'Decis Protech' },
];

describe('T143b : « sauf la planche 2 »', () => {
  it.each(['E1 sauf la planche 2', 'E1 sauf la 2', 'E1 excepté la planche 2', 'E1 mais pas la planche 2'])('« %s » : exclue', (phrase) => {
    expect(planchesDansPhrase(phrase, ['E1'])).toEqual([{ numero: 2, zone: 'E1', exclue: true }]);
  });
  it('« planches 1 à 3 sauf la 2 »', () => {
    expect(planchesDansPhrase('E1 planches 1 à 3 sauf la 2', ['E1']).map((p) => [p.numero, p.exclue === true])).toEqual([[1, false], [2, false], [3, false], [2, true]]);
  });
});

describe('T143b : la cible et les mots génériques ne désignent pas un produit', () => {
  const N = [{ id: 'sn', nom: 'Savon noir' }, { id: 'su', nom: 'Success 4' }, { id: 'bb', nom: 'Bouillie bordelaise RSR' }];
  it.each<[string, string[], string[]]>([
    ['success 4 contre les pucerons noirs', ['pucerons noirs'], []], ['success 4 contre les pucerons noirs', [], []], ['success 4 dans la bouillie', [], []], ['success 4 et savon noir', [], ['sn']], ['success 4 et la bordelaise', [], ['bb']],
  ])('« %s »', (phrase, cibles, attendus) => {
    expect(produitsNonRepris(phrase, N, ['su'], cibles)).toEqual(attendus);
  });
});

describe('T143b : un produit de la ferme dit et pas repris', () => {
  it.each<[string, string[], string[]]>([
    ['Success 4 et bouillie bordelaise RSR sur les tomates', ['su'], ['bb']],
    ['Success 4 et de la bouillie bordelaise', ['su'], ['bb']],
    ['Success 4 et bouillie bordelaise', ['su', 'bb'], []],
    ['bouillie sur les tomates', ['bs'], []],
    ['Topas A et Topas B', ['ta'], ['tb']],
    ['decis puis success', ['dp'], ['su']],
  ])('« %s », %j retenus : reste %j', (phrase, retenus, restent) => {
    expect(produitsNonRepris(phrase, P, retenus)).toEqual(restent);
  });
  it('un mélange se sépare ; un nom entier qui contient « et » reste entier', () => {
    expect(partiesProduit('Success 4 et bouillie bordelaise', P)).toEqual(['Success 4', 'bouillie bordelaise']);
    expect(partiesProduit('Success 4 + Karaté Zeon', P)).toEqual(['Success 4', 'Karaté Zeon']);
    expect(partiesProduit('algues et ortie', [{ id: 'x', nom: 'Algues et ortie' }])).toEqual(['algues et ortie']);
    expect(partiesProduit('bouillie bordelaise', P)).toEqual(['bouillie bordelaise']);
  });
});

describe('T143b : un nom approchant n’est jamais retenu seul', () => {
  it.each<[string, string[]]>([['Decis', ['dp']], ['Topas', ['ta', 'tb']], ['Success', ['su']], ['Topas C', ['ta', 'tb']], ['bordelaise', ['bb']]])('« %s » : à choisir', (dit, ids) => {
    const r = rapprocherNom(dit, P);
    expect(r.sorte === 'choix' ? [...r.ids].sort() : r).toEqual([...ids].sort());
  });
  it('« Topas A » alors que seule la B existe : à choisir', () => {
    expect(rapprocherNom('Topas A', [{ id: 'tb', nom: 'Topas B' }])).toEqual({ sorte: 'choix', ids: ['tb'] });
  });
  it('« Topas A » et « le Success 4 » entiers : retenus', () => {
    expect([rapprocherNom('Topas A', P), rapprocherNom('le success 4', P), rapprocherNom('à la bouillie bordelaise RSR', P)]).toEqual([{ sorte: 'unique', id: 'ta' }, { sorte: 'unique', id: 'su' }, { sorte: 'unique', id: 'bb' }]);
  });
});
