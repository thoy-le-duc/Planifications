/**
 * T122a — à quoi ressemble chaque culture : sa silhouette (./geometries-silhouettes.ts) et ses couleurs naturelles (feuillage, et ce
 * qui se récolte : fruit, racine, pomme ou fleur). Reconnue par son nom, casse, accents et pluriels ignorés ; une espèce inconnue
 * prend la silhouette de sa forme de croissance (T32a). Une illustration, pas une règle agronomique. Pur : ni React, ni three.
 */
import type { FormePlant } from '@planif/core/croissance';
import { enTexte } from './palette-3d.ts';

export const SILHOUETTES = ['tomate', 'concombre', 'salade', 'carotte', 'racine', 'chou', 'courgette', 'coureuse', 'fraisier', 'poireau', 'oignon', 'asperge', 'turion', 'pivoine', 'kiwi', 'buisson', 'touffe', 'mais'] as const;
export type Silhouette = (typeof SILHOUETTES)[number];

export interface Allure {
  readonly silhouette: Silhouette;
  /** Feuillage adulte, au soleil. */
  readonly feuille: string;
  /** Ce qui se récolte, mûr. */
  readonly fruit: string;
}

const PAR_FORME: Readonly<Record<FormePlant, Silhouette>> = {
  'erige-tuteure': 'tomate',
  rosette: 'salade',
  touffe: 'touffe',
  rampant: 'coureuse',
  buisson: 'buisson',
  'arbre-ou-liane': 'kiwi',
  'bulbe-ou-racine': 'racine',
};
export const silhouetteParForme = (forme: FormePlant): Silhouette => PAR_FORME[forme];

/** Teintes physiques de la scène, en nombres (./palette-3d.ts), pas des jetons de l'interface. Couleurs d'une espèce inconnue, selon sa silhouette. */
const VERT = 0x6fa542;
const FRUIT_INCONNU = 0xd9a53a;

/** Débuts de noms (sans accent), du plus précis au plus général : le premier qui convient décide. */
const ESPECES: readonly (readonly [string, Silhouette, number, number])[] = [
  ['tomate', 'tomate', 0x5c9440, 0xe23a22],
  ['concombre', 'concombre', 0x6ba83f, 0x2f7a33],
  ['cornichon', 'concombre', 0x6ba83f, 0x4c8f3a],
  ['pois', 'concombre', 0x86b85a, 0x8ccb4b],
  ['aubergine', 'buisson', 0x6f9a5a, 0x4b2358],
  ['poivron', 'buisson', 0x4f9a3c, 0xe0341f],
  ['piment', 'buisson', 0x4f9a3c, 0xd9261c],
  ['pomme de terre', 'touffe', 0x5f9440, 0xf3eedc],
  ['patate', 'touffe', 0x5f9440, 0xb9566a],
  ['courgette', 'courgette', 0x5e9c3c, 0x3f8a2e],
  ['melon', 'coureuse', 0x76a84a, 0xe3c878],
  ['pasteque', 'coureuse', 0x6fa04a, 0x2f6b35],
  ['potimarron', 'coureuse', 0x5f9a3e, 0xe2571e],
  ['butternut', 'coureuse', 0x6c9f46, 0xe5b878],
  ['courge', 'coureuse', 0x6c9f46, 0xe5a860],
  ['chicoree', 'salade', 0x9ccb4c, 0xddeb8c],
  ['frisee', 'salade', 0xa4d04e, 0xe4ef93],
  ['scarole', 'salade', 0x8cc24a, 0xddeb8c],
  ['laitue', 'salade', 0x93cf46, 0xd4ec7c],
  ['salade', 'salade', 0x93cf46, 0xd4ec7c],
  ['batavia', 'salade', 0x9ed348, 0xddf08a],
  ['mache', 'salade', 0x4f9a3e, 0x7dbb55],
  ['roquette', 'salade', 0x5fa83f, 0x7dbb55],
  ['epinard', 'salade', 0x3f8f3b, 0x5fa84a],
  ['betterave', 'racine', 0x5f9a48, 0x8e2148],
  ['bette', 'salade', 0x4a9a3c, 0xf2f0dc],
  ['blette', 'salade', 0x4a9a3c, 0xf2f0dc],
  ['poiree', 'salade', 0x4a9a3c, 0xf2f0dc],
  ['basilic', 'touffe', 0x62b23f, 0xffffff],
  ['persil', 'touffe', 0x4fa33a, 0xffffff],
  ['celeri', 'touffe', 0x69ad42, 0xffffff],
  ['carotte', 'carotte', 0x72b83a, 0xf07a1c],
  ['panais', 'carotte', 0x74ac45, 0xf0e2b8],
  ['fenouil', 'carotte', 0x86c060, 0xedf3d2],
  ['aneth', 'carotte', 0x86c060, 0xedf3d2],
  ['radis', 'racine', 0x68a53f, 0xe32a50],
  ['navet', 'racine', 0x74b044, 0xc9a0c8],
  ['rutabaga', 'racine', 0x7ca978, 0xc9a56a],
  ['poireau', 'poireau', 0x5e9c78, 0xf2f5e6],
  ['oignon', 'oignon', 0x5fa07c, 0xd9a03c],
  ['ail', 'oignon', 0x7faa74, 0xf2ecdd],
  ['echalote', 'oignon', 0x68a274, 0xb9684a],
  ['ciboul', 'oignon', 0x5fa648, 0xf2f5e6],
  ['chou-fleur', 'chou', 0x6fa070, 0xfbf6e2],
  ['chou fleur', 'chou', 0x6fa070, 0xfbf6e2],
  ['brocoli', 'chou', 0x5f9a74, 0x3f8a4a],
  ['chou kale', 'touffe', 0x4f8f62, 0xffffff],
  ['kale', 'touffe', 0x4f8f62, 0xffffff],
  ['chou rouge', 'chou', 0x6f9488, 0x7b3a72],
  ['chou', 'chou', 0x74ae7c, 0xbcdd8c],
  ['haricot', 'buisson', 0x5fa83e, 0x7cc04a],
  ['feve', 'touffe', 0x79a86a, 0xffffff],
  ['mais', 'mais', 0x5fa33a, 0xf2c93a],
  ['artichaut', 'touffe', 0x8fae8a, 0x8a6bb0],
  ['asperge', 'asperge', 0x7db552, 0x8fb85a],
  ['frais', 'fraisier', 0x4fa03c, 0xea2438],
  ['kiwi', 'kiwi', 0x5e9e3e, 0x8a6238],
  ['vigne', 'kiwi', 0x74a83e, 0x5b2f66],
  ['pivoine', 'pivoine', 0x4a8f43, 0xf277a6],
];

const normaliser = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();

export function allureDe(espece: string, forme: FormePlant): Allure {
  const nom = normaliser(espece);
  const e = ESPECES.find(([debut]) => nom.startsWith(debut));
  return e === undefined ? { silhouette: PAR_FORME[forme], feuille: enTexte(VERT), fruit: enTexte(FRUIT_INCONNU) } : { silhouette: e[1], feuille: enTexte(e[2]), fruit: enTexte(e[3]) };
}
