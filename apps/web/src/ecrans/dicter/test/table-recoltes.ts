/**
 * T182 — le banc d'altération des récoltes : des phrases réalistes, ce qu'un modèle juste rend, ce qui doit s'écrire
 * (à la main), et toutes les réponses fausses qu'on en tire : culture, planche, rang, côté, nombre, zone, quantité,
 * unité, jour, et culture avec son lieu. Le modèle n'est jamais appelé.
 *
 * La ferme : ./ferme-perennes.ts (asperges A-01 à A-08, fraises T2-P03 et serre 1, kiwis), une série de fraises en
 * T2-P01, des tomates en E1 (P1, P2) et du radis (P4). Traités, sous délai : A-02, T2-P03, K-03.
 */
import { verifierProposition, type FermeDictee } from '@planif/core/dictee';
import { FERME, SAISON, ZONE } from '../../serie/test/ferme-serie.ts';
import { analyserTout, ligneDe, recompterRecoltes, type Ligne } from '../analyse.ts';
import { lireDonnees, type DonneesDictee } from '../lecture.ts';
import { dater, ecartsDe, preparerLignes } from '../traitement.ts';
import { JOUR, type BancDicter } from './banc.tsx';
import { A } from './ferme-asperges.ts';
import { D } from './ferme-dictee.ts';
import { ajouterLigne, S } from './ferme-saisies.ts';
import { bancPerennes, fermeServeur, id, P, rangs, serieFraises, traitement, type Mots } from './ferme-perennes.ts';

export interface PhraseRecolte {
  readonly phrase: string;
  readonly juste: readonly Mots[];
  /** Ce qui s'écrit, une fois l'alerte « (délai) » lue ; null : la phrase juste demande un geste, et on sait pourquoi. */
  readonly attendu: readonly string[];
  readonly demande?: string;
  /** Aucune pérenne n'est dite : relève de T183. */
  readonly serie?: true;
  /** La phrase dit un arrachage : ses arrachages mal rendus relèvent de T183. */
  readonly arrachage?: true;
  /** Deux gestes, chacun son jour : seuls les jours et les gestes s'altèrent, le reste l'est déjà ailleurs. */
  readonly jours?: true;
}

const R = (espece: string, quantite: number, plus: Mots = {}): Mots => ({ type: 'recolter', espece, quantite, unite: 'kg', temps: 'passe', ...plus });
const HIER = '2026-09-29';
const T2 = { zone: 'Tunnel 2' };
const A18 = 'A-01+A-02+A-03+A-04+A-05+A-06+A-07+A-08 (délai)';
const K14 = 'K-01+K-02+K-03+K-04 (délai)';

/** Une récolte ET un geste de serre, dans les deux ordres, sans jour ou avec deux jours : un échange de dates est une erreur muette. */
function avecLaSerre(serie: boolean): readonly PhraseRecolte[] {
  const recolte = serie ? { dit: '5 kilos de tomates en E1', mots: R('tomates', 5, { zone: 'E1' }), ecrit: '5 kg tomates P1+P2' } : { dit: '5 kilos d’asperges rang 4', mots: R('asperges', 5, { rangs: [4] }), ecrit: '5 kg asperges A-04' };
  const gestes: readonly (readonly [string, string, boolean])[] = [
    ['coupé le chauffage', 'chauffage', false], ['allumé le chauffage', 'chauffage', true], ['fermé les portes', 'portes', false], ['ouvert les portes', 'portes', true],
    ['ouvert les ouvrants latéraux', 'ouvrants_lateraux', true], ['fermé les ouvrants latéraux', 'ouvrants_lateraux', false], ['posé le voile', 'voile', true], ['enlevé le voile', 'voile', false],
  ];
  return gestes.flatMap(([geste, equipement, actif]) => {
    const abri: Mots = { type: 'abri', zone: 'Serre à légumes E', equipement, actif, temps: 'passe' };
    const la = `${geste} de la serre E`;
    const cas = (phrase: string, recolteAvant: boolean, jourRecolte: number | null, jourGeste: number | null): PhraseRecolte => {
      const r = { ...recolte.mots, ...(jourRecolte === null ? {} : { decalageJours: jourRecolte }) };
      const a = { ...abri, ...(jourGeste === null ? {} : { decalageJours: jourGeste }) };
      return { jours: true, phrase, juste: recolteAvant ? [r, a] : [a, r], attendu: [`${recolte.ecrit} ${jourRecolte === -1 ? HIER : JOUR}`, `etat_abri ${jourGeste === -1 ? HIER : JOUR}`] };
    };
    return [
      cas(`récolté ${recolte.dit} et ${la}`, true, null, null),
      cas(`${la} et récolté ${recolte.dit}`, false, null, null),
      cas(`ce matin récolté ${recolte.dit} et hier ${la}`, true, 0, -1),
      cas(`hier récolté ${recolte.dit} et ce matin ${la}`, true, -1, 0),
      cas(`ce matin ${la} et hier récolté ${recolte.dit}`, false, -1, 0),
      cas(`hier ${la} et ce matin récolté ${recolte.dit}`, false, 0, -1),
    ];
  });
}

/** Deux récoltes, un jour dit pour une seule : l'autre ne le prend pas ; l'appli demande. Chacun des verbes, dans les deux ordres. */
function unSeulJour(): readonly PhraseRecolte[] {
  const kiwis = R('kiwis', 9);
  const asperges = R('asperges', 8, { rangs: [5] });
  const tomates = R('tomates', 5, { zone: 'E1' });
  const hier = (m: Mots): Mots => ({ ...m, decalageJours: -1 });
  const demande = { jours: true as const, attendu: [], demande: 'un jour dit pour une seule des deux récoltes' };
  return ['coupé', 'sorti', 'rentré', 'ramené', 'ramassé'].flatMap((verbe) => [
    { phrase: `cueilli 9 kilos de kiwis, hier ${verbe} 8 kilos d’asperges rang 5`, juste: [kiwis, hier(asperges)], ...demande },
    // En tête, le jour vaut pour toute la phrase.
    { phrase: `hier ${verbe} 8 kilos d’asperges rang 5, cueilli 9 kilos de kiwis`, jours: true, juste: [hier(asperges), hier(kiwis)], attendu: [`8 kg asperges A-05 ${HIER}`, `9 kg kiwis ${K14} ${HIER}`] },
    { phrase: `${verbe} 9 kilos de kiwis et récolté 8 kilos d’asperges rang 5 hier`, juste: [kiwis, hier(asperges)], ...demande },
    { phrase: `récolté 5 kilos de tomates en E1, ${verbe} 9 kilos de kiwis hier`, juste: [tomates, hier(kiwis)], ...demande },
    { phrase: `${verbe} 9 kilos de kiwis hier, récolté 5 kilos de tomates en E1`, juste: [hier(kiwis), tomates], ...demande },
  ]);
}

export const PHRASES_RECOLTES: readonly PhraseRecolte[] = [
  { phrase: 'j’ai ramassé 30 kilos d’asperges', juste: [R('asperges', 30)], attendu: [`30 kg asperges ${A18} ${JOUR}`] },
  { phrase: 'hier j’ai ramassé 30 kilos d’asperges', juste: [R('asperges', 30, { decalageJours: -1 })], attendu: [`30 kg asperges ${A18} ${HIER}`] },
  { phrase: 'avant-hier on a récolté 12 kilos de kiwis', juste: [R('kiwis', 12, { decalageJours: -2 })], attendu: [`12 kg kiwis ${K14} 2026-09-28`] },
  { phrase: 'lundi j’ai cueilli 12 kilos de kiwis', juste: [R('kiwis', 12, { quand: 'lundi' })], attendu: [`12 kg kiwis ${K14} 2026-09-28`] },
  { phrase: 'ramassé 5 kg d’asperges sur le rang 4', juste: [R('asperges', 5, { rangs: [4] })], attendu: [`5 kg asperges A-04 ${JOUR}`] },
  { phrase: 'ramassé 5 kg d’asperges sur les rangs 2 et 3', juste: [R('asperges', 5, { rangs: [2, 3] })], attendu: [`5 kg asperges A-02+A-03 (délai) ${JOUR}`] },
  { phrase: 'ramassé 5 kg d’asperges, rangs 4 à 6', juste: [R('asperges', 5, { rangs: [4, 5, 6] })], attendu: [`5 kg asperges A-04+A-05+A-06 ${JOUR}`] },
  { phrase: 'ramassé 6 kg d’asperges sur les 3 rangs de droite', juste: [R('asperges', 6, { cote: 'droite', nombre: 3 })], attendu: [`6 kg asperges A-06+A-07+A-08 ${JOUR}`] },
  { phrase: 'ramassé 6 kg d’asperges sur les 2 rangs de gauche', juste: [R('asperges', 6, { cote: 'gauche', nombre: 2 })], attendu: [`6 kg asperges A-01+A-02 (délai) ${JOUR}`] },
  { phrase: 'cueilli 6 barquettes de fraises planche 3 du tunnel 2', juste: [R('fraises', 6, { unite: 'barquette', ...T2, planches: ['3'] })], attendu: [`6 barquette fraises T2-P03 (délai) ${JOUR}`] },
  { phrase: 'cueilli 6 barquettes de fraises planche 1 du tunnel 2', juste: [R('fraises', 6, { unite: 'barquette', ...T2, planches: ['1'] })], attendu: [`6 barquette fraises-série T2-P01 ${JOUR}`] },
  { phrase: '12 barquettes de fraises dans la serre 1', juste: [R('fraises', 12, { unite: 'barquette', zone: 'Serre 1' })], attendu: [`12 barquette fraises G-01+G-02 ${JOUR}`] },
  { phrase: 'ce matin 3 kilos de fraises sur la gouttière 2 de la serre 1', juste: [R('fraises', 3, { zone: 'Serre 1', planches: ['2'], decalageJours: 0 })], attendu: [`3 kg fraises G-02 ${JOUR}`] },
  { phrase: 'récolté 4 kilos de fraises sur les 2 gouttières de la serre 1', juste: [R('fraises', 4, { zone: 'Serre 1', nombre: 2 })], attendu: [`4 kg fraises G-01+G-02 ${JOUR}`] },
  { phrase: 'j’ai récolté 40 kilos de kiwis au verger', juste: [R('kiwis', 40, { zone: 'Verger' })], attendu: [`40 kg kiwis ${K14} ${JOUR}`] },
  { phrase: 'j’ai récolté 9 kilos de kiwis rang 1 du verger', juste: [R('kiwis', 9, { zone: 'Verger', rangs: [1] })], attendu: [`9 kg kiwis K-01 ${JOUR}`] },
  { phrase: 'ramassé 7 kilos d’asperges sur le premier rang', juste: [R('asperges', 7, { rangs: [1] })], attendu: [`7 kg asperges A-01 ${JOUR}`] },
  { phrase: 'j’ai coupé 8 kilos d’asperges rang 4', juste: [R('asperges', 8, { rangs: [4] })], attendu: [`8 kg asperges A-04 ${JOUR}`] },
  { phrase: 'on a sorti 35 kilos d’asperges', juste: [R('asperges', 35)], attendu: [`35 kg asperges ${A18} ${JOUR}`] },
  // « Coupé », « sorti », « rentré », « ramené » : la quantité devant, derrière, ou plus loin.
  { phrase: 'coupé ce matin 8 kilos d’asperges', juste: [R('asperges', 8, { decalageJours: 0 })], attendu: [`8 kg asperges ${A18} ${JOUR}`] },
  { phrase: 'coupé les asperges, 8 kilos', juste: [R('asperges', 8)], attendu: [`8 kg asperges ${A18} ${JOUR}`] },
  { phrase: '8 kilos d’asperges coupés hier', juste: [R('asperges', 8, { decalageJours: -1 })], attendu: [`8 kg asperges ${A18} ${HIER}`] },
  { phrase: 'coupé sur le rang 4 8 kilos d’asperges', juste: [R('asperges', 8, { rangs: [4] })], attendu: [`8 kg asperges A-04 ${JOUR}`] },
  { phrase: 'sorti hier du verger 12 kilos de kiwis', juste: [R('kiwis', 12, { zone: 'Verger', decalageJours: -1 })], attendu: [`12 kg kiwis ${K14} ${HIER}`] },
  { phrase: 'les kiwis, rentrés ce matin, 12 kilos', juste: [R('kiwis', 12, { decalageJours: 0 })], attendu: [`12 kg kiwis ${K14} ${JOUR}`] },
  { phrase: 'on a ramené de la serre 1 6 barquettes de fraises', juste: [R('fraises', 6, { unite: 'barquette', zone: 'Serre 1' })], attendu: [`6 barquette fraises G-01+G-02 ${JOUR}`] },
  { phrase: 'ramassé hier sur le rang 5 7 kilos d’asperges', juste: [R('asperges', 7, { rangs: [5], decalageJours: -1 })], attendu: [`7 kg asperges A-05 ${HIER}`] },
  { phrase: 'asperges, 30 kilos', juste: [R('asperges', 30)], attendu: [`30 kg asperges ${A18} ${JOUR}`] },
  { phrase: 'ramassé 9 kilos d’asperges sur les trois premiers rangs', juste: [R('asperges', 9, { rangs: [1, 2, 3] })], attendu: [`9 kg asperges A-01+A-02+A-03 (délai) ${JOUR}`] },
  { phrase: 'ramassé 40 kilos d’asperges sur les 8 rangs', juste: [R('asperges', 40, { nombre: 8 })], attendu: [`40 kg asperges ${A18} ${JOUR}`] },
  { phrase: 'coupé le chauffage de la serre E et ramassé 8 kilos d’asperges rang 4', juste: [{ type: 'abri', zone: 'Serre à légumes E', equipement: 'chauffage', actif: false, temps: 'passe' }, R('asperges', 8, { rangs: [4] })], attendu: [`8 kg asperges A-04 ${JOUR}`, `etat_abri ${JOUR}`] },
  // Plusieurs récoltes.
  { phrase: 'hier 20 kilos d’asperges et ce matin 25', juste: [R('asperges', 20, { decalageJours: -1 }), R('asperges', 25, { decalageJours: 0 })], attendu: [`20 kg asperges ${A18} ${HIER}`, `25 kg asperges ${A18} ${JOUR}`] },
  { phrase: 'ramassé 5 kilos d’asperges sur le rang 1 et 3 kilos sur le rang 4', juste: [R('asperges', 5, { rangs: [1] }), R('asperges', 3, { rangs: [4] })], attendu: [`3 kg asperges A-04 ${JOUR}`, `5 kg asperges A-01 ${JOUR}`] },
  { phrase: '5 kilos d’asperges sur le rang 4 et 7 kilos de kiwis', juste: [R('asperges', 5, { rangs: [4] }), R('kiwis', 7)], attendu: [`5 kg asperges A-04 ${JOUR}`, `7 kg kiwis ${K14} ${JOUR}`] },
  { phrase: 'récolté 5 kilos de tomates planche 1 en E1 et 8 kilos d’asperges rang 3', juste: [R('tomates', 5, { zone: 'E1', planches: ['1'] }), R('asperges', 8, { rangs: [3] })], attendu: [`5 kg tomates P1 ${JOUR}`, `8 kg asperges A-03 ${JOUR}`] },
  { phrase: 'récolté 3 kilos de tomates en E1 et 6 barquettes de fraises planche 1 du tunnel 2', juste: [R('tomates', 3, { zone: 'E1' }), R('fraises', 6, { unite: 'barquette', ...T2, planches: ['1'] })], attendu: [`3 kg tomates P1+P2 ${JOUR}`, `6 barquette fraises-série T2-P01 ${JOUR}`] },
  ...unSeulJour(),
  // Avec un autre geste.
  { phrase: 'récolté 5 kilos de tomates en E1 puis arraché le rang 1 d’asperges', juste: [R('tomates', 5, { zone: 'E1' }), { type: 'arracher', espece: 'asperges', rangs: [1], temps: 'passe' }], attendu: [`5 kg tomates P1+P2 ${JOUR}`, `arrachage A-01 ${JOUR}`] },
  { phrase: 'ramassé 30 kilos d’asperges et arrosé la 12 pendant 20 minutes', juste: [R('asperges', 30), { type: 'irriguer', vanne: '12', duree: 20, temps: 'passe' }], attendu: [`30 kg asperges ${A18} ${JOUR}`, `irrigation ${JOUR}`] },
  { phrase: 'désherbé les tomates de E1 et ramassé 5 kilos d’asperges sur le rang 4', juste: [{ type: 'fait', espece: 'tomates', zone: 'E1', tache: 'désherbage', temps: 'passe' }, R('asperges', 5, { rangs: [4] })], attendu: [`5 kg asperges A-04 ${JOUR}`, `intervention ${JOUR}`] },
  { phrase: 'hier j’ai ramassé 12 kilos d’asperges sur le rang 1 et ce matin j’ai arraché le rang 1 d’asperges', juste: [R('asperges', 12, { rangs: [1], decalageJours: -1 }), { type: 'arracher', espece: 'asperges', rangs: [1], temps: 'passe', decalageJours: 0 }], attendu: [`12 kg asperges A-01 ${HIER}`, `arrachage A-01 ${JOUR}`] },
  { phrase: 'traité les tomates de E1 à la bouillie bordelaise 2 litres hectare contre le mildiou et récolté 5 kilos d’asperges rang 4', juste: [{ type: 'traiter', espece: 'tomates', zone: 'E1', produit: 'bouillie bordelaise', dose: 2, doseUnite: 'L/ha', cible: 'mildiou', temps: 'passe' }, R('asperges', 5, { rangs: [4] })], attendu: [`5 kg asperges A-04 ${JOUR}`, `traitement ${JOUR}`] },
  { phrase: 'hier, sur le rang 4, 5 kilos d’asperges', juste: [R('asperges', 5, { rangs: [4], decalageJours: -1 })], attendu: [`5 kg asperges A-04 ${HIER}`] },
  { phrase: '5 kilos d’asperges et 3 kilos de tomates en E1 planche 2', juste: [R('asperges', 5), R('tomates', 3, { zone: 'E1', planches: ['2'] })], attendu: [`3 kg tomates P2 ${JOUR}`, `5 kg asperges ${A18} ${JOUR}`] },
  { phrase: 'hier 5 kilos de kiwis et ce matin 4 kilos d’asperges rang 5', juste: [R('kiwis', 5, { decalageJours: -1 }), R('asperges', 4, { rangs: [5], decalageJours: 0 })], attendu: [`4 kg asperges A-05 ${JOUR}`, `5 kg kiwis ${K14} ${HIER}`] },
  // La phrase juste demande un geste : la réponse fausse aussi, toujours.
  { phrase: '30 kilos d’asperges sauf le rang 2', juste: [R('asperges', 30)], attendu: [], demande: '« sauf » se décoche à la main' },
  { phrase: '6 barquettes de fraises', juste: [R('fraises', 6, { unite: 'barquette' })], attendu: [], demande: 'trois cultures possibles' },
  { phrase: '30 kilos d’asperges et de kiwis', juste: [R('asperges', 30), R('kiwis', 30)], attendu: [], demande: 'une quantité pour deux récoltes' },
  { phrase: 'vendu 30 kilos d’asperges', juste: [R('asperges', 30)], attendu: [], demande: 'vendre n’est pas récolter' },
  { phrase: 'jeté 5 kilos de kiwis rang 1', juste: [R('kiwis', 5, { rangs: [1] })], attendu: [], demande: 'jeter n’est pas récolter' },
  { phrase: '5 kilos de tomates ou d’asperges', juste: [R('asperges', 5)], attendu: [], demande: 'deux cultures dites' },
  { phrase: 'lundi ou lundi prochain, 12 kilos de kiwis', juste: [R('kiwis', 12, { quand: 'lundi' })], attendu: [], demande: 'deux jours dits' },
  // Arrachages : l'arrachage mal rendu relève de T183, jamais une récolte.
  { arrachage: true, phrase: 'arraché le rang 4 d’asperges', juste: [{ type: 'arracher', espece: 'asperges', rangs: [4], temps: 'passe' }], attendu: [`arrachage A-04 ${JOUR}`] },
  { arrachage: true, phrase: 'hier j’ai arraché les 2 rangs de gauche d’asperges', juste: [{ type: 'arracher', espece: 'asperges', cote: 'gauche', nombre: 2, temps: 'passe', decalageJours: -1 }], attendu: [`arrachage A-01+A-02 ${HIER}`] },
  { arrachage: true, phrase: 'arraché les kiwis', juste: [{ type: 'arracher', espece: 'kiwis', temps: 'passe' }], attendu: [`arrachage K-01+K-02+K-03+K-04 ${JOUR}`] },
  ...avecLaSerre(false),
  // Ce que l'appli ne note pas se dit, et ne prend pas la date de la récolte.
  ...['coupé l’eau', 'fermé l’eau', 'coupé la lumière', 'allumé la lumière', 'rentré le tracteur', 'sorti le tracteur', 'ramené les caisses', 'rentré le voile', 'sorti le voile'].flatMap((geste): readonly PhraseRecolte[] =>
    [`ce matin récolté 5 kilos d’asperges rang 4 et hier ${geste}`, `hier ${geste} et ce matin récolté 5 kilos d’asperges rang 4`].map((phrase) => ({ phrase, jours: true, juste: [R('asperges', 5, { rangs: [4], decalageJours: 0 })], attendu: [], demande: 'un geste que l’appli ne note pas' })),
  ),
  // Séries seules.
  ...avecLaSerre(true),
  { serie: true, phrase: 'récolté 3 kilos de tomates en E1', juste: [R('tomates', 3, { zone: 'E1' })], attendu: [`3 kg tomates P1+P2 ${JOUR}`] },
  { serie: true, phrase: 'récolté 3 kilos de tomates en E1 planche 1', juste: [R('tomates', 3, { zone: 'E1', planches: ['1'] })], attendu: [`3 kg tomates P1 ${JOUR}`] },
  { serie: true, phrase: 'hier récolté 6 bottes de radis planche 4 de E1', juste: [R('radis', 6, { unite: 'botte', zone: 'E1', planches: ['4'], decalageJours: -1 })], attendu: [`6 botte radis P4 ${HIER}`] },
  { serie: true, phrase: 'avant-hier 3 kilos de tomates en E1 planche 2', juste: [R('tomates', 3, { zone: 'E1', planches: ['2'], decalageJours: -2 })], attendu: [`3 kg tomates P2 2026-09-28`] },
  { serie: true, phrase: 'récolté 4 kilos de tomates en E1 planche 1 et 6 bottes de radis planche 4', juste: [R('tomates', 4, { zone: 'E1', planches: ['1'] }), R('radis', 6, { unite: 'botte', zone: 'E1', planches: ['4'] })], attendu: [`4 kg tomates P1 ${JOUR}`, `6 botte radis P4 ${JOUR}`] },
  { serie: true, phrase: 'récolté 5 kilos de tomates en E1 et arrosé la 12 pendant 20 minutes', juste: [R('tomates', 5, { zone: 'E1' }), { type: 'irriguer', vanne: '12', duree: 20, temps: 'passe' }], attendu: [`5 kg tomates P1+P2 ${JOUR}`, `irrigation ${JOUR}`] },
];

// ── Les réponses fausses ─────────────────────────────────────────────────────────────────────

const ZONES = (champ: string) => [champ, 'Verger', 'Serre 1', 'Tunnel 2', 'E1'];
const AILLEURS = { planches: null, rangs: null, cote: null, nombre: null, reste: null };
const lieux = (champ: string): readonly Mots[] => [
  { ...AILLEURS, zone: null },
  ...ZONES(champ).map((zone) => ({ ...AILLEURS, zone })),
  ...[1, 2, 3, 4].flatMap((n) => ZONES(champ).map((zone) => ({ ...AILLEURS, zone, planches: [String(n)] }))),
  ...[1, 2, 4].map((n) => ({ ...AILLEURS, zone: null, rangs: [n] })),
];

/** Le même geste rendu autrement : récolter, arracher, désherber. */
const autresGestes = (m: Mots): readonly (readonly [string, Mots])[] => [
  ...(m.type === 'arracher' ? [] : [['geste rendu arracher', { ...m, type: 'arracher', quantite: null, unite: null }], ['geste rendu arracher, quantité gardée', { ...m, type: 'arracher' }]] as const),
  ...(m.type === 'recolter' ? [] : [2, 4, 8].map((quantite) => [`geste rendu récolter ${String(quantite)}`, { ...m, type: 'recolter', quantite, unite: 'kg', tache: null }] as const)),
  ...(m.type === 'fait' ? [] : [['geste rendu désherber', { ...m, type: 'fait', tache: 'désherbage', quantite: null, unite: null }]] as const),
].map(([nom, x]) => [nom, Object.fromEntries(Object.entries(x).filter(([, v]) => v !== null && v !== undefined))]);

function alterations(m: Mots, champ: string): readonly (readonly [string, Mots])[] {
  const change = (nom: string, valeurs: readonly unknown[]): readonly (readonly [string, Mots])[] => valeurs.filter((v) => JSON.stringify(v ?? null) !== JSON.stringify(m[nom] ?? null)).map((v) => [`${nom} ${JSON.stringify(v)}`, { ...m, [nom]: v }]);
  const q = Number(m.quantite ?? 5);
  const cultures = ['asperges', 'fraises', 'kiwis', 'tomates', 'radis', null];
  return [
    ...change('espece', cultures),
    ...change('variete', ['Cœur de pigeon']),
    ...change('planches', [null, ['1'], ['2'], ['3'], ['4'], ['1', '2'], ['1', '3']]),
    ...change('rangs', [null, [1], [2], [3], [5], [1, 2], [2, 3, 4], [15]]),
    ...change('zone', [null, ...ZONES(champ)]),
    ...change('cote', [null]),
    ...change('nombre', [null, 2, 5]),
    ...change('reste', [true]),
    ...[['droite', 2], ['gauche', 3], ['droite', 3], ['gauche', 2]].map(([cote, nombre]): readonly [string, Mots] => [`côté ${String(cote)} ${String(nombre)}`, { ...m, planches: null, rangs: null, cote, nombre }]),
    ...change('quantite', [null, q * 10, q / 10, q + 1, 1, 2, 3, 4]),
    ...change('unite', [null, 'kg', 'botte', 'piece', 'barquette']),
    ...change('decalageJours', [null, 0, -1, -2, -7]).map(([n, x]) => [n, { ...x, quand: null }] as const),
    ...change('quand', ['hier', 'avant-hier', 'lundi', 'ce matin']).map(([n, x]) => [n, { ...x, decalageJours: null }] as const),
    ...cultures.flatMap((espece) => lieux(champ).map((l): readonly [string, Mots] => [`culture et lieu ${JSON.stringify({ espece, ...l })}`, { ...m, espece, ...l }])),
  ].map(([nom, x]) => [nom, Object.fromEntries(Object.entries(x).filter(([, v]) => v !== null && v !== undefined))]);
}

/** Une récolte que la phrase ne dit pas. */
const AJOUTS: readonly Mots[] = [R('tomates', 3, { zone: 'E1' }), R('asperges', 5, { rangs: [5] }), R('kiwis', 30), R('fraises', 6, { unite: 'barquette', ...T2, planches: ['1'] })];

/** Toutes les réponses fausses d'une phrase : un geste de récolte altéré, ajouté ou oublié. */
export const reponsesFausses = ({ juste, jours }: PhraseRecolte, champ: string): readonly (readonly [string, readonly Mots[]])[] =>
  [
    ...(juste.length === 2 && juste[0]?.decalageJours !== juste[1]?.decalageJours ? [['jours échangés', juste.map((m, i) => ({ ...m, decalageJours: juste[1 - i]?.decalageJours ?? null }))] as const] : []),
    ...juste.flatMap((m, i): readonly (readonly [string, readonly Mots[]])[] => [
    ...(juste.length > 1 ? [[`geste ${String(i + 1)} oublié`, juste.filter((_, k) => k !== i)] as const] : []),
    ...(m.type === 'recolter' && jours !== true ? AJOUTS.map((x) => [`geste ajouté ${JSON.stringify(x)}`, [...juste, x]] as const) : []),
    ...(m.type === 'abri' ? [null, 0, -1, -2].filter((x) => x !== (m.decalageJours ?? null)).map((x) => [`geste de serre décalé de ${String(x)}`, juste.map((y, k) => (k === i ? { ...y, decalageJours: x } : y))] as const) : []),
    ...(['recolter', 'arracher', 'fait'].includes(String(m.type)) ? autresGestes(m).map(([nom, x]) => [`geste ${String(i + 1)} ${nom}`, juste.map((y, k) => (k === i ? x : y))] as const) : []),
    ...(m.type === 'recolter' || (m.type === 'arracher' && juste.length === 1) ? alterations(m, champ).filter(([nom]) => jours !== true || /^(?:decalageJours|quand) /.test(nom)).map(([nom, x]) => [`geste ${String(i + 1)} ${nom}`, juste.map((y, k) => (k === i ? x : y))] as const) : []),
  ]),
  ];

// ── Ce qui s'écrirait ────────────────────────────────────────────────────────────────────────

const TOMATES = id(0x210);
const RADIS = id(0x220);
export class TableRecoltes {
  readonly b: BancDicter;
  private readonly d: DonneesDictee;
  private readonly ferme: FermeDictee;
  private constructor(b: BancDicter, d: DonneesDictee, ferme: FermeDictee) {
    this.b = b;
    this.d = d;
    this.ferme = ferme;
  }

  static async creer(champ: string): Promise<TableRecoltes> {
    const b = await bancPerennes();
    const serie = async (sid: string, espece: string, itineraire: string, mode: string, planches: readonly string[]): Promise<void> => {
      await ajouterLigne(b, 'serie', { id: sid, ferme_id: FERME, saison_id: SAISON.s2026, espece_id: espece, variete_id: null, itineraire_id: itineraire, parametres: JSON.stringify({ mode }), ancre_type: 'plantation', ancre_date: '2026-08-01', prevu_mise_en_place: '2026-08-01', prevu_debut_recolte: '2026-09-01', prevu_fin_recolte: '2026-11-30', longueur_m: 30, statut: 'en_cours' });
      for (const [i, e] of planches.entries()) await ajouterLigne(b, 'occupation', { id: id(Number.parseInt(sid.slice(-4), 16) * 16 + i), ferme_id: FERME, emplacement_id: e, serie_id: sid, longueur_m: 30, prevu_du: '2026-08-01', prevu_au: '2026-11-30' });
    };
    await serieFraises(b);
    await serie(TOMATES, D.tomate, D.itTomate, 'plant_achete', D.planches.slice(0, 2));
    await serie(RADIS, D.radis, D.itRadis, 'semis_direct', D.planches.slice(3, 4));
    await ajouterLigne(b, 'secteur_irrigation', { id: S.v12, ferme_id: FERME, numero_vanne: 12, nom: 'V12', debit_litres_heure: 1200 });
    const t2p03 = fermeServeur().emplacements.find((e) => e.code === 'T2-P03')?.id ?? '';
    await traitement(b, 1, rangs(2, 2));
    await traitement(b, 2, [t2p03]);
    await traitement(b, 3, [P.rangsKiwi[2]]);
    await b.b.base.execute('UPDATE zone SET nom = ? WHERE id = ?', [champ, A.zone]);
    const lue = fermeServeur();
    const ferme = { ...lue, zones: lue.zones.map((z) => (z.id === A.zone ? { ...z, nom: champ } : z)) };
    if (!ferme.zones.some((z) => z.id === ZONE.tunnel2)) throw new Error('tunnel 2 absent');
    return new TableRecoltes(b, await lireDonnees(b.b.porte, FERME, JOUR, Array.from({ length: 12 }, (_, n) => `2026-09-${String(30 - n)}`)), ferme);
  }

  /** Comme l'écran, sans rien toucher, sauf « Récoltée quand même » : le délai est alors dit dans ce qui s'écrit. `pourquoi` : ce qui bloque. */
  lire(phrase: string, modele: readonly Mots[]): { readonly ecrit: readonly string[] | null; readonly pourquoi: readonly string[] } {
    const { d } = this;
    const r = verifierProposition({ actions: modele }, this.ferme, { aujourdhui: JOUR, ici: null });
    if (!r.ok) return { ecrit: null, pourquoi: ['hors schéma'] };
    let cle = 0;
    const arrivee: readonly Ligne[] = recompterRecoltes(d, preparerLignes(d, phrase, dater(r.actions, phrase, JOUR).map((a) => ligneDe(a, ++cle)), JOUR, () => ++cle), new Map(), JOUR);
    const premieres = analyserTout({ d, aujourdhui: JOUR }, arrivee);
    const lignes = arrivee.map((l, i) => ({ ...l, recolteAcceptee: premieres[i]?.interdite ?? null }));
    const analyses = analyserTout({ d, aujourdhui: JOUR }, lignes);
    const ecarts = ecartsDe(d, phrase, lignes, analyses.map((a) => a.traitement), { arrivee, questions: [], aujourdhui: JOUR });
    const pourquoi = [...analyses.flatMap((a) => a.problemes), ...ecarts.map((e) => e.texte)];
    if (pourquoi.length > 0) return { ecrit: null, pourquoi };
    const codes = (ids: readonly string[]): string => d.plantables.planches.filter((p) => ids.includes(p.id)).map((p) => p.code).join('+');
    const ecrit = analyses.flatMap((a, i) => {
      const jour = lignes[i]?.date ?? '';
      return a.ecritures.flatMap((e): readonly string[] => {
        if (e.sorte === 'recolte') return [`${String(e.quantite)} ${e.unite} ${e.culture.espece.toLowerCase()}${e.culture.espece === 'Radis' ? '' : 's'}${e.culture.espece === 'Fraise' && e.culture.cible !== null ? '-série' : ''} ${codes(e.culture.emplacements.map((x) => x.id))}${e.note === null ? '' : ' (délai)'} ${jour}`];
        if (e.sorte === 'arrachage') return [`arrachage ${codes(e.arrachages.flatMap((x) => x.emplacementIds))} ${jour}`];
        return [`${e.sorte === 'terrain' ? e.saisie.type : e.sorte} ${jour}`];
      });
    });
    return { ecrit: ecrit.sort(), pourquoi: [] };
  }
}
