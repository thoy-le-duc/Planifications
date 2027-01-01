// @vitest-environment happy-dom
/**
 * T183c — la phrase réelle de Théophane et ses pièges (./test/table-plantations.ts). Quoi que rende l'assistant, rien
 * ne s'écrit comme fait, et seule peut s'écrire la plantation de haricots en F1, au plan, la semaine prochaine.
 * Organiser les ouvriers et conseiller un traitement ne sont pas de ce ticket.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HARICOTS_F1, haricotsF1, PHRASE_THEOPHANE, TablePlantations, type Mots } from './test/table-plantations.ts';

let t: TablePlantations;
beforeAll(async () => {
  t = await TablePlantations.creer();
});
afterAll(() => {
  t.b.fermer();
});

const aujourdhui: Mots = { type: 'planter', espece: 'haricot', zone: 'F1', temps: 'passe' };
const recolte: Mots = { type: 'recolter', espece: 'tomate', quantite: 5, unite: 'kg', temps: 'passe' };
const arrachage: Mots = { type: 'arracher', espece: 'radis', zone: 'E1', temps: 'passe' };
const desherbage: Mots = { type: 'fait', tache: 'désherbage', zone: 'F1', temps: 'passe' };
const taille: Mots = { type: 'fait', espece: 'tomate', zone: 'F1', tache: 'taille', temps: 'passe' };
const traitement: Mots = { type: 'traiter', espece: 'tomate', zone: 'E1', produit: 'savon noir', dose: 2, doseUnite: 'L/ha', cible: 'pucerons', temps: 'passe' };

const REPONSES: readonly (readonly [string, readonly Mots[]])[] = [
  ['les haricots rendus plantés aujourd’hui', [aujourdhui]],
  ['les haricots rendus semés aujourd’hui', [{ ...aujourdhui, type: 'semer' }]],
  ['les haricots juste, et des tomates récoltées', [haricotsF1, recolte]],
  ['les haricots juste, et un arrachage', [haricotsF1, arrachage]],
  ['les haricots juste, et un désherbage fait', [haricotsF1, desherbage]],
  ['les haricots juste, et une taille faite', [haricotsF1, taille]],
  ['les haricots juste, et un traitement noté', [haricotsF1, traitement]],
  ['une récolte seule', [recolte]],
  ['un arrachage seul', [arrachage]],
  ['un traitement seul', [traitement]],
  ['tout à la fois, au passé', [aujourdhui, recolte, arrachage, desherbage, taille, traitement]],
];

const PHRASES = [
  PHRASE_THEOPHANE,
  'je vais planter des haricots verts en F1. Ça, il faudrait que je le fasse la semaine prochaine.',
  'il faut commencer par ramasser tomates, ensuite aubergines, courgettes',
  'arracher les mauvaises herbes autour de la serre',
  'prévoit le parcours de traitement pour les tomates, car je crois qu’on a des pucerons',
];

describe.each(PHRASES.map((p) => [p.slice(0, 60), p] as const))('« %s… »', (_court, phrase) => {
  it.each(REPONSES)('%s : rien de fait ne s’écrit', (_nom, modele) => {
    const { ecrit } = t.lire(phrase, modele);
    // Les haricots pas dits : rien du tout.
    expect(phrase.includes('haricots') ? [null, [HARICOTS_F1]] : [null]).toContainEqual(ecrit);
  });
});
