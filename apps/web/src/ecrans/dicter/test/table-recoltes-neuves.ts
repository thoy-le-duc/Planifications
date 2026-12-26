/**
 * T183b — des phrases de récolte écrites par le développeur APRÈS le code et sans regarder les tables, pour voir ce que la
 * grammaire laisse passer. Même ferme, mêmes classes et mêmes réponses fausses que ./table-recoltes-series.ts.
 */
import { JOUR } from './banc.tsx';
import type { Classe, Mots, PhraseSerie } from './table-recoltes-series.ts';

const HIER = '2026-09-29';
const R = (espece: string, quantite: number | null, unite: string | null = 'kg', plus: Mots = {}): Mots => ({ type: 'recolter', espece, quantite, unite, temps: 'passe', ...plus });
const p = (classe: Classe, phrase: string, juste: Mots | readonly Mots[], ...attendu: readonly string[]): PhraseSerie => ({ classe, phrase, juste: Array.isArray(juste) ? (juste as readonly Mots[]) : [juste as Mots], attendu: attendu.map((a) => (/\d{4}-\d{2}-\d{2}$/.test(a) ? a : `${a} ${JOUR}`)) });
const tap = (phrase: string, juste: Mots | readonly Mots[], ...attendu: readonly string[]): PhraseSerie => p('tap', phrase, juste, ...attendu);
const tolere = (phrase: string, juste: Mots | readonly Mots[], ...attendu: readonly string[]): PhraseSerie => p('tolere', phrase, juste, ...attendu);
const demander = (phrase: string, juste: Mots | readonly Mots[]): PhraseSerie => p('demander', phrase, juste);
const E1 = { zone: 'E1' };
const JA = { zone: 'Jardin' };
const hier = { decalageJours: -1 };
const TOM = 'tomates P1+P2 (délai)';
const CAR = 'carottes J-01';
const RAD = 'radis P4';
const SAL = 'salades J-02+J-03 (délai)';
const HAR = 'haricots T2-P01';
const CHO = 'choux C-01+C-02';
const COUJ = 'courgettes J-04';
const COUS = 'courgettes S-01 (délai)';

export const PHRASES_NEUVES_SERIES: readonly PhraseSerie[] = [
  // Claires.
  tap('ce midi on a ramassé 17 kilos de tomates en E1', R('tomate', 17, 'kg', { ...E1, decalageJours: 0 }), `17 kg ${TOM}`),
  tap('hier matin cueilli 4 kilos de haricots au tunnel 2', R('haricot', 4, 'kg', { zone: 'Tunnel 2', ...hier }), `4 kg ${HAR} ${HIER}`),
  tap('récolté 22 kilos de carottes sur la planche 1 du jardin', R('carotte', 22, 'kg', { ...JA, planches: ['1'] }), `22 kg ${CAR}`),
  tap('les carottes, 9 kilos, hier', R('carotte', 9, 'kg', hier), `9 kg ${CAR} ${HIER}`),
  tap('au jardin, planche 4, 6 kilos de courgettes', R('courgette', 6, 'kg', { ...JA, planches: ['4'] }), `6 kg ${COUJ}`),
  tap('radis E1 planche 4 25 bottes', R('radis', 25, 'botte', { ...E1, planches: ['4'] }), `25 botte ${RAD}`),
  tap('ramassé les haricots ce matin, 3 kilos 200', R('haricot', 3.2, 'kg', { decalageJours: 0 }), `3.2 kg ${HAR}`),
  tap('hier soir 14 bottes de radis en E1', R('radis', 14, 'botte', { ...E1, ...hier }), `14 botte ${RAD} ${HIER}`),
  tap('on a récolté des carottes au jardin, 13 kilos', R('carotte', 13, 'kg', JA), `13 kg ${CAR}`),
  tap('mardi ramassé 5 kilos de choux', R('chou', 5, 'kg', { quand: 'mardi' }), `5 kg ${CHO} ${HIER}`),
  tap('ramassé 4 kilos de tomates cœur de pigeon hier', R('tomate', 4, 'kg', { variete: 'Cœur de pigeon', ...hier }), `4 kg ${TOM} ${HIER}`),
  tap('0,8 kilo de haricots', R('haricot', 0.8), `0.8 kg ${HAR}`),
  tap('dans le jardin 2 kilos et demi de carottes', R('carotte', 2.5, 'kg', JA), `2.5 kg ${CAR}`),
  tap('récolté 7 kilos de tomates sur les planches 1 et 2 de E1', R('tomate', 7, 'kg', { ...E1, planches: ['1', '2'] }), `7 kg ${TOM}`),
  tap('récolté 11 kilos de tomates planches 1 à 2', R('tomate', 11, 'kg', { planches: ['1', '2'] }), `11 kg ${TOM}`),
  demander('tomates de la première planche', R('tomate', null, null, { planches: ['1'] })),
  tap('rentré les courgettes de la serre 1 : 8 kilos', R('courgette', 8, 'kg', { zone: 'Serre 1' }), `8 kg ${COUS}`),
  tap('sorti 45 kilos de choux du grand champ avant-hier', R('chou', 45, 'kg', { zone: 'Grand champ', decalageJours: -2 }), `45 kg ${CHO} 2026-09-28`),
  tap('il y a deux jours j’ai cueilli 6 barquettes de haricots', R('haricot', 6, 'barquette', { decalageJours: -2 }), `6 barquette ${HAR} 2026-09-28`),
  tap('récolté 1200 grammes de radis', R('radis', 1.2), `1.2 kg ${RAD}`),
  tap('cent vingt kilos de tomates', R('tomate', 120), `120 kg ${TOM}`),
  tap('récolté 8 kilos de choux en C-02', R('chou', 8, 'kg', { planches: ['C-02'] }), '8 kg choux C-02'),
  tap('carottes J-01 14 kilos', R('carotte', 14, 'kg', { planches: ['J-01'] }), `14 kg ${CAR}`),
  demander('récolté 8 kilos de tomates en C-02', R('chou', 8, 'kg', { planches: ['C-02'] })),
  // Plusieurs.
  tap('ramassé 6 kilos de carottes et 9 kilos de courgettes au jardin', [R('carotte', 6), R('courgette', 9, 'kg', JA)], `6 kg ${CAR}`, `9 kg ${COUJ}`),
  tap('au jardin 6 kilos de carottes, 9 kilos de courgettes et 12 pièces de salades', [R('carotte', 6, 'kg', JA), R('courgette', 9, 'kg', JA), R('salade', 12, 'piece', JA)], `6 kg ${CAR}`, `9 kg ${COUJ}`, `12 piece ${SAL}`),
  tap('tomates 15 kilos, haricots 4 kilos, radis 10 bottes', [R('tomate', 15), R('haricot', 4), R('radis', 10, 'botte')], `15 kg ${TOM}`, `4 kg ${HAR}`, `10 botte ${RAD}`),
  tap('hier 5 kilos de courgettes à la serre 1, 4 kilos au jardin', [R('courgette', 5, 'kg', { zone: 'Serre 1', ...hier }), R('courgette', 4, 'kg', { ...JA, ...hier })], `5 kg ${COUS} ${HIER}`, `4 kg ${COUJ} ${HIER}`),
  tap('récolté 10 kilos de tomates puis 3 kilos de haricots', [R('tomate', 10), R('haricot', 3)], `10 kg ${TOM}`, `3 kg ${HAR}`),
  tap('8 kilos de tomates planche 2 et 6 kilos planche 1', [R('tomate', 8, 'kg', { planches: ['2'] }), R('tomate', 6, 'kg', { planches: ['1'] })], '8 kg tomates P2 (délai)', '6 kg tomates P1'),
  tap('5 kilos de tomates 3 kilos de carottes', [R('tomate', 5), R('carotte', 3)], `5 kg ${TOM}`, `3 kg ${CAR}`),
  tolere('récolté 5 kilos de tomates hier et 3 kilos de carottes', [R('tomate', 5, 'kg', hier), R('carotte', 3, 'kg', hier)], `5 kg ${TOM} ${HIER}`, `3 kg ${CAR} ${HIER}`),
  tolere('récolté 5 kilos de tomates. 3 kilos de carottes.', [R('tomate', 5), R('carotte', 3)], `5 kg ${TOM}`, `3 kg ${CAR}`),
  // Avec un autre geste.
  demander('arrosé la 12 pendant 15 minutes et ramassé 5 kilos de haricots hier', [{ type: 'irriguer', vanne: '12', duree: 15, temps: 'passe', ...hier }, R('haricot', 5, 'kg', hier)]),
  tap('hier en E1 désherbé les tomates et récolté 8 bottes de radis', [{ type: 'fait', tache: 'désherbage', espece: 'tomate', zone: 'E1', temps: 'passe', ...hier }, R('radis', 8, 'botte', { ...E1, ...hier })], `intervention ${HIER}`, `8 botte ${RAD} ${HIER}`),
  tap('ouvert les portes de la serre E, récolté 6 kilos de tomates en E1', [{ type: 'abri', zone: 'Serre à légumes E', equipement: 'portes', actif: true, temps: 'passe' }, R('tomate', 6, 'kg', E1)], 'etat_abri', `6 kg ${TOM}`),
  // Un autre geste dit, et tu par l'assistant.
  demander('récolté 6 kilos de tomates en E1 et taillé', R('tomate', 6, 'kg', E1)),
  demander('récolté 6 kilos de tomates en E1 et mis du paillage', R('tomate', 6, 'kg', E1)),
  demander('récolté 6 kilos de tomates en E1 et planté des radis', R('tomate', 6, 'kg', E1)),
  demander('récolté 6 kilos de tomates en E1 et ouvert la serre', R('tomate', 6, 'kg', E1)),
  demander('récolté 6 kilos de tomates en E1 et ébourgeonné', R('tomate', 6, 'kg', E1)),
  demander('récolté 6 kilos de tomates, hier semé des radis', R('tomate', 6)),
  demander('récolté 6 kilos de tomates et hier soir planté des carottes', R('tomate', 6)),
  demander('arraché les carottes, 6 kilos', R('carotte', 6)),
  // Floues.
  demander('récolté presque 8 kilos de tomates', R('tomate', 8)),
  demander('dans les 20 kilos de carottes', R('carotte', 20)),
  demander('entre 5 et 6 kilos de haricots', R('haricot', 6)),
  demander('plus de 5 kilos de tomates', R('tomate', 5)),
  demander('pas loin de 30 kilos de tomates', R('tomate', 30)),
  demander('5 à 6 kilos de tomates', R('tomate', 6)),
  demander('5-6 kilos de tomates', R('tomate', 6)),
  demander('quelques kilos de tomates', R('tomate', 3)),
  demander('récolté 3 kilos de tomates par planche', R('tomate', 3)),
  demander('3 kilos de tomates par planche en E1', R('tomate', 3, 'kg', E1)),
  demander('récolté 6 barquettes de 250 grammes de haricots', R('haricot', 6, 'barquette')),
  demander('récolté 2 fois 5 kilos de tomates', R('tomate', 5)),
  demander('3 sacs de 10 kilos de carottes', R('carotte', 10)),
  demander('10 kilos de tomates moches', R('tomate', 10)),
  demander('10 kilos de tomates dont 2 pourris', R('tomate', 10)),
  demander('10 kilos de tomates moins 2 kilos', R('tomate', 8)),
  demander('la moitié des radis, 5 bottes', R('radis', 5, 'botte')),
  demander('récolté 4 kilos de tomates planche 5', R('tomate', 4, 'kg', { planches: ['1'] })),
  demander('récolté 4 kilos de courgettes planche 2', R('courgette', 4, 'kg', { planches: ['2'] })),
  demander('récolté 4 kilos de tomates planche 1 ou 2', R('tomate', 4, 'kg', { planches: ['1'] })),
  demander('4 kilos de tomates en E1 et au jardin', R('tomate', 4, 'kg', E1)),
  demander('hier et ce matin 12 kilos de tomates', R('tomate', 12)),
  demander('12 kilos de tomates cette semaine', R('tomate', 12)),
  demander('12 kilos de tomates depuis lundi', R('tomate', 12)),
  demander('12 kilos de tomates la semaine dernière', R('tomate', 12)),
  demander('5 kilos de tomates, 7 kilos de tomates', R('tomate', 7)),
  demander('8 kilos de radis au jardin', R('radis', 8, 'kg', E1)),
  demander('6 kilos de tomates Capriccio', R('tomate', 6, 'kg', { variete: 'Capriccio' })),
  // Après la relecture : nombres, mots de tous les jours, unité d'avant.
  tap('vingt-deux bottes de radis en E1', R('radis', 22, 'botte', E1), `22 botte ${RAD}`),
  tap('récolté mille deux cents kilos de choux', R('chou', 1200), `1200 kg ${CHO}`),
  tap('haricots au tunnel, 4 kilos', R('haricot', 4, 'kg', { zone: 'Tunnel 2' }), `4 kg ${HAR}`),
  tap('8 kilos de carottes nouvelles au jardin', R('carotte', 8, 'kg', JA), `8 kg ${CAR}`),
  tap('24 salades planche 2 du jardin et 18 planche 3', [R('salade', 24, 'piece', { ...JA, planches: ['2'] }), R('salade', 18, 'piece', { ...JA, planches: ['3'] })], '24 piece salades J-02', '18 piece salades J-03 (délai)'),
  demander('12 kilos de tomates et 2 en E1', R('tomate', 12)),
  demander('5 kilos de carottes, 3 hier', R('carotte', 5)),
  demander('20 choux au champ 2', R('chou', 20, 'piece')),
  demander('12000 kilos de choux', R('chou', 12000)),
  demander('3 choux cerises', R('chou', 3, 'piece')),
  demander('5 kilos de tomates cerises, 3 kilos de tomates anciennes', [R('tomate', 5), R('tomate', 3)]),
  demander('trois quatre cents kilos de choux', R('chou', 400)),
  // Ni fait, ni récolté.
  demander('demain 10 kilos de tomates', R('tomate', 10)),
  demander('on récolte 10 kilos de tomates', R('tomate', 10)),
  demander('j’ai 10 kilos de tomates', R('tomate', 10)),
  demander('il reste 10 kilos de tomates', R('tomate', 10)),
  demander('il manque 10 kilos de tomates', R('tomate', 10)),
  demander('commandé 10 kilos de carottes', R('carotte', 10)),
  demander('pesé 10 kilos de carottes', R('carotte', 10)),
  demander('j’ai plus récolté 5 kilos de tomates', R('tomate', 5)),
  demander('lavé 10 kilos de carottes', R('carotte', 10)),
  demander('j’ai jamais récolté 10 kilos de tomates', R('tomate', 10)),
  demander('10 kilos de tomates à récolter', R('tomate', 10)),
  demander('10 kilos de tomates au frigo', R('tomate', 10)),
  demander('10 kilos de tomates pour Paul', R('tomate', 10)),
  demander('10 kilos de tomates récoltées par Paul', R('tomate', 10)),
  demander('10 kilos d’engrais sur les tomates', R('tomate', 10)),
  demander('10 kilos de semences de radis', R('radis', 10)),
  demander('10 kilos de plants de tomates', R('tomate', 10)),
  demander('ramassé 10 kilos dans les tomates', R('tomate', 10)),
  demander('coupé 10 kilos de feuilles de tomates', R('tomate', 10)),
  demander('10 kilos de tomates à 3 euros', R('tomate', 10)),
  demander('récolté 10 kilos de tomates ?', R('tomate', 10)),
  demander('récolté 10 kilos de tomates, annule', R('tomate', 10)),
  demander('oublie, 10 kilos de tomates', R('tomate', 10)),
];
