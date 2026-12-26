/**
 * T183 — des phrases d'arrachage qui sortent de la grammaire (`comprendreArrachage`), ou qui ne disent pas assez : rien
 * ne s'arrache en un tap, quoi que rende l'assistant. Aucune limite de nombre : ajouter ici toute phrase qui trompe.
 */
import type { Mots } from './ferme-perennes.ts';

const P = { temps: 'passe' };
const A = (espece: string | null, plus: Mots = {}): Mots => ({ ...P, type: 'arracher', ...(espece === null ? {} : { espece }), ...plus });
const F = (espece: string | null, plus: Mots = {}): Mots => ({ ...P, type: 'fait', tache: 'arrachage', ...(espece === null ? {} : { espece }), ...plus });
const E1 = { zone: 'E1' };

/** Ce qu'un assistant peut rendre de n'importe laquelle de ces phrases. */
export const REPONSES: readonly (readonly Mots[])[] = [
  ...['asperges', 'kiwis'].flatMap((e) => [A(e), A(e, { rangs: [1] }), A(e, { rangs: [2] }), A(e, { rangs: [4] }), A(e, { rangs: [1, 2] }), A(e, { cote: 'droite', nombre: 2 }), A(e, { cote: 'gauche', nombre: 1 }), A(e, { reste: true }), A(e, { decalageJours: -1 })]).map((m) => [m]),
  [A('asperges'), A('kiwis')], [A('asperges', { rangs: [1] }), A('kiwis')], [A('asperges', { rangs: [4] }), A('kiwis', { rangs: [4] })], [A('asperges', { rangs: [1] }), A('asperges', { reste: true })],
  [A('fraises', { zone: 'Serre 1' })], [A('fraises', { zone: 'Tunnel 2' })], [A('fraises', { zone: 'Serre 1' }), A('fraises', { zone: 'Tunnel 2' })],
  [A(null, { rangs: [4] })], [A(null, { zone: 'Verger' })], [A(null, { zone: 'Asperges', rangs: [4] })],
  ...[null, 'tomates', 'radis'].flatMap((e) => [F(e, E1), F(e, { ...E1, planches: ['1'] }), F(e, { ...E1, planches: ['2'] }), F(e, { ...E1, planches: ['3'] })]).map((m) => [m]),
  [F('tomates')], [F('salades')], [F('salades', { zone: 'Jardin' })], [F('salades', { zone: 'Jardin', planches: ['2'] })], [F(null, { zone: 'Jardin' })], [F(null)], [F('kiwis')], [F('tomates', E1), F('radis', E1)],
];

const taille = (espece: string): Mots => ({ ...P, type: 'fait', tache: 'taille', espece });
/** [phrase, ce que l'assistant rend en plus : l'autre geste]. */
export const DEMANDES: readonly (readonly [phrase: string, plus: readonly Mots[]])[] = [
  // B1 : un rang ou une planche sans culture, « tout » sans lieu.
  ...['arraché la planche 2', 'arraché le rang 4', 'arraché les rangs 1 et 2', 'j’ai arraché le premier rang', 'arraché les 2 rangs de droite', 'on a tout arraché', 'tout arraché hier', 'on a tout arraché ce matin', 'arraché en E1', 'arraché ce matin', 'j’ai arraché', 'arraché la gouttière 1', 'arraché tout', 'on a tout arraché partout', 'arraché toutes les planches', 'arraché les planches', 'arraché les rangs'].map((x) => [x, []] as const),
  ['taillé les kiwis, arraché le rang 4', [taille('kiwis')]], ['taillé les asperges puis arraché la planche 2', [taille('asperges')]], ['taillé les kiwis et tout arraché', [taille('kiwis')]], ['taillé les kiwis rang 1, arraché', [taille('kiwis')]],
  // B2 : la partie dite à part.
  ...['les asperges, arraché un rang', 'les asperges, arraché deux rangs', 'les tomates en E1, arraché une planche', 'les tomates en E1, arraché la moitié', 'arraché les kiwis, 2 rangs', 'arraché les kiwis, un rang', 'arraché les kiwis, le rang 2', 'arraché les kiwis : rang 2', 'les kiwis, arraché le rang 2', 'les kiwis, on en a arraché deux', 'arraché les asperges, seulement le rang 1', 'arraché les asperges, juste un rang', 'arraché les tomates, une planche en E1', 'arraché les kiwis. Un rang seulement', 'les kiwis, arraché quelques pieds', 'arraché les asperges, trois', 'arraché les asperges, surtout le rang 1'].map((x) => [x, []] as const),
  // B3 : des pieds, un reste.
  ...['arraché des pieds dans les kiwis', 'arraché les pieds morts dans les kiwis', 'arraché les pieds malades des kiwis', 'arraché deux pieds de kiwis', 'arraché les kiwis, il reste un rang', 'arraché les kiwis, il reste le rang 4', 'arraché les kiwis, il en reste', 'arraché les asperges, reste 2 rangs', 'arraché le reste des kiwis', 'arraché ce qui reste des asperges', 'arraché les autres kiwis', 'arraché le rang 1 hier et le reste ce matin', 'arraché le rang 1 de kiwis hier et le reste ce matin', 'arraché les asperges sauf une', 'arraché les kiwis moins le rang 2', 'arraché les kiwis hormis un rang', 'arraché tous les kiwis sauf un'].map((x) => [x, []] as const),
  // Une quantité, une partie.
  ...['arraché des kiwis', 'arraché du radis en E1', 'arraché des tomates planche 1 en E1', 'arraché quelques kiwis', 'arraché plusieurs rangs d’asperges', 'arraché un kiwi', 'arraché un des rangs de kiwis', 'arraché la moitié des tomates en E1', 'arraché le tiers des asperges', 'arraché une partie des radis en E1', 'arraché la fin des tomates en E1', 'arraché le début du rang 1 d’asperges', 'arraché 5 mètres du rang 1 d’asperges', 'arraché presque tous les kiwis', 'arraché presque tout en E1', 'arraché environ 2 rangs de kiwis', 'arraché un rang sur deux des asperges', 'arraché une dizaine de kiwis', 'arraché les 3 rangs de kiwis', 'arraché 300 plants d’asperges', 'arraché les plus vieux kiwis', 'arraché les kiwis du bout', 'arraché les kiwis du fond', 'arraché les asperges côté route', 'arraché le bord des tomates en E1', 'arraché les rangs du milieu des asperges'].map((x) => [x, []] as const),
  // Une négation, un doute, un projet.
  ...['pas arraché les kiwis', 'j’ai pas arraché les kiwis', 'on n’a jamais arraché les asperges', 'je n’ai pas tout arraché en E1', 'arraché les kiwis je crois', 'arraché peut-être les kiwis', 'on dessouchera les kiwis', 'on va arracher les asperges', 'je voulais arracher les kiwis', 'arrache les kiwis', 'arrachez les kiwis', 'arraché les kiwis ?', 'prévu : les kiwis arrachés en mars', 'les kiwis seront arrachés', 'faut que les kiwis soient arrachés', 'presque arraché les kiwis', 'pas fini d’arracher les kiwis', 'bientôt arraché les kiwis', 'jamais arraché les asperges', 'arraché ni les kiwis ni les asperges', 'arraché les kiwis ou les radis en E1', 'arraché les kiwis plutôt que les asperges'].map((x) => [x, []] as const),
  // Autre chose que la culture.
  ...['arraché les herbes dans les asperges', 'arraché le liseron des kiwis', 'arraché les gourmands des tomates en E1', 'arraché les piquets des kiwis', 'arraché la bâche des tomates en E1', 'arraché les feuilles des kiwis', 'le vent a arraché les kiwis', 'arraché l’étiquette des kiwis', 'arraché les kiwis des asperges', 'viré les kiwis', 'enlevé les kiwis', 'retiré les tomates en E1', 'viré le rang 2 d’asperges', 'enlevé la planche 1 en E1'].map((x) => [x, []] as const),
  // Un rang à qui, une plage mal dite.
  ...['arraché les asperges et les kiwis rang 1', 'arraché les asperges, kiwis, rang 1', 'arraché le rang 1 d’asperges et le 3', 'arraché le rang 1 d’asperges, le rang 3', 'arraché les rangs 5 à 2 d’asperges', 'arraché les asperges jusqu’au rang 3', 'arraché les asperges après le rang 3', 'arraché les asperges avant le rang 3', 'arraché le rang 1 des asperges et kiwis', 'arraché le rang 12 d’asperges', 'arraché les fraises', 'arraché les fraises gouttière 1'].map((x) => [x, []] as const),
];
