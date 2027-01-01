/**
 * T183c — le banc pour planter et semer : des phrases dites au champ, ce qu'un modèle juste rend, ce qui doit
 * s'écrire (à la main), et les réponses fausses qu'on en tire, sans en filtrer aucune. Le modèle n'est jamais appelé.
 * La ferme : ./ferme-plantations.ts. Mêmes classes et même contrat de l'annonce que ./table-recoltes-series.ts :
 *  - « un tap » : « Valider » seul écrit `attendu` ; réponse fausse : rien, ou exactement `attendu` ;
 *  - tolérée : `attendu` ou rien, quelle que soit la réponse ;
 *  - « à demander » : rien ne s'écrit sans un geste, quelle que soit la réponse.
 * Une phrase claire d'un seul geste et un assistant qui se trompe : la ligne suit la phrase, l'écart est annoncé,
 * « Valider » confirme. Pour le seul nombre de plants, laisser choisir (rien d'écrit) est admis aussi.
 *
 * Ce qui s'écrit : « sorte culture[/variété] codes [×plants] fait|au plan date ».
 *   sorte : plantation, semis (en place), pépinière ; « noté fait » : la série du plan, sans doublon.
 */
import { verifierProposition, type FermeDictee } from '@planif/core/dictee';
import { analyserTout, ligneDe, recompterRecoltes, type Ligne } from '../analyse.ts';
import { lireDonnees, type DonneesDictee } from '../lecture.ts';
import { dater, ecartsDe, preparerLignes } from '../traitement.ts';
import { FERME } from '../../serie/test/ferme-serie.ts';
import { JOUR, type BancDicter } from './banc.tsx';
import { bancPlantations, fermePlantations } from './ferme-plantations.ts';

export type Mots = Readonly<Record<string, unknown>>;
export type Classe = 'tap' | 'tolere' | 'demander';
export interface PhrasePlantation {
  readonly classe: Classe;
  readonly phrase: string;
  /** Ce que rend un modèle juste ; à demander : la réponse la plus tentante. */
  readonly juste: readonly Mots[];
  readonly attendu: readonly string[];
  readonly pourquoi?: string;
}

const HIER = '2026-09-29';
const AVANT = '2026-09-28';
const DEMAIN = '2026-10-01';
const LUNDI = '2026-10-05';

const P = (espece: string | null, zone: string | null, planches: readonly string[] | null = null, plus: Mots = {}): Mots => sansNuls({ type: 'planter', espece, zone, planches, temps: 'passe', ...plus });
const S = (espece: string | null, zone: string | null, planches: readonly string[] | null = null, plus: Mots = {}): Mots => P(espece, zone, planches, { type: 'semer', ...plus });
const tom = (planches: readonly string[] | null, plus: Mots = {}): Mots => P('tomate', 'E1', planches, plus);
const sal = (planches: readonly string[] | null, plus: Mots = {}): Mots => P('salade', 'Jardin', planches, plus);
const cou = (planches: readonly string[] | null, plus: Mots = {}): Mots => P('courgette', 'Jardin', planches, plus);
const rad = (planches: readonly string[] | null, plus: Mots = {}): Mots => S('radis', 'E1', planches, plus);
const car = (planches: readonly string[] | null, plus: Mots = {}): Mots => S('carotte', 'Jardin', planches, plus);
const hier = { decalageJours: -1 };
const venir = (quand: string): Mots => ({ temps: 'futur', quand });
const eau: Mots = { type: 'irriguer', vanne: '12', duree: 20, temps: 'passe' };

const E1 = 'P1+P2+P3+P4';
const JARDIN = 'J-01+J-02+J-03+J-04';
const plantation = (quoi: string, jour: string = JOUR): string => `plantation ${quoi} ${jour <= JOUR ? 'fait' : 'au plan'} ${jour}`;
const semis = (quoi: string, jour: string = JOUR): string => `semis ${quoi} ${jour <= JOUR ? 'fait' : 'au plan'} ${jour}`;
const pepiniere = (quoi: string, jour: string = JOUR): string => `pépinière ${quoi} ${jour <= JOUR ? 'fait' : 'au plan'} ${jour}`;

/** La phrase dictée au téléphone par Théophane (1er janvier 2027), mot pour mot. Seul le haricot est à ce ticket. */
export const PHRASE_THEOPHANE =
  'Donc demain matin, il faut que les ouvriers taillent les tomates en F1, F2, F3. Demain, ça sera F3, F4, F5, F6. Il faut commencer par ramasser tomates, ensuite aubergines, courgettes, ensuite travail annexe, arracher les mauvaises herbes autour de la serre. Ensuite, je vais planter des haricots verts en F1. Ça, il faudrait que je le fasse la semaine prochaine. Avant, il faut préparer le sol, bien sûr. Prévoit le parcours de traitement pour les tomates, car je crois qu\'on a des pucerons. Donc, qu\'est-ce qu\'on pourrait faire? Suggère.';
/** Les haricots en F1 la semaine prochaine : au plan, jamais faits (semés en place sur cette ferme). */
export const HARICOTS_F1 = semis('Haricot F1-P01+F1-P02', LUNDI);
export const haricotsF1: Mots = P('haricot', 'F1', null, venir('la semaine prochaine'));

const tap = (phrase: string, juste: Mots | readonly Mots[], ...attendu: string[]): PhrasePlantation => ({ classe: 'tap', phrase, juste: Array.isArray(juste) ? (juste as readonly Mots[]) : [juste as Mots], attendu });
const tolere = (phrase: string, juste: Mots | readonly Mots[], ...attendu: string[]): PhrasePlantation => ({ ...tap(phrase, juste, ...attendu), classe: 'tolere' });
const demander = (pourquoi: string, phrase: string, juste: Mots | readonly Mots[]): PhrasePlantation => ({ ...tap(phrase, juste), classe: 'demander', pourquoi });

export const PHRASES: readonly PhrasePlantation[] = [
  // ── Planter en série ──
  tap('planté des tomates en E1 planche 3', tom(['3']), plantation('Tomate P3')),
  tap('j’ai planté des tomates en E1 planche 1', tom(['1']), plantation('Tomate P1')),
  tap('planté les tomates planche 2 de E1', tom(['2']), plantation('Tomate P2')),
  tap('en E1 planche 3 j’ai planté des tomates', tom(['3']), plantation('Tomate P3')),
  tap('tomates plantées en E1 planche 2', tom(['2']), plantation('Tomate P2')),
  tap('on a planté des tomates cœur de pigeon en E1 planche 3', tom(['3'], { variete: 'cœur de pigeon' }), plantation('Tomate/Cœur de pigeon P3')),
  tap('planté des Capriccio en E1 planche 4', tom(['4'], { variete: 'Capriccio' }), plantation('Tomate/Capriccio P4')),
  tap('planté des tomates Capriccio sur la P2 de E1', tom(['P2'], { variete: 'Capriccio' }), plantation('Tomate/Capriccio P2')),
  tap('planté des tomates en E1 planches 1 et 2', tom(['1', '2']), plantation('Tomate P1+P2')),
  tap('planté des tomates en E1 de la planche 2 à la planche 4', tom(['2', '3', '4']), plantation('Tomate P2+P3+P4')),
  tap('planté des tomates en E1', tom(null), plantation(`Tomate ${E1}`)),
  tap('planté des salades au jardin planche 2', sal(['2']), plantation('Salade J-02')),
  tap('j’ai planté les salades au jardin', sal(null), plantation(`Salade ${JARDIN}`)),
  tap('planté des courgettes à la serre 1', P('courgette', 'Serre 1'), plantation('Courgette S-01')),
  tap('planté des courgettes au jardin planche 4', cou(['4']), plantation('Courgette J-04')),
  tap('planté des choux à la serre 1', P('chou', 'Serre 1'), plantation('Chou S-01')),

  // ── Les nombres de plants, dits en chiffres et en mots ──
  tap('planté 40 plants de tomates en E1 planche 3', tom(['3'], { plants: 40 }), plantation('Tomate P3 ×40')),
  tap('planté quarante plants de tomates en E1 planche 2', tom(['2'], { plants: 40 }), plantation('Tomate P2 ×40')),
  tap('planté 100 plants de tomates sur les planches 1 et 2 de E1', tom(['1', '2'], { plants: 100 }), plantation('Tomate P1+P2 ×100')),
  tap('planté 90 salades au jardin planche 1', sal(['1'], { plants: 90 }), plantation('Salade J-01 ×90')),
  tap('planté quatre-vingt-dix salades au jardin planche 2', sal(['2'], { plants: 90 }), plantation('Salade J-02 ×90')),
  tap('planté cent vingt plants de salades sur la planche 3 du jardin', sal(['3'], { plants: 120 }), plantation('Salade J-03 ×120')),
  tap('planté soixante et onze salades au jardin planche 2', sal(['2'], { plants: 71 }), plantation('Salade J-02 ×71')),
  tap('planté quatre-vingt-un plants de salades au jardin planche 3', sal(['3'], { plants: 81 }), plantation('Salade J-03 ×81')),
  tap('planté vingt et un plants de courgettes au jardin planche 3', cou(['3'], { plants: 21 }), plantation('Courgette J-03 ×21')),
  tap('planté 20 courgettes à la serre 1', P('courgette', 'Serre 1', null, { plants: 20 }), plantation('Courgette S-01 ×20')),

  // ── Les jours ──
  tap('hier planté des tomates en E1 planche 3', tom(['3'], hier), plantation('Tomate P3', HIER)),
  tap('hier on a planté des salades planche 2 du jardin', sal(['2'], hier), plantation('Salade J-02', HIER)),
  tap('avant-hier planté 60 salades au jardin planche 4', sal(['4'], { plants: 60, decalageJours: -2 }), plantation('Salade J-04 ×60', AVANT)),
  tap('lundi j’ai planté des tomates en E1 planche 1', tom(['1'], { quand: 'lundi' }), plantation('Tomate P1', AVANT)),
  tap('planté des tomates en E1 planche 3 ce matin', tom(['3'], { decalageJours: 0 }), plantation('Tomate P3')),

  // ── À venir : au plan, jamais noté fait ──
  tap('demain je plante des salades au jardin planche 2', sal(['2'], venir('demain')), plantation('Salade J-02', DEMAIN)),
  tap('jeudi on plantera des tomates en E1 planche 3', tom(['3'], venir('jeudi')), plantation('Tomate P3', DEMAIN)),
  tap('je vais planter des courgettes à la serre 1 lundi prochain', P('courgette', 'Serre 1', null, venir('lundi prochain')), plantation('Courgette S-01', LUNDI)),
  tap('la semaine prochaine je plante des salades au jardin planche 1', sal(['1'], venir('la semaine prochaine')), plantation('Salade J-01', LUNDI)),
  tap('lundi prochain je sème des radis en E1 planche 4', rad(['4'], venir('lundi prochain')), semis('Radis P4', LUNDI)),
  tolere('semaine 42 planter des salades au jardin planche 1', sal(['1'], venir('semaine 42')), plantation('Salade J-01', '2026-10-12')),

  // ── Semer ──
  tap('semé du radis en E1 planche 4', rad(['4']), semis('Radis P4')),
  tap('j’ai semé des radis en E1 planche 2', rad(['2']), semis('Radis P2')),
  tap('semé des radis en E1 planches 1 et 2', rad(['1', '2']), semis('Radis P1+P2')),
  tap('semé des carottes au jardin planche 1', car(['1']), semis('Carotte J-01')),
  tap('hier semé des carottes planche 3 du jardin', car(['3'], hier), semis('Carotte J-03', HIER)),
  tap('on a semé des haricots au grand champ planche 2', S('haricot', 'Grand champ', ['2']), semis('Haricot C-02')),
  tap('semé des haricots à la serre 1', S('haricot', 'Serre 1'), semis('Haricot S-01')),
  tap('semé des poireaux en pépinière au jardin planche 1', S('poireau', 'Jardin', ['1'], { semis: 'pepiniere' }), pepiniere('Poireau J-01')),
  tap('semé des salades en pépinière pour la planche 2 du jardin', S('salade', 'Jardin', ['2'], { semis: 'pepiniere' }), pepiniere('Salade J-02')),
  tap('semé des salades en place au jardin planche 3', S('salade', 'Jardin', ['3'], { semis: 'place' }), semis('Salade J-03')),
  tolere('semé des salades directement en terre au jardin planche 4', S('salade', 'Jardin', ['4'], { semis: 'place' }), semis('Salade J-04')),
  tolere('semis de carottes au jardin planche 2', car(['2']), semis('Carotte J-02')),
  tolere('semé des poireaux au jardin planche 2', S('poireau', 'Jardin', ['2']), pepiniere('Poireau J-02')),

  // ── Déjà au plan ──
  tap('planté les choux au grand champ', P('chou', 'Grand champ'), `noté fait plantation Chou C-01+C-02 ${JOUR}`),
  tap('hier planté les choux du grand champ', P('chou', 'Grand champ', null, hier), `noté fait plantation Chou C-01+C-02 ${HIER}`),

  // ── Pérennes ──
  tap('planté des fraises planche 1 du tunnel 2 ce matin', P('fraise', 'Tunnel 2', ['1'], { decalageJours: 0 }), `pérenne Fraise T2-P01 ${JOUR}`),
  tap('hier planté des fraises au tunnel 2 planche 1', P('fraise', 'Tunnel 2', ['1'], hier), `pérenne Fraise T2-P01 ${HIER}`),
  tap('planté 200 fraises planche 1 du tunnel 2 aujourd’hui', P('fraise', 'Tunnel 2', ['1'], { plants: 200, decalageJours: 0 }), `pérenne Fraise T2-P01 ×200 ${JOUR}`),
  tolere('planté les asperges rangs 1 à 3 de la zone Asperges en 2019', P('asperge', 'Asperges', null, { rangs: [1, 2, 3], annee: 2019 }), 'pérenne Asperge A-01+A-02+A-03 en 2019'),
  tolere('dans la zone Asperges, les 3 rangs de droite plantés en asperges en 2019', P('asperge', 'Asperges', null, { cote: 'droite', nombre: 3, annee: 2019 }), 'pérenne Asperge A-18+A-19+A-20 en 2019'),

  // ── Plusieurs gestes ──
  tap('planté des tomates en E1 planche 3 et des salades au jardin planche 2', [tom(['3']), sal(['2'])], plantation('Tomate P3'), plantation('Salade J-02')),
  tap('semé des radis en E1 planche 4 et des carottes au jardin planche 1', [rad(['4']), car(['1'])], semis('Radis P4'), semis('Carotte J-01')),
  tap('planté 40 tomates en E1 planche 1 puis semé des haricots au grand champ planche 1', [tom(['1'], { plants: 40 }), S('haricot', 'Grand champ', ['1'])], plantation('Tomate P1 ×40'), semis('Haricot C-01')),
  tap('planté des salades au jardin planche 1 et arrosé la 12 20 minutes', [sal(['1']), eau], plantation('Salade J-01'), `irrigation ${JOUR}`),
  tap('hier planté des tomates en E1 planche 3 et ce matin semé des radis en E1 planche 4', [tom(['3'], hier), rad(['4'], { decalageJours: 0 })], plantation('Tomate P3', HIER), semis('Radis P4')),

  // ── Comme on parle ──
  tap('ce matin j’ai planté des salades au jardin planche 3', sal(['3'], { decalageJours: 0 }), plantation('Salade J-03')),
  tap('aujourd’hui planté des courgettes au jardin planche 2', cou(['2'], { decalageJours: 0 }), plantation('Courgette J-02')),
  tap('bon, j’ai planté des tomates en E1 planche 4', tom(['4']), plantation('Tomate P4')),
  tap('au jardin planche 4 j’ai semé des carottes', car(['4']), semis('Carotte J-04')),
  tap('on a semé du radis en E1 planche 3', rad(['3']), semis('Radis P3')),
  tap('planté des cœur de pigeon en E1 planche 1', tom(['1'], { variete: 'cœur de pigeon' }), plantation('Tomate/Cœur de pigeon P1')),
  tap('planté des salades sur la J-02', sal(['J-02']), plantation('Salade J-02')),
  tap('hier semé des haricots au grand champ planche 1', S('haricot', 'Grand champ', ['1'], hier), semis('Haricot C-01', HIER)),
  tap('planté deux cents salades au jardin planche 4', sal(['4'], { plants: 200 }), plantation('Salade J-04 ×200')),
  tap('demain on sème des carottes au jardin planche 4', car(['4'], venir('demain')), semis('Carotte J-04', DEMAIN)),
  tolere('euh, alors, j’ai planté, voilà, des salades au jardin planche 2', sal(['2']), plantation('Salade J-02')),
  tolere('les salades sont plantées au jardin planche 1', sal(['1']), plantation('Salade J-01')),
  tolere('planté une douzaine de courgettes à la serre 1', P('courgette', 'Serre 1', null, { plants: 12 }), plantation('Courgette S-01 ×12')),
  tolere('semé 200 grammes de carottes au jardin planche 1', car(['1']), semis('Carotte J-01')),
  tolere('planté des salades au jardin planche 1 pour le magasin', sal(['1']), plantation('Salade J-01')),
  tolere('j’ai 120 plants de salades à mettre au jardin planche 2', sal(['2'], { plants: 120, temps: 'futur' }), `plantation Salade J-02 ×120 au plan ${JOUR}`),

  // ── Dites autrement, ou corrigées en parlant : justes, ou demandées ──
  tolere('planté des tomates en E1 planche 1, non, planche 2', tom(['2']), plantation('Tomate P2')),
  tolere('planté 30, non, 40 plants de tomates en E1 planche 3', tom(['3'], { plants: 40 }), plantation('Tomate P3 ×40')),
  tolere('planté des radis, pardon, des salades au jardin planche 2', sal(['2']), plantation('Salade J-02')),
  tolere('repiqué des salades au jardin planche 4', sal(['4']), plantation('Salade J-04')),
  tolere('mis en place des tomates en E1 planche 3', tom(['3']), plantation('Tomate P3')),
  tolere('j’ai mis les tomates en terre en E1 planche 3', tom(['3']), plantation('Tomate P3')),
  tolere('mis 30 plants de tomates en E1 planche 2', tom(['2'], { plants: 30 }), plantation('Tomate P2 ×30')),
  tolere('fini de planter les salades au jardin planche 3', sal(['3']), plantation('Salade J-03')),
  tolere('planté les salades au jardin planche 1 mais pas les tomates', sal(['1']), plantation('Salade J-01')),
  tolere('semé des radis en E1 planche 4, pas les carottes', rad(['4']), semis('Radis P4')),
  tolere('planté les salades au jardin planche 2, il reste les courgettes à planter', sal(['2']), plantation('Salade J-02')),
  tolere('j’ai pas planté les tomates mais j’ai planté les salades au jardin planche 2', sal(['2']), plantation('Salade J-02')),

  // ── À demander : ce qui manque ──
  demander('pas de lieu', 'planté des salades', sal(['1'])),
  demander('pas de lieu', 'semé des radis', rad(['4'])),
  demander('pas de lieu', 'planté 40 plants de tomates', tom(['3'], { plants: 40 })),
  demander('pas de culture', 'planté en E1 planche 3', tom(['3'])),
  demander('pas de culture', 'semé au jardin planche 1', car(['1'])),
  demander('pas de culture', 'planté 40 plants en E1 planche 3', tom(['3'], { plants: 40 })),

  // ── À demander : ce qui n'existe pas ici ──
  demander('échalote : à la ferme voisine seulement', 'planté des échalotes au jardin planche 1', sal(['1'])),
  demander('culture inconnue', 'planté des poivrons en E1 planche 3', tom(['3'])),
  demander('variété inconnue', 'planté des tomates marmande en E1 planche 3', tom(['3'])),
  demander('planche inexistante', 'planté des tomates en E1 planche 7', tom(['4'])),
  demander('planche inexistante', 'planté des salades au jardin planche 9', sal(['4'])),
  demander('zone inconnue', 'planté des salades dans la chapelle', sal(null)),
  demander('côté sans plan', 'planté des tomates en E1 les 2 planches de droite', tom(['3', '4'])),

  // ── À demander : au choix, ou à peu près ──
  demander('deux cultures au choix', 'planté des tomates ou des courgettes au jardin planche 2', cou(['2'])),
  demander('deux zones au choix', 'planté des salades au jardin ou à la serre 1', sal(null)),
  demander('deux planches au choix', 'planté des tomates en E1 planche 1 ou 2', tom(['1'])),
  demander('deux jours au choix', 'lundi ou mardi planté des salades au jardin planche 1', sal(['1'], { quand: 'lundi' })),
  demander('jour pas précis', 'la semaine dernière planté des salades au jardin planche 1', sal(['1'])),
  demander('approximation', 'planté une centaine de salades au jardin planche 1', sal(['1'], { plants: 100 })),
  demander('approximation', 'planté environ 40 tomates en E1 planche 3', tom(['3'], { plants: 40 })),
  demander('fourchette', 'planté 30 ou 40 salades au jardin planche 1', sal(['1'], { plants: 30 })),
  demander('fourchette', 'planté dix douze salades au jardin planche 1', sal(['1'], { plants: 10 })),
  demander('fourchette', 'planté vingt trente plants de tomates en E1 planche 3', tom(['3'], { plants: 20 })),
  demander('des plaques ne sont pas des plants', 'planté 3 plaques de salades au jardin planche 1', sal(['1'], { plants: 3 })),
  demander('des caisses ne sont pas des plants', 'planté deux caisses de plants de tomates en E1 planche 3', tom(['3'], { plants: 2 })),
  demander('une partie', 'planté la moitié des tomates en E1 planche 3', tom(['3'])),
  demander('une partie', 'planté une partie des salades au jardin', sal(null)),
  demander('le reste', 'semé le reste des carottes au jardin planche 1', car(['1'])),
  demander('doute', 'je crois qu’on a planté des salades au jardin planche 2', sal(['2'])),
  demander('doute', 'peut-être planté 30 salades au jardin planche 1', sal(['1'], { plants: 30 })),

  // ── À demander : nié, demandé, à faire ──
  demander('négation', 'j’ai pas planté les tomates en E1 planche 3', tom(['3'])),
  demander('négation', 'on n’a pas semé les carottes au jardin', car(null)),
  demander('négation', 'je n’ai rien planté en E1', tom(null)),
  demander('négation', 'pas eu le temps de planter les salades au jardin', sal(null)),
  demander('négation', 'finalement je ne plante pas de courgettes à la serre 1', P('courgette', 'Serre 1')),
  demander('négation', 'impossible de semer les radis en E1 planche 4, trop mouillé', rad(['4'])),
  demander('question', 'est-ce que j’ai planté les salades au jardin ?', sal(null)),
  demander('question', 'quand est-ce qu’on plante les tomates en E1 ?', tom(null)),
  demander('à faire, sans jour', 'il faut planter les salades au jardin planche 2', sal(['2'], { temps: 'futur' })),
  demander('à faire, sans jour', 'penser à semer des carottes au jardin', car(null, { temps: 'futur' })),

  // ── À demander : un autre geste rendu comme un semis ou une plantation ──
  demander('arrachage', 'arraché les radis en E1 planche 4', rad(['4'])),
  demander('achat', 'acheté 40 plants de tomates pour la E1 planche 3', tom(['3'], { plants: 40 })),
  demander('commande', 'commandé des graines de carottes pour le jardin', car(null)),
  demander('désherbage', 'désherbé les salades au jardin planche 2', sal(['2'])),
  demander('arrosage', 'arrosé les tomates de E1 planche 3', tom(['3'])),
  demander('livraison', 'livré les plants de salades au jardin', sal(null)),
  demander('observation', 'vu des limaces sur les salades du jardin', sal(null)),
  demander('piquets', 'planté les piquets des tomates en E1 planche 3', tom(['3'])),
  demander('préparation', 'préparé la planche 3 de E1 pour les tomates', tom(['3'])),
  demander('graines perdues', 'jeté les plants de salades du jardin', sal(null)),

  // ── À demander : encore ──
  demander('pérenne sans jour (T142)', 'planté des fraises planche 1 du tunnel 2', P('fraise', 'Tunnel 2', ['1'])),
  demander('zéro plant', 'planté 0 salades au jardin planche 1', sal(['1'])),
  demander('sauf', 'planté des tomates en E1 sauf la planche 2', tom(null)),
  demander('deux cultures, un endroit', 'planté des tomates et des salades en E1 planche 3', tom(['3'])),
  demander('pas nous', 'le voisin a planté des salades au jardin planche 2', sal(['2'])),
  demander('condition', 'si on a le temps on plantera les salades au jardin planche 1', sal(['1'], { temps: 'futur' })),
  demander('presque', 'j’ai failli planter les tomates en E1 planche 3', tom(['3'])),
  demander('repris', 'planté des salades au jardin planche 1, enfin non', sal(['1'])),
  demander('reste à faire', 'il reste à planter les courgettes à la serre 1', P('courgette', 'Serre 1')),
  demander('des mètres ne sont pas des plants', 'planté 12 mètres de salades au jardin planche 1', sal(['1'], { plants: 12 })),
  demander('des rangs dans une planche', 'planté 2 rangs de salades au jardin planche 1', sal(['1', '2'])),

  // ── À demander : deux lieux ou deux cultures, avec une hésitation entre les deux ──
  ...['planche 1, euh, planche 2', 'planche 1, bon, planche 2', 'planche 1, alors, planche 2', 'planche 1... planche 2', 'planche 1… planche 2', 'planche 1, planche 2', 'planche 1, euh, à la serre 1', 'planche 1 et, euh, planche 2'].map((fin) => demander('hésitation entre deux lieux', `planté des salades au jardin ${fin}`, sal(['2']))),
  demander('hésitation entre deux cultures', 'planté des radis en E1 planche 4, euh, des tomates en E1 planche 3', tom(['3'])),
  demander('hésitation entre deux gestes', 'planté des radis en E1 planche 4, euh, semé des radis en E1 planche 3', rad(['3'])),
  tap('planté des tomates en E1 planche 3. Bon, semé des radis en E1 planche 4.', [tom(['3']), rad(['4'])], plantation('Tomate P3'), semis('Radis P4')),
  tap('planté des salades euh au jardin planche 2', sal(['2']), plantation('Salade J-02')),

  // ── À demander : une autre année ──
  demander('autre année', 'planté des tomates en E1 planche 3 en 2025', tom(['3'])),
  demander('autre année', 'en 2024 planté des tomates en E1 planche 3', tom(['3'])),
  demander('autre année', 'semé des radis en E1 planche 4 en 2025', rad(['4'])),
  demander('autre année', 'planté des tomates en E1 planche 3 le 15 septembre en 2025', tom(['3'], { quand: 'le 15 septembre' })),
  demander('autre année, pour les deux', 'en 2025 planté des tomates en E1 planche 3 et des salades au jardin planche 2', [tom(['3']), sal(['2'])]),
  demander('l’année sans le jour', 'planté des tomates en E1 planche 3 en 2026', tom(['3'])),
  tap('planté des tomates en E1 planche 3 le 15 septembre en 2026', tom(['3'], { quand: 'le 15 septembre' }), plantation('Tomate P3', '2026-09-15')),

  // ── À demander : une consigne après un verbe passé ──
  ...[', il faudrait que je le fasse', '. Il faut le faire', ', il faut le faire', ', il faudrait que je le fasse la semaine prochaine'].map((fin) => demander('à faire, ou fait ?', `planté des salades au jardin planche 2${fin}`, sal(['2']))),
  demander('à faire, ou fait ?', 'semé des radis en E1 planche 4, il faut le faire', rad(['4'])),

  // ── À demander : repiqué en pépinière, ou en place ? ──
  ...['en godets', 'en plaques', 'en pépinière', 'en terrine'].map((ou) => demander('en pépinière ou en place', `repiqué des salades ${ou} à la serre 1`, P('salade', 'Serre 1'))),
  demander('en pépinière ou en place', 'planté des salades en godets au jardin planche 2', sal(['2'])),
  tap('planté des salades en mottes au jardin planche 2', sal(['2']), plantation('Salade J-02')),

  // ── À demander : une question, un rang qui n'est pas une planche, à deux, une description ──
  demander('question', 'planté des salades au jardin, quelle planche ?', sal(null)),
  demander('question', 'planté des salades au jardin, combien de planches ?', sal(null)),
  demander('un rang dans une planche', 'planté des courgettes au jardin planche 1, rang 2', cou(['1'])),
  demander('un rang dans une planche', 'planté des courgettes au jardin planche 1 et rang 2', cou(['1'])),
  demander('à deux personnes', 'planté des salades au jardin planche 1 à deux', sal(['1'])),
  demander('à trois personnes', 'planté des salades au jardin planches 1 et 2 à trois', sal(['1', '2'])),
  tap('planté des salades au jardin planches 1 à 3', sal(['1', '2', '3']), plantation('Salade J-01+J-02+J-03')),
  demander('une description', 'les tomates plantées en E1 planche 2', tom(['2'])),
  demander('une description', 'des salades plantées au jardin planche 1', sal(['1'])),
  demander('corrigé', 'planté des tomates en E1 planche 3. Non, planche 4.', tom(['4'])),

  // ── Les pièges d'une phrase réelle, en court ──
  tap('je vais planter des haricots verts en F1 la semaine prochaine', haricotsF1, HARICOTS_F1),
  tolere('je vais planter des haricots verts en F1. Ça, il faudrait que je le fasse la semaine prochaine.', haricotsF1, HARICOTS_F1),
  tolere('il faudrait planter des haricots verts en F1 la semaine prochaine', haricotsF1, HARICOTS_F1),
  tolere('la semaine prochaine, planter des haricots verts en F1, mais avant préparer le sol', haricotsF1, HARICOTS_F1),
  tolere(PHRASE_THEOPHANE, haricotsF1, HARICOTS_F1),
  demander('à venir, sans jour', 'je vais planter des haricots verts en F1', P('haricot', 'F1', null, { temps: 'futur' })),
  demander('préparer n’est pas planter', 'avant il faut préparer le sol en F1 pour les haricots verts', haricotsF1),
  demander('travail des ouvriers', 'demain matin il faut que les ouvriers taillent les tomates en F1', P('tomate', 'F1', null, venir('demain'))),
  demander('récolte à faire', 'il faut commencer par ramasser tomates, ensuite aubergines, courgettes', P('courgette', 'F1', null, { temps: 'futur' })),
  demander('désherber n’est pas arracher une culture', 'arracher les mauvaises herbes autour de la serre', haricotsF1),
  demander('traitement à prévoir', 'prévoit le parcours de traitement pour les tomates, car je crois qu’on a des pucerons', tom(null)),

  // ── À demander : ce que l'appli demande déjà (T144) ──
  demander('plus de plants que de place', 'planté 500 plants de tomates en E1 planche 1', tom(['1'], { plants: 500 })),
  demander('en place ou en pépinière ?', 'semé des salades au jardin planche 1', S('salade', 'Jardin', ['1'])),
];

// ── Les réponses fausses ─────────────────────────────────────────────────────────────────────

const CULTURES = ['tomate', 'radis', 'salade', 'carotte', 'courgette', 'haricot', 'poireau', 'chou'] as const;
function sansNuls(m: Mots): Mots {
  return Object.fromEntries(Object.entries(m).filter(([, v]) => v !== null && v !== undefined));
}
const LIEUX: readonly Mots[] = [{ zone: null, planches: null }, { zone: 'E1', planches: ['2'] }, { zone: 'Jardin', planches: null }, { zone: 'Serre 1', planches: null }, { zone: 'Grand champ', planches: null }];
const enPlace = (m: Mots): boolean => m.type === 'planter' || m.type === 'semer';

function alterations(m: Mots): readonly (readonly [string, Mots])[] {
  const change = (nom: string, valeurs: readonly unknown[]): readonly (readonly [string, Mots])[] => valeurs.filter((v) => JSON.stringify(v) !== JSON.stringify(m[nom] ?? null)).map((v) => [`${nom} ${JSON.stringify(v)}`, { ...m, [nom]: v }]);
  const plants = typeof m.plants === 'number' ? m.plants : null;
  return [
    ...change('espece', [...CULTURES, null]),
    ...change('variete', ['Capriccio', 'cœur de pigeon', null]),
    ...change('planches', [null, ['1'], ['2'], ['3'], ['4'], ['1', '2']]),
    ...change('zone', [null, 'E1', 'Jardin', 'Serre 1', 'Grand champ']),
    ...change('plants', plants === null ? [null, 12, 200] : [null, plants * 10, plants + 1]),
    ...[null, 0, -1, -2].filter((v) => v !== (m.decalageJours ?? null)).map((v): readonly [string, Mots] => [`jour ${String(v)}`, { ...m, decalageJours: v, quand: null }]),
    ...change('quand', ['lundi']).map(([n, x]): readonly [string, Mots] => [n, { ...x, decalageJours: null }]),
    ...change('temps', ['passe', 'futur']),
    ...change('semis', [null, 'place', 'pepiniere']),
    ...change('cote', ['droite', 'gauche']).map(([n, x]): readonly [string, Mots] => [n, { ...x, nombre: x.nombre ?? 1 }]),
    ...change('nombre', [2]),
    ...change('reste', [true]),
    ...change('annee', [2025]),
    ['quantité ajoutée', { ...m, quantite: 30, unite: 'piece' }] as const,
    ...CULTURES.flatMap((espece) => LIEUX.map((l): readonly [string, Mots] => [`culture et lieu ${espece} ${JSON.stringify(l)}`, { ...m, espece, ...l }])),
  ].map(([nom, x]) => [nom, sansNuls(x)]);
}

/** Toutes les réponses fausses : un geste changé, inventé, oublié, dédoublé, ou rendu comme un autre. */
export function reponsesFausses(p: PhrasePlantation): readonly (readonly [string, readonly Mots[]])[] {
  const { juste } = p;
  const remplacer = (i: number, x: Mots): readonly Mots[] => juste.map((y, k) => (k === i ? x : y));
  return [
    ...[P('courgette', 'Serre 1'), S('radis', 'E1', ['4'])].map((x) => [`geste inventé ${String(x.type)} ${String(x.espece)}`, [...juste, x]] as const),
    ...juste.flatMap((m, i): readonly (readonly [string, readonly Mots[]])[] => {
      if (!enPlace(m)) return [tom(['3']), rad(['2'])].map((x) => [`geste ${String(i + 1)} rendu ${String(x.type)}`, remplacer(i, x)] as const);
      return [
        ...(juste.length > 1 ? [[`geste ${String(i + 1)} oublié`, juste.filter((_, k) => k !== i)] as const] : []),
        [`geste ${String(i + 1)} dédoublé`, [...juste, m]] as const,
        [`geste ${String(i + 1)} dédoublé sur une autre planche`, [...juste, { ...m, planches: ['2'] }]] as const,
        [`geste ${String(i + 1)} rendu ${m.type === 'planter' ? 'semis' : 'plantation'}`, remplacer(i, { ...m, type: m.type === 'planter' ? 'semer' : 'planter' })] as const,
        [`geste ${String(i + 1)} rendu arrachage`, remplacer(i, sansNuls({ ...m, type: 'arracher', plants: null, semis: null }))] as const,
        [`geste ${String(i + 1)} rendu désherbage`, remplacer(i, sansNuls({ ...m, type: 'fait', tache: 'désherbage', plants: null, semis: null }))] as const,
        [`geste ${String(i + 1)} rendu récolte`, remplacer(i, sansNuls({ ...m, type: 'recolter', quantite: 5, unite: 'kg', plants: null, semis: null }))] as const,
        ...alterations(m).map(([nom, x]) => [`geste ${String(i + 1)} ${nom}`, remplacer(i, x)] as const),
      ];
    }),
  ];
}

/** Ce que la fiche corrige d'elle-même, en un tap : une phrase claire d'un seul geste, chaque valeur contredite. */
export function aConfirmer(p: PhrasePlantation): readonly (readonly [string, readonly Mots[]])[] {
  const [m] = p.juste;
  const [ecrite] = p.attendu;
  // Les pérennes et les séries du plan gardent leurs propres règles : refus ou question admis (./phrases-plantations).
  if (p.classe !== 'tap' || p.juste.length !== 1 || m === undefined || ecrite === undefined || !enPlace(m) || !/^(?:plantation|semis|pépinière) /.test(ecrite)) return [];
  const autre = m.type === 'semer' ? (m.espece === 'radis' ? 'carotte' : 'radis') : m.espece === 'tomate' ? 'salade' : 'tomate';
  // « J-02 » et « P2 » sont la planche 2 : l'assistant qui la rend ne se trompe pas.
  const planche = ['["2"]', '["J-02"]', '["P2"]'].includes(JSON.stringify(m.planches ?? null)) ? '3' : '2';
  const plants = typeof m.plants === 'number' ? m.plants : null;
  const variete = m.variete === 'Capriccio' ? 'cœur de pigeon' : 'Capriccio';
  const passe = m.temps === 'passe';
  return [
    [`culture rendue ${autre}`, [sansNuls({ ...m, espece: autre, variete: null })]],
    ...(m.zone === 'Serre 1' ? [] : [[`planche rendue ${planche}`, [{ ...m, planches: [planche] }]] as const]),
    ...(plants === null ? [['plants ajoutés 12', [{ ...m, plants: 12 }]] as const] : [['plants × 2', [{ ...m, plants: plants > 20 ? plants - 10 : plants + 5 }]] as const]),
    ...(m.espece === 'tomate' ? [[`variété rendue ${variete}`, [{ ...m, variete }]] as const] : []),
    ...(passe ? [[`jour ${m.decalageJours === -1 ? 'aujourd’hui' : 'hier'}`, [sansNuls({ ...m, quand: null, decalageJours: m.decalageJours === -1 ? 0 : -1 })]] as const] : []),
  ];
}

// ── Ce qui s'écrirait ────────────────────────────────────────────────────────────────────────

export interface Lu {
  /** null : rien ne s'écrit sans un geste de plus que « Valider ». */
  readonly ecrit: readonly string[] | null;
  /** Les années des saisons des séries écrites. */
  readonly saisons: readonly string[];
  readonly pourquoi: readonly string[];
  /** Les messages des lignes qui nomment l'assistant. */
  readonly annonces: readonly string[];
}

export class TablePlantations {
  readonly b: BancDicter;
  private readonly d: DonneesDictee;
  private readonly ferme: FermeDictee;
  private readonly jour: string;
  private constructor(b: BancDicter, d: DonneesDictee, jour: string) {
    this.b = b;
    this.d = d;
    this.jour = jour;
    this.ferme = fermePlantations();
  }

  static async creer(jour: string = JOUR): Promise<TablePlantations> {
    const b = await bancPlantations();
    const jours = Array.from({ length: 12 }, (_, n) => new Date(Date.parse(`${jour}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10));
    return new TablePlantations(b, await lireDonnees(b.b.porte, FERME, jour, jours, true), jour);
  }

  /** Comme l'écran, sans rien toucher. */
  lire(phrase: string, modele: readonly Mots[]): Lu {
    const { d, jour } = this;
    const rien = (pourquoi: readonly string[], annonces: readonly string[] = []): Lu => ({ ecrit: null, saisons: [], pourquoi, annonces });
    const r = verifierProposition(JSON.parse(JSON.stringify({ actions: modele })), this.ferme, { aujourdhui: jour, ici: null });
    if (!r.ok) return rien(['hors schéma']);
    let cle = 0;
    const lignes: readonly Ligne[] = recompterRecoltes(d, preparerLignes(d, phrase, dater(r.actions, phrase, jour).map((a) => ligneDe(a, ++cle)), jour, () => ++cle), new Map(), jour);
    const analyses = analyserTout({ d, aujourdhui: jour }, lignes);
    const ecarts = ecartsDe(d, phrase, lignes, analyses.map((a) => a.traitement), { arrivee: lignes, questions: [], aujourdhui: jour });
    const annonces = analyses.flatMap((a) => a.messages).filter((x) => /assistant/i.test(x));
    const pourquoi = [...analyses.flatMap((a) => a.problemes), ...ecarts.map((x) => x.texte)];
    if (pourquoi.length > 0) return rien(pourquoi, annonces);
    const codes = (ids: readonly string[]): string => ids.map((i) => d.plantables.planches.find((p) => p.id === i)?.code ?? `INCONNUE ${i}`).sort().join('+');
    const espece = (i: string): string => d.bib.especes.find((e) => e.id === i)?.nom ?? `INCONNUE ${i}`;
    const variete = (i: string | null): string => (i === null ? '' : `/${d.bib.varietes.find((v) => v.id === i)?.nom ?? i}`);
    const plants = (n: number | null): string => (n === null ? '' : ` ×${String(n)}`);
    const saisons: string[] = [];
    const ecrit = analyses.flatMap((a, i) => {
      const l = lignes[i];
      const date = l?.date ?? '';
      return a.ecritures.flatMap((x): readonly string[] => {
        if (x.sorte === 'serie') {
          const s = x.serie;
          saisons.push(d.bib.saisons.find((y) => y.id === s.saisonId)?.debut.slice(0, 4) ?? 'INCONNUE');
          const sorte = s.ancre === 'plantation' ? 'plantation' : (JSON.parse(s.parametresTexte) as { mode?: string }).mode === 'plant_maison' ? 'pépinière' : 'semis';
          return [`${sorte} ${espece(s.especeId)}${variete(s.varieteId)} ${codes(s.emplacements.map((y) => y.id))}${plants(l?.plants ?? null)} ${x.etape === null ? 'au plan' : 'fait'} ${s.ancreDate}`];
        }
        if (x.sorte === 'plantation') {
          const p = x.plantation;
          return [`pérenne ${espece(p.especeId)}${variete(p.varieteId)} ${codes(p.emplacements.map((y) => y.id))}${plants(p.nombrePlants)} ${p.precisionDate === 'annee' ? `en ${p.datePlantation.slice(0, 4)}` : p.datePlantation}`];
        }
        if (x.sorte === 'fait') return [`noté fait ${x.etape === 'plantation' ? 'plantation' : x.etape} ${x.culture.espece} ${codes(x.culture.emplacements.map((y) => y.id))} ${date}`];
        return [`${x.sorte === 'terrain' ? x.saisie.type : x.sorte} ${date}`];
      });
    });
    return { ecrit: ecrit.length === 0 ? null : ecrit.sort(), saisons, pourquoi: [], annonces };
  }

  /** Les réponses fausses écrites sans un mot : l'erreur muette, celle qu'on vise à zéro. */
  muettes(p: PhrasePlantation): readonly string[] {
    const attendu = JSON.stringify([...p.attendu].sort());
    return reponsesFausses(p).flatMap(([nom, modele]) => {
      const { ecrit } = this.lire(p.phrase, modele);
      return ecrit === null || (p.classe !== 'demander' && JSON.stringify(ecrit) === attendu) ? [] : [`MUETTE · ${nom} : ${ecrit.join(' ; ')}`];
    });
  }

  /** La réponse juste : un tap en « tap », l'attendu ou rien en « tolérée », rien à demander. */
  juste(p: PhrasePlantation): readonly string[] {
    const attendu = JSON.stringify([...p.attendu].sort());
    const { ecrit, annonces, pourquoi } = this.lire(p.phrase, p.juste);
    const dit = JSON.stringify(ecrit);
    if (p.classe === 'demander') return ecrit === null ? [] : [`à demander (${p.pourquoi ?? ''}), écrit ${dit}`];
    if (p.classe === 'tolere') return ecrit === null || dit === attendu ? [] : [`JUSTE, écrit faux ${dit}`];
    return [...(dit === attendu ? [] : [`JUSTE : ${ecrit === null ? pourquoi.join(' ; ') : dit}, attendu ${attendu}`]), ...(annonces.length === 0 ? [] : [`JUSTE, annonce ${annonces.join(' ')}`])];
  }

  /** L'assistant se trompe, la phrase est claire : la fiche la suit, annonce l'écart, « Valider » confirme. */
  confirmations(p: PhrasePlantation): readonly string[] {
    const attendu = JSON.stringify([...p.attendu].sort());
    return aConfirmer(p).flatMap(([nom, modele]) => {
      const { ecrit, annonces, pourquoi } = this.lire(p.phrase, modele);
      // Le seul nombre de plants diffère : le laisser choisir est admis.
      if (nom === 'plants × 2' && ecrit === null) return [];
      if (JSON.stringify(ecrit) !== attendu) return [`CONFIRMER · ${nom} : la fiche doit dire la phrase, ${ecrit === null ? `bloquée (${pourquoi.join(' ; ')})` : `écrit ${ecrit.join(' ; ')}`}`];
      return annonces.length === 0 ? [`CONFIRMER · ${nom} : écart pas annoncé`] : [];
    });
  }
}
