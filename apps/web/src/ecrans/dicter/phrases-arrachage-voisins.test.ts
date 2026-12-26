// @vitest-environment happy-dom
/**
 * T183 — un arrachage et un autre geste dans la même phrase, l'assistant ne rend que l'arrachage : l'autre geste ne se
 * perd pas. « Valider » reste bloqué, même une fois des planches touchées sur la fiche.
 */
import { verifierProposition } from '@planif/core/dictee';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FERME } from '../serie/test/ferme-serie.ts';
import { analyserTout, cocher, ligneDe, type Ligne } from './analyse.ts';
import { lireDonnees, type DonneesDictee } from './lecture.ts';
import { JOUR } from './test/banc.tsx';
import { fermerTout, P, type Mots } from './test/ferme-perennes.ts';
import { bancArrachage, fermeArrachage } from './test/table-arrachage.ts';
import { dater, ecartsDe, preparerLignes } from './traitement.ts';

let d: DonneesDictee;
beforeAll(async () => {
  const b = await bancArrachage();
  d = await lireDonnees(b.b.porte, FERME, JOUR, [JOUR]);
});
afterAll(() => {
  fermerTout();
});

/** Ce que l'écran demande encore, une fois le rang 2 touché sur chaque fiche vide. */
function apresTouche(phrase: string, modele: readonly Mots[]): readonly string[] {
  const r = verifierProposition({ actions: modele }, fermeArrachage(), { aujourdhui: JOUR, ici: null });
  if (!r.ok) throw new Error('hors schéma');
  let cle = 0;
  const arrivee: readonly Ligne[] = preparerLignes(d, phrase, dater(r.actions, phrase, JOUR).map((a) => ligneDe(a, ++cle)), JOUR, () => ++cle);
  const touchees = arrivee.filter((l) => l.emplacementIds.length === 0).reduce<readonly Ligne[]>((ls, l) => cocher(d, ls, l.cle, { emplacementIds: [P.rangsKiwi[1]], aCorriger: l.aCorriger.filter((p) => p === 'culture_manquante' || p.startsWith('date')) }, new Map(), JOUR), arrivee);
  const analyses = analyserTout({ d, aujourdhui: JOUR }, touchees);
  return ecartsDe(d, phrase, touchees, analyses.map((a) => a.traitement), { arrivee, questions: [], aujourdhui: JOUR }).map((e) => e.texte);
}

const VOISINS: readonly (readonly [dit: string, seDit: RegExp])[] = [
  ['mis du soufre', /soufre/i], ['passé 2 litres de bouillie bordelaise au verger', /bouillie|2 litres/i], ['sorti 5 kilos de kiwis', /5 kilos/i], ['mis 30 kilos de compost au verger', /compost|30 kilos/i], ['la vanne 12 pendant 20 minutes', /vanne|20 minutes/i],
  ['traité les kiwis à la bouillie bordelaise', /trait/i], ['un coup de savon noir', /savon/i], ['récolté 5 kilos de carottes au jardin', /récolté|5 kilos/i], ['ramassé les kiwis', /ramassé/i], ['coupé 8 kilos d’asperges', /8 kilos/i],
  ['arrosé la 12 pendant 20 minutes', /arrosé|20 minutes/i], ['arrosé les kiwis', /arrosé/i], ['épandu du fumier au verger', /épandu/i], ['ajouté 200 grammes de cuivre', /cuivre|200 grammes/i],
  ['taillé les kiwis', /taillé/i], ['désherbé les asperges', /désherbé|asperges/i], ['paillé le rang 3', /paillé/i], ['planté des tomates en E1', /planté|tomates/i], ['semé du radis en E1', /semé|radis/i],
  ['coupé le chauffage de la serre E', /chauffage/i], ['ouvert les portes de la serre E', /portes/i], ['posé le voile sur la serre E', /voile/i], ['vu des pucerons sur les tomates', /pucerons|vu/i], ['du botrytis sur les fraises', /botrytis/i],
];
const ARRACHAGES: readonly (readonly [dit: string, mots: Mots])[] = [
  ['arraché un rang de kiwis', { type: 'arracher', espece: 'kiwis', temps: 'passe' }],
  ['arraché les kiwis', { type: 'arracher', espece: 'kiwis', temps: 'passe' }],
  ['arraché le rang 2 de kiwis', { type: 'arracher', espece: 'kiwis', rangs: [2], temps: 'passe' }],
  ['arraché la planche 2', { type: 'arracher', planches: ['2'], temps: 'passe' }],
  ['enlevé les kiwis', { type: 'arracher', espece: 'kiwis', temps: 'passe' }],
];
const CAS = ARRACHAGES.flatMap(([a, m]) => VOISINS.flatMap(([v, seDit]) => [`${a} et ${v}`, `${v} et ${a}`, `${a}, puis ${v}`].map((phrase) => [phrase, m, seDit] as const)));

describe('T183 : le geste voisin oublié par l’assistant reste à relire', () => {
  it.each(CAS)('« %s »', (phrase, modele, seDit) => {
    expect(apresTouche(phrase, [modele]).join(' ; ')).toMatch(seDit);
  });
  it.each([['arraché un rang de kiwis', ARRACHAGES[0]?.[1]], ['arraché les kiwis, il reste un rang', ARRACHAGES[0]?.[1]], ['arraché des pieds dans les kiwis au verger hier', ARRACHAGES[0]?.[1]], ['arraché les kiwis sauf le rang 1', ARRACHAGES[0]?.[1]], ['arraché la planche 2', ARRACHAGES[3]?.[1]], ['enlevé les kiwis', ARRACHAGES[0]?.[1]]])('« %s », seul : touché, plus rien à relire', (phrase, modele) => {
    expect(apresTouche(phrase, [modele ?? {}])).toEqual([]);
  });
});
