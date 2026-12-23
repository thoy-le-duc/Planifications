/**
 * T122b — ce que l'appareil retient de ses mesures : verdict, essais manqués en « Belle », bonnes mesures en « Champ » (lus à l'ouverture
 * par `departAuto`, ./qualite-3d.ts). Avec le juge (./juge-qualite.ts), hors du morceau 3D.
 */
import { CLE_ESSAIS, ecrire, ecrireQualiteAuto, lireEssais, lireQualiteAuto, type Memoire, type Qualite } from './qualite-3d.ts';

export const MESSAGE_REPLI = 'Affichage allégé (« Champ ») pour rester fluide. Réglable dans « Qualité ».';
const ECHECS_MAX = 5;

/** Une mesure de plus : « Belle » efface tout ; un « Champ » compte un essai manqué. */
export function noterVerdict(m: Memoire | null, q: Qualite): void {
  const echecs = lireQualiteAuto(m) === 'champ' ? lireEssais(m)[0] + 1 : 1;
  ecrire(m, CLE_ESSAIS, q === 'belle' ? '' : `${String(Math.min(ECHECS_MAX, echecs))}/0`);
  ecrireQualiteAuto(m, q);
}
/** Une bonne mesure discrète en « Champ » rapproche du prochain essai. */
export function noterReussite(m: Memoire | null): void {
  const [e, r] = lireEssais(m);
  ecrire(m, CLE_ESSAIS, `${String(e)}/${String(r + 1)}`);
}
