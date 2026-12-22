/**
 * T122a — la couleur d'une planche dans la 3D. Calque « Familles » coché : celle de la famille (T27b), comme avant. Décoché : celle de
 * sa terre, sombre et fraîche sous une culture, plus claire quand elle est vide ; une couleur posée par un filtre (estompée,
 * irrigation, délai avant récolte, rangement…) l'emporte toujours. Pur, dans le morceau de la vue : les planches se dessinent
 * avant la couche des plants.
 */
import { TERRE_VIDE, enTexte } from './palette-3d.ts';

/** Terre fraîchement travaillée sous une culture : assez claire pour rester chaude à l'ombre du feuillage. */
export const TERRE_CULTIVEE = enTexte(0x6e4c31);
const TERRE_NUE = enTexte(TERRE_VIDE);
/** Gouttière hors-sol : un substrat clair dans un bac blanc. */
export const GOUTTIERE = enTexte(0xe6e4da);

export function couleurDePlanche(planche: { readonly couleur: string; readonly occupationId: string | null }, filtre: { readonly couleur: string; readonly estompe: boolean }, familles: boolean): string {
  if (familles || filtre.estompe || filtre.couleur !== planche.couleur) return filtre.couleur;
  return planche.occupationId === null ? TERRE_NUE : TERRE_CULTIVEE;
}
