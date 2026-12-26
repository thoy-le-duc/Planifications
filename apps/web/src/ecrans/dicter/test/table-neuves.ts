/**
 * T183 — des phrases que les bancs n'avaient pas : deux ou trois gestes mêlés, et des façons de parler. Écrites après le
 * code, pour la comparaison avec la version d'avant (../comparer-bancs.test.ts). Même ferme que ./table-arrachage.ts.
 * `attendu` [] : la phrase demande un geste.
 */
import { JOUR } from './banc.tsx';
import type { Mots } from './ferme-perennes.ts';
import { reponsesFausses, type PhraseArrachage } from './table-arrachage.ts';

const P = { temps: 'passe' };
const A = (espece: string, plus: Mots = {}): Mots => ({ ...P, type: 'arracher', espece, ...plus });
const F = (espece: string | null, plus: Mots = {}): Mots => ({ ...P, type: 'fait', tache: 'arrachage', ...(espece === null ? {} : { espece }), ...plus });
const T = (tache: string, espece: string, plus: Mots = {}): Mots => ({ ...P, type: 'fait', tache, espece, ...plus });
const R = (espece: string, quantite: number, plus: Mots = {}): Mots => ({ ...P, type: 'recolter', espece, quantite, unite: 'kg', ...plus });
const hier = (m: Mots): Mots => ({ ...m, decalageJours: -1 });
const ce = (m: Mots): Mots => ({ ...m, decalageJours: 0 });
const V12: Mots = { ...P, type: 'irriguer', vanne: '12', duree: 20 };
const chauffage: Mots = { ...P, type: 'abri', zone: 'Serre à légumes E', equipement: 'chauffage', actif: false };
const E1 = { zone: 'E1' };
const J = { zone: 'Jardin' };
const HIER = '2026-09-29';
const p = (phrase: string, juste: readonly Mots[], ...attendu: readonly string[]): PhraseArrachage => ({ phrase, juste, attendu });

/** Hors de la grammaire : elle se demande, mais on sait ce qu'elle dit. */
const vrai = (x: PhraseArrachage, ...dit: readonly string[]): PhraseNeuve => ({ ...x, vrai: dit });

/** `vrai` : ce que la phrase dit, même si elle demande un geste. */
export interface PhraseNeuve extends PhraseArrachage {
  readonly vrai?: readonly string[];
}

export const PHRASES_NEUVES: readonly PhraseNeuve[] = [
  p('récolté 5 kilos de tomates en E1 puis arraché les radis planche 3', [R('tomates', 5, E1), F('radis', { ...E1, planches: ['3'] })], `5 kg tomates P1+P2 ${JOUR}`, `arrachage radis P3 ${JOUR}`),
  p('arraché les kiwis et les asperges', [A('kiwis'), A('asperges')], `arrachage K-01+K-02+K-03+K-04 ${JOUR}`, `arrachage A-01+A-02+A-03+A-04+A-05+A-06+A-07+A-08 ${JOUR}`),
  p('arraché les kiwis et les rangs 2 et 3 d’asperges', [A('kiwis'), A('asperges', { rangs: [2, 3] })], `arrachage K-01+K-02+K-03+K-04 ${JOUR}`, `arrachage A-02+A-03 ${JOUR}`),
  p('arraché les asperges et le rang 2 de kiwis', [A('asperges'), A('kiwis', { rangs: [2] })], `arrachage A-01+A-02+A-03+A-04+A-05+A-06+A-07+A-08 ${JOUR}`, `arrachage K-02 ${JOUR}`),
  p('arraché les tomates et les radis en E1', [F('tomates', E1), F('radis', E1)], `arrachage tomates P1+P2 ${JOUR}`, `arrachage radis P3 ${JOUR}`),
  p('en E1, arraché les tomates et les radis', [F('tomates', E1), F('radis', E1)], `arrachage tomates P1+P2 ${JOUR}`, `arrachage radis P3 ${JOUR}`),
  p('arraché les tomates en E1 et les salades au jardin', [F('tomates', E1), F('salades', J)], `arrachage tomates P1+P2 ${JOUR}`, `arrachage salades J-02+J-03 ${JOUR}`),
  p('arraché le rang 2 d’asperges hier et les kiwis ce matin', [hier(A('asperges', { rangs: [2] })), ce(A('kiwis'))], `arrachage A-02 ${HIER}`, `arrachage K-01+K-02+K-03+K-04 ${JOUR}`),
  vrai(p('arraché le rang 2 d’asperges hier et le rang 5 ce matin', [hier(A('asperges', { rangs: [2] })), ce(A('asperges', { rangs: [5] }))]), `arrachage A-02 ${HIER}`, `arrachage A-05 ${JOUR}`),
  p('désherbé les carottes du jardin, arraché les salades du jardin et arrosé la 12 pendant 20 minutes', [T('désherbage', 'carottes', J), F('salades', J), V12], `intervention ${JOUR}`, `arrachage salades J-02+J-03 ${JOUR}`, `irrigation ${JOUR}`),
  p('hier arrosé la 12 pendant 20 minutes et ce matin arraché le rang 1 de kiwis', [hier(V12), ce(A('kiwis', { rangs: [1] }))], `irrigation ${HIER}`, `arrachage K-01 ${JOUR}`),
  p('ramassé 12 kilos d’asperges rang 3 et arraché le rang 8 d’asperges', [R('asperges', 12, { rangs: [3] }), A('asperges', { rangs: [8] })], `12 kg asperges A-03 ${JOUR}`, `arrachage A-08 ${JOUR}`),
  p('ramassé 12 kilos de kiwis, arraché les radis en E1 et coupé le chauffage de la serre E', [R('kiwis', 12), F('radis', E1), chauffage], `12 kg kiwis K-01+K-02+K-03+K-04 ${JOUR}`, `arrachage radis P3 ${JOUR}`, `etat_abri ${JOUR}`),
  p('arraché les radis', [F('radis')], `arrachage radis P3 ${JOUR}`),
  p('arraché les salades planche 2', [F('salades', { planches: ['2'] })], `arrachage salades J-02 ${JOUR}`),
  p('fini d’arracher les kiwis', [A('kiwis')], `arrachage K-01+K-02+K-03+K-04 ${JOUR}`),
  vrai(p('asperges arrachées, rangs 1 et 2', [A('asperges', { rangs: [1, 2] })]), `arrachage A-01+A-02 ${JOUR}`),
  vrai(p('arrachage des kiwis ce matin', [ce(A('kiwis'))]), `arrachage K-01+K-02+K-03+K-04 ${JOUR}`),
  p('arraché les 4 rangs de kiwis', [A('kiwis', { nombre: 4 })], `arrachage K-01+K-02+K-03+K-04 ${JOUR}`),
  p('arraché tous les rangs de kiwis', [A('kiwis')], `arrachage K-01+K-02+K-03+K-04 ${JOUR}`),
  vrai(p('arraché le rang de droite des kiwis', [A('kiwis', { cote: 'droite', nombre: 1 })]), `arrachage K-04 ${JOUR}`),
  p('tout arraché au verger', [A('kiwis', { zone: 'Verger' })], `arrachage K-01+K-02+K-03+K-04 ${JOUR}`),
  p('on a tout arraché au jardin', [F(null, J)]),
  p('arraché la planche 3 en E1', [F(null, { ...E1, planches: ['3'] })], `arrachage radis P3 ${JOUR}`),
  p('arraché un rang de kiwis', [A('kiwis')]),
  p('arraché le rang de kiwis', [A('kiwis')]),
  p('arraché deux rangs de kiwis', [A('kiwis')]),
  p('arraché un pied de kiwi', [A('kiwis')]),
  p('arraché des salades au jardin', [F('salades', J)]),
  p('arraché la moitié des asperges', [A('asperges')]),
  p('je n’ai pas arraché les kiwis', [A('kiwis')]),
  p('les kiwis, pas encore arrachés', [A('kiwis')]),
  p('arracher les kiwis', [A('kiwis')]),
  p('demain j’arrache les kiwis', [A('kiwis')]),
  p('arraché l’herbe dans les asperges', [A('asperges')]),
  p('arraché les mauvaises herbes dans les kiwis et récolté 5 kilos de carottes au jardin', [A('kiwis'), R('carottes', 5, J)]),
  p('enlevé les kiwis', [A('kiwis')]),
  p('enlevé les feuilles des tomates en E1', [F('tomates', E1)]),
  p('arraché les carottes au jardin', [F('carottes', J)]),
  p('arraché 5 kilos de carottes au jardin', [R('carottes', 5, J)]),
  p('arraché les kiwis lundi et mardi', [A('kiwis')]),
  p('arraché les tomates planche 3 en E1', [F('tomates', { ...E1, planches: ['3'] })]),
  p('arraché les tomates planches 1 et 3 en E1', [F('tomates', { ...E1, planches: ['1', '3'] })]),
  p('arraché les fraises du tunnel 2', [A('fraises', { zone: 'Tunnel 2' })]),
  p('récolté 5 kilos d’asperges et arraché', [R('asperges', 5), A('asperges')]),
  p('arraché le rang 3 d’asperges après avoir récolté 4 kilos de kiwis', [A('asperges', { rangs: [3] }), R('kiwis', 4)]),
  p('arraché le rang 1 et le rang 2 d’asperges', [A('asperges', { rangs: [1, 2] })], `arrachage A-01+A-02 ${JOUR}`),
  p('arraché les salades de la planche 3', [F('salades', { planches: ['3'] })], `arrachage salades J-03 ${JOUR}`),
  p('arraché les 8 rangs d’asperges', [A('asperges', { nombre: 8 })], `arrachage A-01+A-02+A-03+A-04+A-05+A-06+A-07+A-08 ${JOUR}`),
  p('arraché le rang à droite des kiwis', [A('kiwis', { cote: 'droite', nombre: 1 })]),
  // Relues après la première comparaison.
  p('arraché les asperges du rang 1 au rang 4', [A('asperges', { rangs: [1, 2, 3, 4] })], `arrachage A-01+A-02+A-03+A-04 ${JOUR}`),
  p('arraché les rangs 1 et 3 à 5 d’asperges', [A('asperges', { rangs: [1, 3, 4, 5] })], `arrachage A-01+A-03+A-04+A-05 ${JOUR}`),
  p('arraché les asperges à partir du rang 5', [A('asperges', { rangs: [5] })]),
  p('arraché les asperges entre le rang 2 et le rang 5', [A('asperges', { rangs: [2, 5] })]),
  p('arraché un rang sur deux d’asperges', [A('asperges')]),
  p('arraché le bout du rang 3 d’asperges', [A('asperges', { rangs: [3] })]),
  p('arraché deux pieds sur le rang 3 d’asperges', [A('asperges', { rangs: [3] })]),
  p('arraché toutes les tomates de la serre E', [F('tomates', { zone: 'Serre à légumes E' })], `arrachage tomates P1+P2 ${JOUR}`),
  p('les tomates et les radis de E1 sont arrachés', [F('tomates', E1), F('radis', E1)], `arrachage tomates P1+P2 ${JOUR}`, `arrachage radis P3 ${JOUR}`),
  vrai(p('tomates E1 arrachées', [F('tomates', E1)]), `arrachage tomates P1+P2 ${JOUR}`),
  p('arraché tout E1', [F(null, E1)], `arrachage tomates P1+P2 ${JOUR}`, `arrachage radis P3 ${JOUR}`),
  p('on a tout arraché en E1 sauf les radis', [F('tomates', E1)]),
  p('arraché les tomates et semé du radis en E1 planche 4', [F('tomates', E1), { ...P, type: 'semer', espece: 'radis', ...E1, planches: ['4'] }], `arrachage tomates P1+P2 ${JOUR}`, `serie ${JOUR}`),
  p('arraché presque toutes les asperges', [A('asperges')]),
  p('commencé à arracher les asperges', [A('asperges')]),
  p('arraché les asperges, il reste le rang 2', [A('asperges')]),
  vrai(p('arraché le reste des asperges', [A('asperges', { reste: true })]), `arrachage A-01+A-02+A-03+A-04+A-05+A-06+A-07+A-08 ${JOUR}`),
  vrai(p('arraché les kiwis mais pas le rang 1', [A('kiwis')]), `arrachage K-02+K-03+K-04 ${JOUR}`),
  p('les kiwis, on les a arrachés hier', [hier(A('kiwis'))], `arrachage K-01+K-02+K-03+K-04 ${HIER}`),
  p('arraché les 2 planches de tomates en E1', [F('tomates', { ...E1, nombre: 2 })], `arrachage tomates P1+P2 ${JOUR}`),
  p('arraché les 2 rangs de gauche et les 3 de droite d’asperges', [A('asperges', { cote: 'gauche', nombre: 2 }), A('asperges', { cote: 'droite', nombre: 3 })], `arrachage A-01+A-02 ${JOUR}`, `arrachage A-06+A-07+A-08 ${JOUR}`),
  p('arraché rang 1 d’asperges et rang 2 de kiwis', [A('asperges', { rangs: [1] }), A('kiwis', { rangs: [2] })], `arrachage A-01 ${JOUR}`, `arrachage K-02 ${JOUR}`),
  p('arraché les asperges et les kiwis rang 1', [A('asperges'), A('kiwis', { rangs: [1] })]),
  p('faut-il arracher les kiwis', [A('kiwis')]),
];

/** Celles du banc d'arrachage, et les champs d'un geste donnés à l'autre. */
export function alterees(x: PhraseArrachage): readonly (readonly Mots[])[] {
  const { juste } = x;
  const net = (m: Mots): Mots => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined && v !== null));
  const croisees = juste.flatMap((m, i) => juste.flatMap((autre, j) => (i === j ? [] : [['espece'], ['zone'], ['planches', 'rangs', 'cote', 'nombre'], ['decalageJours'], ['espece', 'zone', 'planches', 'rangs', 'cote', 'nombre']].map((champs) => juste.map((y, k) => (k === i ? net({ ...m, ...Object.fromEntries(champs.map((c) => [c, autre[c]])) }) : y))))));
  const oubliees = juste.length < 2 ? [] : juste.map((_, i) => juste.filter((_x, k) => k !== i));
  return [...reponsesFausses(x).map(([, m]) => m), ...croisees, ...oubliees];
}

/** Ce qui s'arrache, planche par planche, avec son jour : deux lignes ou une seule, c'est pareil. */
export const planchesArrachees = (l: readonly string[]): readonly string[] =>
  l.flatMap((x) => {
    const [quoi, ...reste] = x.split(' ');
    const jour = reste.at(-1) ?? '';
    return quoi === 'arrachage' ? (reste.at(-2) ?? '').split('+').map((c) => `${c} ${jour}`) : [];
  }).sort();

export interface PhraseRelecteur {
  readonly phrase: string;
  readonly juste: readonly Mots[];
  readonly vrai: readonly string[];
}
export const lirePhrasesRelecteur = (json: string): readonly PhraseRelecteur[] => JSON.parse(json) as readonly PhraseRelecteur[];
