// @vitest-environment happy-dom
/**
 * T183c, « à corriger en premier » — à l'écran : une vanne dite en mots ne s'écrit jamais sur une autre vanne, même
 * quand l'assistant se trompe comme la lecture du code (« vingt et un » rendu 20). Pas comprise : rien d'écrit.
 * La ferme de la dictée (./test/ferme-saisies.ts), avec les vannes 4, 10, 20, 21, 30, 71 et 81 en plus.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FERME } from '../serie/test/ferme-serie.ts';
import type { BancDicter } from './test/banc.tsx';
import { ajouterLigne, bancSaisies, dicter, ecrits, S } from './test/ferme-saisies.ts';

const idVanne = (n: number): string => `0192f0c1-183c-7000-8000-${String(n).padStart(12, '0')}`;
const NUMEROS = [4, 10, 20, 21, 30, 71, 81] as const;

let b: BancDicter;
beforeEach(async () => {
  b = await bancSaisies();
  for (const n of NUMEROS) await ajouterLigne(b, 'secteur_irrigation', { id: idVanne(n), ferme_id: FERME, numero_vanne: n, nom: `V${String(n)}`, debit_litres_heure: 1000 });
  b.b.remiseAZero();
});
afterEach(() => {
  b.fermer();
});

const dire = (phrase: string, vanne: string | null) => dicter(b, phrase, { type: 'irriguer', vanne, duree: 20, temps: 'passe' });
/** Les vannes qu'un seul « Valider » écrit ; [] si la ligne est bloquée. */
async function ecrites(): Promise<readonly number[]> {
  if (b.bloque()) return [];
  await b.noter();
  return ecrits(b).map((e) => {
    const id = (e.detail as { secteurIrrigationId: string }).secteurIrrigationId;
    return NUMEROS.find((n) => idVanne(n) === id) ?? (id === S.v12 ? 12 : -1);
  });
}

describe('T183c : « arrosé la vanne vingt et un »', () => {
  it.each<[string, number, number]>([
    ['arrosé la vanne vingt et un, 20 minutes', 21, 20],
    ['arrosé la vanne vingt-et-un, 20 minutes', 21, 20],
    ['arrosé la vingt et un, 20 minutes', 21, 20],
    ['arrosé la vanne soixante et onze, 20 minutes', 71, 60],
    ['arrosé la vanne quatre-vingt-un, 20 minutes', 81, 4],
  ])('« %s », rendu en mots ou en chiffres justes : la vanne %d en un tap', async (phrase, juste) => {
    await dire(phrase, String(juste));
    expect(await ecrites()).toEqual([juste]);
  });

  it.each<[string, number, number]>([
    ['arrosé la vanne vingt et un, 20 minutes', 21, 20],
    ['arrosé la vanne quatre-vingt-un, 20 minutes', 81, 4],
  ])('« %s », l’assistant rend une autre vanne : jamais écrite (attendu %d, pas %d)', async (phrase, juste, faux) => {
    await dire(phrase, String(faux));
    const lues = await ecrites();
    expect(lues).not.toContain(faux);
    expect([[], [juste]]).toContainEqual(lues);
  });
});

describe('T183c : nombre pas compris, demandé', () => {
  it.each<[string, string]>([
    ['arrosé la vanne dix douze, 20 minutes', '10'],
    ['arrosé la vanne vingt trente, 20 minutes', '20'],
    ['arrosé la vanne vingt et quelques, 20 minutes', '20'],
  ])('« %s » rendu %s : rien d’écrit sans choix', async (phrase, rendu) => {
    await dire(phrase, rendu);
    expect(b.bloque()).toBe(true);
    expect(b.evenements()).toEqual([]);
  });
});
