/**
 * T122b — ce que l'appareil retient de ses mesures : verdict, essais manqués en « Belle », bonnes mesures en « Champ » (lus à l'ouverture
 * par `departAuto`, ./qualite-3d.ts). Avec le juge (./juge-qualite.ts), hors du morceau 3D.
 */
import { CLE_ECHECS, CLE_RESTE, ecrire, ecrireQualiteAuto, lire, type Memoire, type Qualite } from './qualite-3d.ts';

export const MESSAGE_REPLI = 'Affichage allégé (« Champ ») pour rester fluide. Réglable dans « Qualité ».';
const ECHECS_MAX = 5;

const nombre = (m: Memoire | null, cle: string, defaut: number): number => {
  const n = Number.parseInt(lire(m, cle) ?? '', 10);
  return n >= 0 ? n : defaut;
};

/** Un verdict : « Belle » efface les essais manqués ; « Champ » en compte un de plus, et repousse d'autant le prochain. */
export function noterVerdict(m: Memoire | null, q: Qualite): void {
  const echecs = q === 'belle' ? 0 : Math.min(ECHECS_MAX, nombre(m, CLE_ECHECS, 0) + 1);
  ecrire(m, CLE_ECHECS, String(echecs));
  ecrire(m, CLE_RESTE, String(echecs));
  ecrireQualiteAuto(m, q);
}

/** Une bonne mesure discrète en « Champ » rapproche du prochain essai. */
export function noterReussite(m: Memoire | null): void {
  ecrire(m, CLE_RESTE, String(Math.max(0, nombre(m, CLE_RESTE, 1) - 1)));
}
