/** T183 — ce que le cœur lit d'une phrase d'arrachage : le geste, les noms, les rangs, et « pas fait ». */
import { describe, expect, it } from 'vitest';
import type { DateCalendaire } from '../dates/index.ts';
import { dateDeLaPhrase, gesteDuTravail, Lecture, nombreDeRangsDit, planchesDansPhrase } from './index.ts';

const MERCREDI = '2026-09-30' as DateCalendaire;

describe('T183 : le geste', () => {
  it.each([['arrachage', 'arracher'], ['Arrachage des tomates', 'arracher'], ['dessouchage', 'arracher'], ['désherbage', 'fait'], [null, 'fait']] as const)('travail « %s » : %s', (nom, geste) => {
    expect(gesteDuTravail(nom)).toBe(geste);
  });
  it('« désherbé… et arraché… » : à chaque geste sa partie', () => {
    const phrase = 'désherbé les carottes et arraché les salades planche 3';
    const l = new Lecture(phrase, new Set(['fait', 'arracher'] as const));
    l.tache('désherbage');
    expect(l.partieDe('arracher', new Set(['fait', 'arracher'] as const))).toContain('arraché les salades planche 3');
    expect(l.partieDe('arracher', new Set(['fait', 'arracher'] as const))).not.toContain('carottes');
  });
});

it('T183 : chaque mot n’est qu’à un nom, le plus long ; à égalité, le premier de la liste', () => {
  const l = new Lecture('arraché les tomates cerises de E 1 et les asperges');
  expect(l.nomsDits(['Tomate', 'Tomate cerise', 'Asperge', 'E1', 'Asperges']).map((x) => x.nom)).toEqual(['Tomate cerise', 'E1', 'Asperge']);
  // Rien n'est coché.
  expect(l.reste().length).toBeGreaterThan(0);
});

describe('T183 : les rangs', () => {
  const numeros = (phrase: string) => planchesDansPhrase(phrase, []).map((p) => p.numero);
  it.each<[string, number[]]>([
    ['du rang 1 au rang 4', [1, 2, 3, 4]],
    ['de la planche 2 à la planche 4', [2, 3, 4]],
    ['rang 1 et rang 4', [1, 4]],
    ['planche 3 à 8 heures', [3]],
  ])('« %s »', (phrase, attendus) => {
    expect(numeros(phrase)).toEqual(attendus);
  });
  it('« le rang de droite » : un seul', () => {
    expect([nombreDeRangsDit('le rang de droite', 1), nombreDeRangsDit('le rang de droite', 2), nombreDeRangsDit('les rangs de droite', 1)]).toEqual([true, false, false]);
  });
});

describe('T183 : arraché, ou pas', () => {
  it.each(['il faut arracher les kiwis', 'je n’ai pas arraché les kiwis', 'les kiwis, pas encore arrachés', 'j’arrache les kiwis', 'on arrachera les kiwis'])('« %s » : pas fait', (phrase) => {
    expect(dateDeLaPhrase(phrase, MERCREDI).pasFait).toBe(true);
  });
  it('« arraché », « fini d’arracher » : fait ; « arracher les kiwis » : à demander', () => {
    const lire = (phrase: string) => { const { pasFait, incertain } = dateDeLaPhrase(phrase, MERCREDI); return [pasFait, incertain]; };
    expect([lire('arraché les kiwis'), lire('j’ai fini d’arracher les kiwis'), lire('arracher les kiwis')]).toEqual([[false, false], [false, false], [false, true]]);
  });
  it('« lundi arraché » : lundi dernier', () => {
    expect(dateDeLaPhrase('lundi arraché les kiwis', MERCREDI)).toMatchObject({ date: '2026-09-28', probleme: null });
  });
});
