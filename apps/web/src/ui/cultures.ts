/**
 * T172 — le dessin d'une culture (public/cultures/, un SVG par nom de fichier). L'espèce est
 * reconnue par son nom (cleNom, la règle des noms dictés) : jamais un nom « proche », pour ne
 * jamais montrer le mauvais légume. Sinon la fleur de sa famille, sinon une pousse.
 */
import { cleNom } from '@planif/core/noms';

/** Nom de fichier → noms d'espèce qu'il dessine (aucun : variété, gardée pour T172b). */
const ESPECES: Readonly<Record<string, readonly string[]>> = {
  ail: ['ail'],
  aneth: ['aneth'],
  asperge: ['asperge'],
  aubergine: ['aubergine'],
  basilic: ['basilic'],
  batavia: ['batavia'],
  bette: ['bette', 'blette'],
  betterave: ['betterave'],
  brocoli: ['brocoli'],
  carotte: ['carotte'],
  cebette: ['cébette'],
  'celeri-branche': ['céleri branche'],
  'chicoree-frisee': ['chicorée frisée'],
  'chou-fleur': ['chou-fleur'],
  'chou-kale': ['chou kale', 'kale'],
  'chou-pointu': ['chou pointu'],
  'chou-pomme': ['chou pommé', 'chou cabus'],
  concombre: ['concombre'],
  coriandre: ['coriandre'],
  courge: ["courge d'hiver", 'courge', 'potimarron', 'butternut', 'potiron'],
  courgette: ['courgette'],
  echalote: ['échalote'],
  epinard: ['épinard'],
  fenouil: ['fenouil'],
  fraise: ['fraise', 'fraisier'],
  gingembre: ['gingembre'],
  haricot: ['haricot', 'haricot nain'],
  kiwi: ['kiwi'],
  laitue: ['laitue'],
  mache: ['mâche'],
  melon: ['melon'],
  mesclun: ['mesclun'],
  navet: ['navet'],
  oignon: ['oignon'],
  panais: ['panais'],
  persil: ['persil'],
  piment: ['piment'],
  pivoine: ['pivoine'],
  poireau: ['poireau'],
  pois: ['pois', 'petit pois'],
  poivron: ['poivron'],
  'pomme-de-terre': ['pomme de terre'],
  radis: ['radis'],
  roquette: ['roquette'],
  tomate: ['tomate'],
  'tomate-ananas': [],
  'tomate-cerise': ['tomate cerise'],
  'tomate-noire': [],
  'tomate-zebree': [],
};

/** Nom de fichier → noms de la famille, dont la clé de couleur du plan (jetons FAMILLES). */
const FAMILLES_DESSINEES: Readonly<Record<string, readonly string[]>> = {
  'famille-actinidiacees': ['Actinidiacées'],
  'famille-alliacees': ['Amaryllidacées (Alliacées)', 'Alliacées', 'Amaryllidacées', 'Liliacées'],
  'famille-amaranthacees': ['Amaranthacées', 'Chénopodiacées'],
  'famille-apiacees': ['Apiacées', 'Ombellifères', 'racines'],
  'famille-asparagacees': ['Asparagacées'],
  'famille-asteracees': ['Astéracées', 'Composées', 'salades'],
  'famille-brassicacees': ['Brassicacées', 'Crucifères'],
  'famille-cucurbitacees': ['Cucurbitacées'],
  'famille-fabacees': ['Fabacées', 'Légumineuses'],
  'famille-lamiacees': ['Lamiacées'],
  'famille-paeoniacees': ['Paeoniacées'],
  'famille-rosacees': ['Rosacées'],
  'famille-solanacees': ['Solanacées'],
  'famille-zingiberacees': ['Zingibéracées'],
};

const POUSSE = 'pousse';

/** Tous les dessins de public/cultures/. */
export const DESSINS: readonly string[] = [...Object.keys(ESPECES), ...Object.keys(FAMILLES_DESSINEES), POUSSE];

const parCle = (noms: Readonly<Record<string, readonly string[]>>): ReadonlyMap<string, string> =>
  new Map(Object.entries(noms).flatMap(([dessin, liste]) => liste.map((nom) => [cleNom(nom), dessin] as const)));

const PAR_ESPECE = parCle(ESPECES);
const PAR_FAMILLE = parCle(FAMILLES_DESSINEES);

export function dessinDeCulture(espece: string, famille: string | null = null): string {
  return PAR_ESPECE.get(cleNom(espece)) ?? (famille === null ? undefined : PAR_FAMILLE.get(cleNom(famille))) ?? POUSSE;
}

/**
 * Les attributs de l'image d'une culture : muette pour le lecteur d'écran, place réservée. Une
 * fonction sans React : la liste de récolte d'Aujourd'hui s'en sert directement, pour que la vue 3D
 * (qui charge cet écran) n'ait pas un morceau de plus dans sa table des dépendances.
 */
export const imageDeCulture = (espece: string, famille: string | null = null, taille = 40) =>
  ({ src: `/cultures/${dessinDeCulture(espece, famille)}.svg`, alt: '', 'aria-hidden': true, width: taille, height: taille, decoding: 'async', style: { flex: 'none' } }) as const;
