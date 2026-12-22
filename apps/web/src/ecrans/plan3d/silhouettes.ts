/**
 * T122a — à quoi ressemble chaque culture : sa silhouette (./geometries-silhouettes.ts) et ses couleurs naturelles (feuillage, et ce
 * qui se récolte : fruit, racine, pomme ou fleur). Reconnue par son nom, casse, accents et pluriels ignorés ; une espèce inconnue
 * prend la silhouette de sa forme de croissance (T32a). Une illustration, pas une règle agronomique. Pur : ni React, ni three.
 */
import type { FormePlant } from '@planif/core/croissance';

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

/** Couleurs d'une espèce inconnue, selon sa silhouette. */
const VERT = '#6FA542';
const FRUIT_INCONNU = '#D9A53A';

/** Débuts de noms (sans accent), du plus précis au plus général : le premier qui convient décide. */
const ESPECES: readonly (readonly [string, Silhouette, string, string])[] = [
  ['tomate', 'tomate', '#5C9440', '#E23A22'],
  ['concombre', 'concombre', '#6BA83F', '#2F7A33'],
  ['cornichon', 'concombre', '#6BA83F', '#4C8F3A'],
  ['pois', 'concombre', '#86B85A', '#8CCB4B'],
  ['aubergine', 'buisson', '#6F9A5A', '#4B2358'],
  ['poivron', 'buisson', '#4F9A3C', '#E0341F'],
  ['piment', 'buisson', '#4F9A3C', '#D9261C'],
  ['pomme de terre', 'touffe', '#5F9440', '#F3EEDC'],
  ['patate', 'touffe', '#5F9440', '#B9566A'],
  ['courgette', 'courgette', '#5E9C3C', '#3F8A2E'],
  ['melon', 'coureuse', '#76A84A', '#E3C878'],
  ['pasteque', 'coureuse', '#6FA04A', '#2F6B35'],
  ['potimarron', 'coureuse', '#5F9A3E', '#E2571E'],
  ['butternut', 'coureuse', '#6C9F46', '#E5B878'],
  ['courge', 'coureuse', '#6C9F46', '#E5A860'],
  ['chicoree', 'salade', '#9CCB4C', '#DDEB8C'],
  ['frisee', 'salade', '#A4D04E', '#E4EF93'],
  ['scarole', 'salade', '#8CC24A', '#DDEB8C'],
  ['laitue', 'salade', '#93CF46', '#D4EC7C'],
  ['salade', 'salade', '#93CF46', '#D4EC7C'],
  ['batavia', 'salade', '#9ED348', '#DDF08A'],
  ['mache', 'salade', '#4F9A3E', '#7DBB55'],
  ['roquette', 'salade', '#5FA83F', '#7DBB55'],
  ['epinard', 'salade', '#3F8F3B', '#5FA84A'],
  ['betterave', 'racine', '#5F9A48', '#8E2148'],
  ['bette', 'salade', '#4A9A3C', '#F2F0DC'],
  ['blette', 'salade', '#4A9A3C', '#F2F0DC'],
  ['poiree', 'salade', '#4A9A3C', '#F2F0DC'],
  ['basilic', 'touffe', '#62B23F', '#FFFFFF'],
  ['persil', 'touffe', '#4FA33A', '#FFFFFF'],
  ['celeri', 'touffe', '#69AD42', '#FFFFFF'],
  ['carotte', 'carotte', '#6DB23C', '#F07A1C'],
  ['panais', 'carotte', '#74AC45', '#F0E2B8'],
  ['fenouil', 'carotte', '#86C060', '#EDF3D2'],
  ['aneth', 'carotte', '#86C060', '#EDF3D2'],
  ['radis', 'racine', '#6FB33E', '#E32A50'],
  ['navet', 'racine', '#74B044', '#C9A0C8'],
  ['rutabaga', 'racine', '#7CA978', '#C9A56A'],
  ['poireau', 'poireau', '#5E9C78', '#F2F5E6'],
  ['oignon', 'oignon', '#6DAA50', '#D9A03C'],
  ['ail', 'oignon', '#7DAE5E', '#F2ECDD'],
  ['echalote', 'oignon', '#6DAA50', '#B9684A'],
  ['ciboul', 'oignon', '#5FA648', '#F2F5E6'],
  ['chou-fleur', 'chou', '#6FA070', '#FBF6E2'],
  ['chou fleur', 'chou', '#6FA070', '#FBF6E2'],
  ['brocoli', 'chou', '#5F9A74', '#3F8A4A'],
  ['chou kale', 'touffe', '#4F8F62', '#FFFFFF'],
  ['kale', 'touffe', '#4F8F62', '#FFFFFF'],
  ['chou rouge', 'chou', '#6F9488', '#7B3A72'],
  ['chou', 'chou', '#74AE7C', '#BCDD8C'],
  ['haricot', 'buisson', '#5FA83E', '#7CC04A'],
  ['feve', 'touffe', '#79A86A', '#FFFFFF'],
  ['mais', 'mais', '#5FA33A', '#F2C93A'],
  ['artichaut', 'touffe', '#8FAE8A', '#8A6BB0'],
  ['asperge', 'asperge', '#7DB552', '#8FB85A'],
  ['frais', 'fraisier', '#4FA03C', '#EA2438'],
  ['kiwi', 'kiwi', '#5E9E3E', '#8A6238'],
  ['vigne', 'kiwi', '#74A83E', '#5B2F66'],
  ['pivoine', 'pivoine', '#4A8F43', '#F277A6'],
];

const normaliser = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();

export function allureDe(espece: string, forme: FormePlant): Allure {
  const nom = normaliser(espece);
  const e = ESPECES.find(([debut]) => nom.startsWith(debut));
  return e === undefined ? { silhouette: PAR_FORME[forme], feuille: VERT, fruit: FRUIT_INCONNU } : { silhouette: e[1], feuille: e[2], fruit: e[3] };
}
