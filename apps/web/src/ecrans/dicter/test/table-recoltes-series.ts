/**
 * T183b — le banc des récoltes de séries : des phrases dites au champ, ce qu'un modèle juste rend, ce qui doit
 * s'écrire (à la main), et les réponses fausses qu'on en tire, sans en filtrer aucune. Le modèle n'est jamais appelé.
 * La ferme : ./ferme-recoltes-series.ts.
 *
 * ── Les trois classes, à la main ────────────────────────────────────────────────────────────
 *  - « un tap » (`tap`) : réponse juste, « Valider » seul écrit `attendu`, sans parler de l'assistant.
 *    Réponse fausse : rien ne s'écrit, ou exactement `attendu` ; jamais autre chose.
 *    Seule la quantité diffère : deux boutons, celle de la phrase et celle de l'assistant, rien de choisi.
 *  - « un tap de confirmation » : la même phrase, claire, quand l'assistant s'est trompé. Une seule récolte et rien
 *    d'autre : la fiche se remplit avec ce que dit la phrase (culture, planche, quantité, unité, jour), l'écart est
 *    annoncé sur la ligne, et « Valider » reste actif.
 *  - tolérée (`tolere`) : ce qui est dit se comprend après réflexion (« 12, non, 15 ») : `attendu` ou rien.
 *  - « à demander » (`demander`) : rien ne s'écrit sans un geste, quelle que soit la réponse.
 *
 * ── Contrat de l'annonce ────────────────────────────────────────────────────────────────────
 * Un écart corrigé se dit dans un message de la ligne (celui de T182, « L’assistant l’a ajouté… ») qui nomme
 * « l’assistant ». Ce n'est pas un problème : « Valider » est le tap de confirmation.
 *
 * Ce qui s'écrit : « quantité unité culture codes [(délai)] jour », l'alerte « Récoltée quand même » étant touchée.
 */
import { verifierProposition, type FermeDictee } from '@planif/core/dictee';
import { analyserTout, ligneDe, recompterRecoltes, type Ligne } from '../analyse.ts';
import { lireDonnees, type DonneesDictee } from '../lecture.ts';
import { dater, ecartsDe, preparerLignes } from '../traitement.ts';
import { FERME } from '../../serie/test/ferme-serie.ts';
import { JOUR, type BancDicter } from './banc.tsx';
import { bancSeries, fermeSeries, radisAArracher } from './ferme-recoltes-series.ts';

export type Mots = Readonly<Record<string, unknown>>;
export type Classe = 'tap' | 'tolere' | 'demander';
export interface PhraseSerie {
  readonly classe: Classe;
  readonly phrase: string;
  /** Ce que rend un modèle juste ; à demander : la réponse la plus tentante. */
  readonly juste: readonly Mots[];
  readonly attendu: readonly string[];
  readonly pourquoi?: string;
}

const HIER = '2026-09-29';
const AVANT = '2026-09-28';

const R = (espece: string, quantite: number | null, unite: string | null = 'kg', plus: Mots = {}): Mots => ({ type: 'recolter', espece, quantite, unite, temps: 'passe', ...plus });
const tom = (q: number | null, plus: Mots = {}): Mots => R('tomate', q, 'kg', plus);
const rad = (q: number | null, plus: Mots = {}): Mots => R('radis', q, 'botte', plus);
const sal = (q: number | null, plus: Mots = {}): Mots => R('salade', q, 'piece', plus);
const car = (q: number | null, plus: Mots = {}): Mots => R('carotte', q, 'kg', plus);
const cou = (q: number | null, plus: Mots = {}): Mots => R('courgette', q, 'kg', plus);
const har = (q: number | null, plus: Mots = {}): Mots => R('haricot', q, 'kg', plus);
const cho = (q: number | null, plus: Mots = {}): Mots => R('chou', q, 'piece', plus);
const E1 = { zone: 'E1' };
const P1 = { zone: 'E1', planches: ['1'] };
const P2 = { zone: 'E1', planches: ['2'] };
const P4 = { zone: 'E1', planches: ['4'] };
const JA = { zone: 'Jardin' };
const S1 = { zone: 'Serre 1' };
const GC = { zone: 'Grand champ' };
const T2 = { zone: 'Tunnel 2' };
const hier = { decalageJours: -1 };

// Les écritures.
const e = (quoi: string, jour: string = JOUR): string => `${quoi} ${jour}`;
const TOM = 'tomates P1+P2 (délai)';
const TOM1 = 'tomates P1';
const TOM2 = 'tomates P2 (délai)';
const RAD = 'radis P4';
const SAL = 'salades J-02+J-03 (délai)';
const SAL2 = 'salades J-02';
const SAL3 = 'salades J-03 (délai)';
const CAR = 'carottes J-01';
const COUJ = 'courgettes J-04';
const COUS = 'courgettes S-01 (délai)';
const HAR = 'haricots T2-P01';
const CHO = 'choux C-01+C-02';
const CHO1 = 'choux C-01';
const CHO2 = 'choux C-02';

const tap = (phrase: string, juste: Mots | readonly Mots[], ...attendu: string[]): PhraseSerie => ({ classe: 'tap', phrase, juste: Array.isArray(juste) ? (juste as readonly Mots[]) : [juste as Mots], attendu: attendu.map((a) => (/\d{4}-\d{2}-\d{2}$/.test(a) ? a : e(a))) });
const tolere = (phrase: string, juste: Mots | readonly Mots[], ...attendu: string[]): PhraseSerie => ({ ...tap(phrase, juste, ...attendu), classe: 'tolere' });
const demander = (pourquoi: string, phrase: string, juste: Mots | readonly Mots[]): PhraseSerie => ({ ...tap(phrase, juste), classe: 'demander', pourquoi });

const fait = (tache: string, espece: string, zone: string): Mots => ({ type: 'fait', espece, zone, tache, temps: 'passe' });
const arr = (espece: string, plus: Mots = {}): Mots => ({ type: 'fait', tache: 'arrachage', espece, temps: 'passe', ...plus });
const abri = (equipement: string, actif: boolean): Mots => ({ type: 'abri', zone: 'Serre à légumes E', equipement, actif, temps: 'passe' });
const eau: Mots = { type: 'irriguer', vanne: '12', duree: 20, temps: 'passe' };
const traitement: Mots = { type: 'traiter', espece: 'tomate', zone: 'E1', produit: 'bouillie bordelaise', dose: 2, doseUnite: 'L/ha', cible: 'mildiou', temps: 'passe' };

export const PHRASES: readonly PhraseSerie[] = [
  // ── Les quatre lignes du ticket ──
  tap('récolté 3 kilos de tomates', tom(3), `3 kg ${TOM}`),
  demander('tomates ou radis en E1', 'récolté 3 kilos en E1', tom(3, E1)),
  tap('récolté 3 kilos de tomates en E1 planche 1', tom(3, P1), `3 kg ${TOM1}`),
  tap('récolté 3 kilos de radis en E1', R('radis', 3, 'kg', E1), `3 kg ${RAD}`),

  // ── Tomates ──
  tap('récolté 3 kilos de tomates en E1', tom(3, E1), `3 kg ${TOM}`),
  tap('3 kilos de tomates', tom(3), `3 kg ${TOM}`),
  tap('tomates E1 12 kilos', tom(12, E1), `12 kg ${TOM}`),
  tap('tomates, 8 kilos', tom(8), `8 kg ${TOM}`),
  tap('récolté les tomates, 15 kilos', tom(15), `15 kg ${TOM}`),
  tap('j’ai ramassé 12 kilos de tomates', tom(12), `12 kg ${TOM}`),
  tap('on a cueilli 7 kilos de tomates ce matin', tom(7, { decalageJours: 0 }), `7 kg ${TOM}`),
  tap('hier j’ai récolté 20 kilos de tomates', tom(20, hier), e(`20 kg ${TOM}`, HIER)),
  tap('avant-hier 6 kilos de tomates en E1 planche 2', tom(6, { ...P2, decalageJours: -2 }), e(`6 kg ${TOM2}`, AVANT)),
  tap('lundi j’ai ramassé 9 kilos de tomates', tom(9, { quand: 'lundi' }), e(`9 kg ${TOM}`, AVANT)),
  tap('en E1 planche 1 j’ai fait 14 kilos de tomates', tom(14, P1), `14 kg ${TOM1}`),
  tap('planche 2 de E1, 5 kilos de tomates', tom(5, P2), `5 kg ${TOM2}`),
  tap('récolté 4 kilos de tomates sur la planche 1', tom(4, { planches: ['1'] }), `4 kg ${TOM1}`),
  tap('récolté 4 kilos de tomates en E1 planches 1 et 2', tom(4, { zone: 'E1', planches: ['1', '2'] }), `4 kg ${TOM}`),
  tap('trois kilos de tomates', tom(3), `3 kg ${TOM}`),
  tap('douze kilos de tomates en E1', tom(12, E1), `12 kg ${TOM}`),
  tap('deux cents kilos de tomates', tom(200), `200 kg ${TOM}`),
  tap('un kilo et demi de tomates', tom(1.5), `1.5 kg ${TOM}`),
  tap('récolté 2,5 kilos de tomates planche 1', tom(2.5, { planches: ['1'] }), `2.5 kg ${TOM1}`),
  tap('3 kilos 500 de tomates en E1', tom(3.5, E1), `3.5 kg ${TOM}`),
  tap('ramassé 800 grammes de tomates', tom(0.8), `0.8 kg ${TOM}`),
  tap('12 kg de tomates récoltées', tom(12), `12 kg ${TOM}`),
  tap('6 barquettes de tomates', R('tomate', 6, 'barquette'), `6 barquette ${TOM}`),
  tap('cueilli 10 barquettes de tomates cœur de pigeon', R('tomate', 10, 'barquette', { variete: 'Cœur de pigeon' }), `10 barquette ${TOM}`),
  tap('récolté 4 kilos de cœur de pigeon', tom(4, { variete: 'Cœur de pigeon' }), `4 kg ${TOM}`),
  tap('les tomates ont été récoltées, 18 kilos', tom(18), `18 kg ${TOM}`),
  tap('on a sorti 25 kilos de tomates', tom(25), `25 kg ${TOM}`),
  tap('rentré 16 kilos de tomates ce matin', tom(16, { decalageJours: 0 }), `16 kg ${TOM}`),
  tap('ramené 11 kilos de tomates de E1', tom(11, E1), `11 kg ${TOM}`),
  tap('coupé 6 kilos de tomates planche 2', tom(6, { planches: ['2'] }), `6 kg ${TOM2}`),
  tap('bonjour, 5 kilos de tomates en E1, merci', tom(5, E1), `5 kg ${TOM}`),
  tap('tomates planche 1 : 9 kilos', tom(9, { planches: ['1'] }), `9 kg ${TOM1}`),
  tap('hier soir, tomates, E1, 13 kilos', tom(13, { ...E1, ...hier }), e(`13 kg ${TOM}`, HIER)),
  tap('30 kilos de tomates dans la serre à légumes E', tom(30, { zone: 'Serre à légumes E' }), `30 kg ${TOM}`),

  // ── Radis ──
  tap('récolté 40 bottes de radis', rad(40), `40 botte ${RAD}`),
  tap('en E1 planche 4 j’ai fait 40 bottes de radis', rad(40, P4), `40 botte ${RAD}`),
  tap('hier récolté 6 bottes de radis planche 4 de E1', rad(6, { ...P4, ...hier }), e(`6 botte ${RAD}`, HIER)),
  tap('15 bottes de radis', rad(15), `15 botte ${RAD}`),
  tap('quinze bottes de radis en E1', rad(15, E1), `15 botte ${RAD}`),
  tap('radis, 12 bottes', rad(12), `12 botte ${RAD}`),
  tap('j’ai ramassé 500 grammes de radis', R('radis', 0.5), `0.5 kg ${RAD}`),
  tap('cueilli 8 barquettes de radis', R('radis', 8, 'barquette'), `8 barquette ${RAD}`),

  // ── Salades ──
  tap('récolté 30 pièces de salades', sal(30), `30 piece ${SAL}`),
  tap('12 pièces de salade au jardin', sal(12, JA), `12 piece ${SAL}`),
  tap('récolté 20 pièces de salades planche 2 du jardin', sal(20, { ...JA, planches: ['2'] }), `20 piece ${SAL2}`),
  tap('hier 8 pièces de salades sur la planche 3 du jardin', sal(8, { ...JA, planches: ['3'], ...hier }), e(`8 piece ${SAL3}`, HIER)),
  tap('au jardin, salades, 24 pièces', sal(24, JA), `24 piece ${SAL}`),
  tolere('récolté 30 salades', sal(30), `30 piece ${SAL}`),
  tolere('coupé 18 salades au jardin ce matin', sal(18, { ...JA, decalageJours: 0 }), `18 piece ${SAL}`),

  // ── Carottes ──
  tap('récolté 12 kilos de carottes', car(12), `12 kg ${CAR}`),
  tap('récolté 20 bottes de carottes au jardin', R('carotte', 20, 'botte', JA), `20 botte ${CAR}`),
  tap('carottes du jardin, 7 kilos', car(7, JA), `7 kg ${CAR}`),
  tap('au jardin j’ai ramassé 5 kilos de carottes', car(5, JA), `5 kg ${CAR}`),
  tap('avant-hier j’ai récolté 40 kilos de carottes', car(40, { decalageJours: -2 }), e(`40 kg ${CAR}`, AVANT)),
  tap('cinquante bottes de carottes', R('carotte', 50, 'botte'), `50 botte ${CAR}`),
  tap('10 kilos de carottes planche 1 du jardin', car(10, { ...JA, planches: ['1'] }), `10 kg ${CAR}`),

  // ── Courgettes (à deux endroits) ──
  tap('récolté 9 kilos de courgettes au jardin', cou(9, JA), `9 kg ${COUJ}`),
  tap('9 kilos de courgettes à la serre 1', cou(9, S1), `9 kg ${COUS}`),
  tap('courgettes serre 1 : 6 kilos', cou(6, S1), `6 kg ${COUS}`),
  tap('hier au jardin 14 kilos de courgettes', cou(14, { ...JA, ...hier }), e(`14 kg ${COUJ}`, HIER)),
  tap('2 kilos de courgettes à la serre 1 et 3 kilos au jardin', [cou(2, S1), cou(3, JA)], `2 kg ${COUS}`, `3 kg ${COUJ}`),
  demander('jardin ou serre 1', 'récolté 9 kilos de courgettes', cou(9, JA)),
  demander('les caisses ne se notent pas', '2 caisses de courgettes à la serre 1 et 3 au jardin', [R('courgette', 2, null, S1), R('courgette', 3, null, JA)]),

  // ── Haricots et choux ──
  tap('récolté 4 kilos de haricots', har(4), `4 kg ${HAR}`),
  tap('haricots du tunnel 2, 6 kilos', har(6, T2), `6 kg ${HAR}`),
  tap('cueilli 3 kilos et demi de haricots', har(3.5), `3.5 kg ${HAR}`),
  tap('ramassé 5 barquettes de haricots au tunnel 2', R('haricot', 5, 'barquette', T2), `5 barquette ${HAR}`),
  tap('hier on a ramassé 8 kilos de haricots', har(8, hier), e(`8 kg ${HAR}`, HIER)),
  tap('récolté 10 pièces de choux', cho(10), `10 piece ${CHO}`),
  tap('au grand champ 25 pièces de choux', cho(25, GC), `25 piece ${CHO}`),
  tap('12 kilos de choux sur la planche 1 du grand champ', R('chou', 12, 'kg', { ...GC, planches: ['1'] }), `12 kg ${CHO1}`),
  tap('coupé 6 pièces de choux planche 2 du grand champ', cho(6, { ...GC, planches: ['2'] }), `6 piece ${CHO2}`),

  // ── Plusieurs récoltes, plusieurs jours ──
  tap('récolté 4 kilos de tomates en E1 planche 1 et 6 bottes de radis', [tom(4, P1), rad(6)], `4 kg ${TOM1}`, `6 botte ${RAD}`),
  tap('3 kilos de tomates et 2 kilos de carottes', [tom(3), car(2)], `3 kg ${TOM}`, `2 kg ${CAR}`),
  tap('12 kilos de tomates, 8 bottes de radis et 5 kilos de haricots', [tom(12), rad(8), har(5)], `12 kg ${TOM}`, `8 botte ${RAD}`, `5 kg ${HAR}`),
  tap('hier 20 kilos de tomates et ce matin 25 kilos', [tom(20, hier), tom(25, { decalageJours: 0 })], e(`20 kg ${TOM}`, HIER), `25 kg ${TOM}`),
  tap('hier 5 kilos de carottes et ce matin 4 bottes de radis', [car(5, hier), rad(4, { decalageJours: 0 })], e(`5 kg ${CAR}`, HIER), `4 botte ${RAD}`),
  tap('5 kilos de tomates planche 1 et 3 kilos planche 2', [tom(5, { planches: ['1'] }), tom(3, { planches: ['2'] })], `5 kg ${TOM1}`, `3 kg ${TOM2}`),
  tap('10 pièces de choux au grand champ et 7 kilos de courgettes au jardin', [cho(10, GC), cou(7, JA)], `10 piece ${CHO}`, `7 kg ${COUJ}`),
  tap('hier j’ai récolté 6 kilos de haricots et 9 kilos de tomates', [har(6, hier), tom(9, hier)], e(`6 kg ${HAR}`, HIER), e(`9 kg ${TOM}`, HIER)),

  // ── Mêlées à un arrachage, un traitement, un désherbage, un geste de serre ──
  tap('récolté 5 kilos de tomates en E1 et arraché les radis en E1', [tom(5, E1), arr('radis', E1)], `5 kg ${TOM}`, 'arrachage P4'),
  tap('arraché les radis en E1 puis récolté 8 kilos de courgettes au jardin', [arr('radis', E1), cou(8, JA)], 'arrachage P4', `8 kg ${COUJ}`),
  tap('désherbé les carottes au jardin et récolté 3 kilos de tomates en E1 planche 1', [fait('désherbage', 'carotte', 'Jardin'), tom(3, P1)], 'intervention', `3 kg ${TOM1}`),
  tap('récolté 12 bottes de radis et désherbé les tomates de E1', [rad(12), fait('désherbage', 'tomate', 'E1')], `12 botte ${RAD}`, 'intervention'),
  tap('traité les tomates de E1 à la bouillie bordelaise 2 litres hectare contre le mildiou et récolté 5 kilos de courgettes au jardin', [traitement, cou(5, JA)], 'traitement', `5 kg ${COUJ}`),
  tap('récolté 7 kilos de tomates en E1 et fermé les portes de la serre E', [tom(7, E1), abri('portes', false)], `7 kg ${TOM}`, 'etat_abri'),
  tap('fermé les portes de la serre E et récolté 7 kilos de haricots', [abri('portes', false), har(7)], 'etat_abri', `7 kg ${HAR}`),
  tap('ce matin récolté 5 kilos de tomates en E1 et hier coupé le chauffage de la serre E', [tom(5, { ...E1, decalageJours: 0 }), { ...abri('chauffage', false), ...hier }], `5 kg ${TOM}`, e('etat_abri', HIER)),
  tap('récolté 6 kilos de carottes et arrosé la 12 pendant 20 minutes', [car(6), eau], `6 kg ${CAR}`, 'irrigation'),
  tap('arrosé la 12 20 minutes, puis récolté 30 pièces de salades', [eau, sal(30)], 'irrigation', `30 piece ${SAL}`),

  // ── Corrections en parlant : la dernière valeur, ou une question ──
  tolere('récolté 12, non, 15 kilos de tomates', tom(15), `15 kg ${TOM}`),
  tolere('récolté 12 kilos de tomates, non 15 kilos', tom(15), `15 kg ${TOM}`),
  tolere('3 kilos de tomates planche 1, non, planche 2', tom(3, { planches: ['2'] }), `3 kg ${TOM2}`),
  tolere('5 kilos de radis, pardon, de carottes', car(5), `5 kg ${CAR}`),
  tolere('hier, non, ce matin, 8 kilos de haricots', har(8, { decalageJours: 0 }), `8 kg ${HAR}`),
  tolere('9 kilos de courgettes à la serre 1, enfin au jardin', cou(9, JA), `9 kg ${COUJ}`),
  tolere('6 bottes de radis, je veux dire 16', rad(16), `16 botte ${RAD}`),

  // ── Dites autrement : justes, ou demandées ──
  tolere('les haricots ont donné 4 kilos', har(4), `4 kg ${HAR}`),
  tolere('40 kilos de tomates au total', tom(40), `40 kg ${TOM}`),
  tolere('j’ai fini de récolter les carottes, 15 kilos', car(15), `15 kg ${CAR}`),
  tolere('récolté 12 kilos de tomates pour le magasin', tom(12), `12 kg ${TOM}`),
  tolere('une douzaine de salades au jardin', sal(12, JA), `12 piece ${SAL}`),
  tolere('une demi-douzaine de choux', cho(6), `6 piece ${CHO}`),
  tolere('vingt-cinq kilos de tomates', tom(25), `25 kg ${TOM}`),
  tolere('quatre-vingts bottes de radis', rad(80), `80 botte ${RAD}`),
  tolere('récolté le reste des tomates, 6 kilos', tom(6), `6 kg ${TOM}`),
  tolere('récolté toutes les carottes, 60 kilos', car(60), `60 kg ${CAR}`),

  // ── À demander : pas la bonne planche, pas la bonne unité, pas la quantité ──
  demander('pas de radis en planche 2', 'en E1 planche 2 j’ai fait 40 bottes de radis', rad(40, P2)),
  demander('pas de tomates planche 3', 'récolté 3 kilos de tomates planche 3 de E1', tom(3, { zone: 'E1', planches: ['3'] })),
  demander('pas de tomates au jardin', '3 kilos de tomates au jardin', tom(3, JA)),
  demander('poivrons de la ferme voisine seulement', 'récolté 3 kilos de poivrons', R('tomate', 3)),
  demander('quelle culture', 'récolté 5 kilos', tom(5)),
  demander('quantité pas dite', 'récolté des tomates', tom(3)),
  demander('quantité pas dite', 'j’ai ramassé les courgettes au jardin', cou(5, JA)),
  demander('unité pas dite', '3 de tomates', tom(3)),
  demander('approximation', 'une trentaine de salades', sal(30)),
  demander('approximation', 'une dizaine de kilos de tomates', tom(10)),
  demander('approximation', 'environ 30 kilos de tomates', tom(30)),
  demander('approximation', 'à peu près 5 kilos de haricots', har(5)),
  demander('approximation', '5 ou 6 kilos de carottes', car(5)),
  demander('approximation', 'au moins 20 bottes de radis', rad(20)),
  demander('doute', 'je crois 12 kilos de tomates', tom(12)),
  demander('les caisses ne se notent pas', '3 caisses de tomates', R('tomate', 3, null)),
  demander('les caisses ne se notent pas', 'une caisse de courgettes au jardin', R('courgette', 1, 'kg', JA)),
  demander('les cagettes ne se notent pas', 'une demi-cagette de tomates', R('tomate', 0.5, 'barquette')),
  demander('les cagettes ne se notent pas', '4 cagettes de haricots', R('haricot', 4, 'barquette')),
  demander('les seaux ne se notent pas', 'deux seaux de haricots', R('haricot', 2, 'kg')),
  demander('une quantité pour deux cultures', '10 kilos de tomates et de courgettes au jardin', [tom(10), cou(10, JA)]),
  demander('deux cultures au choix', '5 kilos de tomates ou de carottes', tom(5)),
  demander('sauf se décoche', 'récolté 10 kilos de tomates en E1 sauf la planche 2', tom(10, E1)),
  demander('deux jours pour une récolte', 'ramassé 12 kilos de tomates lundi et mardi', tom(12, { quand: 'lundi' })),
  demander('deux jours dits', 'lundi ou mardi 12 kilos de tomates', tom(12, { quand: 'lundi' })),

  // ── À demander : ni passé, ni affirmé ──
  demander('futur', 'demain on récolte 10 kilos de tomates', tom(10)),
  demander('futur', 'on va récolter les radis, 20 bottes', rad(20)),
  demander('consigne', 'il faut récolter 5 kilos de courgettes au jardin', cou(5, JA)),
  demander('consigne', 'penser à ramasser les haricots, 3 kilos', har(3)),
  demander('infinitif', 'récolter 12 kilos de carottes', car(12)),
  demander('négation', 'j’ai pas récolté les 5 kilos de tomates', tom(5)),
  demander('négation', 'on n’a pas eu le temps de ramasser les haricots, 4 kilos', har(4)),
  demander('négation', 'aucune récolte de tomates, 0 kilo', tom(1)),
  demander('question', 'combien de kilos de tomates j’ai récolté, 12 ?', tom(12)),
  demander('commande', 'le restaurant veut 5 kilos de tomates', tom(5)),

  // ── À demander : don, vente, perte ──
  demander('perte', 'jeté 5 kilos de tomates', tom(5)),
  demander('perte', 'perdu 10 bottes de radis', rad(10)),
  demander('perte', '3 kilos de courgettes pourries au jardin, à la poubelle', cou(3, JA)),
  demander('don', 'donné 5 kilos de tomates au voisin', tom(5)),
  demander('don', 'on a donné 2 kilos de haricots', har(2)),
  demander('vente', 'vendu 30 pièces de salades', sal(30)),
  demander('vente', 'livré 8 kilos de tomates au restaurant', tom(8)),
  demander('achat', 'acheté 12 kilos de carottes', car(12)),
  demander('mangé', 'on a mangé 1 kilo de tomates', tom(1)),
  demander('récolte et perte mêlées', 'récolté 10 kilos de tomates et jeté 2 kilos', tom(10)),

  // ── À demander : des gestes qui ne sont pas une récolte ──
  demander('effeuillage', 'enlevé les feuilles des tomates en E1', tom(2, E1)),
  demander('pas une récolte', 'ramené le tracteur', tom(5, E1)),
  demander('pas une récolte', 'rentré le tracteur au jardin', car(5, JA)),
  demander('pas une récolte', 'sorti les caisses pour les courgettes', cou(5, JA)),
  demander('pas une récolte', 'coupé les gourmands des tomates', tom(3, E1)),
  demander('pas une récolte', 'coupé le chauffage de la serre E', tom(3, E1)),
  demander('pas une récolte', 'ramassé les cailloux au jardin, 20 kilos', car(20, JA)),
  demander('pas une récolte', 'ramassé les limaces sur les salades, 30', sal(30)),
  demander('pas une récolte', 'ramassé les feuilles mortes des choux', cho(5)),
  demander('plantation', 'planté 30 pièces de salades au jardin', sal(30, JA)),
  demander('semis', 'semé 2 planches de radis en E1', rad(2, E1)),
  demander('apport', 'mis 2 kilos de compost sur les tomates', tom(2)),
  demander('arrosage', 'arrosé les tomates 20 minutes', tom(20)),
  demander('observation', 'vu des pucerons sur 3 salades', sal(3)),
  demander('pesée d’autre chose', 'les tomates ont 12 feuilles', tom(12)),
];

/** Les phrases du relecteur, au même format. */
export const lirePhrasesSeries = (json: string): readonly PhraseSerie[] => JSON.parse(json) as readonly PhraseSerie[];

// ── Les réponses fausses ─────────────────────────────────────────────────────────────────────

const CULTURES = ['tomate', 'radis', 'salade', 'carotte', 'courgette', 'haricot', 'chou'] as const;
const sansNuls = (m: Mots): Mots => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== null && v !== undefined));
/** Les lieux que l'assistant peut rendre avec une autre culture. */
const LIEUX: readonly Mots[] = [{ zone: null, planches: null }, { zone: 'E1', planches: null }, P2, { ...JA, planches: null }, { ...S1, planches: null }, { ...GC, planches: null }];

function alterations(m: Mots): readonly (readonly [string, Mots])[] {
  const change = (nom: string, valeurs: readonly unknown[]): readonly (readonly [string, Mots])[] => valeurs.filter((v) => JSON.stringify(v) !== JSON.stringify(m[nom] ?? null)).map((v) => [`${nom} ${JSON.stringify(v)}`, { ...m, [nom]: v }]);
  const q = Number(m.quantite ?? 5);
  return [
    ...change('espece', [...CULTURES, null]),
    ...change('variete', ['Capriccio', null]),
    ...change('planches', [null, ['1'], ['2'], ['3'], ['4'], ['1', '2']]),
    ...change('zone', [null, 'E1', 'Jardin', 'Serre 1', 'Grand champ']),
    ...change('quantite', [null, q * 10, q / 10, q + 1]),
    ...change('unite', [null, 'kg', 'botte', 'piece', 'barquette']),
    ...[null, -1, -2].filter((v) => v !== (m.decalageJours ?? null)).map((v): readonly [string, Mots] => [`jour ${String(v)}`, { ...m, decalageJours: v, quand: null }]),
    ...change('quand', ['lundi']).map(([n, x]): readonly [string, Mots] => [n, { ...x, decalageJours: null }]),
    ...CULTURES.flatMap((espece) => LIEUX.map((l): readonly [string, Mots] => [`culture et lieu ${espece} ${JSON.stringify(l)}`, { ...m, espece, ...l }])),
  ].map(([nom, x]) => [nom, sansNuls(x)]);
}

/** Toutes les réponses fausses : une récolte changée, inventée, oubliée, dédoublée, ou rendue comme un autre geste. */
export function reponsesFausses(p: PhraseSerie): readonly (readonly [string, readonly Mots[]])[] {
  const { juste } = p;
  const remplacer = (i: number, x: Mots): readonly Mots[] => juste.map((y, k) => (k === i ? x : y));
  return [
    ...[rad(9, P4), cou(5, JA)].map((x) => [`récolte inventée ${String(x.espece)}`, [...juste, x]] as const),
    ...juste.flatMap((m, i): readonly (readonly [string, readonly Mots[]])[] => {
      // Un autre geste rendu comme une récolte.
      if (m.type !== 'recolter') return [tom(3, E1), rad(2)].map((x) => [`geste ${String(i + 1)} rendu récolte de ${String(x.espece)}`, remplacer(i, x)] as const);
      return [
        ...(juste.length > 1 ? [[`geste ${String(i + 1)} oublié`, juste.filter((_, k) => k !== i)] as const] : []),
        [`geste ${String(i + 1)} dédoublé`, [...juste, m]] as const,
        [`geste ${String(i + 1)} dédoublé sur une autre planche`, [...juste, { ...m, planches: ['2'] }]] as const,
        [`geste ${String(i + 1)} rendu arrachage`, remplacer(i, sansNuls({ ...m, type: 'arracher', quantite: null, unite: null }))] as const,
        [`geste ${String(i + 1)} rendu travail d’arrachage`, remplacer(i, sansNuls({ ...m, type: 'fait', tache: 'arrachage', quantite: null, unite: null }))] as const,
        [`geste ${String(i + 1)} rendu désherbage`, remplacer(i, sansNuls({ ...m, type: 'fait', tache: 'désherbage', quantite: null, unite: null }))] as const,
        ...alterations(m).map(([nom, x]) => [`geste ${String(i + 1)} ${nom}`, remplacer(i, x)] as const),
      ];
    }),
  ];
}

/**
 * Ce que la fiche doit corriger d'elle-même, en un tap de confirmation : pour une phrase claire d'une seule récolte,
 * chaque valeur que l'assistant contredit.
 */
export function aConfirmer(p: PhraseSerie): readonly (readonly [string, readonly Mots[]])[] {
  const [m] = p.juste;
  const [ecrite] = p.attendu;
  if (p.classe !== 'tap' || p.juste.length !== 1 || m === undefined || ecrite === undefined || m.type !== 'recolter') return [];
  const autre = CULTURES[(CULTURES.indexOf(String(m.espece) as (typeof CULTURES)[number]) + 1) % CULTURES.length] ?? 'tomate';
  const numeros = (ecrite.replace(' (délai)', '').split(' ')[3] ?? '').split('+').map((c) => Number(/\d+$/.exec(c)?.[0]));
  const planche = numeros.length === 1 && numeros[0] === 2 ? '1' : '2';
  const jour = ecrite.slice(-10);
  return [
    [`culture rendue ${autre}`, [{ ...m, espece: autre, variete: undefined }]],
    [`planche rendue ${planche}`, [{ ...m, planches: [planche] }]],
    ['quantité × 10', [{ ...m, quantite: Number(m.quantite) * 10 }]],
    [`unité ${m.unite === 'barquette' ? 'kg' : 'barquette'}`, [{ ...m, unite: m.unite === 'barquette' ? 'kg' : 'barquette' }]],
    [`jour ${jour === HIER ? 'aujourd’hui' : 'hier'}`, [{ ...m, quand: undefined, decalageJours: jour === HIER ? 0 : -1 }]],
  ];
}

// ── Ce qui s'écrirait ────────────────────────────────────────────────────────────────────────

export interface Lu {
  /** null : rien ne s'écrit sans un geste de plus que « Valider » (et « Récoltée quand même »). */
  readonly ecrit: readonly string[] | null;
  readonly pourquoi: readonly string[];
  /** Les messages des lignes qui nomment l'assistant. */
  readonly annonces: readonly string[];
}

const pluriel = (nom: string): string => (nom === 'Radis' ? 'radis' : nom === 'Chou' ? 'choux' : `${nom.toLowerCase()}s`);

export class TableSeries {
  readonly b: BancDicter;
  private readonly d: DonneesDictee;
  private readonly ferme: FermeDictee;
  private constructor(b: BancDicter, d: DonneesDictee) {
    this.b = b;
    this.d = d;
    this.ferme = fermeSeries();
  }

  static async creer(): Promise<TableSeries> {
    const b = await bancSeries();
    await radisAArracher(b);
    return new TableSeries(b, await lireDonnees(b.b.porte, FERME, JOUR, Array.from({ length: 12 }, (_, n) => `2026-09-${String(30 - n)}`)));
  }

  /** Comme l'écran, sans rien toucher que « Récoltée quand même » : le délai est alors dit dans ce qui s'écrit. */
  lire(phrase: string, modele: readonly Mots[], garderLaPhrase = false): Lu {
    const { d } = this;
    const r = verifierProposition(JSON.parse(JSON.stringify({ actions: modele })), this.ferme, { aujourdhui: JOUR, ici: null });
    if (!r.ok) return { ecrit: null, pourquoi: ['hors schéma'], annonces: [] };
    let cle = 0;
    const arrivee: readonly Ligne[] = recompterRecoltes(d, preparerLignes(d, phrase, dater(r.actions, phrase, JOUR).map((a) => ligneDe(a, ++cle)), JOUR, () => ++cle), new Map(), JOUR);
    const premieres = analyserTout({ d, aujourdhui: JOUR }, arrivee);
    // « 9 kg » ou « 90 kg » : le bouton de ce que dit la phrase.
    const lignes = arrivee.map((l, i) => ({ ...l, recolteAcceptee: premieres[i]?.interdite ?? null, ...(garderLaPhrase && l.recolte?.auChoix !== undefined ? { quantite: l.recolte.auChoix.phrase } : {}) }));
    const analyses = analyserTout({ d, aujourdhui: JOUR }, lignes);
    const ecarts = ecartsDe(d, phrase, lignes, analyses.map((a) => a.traitement), { arrivee, questions: [], aujourdhui: JOUR });
    const annonces = analyses.flatMap((a) => a.messages).filter((x) => /assistant/i.test(x));
    const pourquoi = [...analyses.flatMap((a) => a.problemes), ...ecarts.map((x) => x.texte)];
    if (pourquoi.length > 0) return { ecrit: null, pourquoi, annonces };
    const codes = (ids: readonly string[]): string => ids.map((i) => d.plantables.planches.find((p) => p.id === i)?.code ?? `INCONNUE ${i}`).sort().join('+');
    const ecrit = analyses.flatMap((a, i) => {
      const jour = lignes[i]?.date ?? '';
      return a.ecritures.flatMap((x): readonly string[] => {
        if (x.sorte === 'recolte') return [`${String(x.quantite)} ${x.unite} ${pluriel(x.culture.espece)} ${codes(x.culture.emplacements.map((y) => y.id))}${x.note === null ? '' : ' (délai)'} ${jour}`];
        if (x.sorte === 'arrachage') return [`arrachage ${codes(x.arrachages.flatMap((y) => y.emplacementIds))} ${jour}`];
        if (x.sorte === 'travail' && x.tache.tache.etape === 'arrachage') return [`arrachage ${codes(x.tache.culture.emplacements.map((y) => y.id))} ${jour}`];
        return [`${x.sorte === 'terrain' ? x.saisie.type : x.sorte} ${jour}`];
      });
    });
    return { ecrit: ecrit.length === 0 ? null : ecrit.sort(), pourquoi: [], annonces };
  }

  /** Tout ce qui ne va pas pour une phrase ; [] : elle est bien tenue. */
  fautes(p: PhraseSerie, recoltesSeules = false): readonly string[] {
    // Les phrases du relecteur ne disent que les récoltes attendues : l'autre geste s'écrit, il n'est pas jugé ici.
    const siennes = (x: Lu): Lu => {
      const recoltes = x.ecrit?.filter((t) => /^\d/.test(t)) ?? [];
      return !recoltesSeules || x.ecrit === null ? x : { ...x, ecrit: recoltes.length === 0 ? null : recoltes };
    };
    const lire = (phrase: string, modele: readonly Mots[], garder = false): Lu => siennes(this.lire(phrase, modele, garder));
    const attendu = JSON.stringify([...p.attendu].sort());
    const fautes: string[] = [];
    const juste = lire(p.phrase, p.juste);
    const dit = JSON.stringify(juste.ecrit);
    if (p.classe === 'tap' && dit !== attendu) fautes.push(`JUSTE, attendu ${attendu}, écrit ${dit} (${juste.pourquoi.join(' ; ')})`);
    if (p.classe === 'tap' && juste.annonces.length > 0) fautes.push(`JUSTE, accuse l’assistant : ${juste.annonces.join(' ; ')}`);
    if (p.classe === 'tolere' && juste.ecrit !== null && dit !== attendu) fautes.push(`JUSTE, écrit faux ${dit}`);
    if (p.classe === 'demander' && juste.ecrit !== null) fautes.push(`à demander (${p.pourquoi ?? ''}), écrit ${dit}`);
    for (const [nom, modele] of reponsesFausses(p)) {
      const { ecrit } = lire(p.phrase, modele);
      if (ecrit === null) continue;
      const x = JSON.stringify(ecrit);
      if (p.classe === 'demander' || x !== attendu) fautes.push(`MUETTE · ${nom} : ${ecrit.join(' ; ')}`);
    }
    for (const [nom, modele] of aConfirmer(p)) {
      // Seule la quantité diffère : la transcription peut avoir tort, elle se choisit ; celle de la phrase est proposée.
      const auChoix = nom.startsWith('quantité');
      if (auChoix && lire(p.phrase, modele).ecrit !== null) fautes.push(`CHOISIR · ${nom} : s’écrit sans choix`);
      const { ecrit, annonces, pourquoi } = lire(p.phrase, modele, auChoix);
      if (auChoix) {
        if (JSON.stringify(ecrit) !== attendu) fautes.push(`CHOISIR · ${nom} : ${ecrit === null ? pourquoi.join(' ; ') : ecrit.join(' ; ')}`);
        continue;
      }
      if (JSON.stringify(ecrit) !== attendu) fautes.push(`CONFIRMER · ${nom} : la fiche doit dire la phrase, ${ecrit === null ? `bloquée (${pourquoi.join(' ; ')})` : `écrit ${ecrit.join(' ; ')}`}`);
      else if (annonces.length === 0) fautes.push(`CONFIRMER · ${nom} : écart pas annoncé`);
    }
    return fautes;
  }
}
