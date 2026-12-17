/**
 * T100 — la lumière de la scène d'après la hauteur et l'azimut du soleil : pur, sans three ni Date.
 *
 * Repère de la scène : x vers l'est, y vers le haut, z vers le sud (le plan a son nord en −z). La lumière directe vient du
 * soleil ; son intensité et sa teinte suivent sa hauteur (chaude au lever et au coucher, blanche à midi, éteinte sous
 * l'horizon). Sous l'horizon, la nuit : une lumière ambiante bleutée, assez forte pour que les planches, les serres et le sol
 * restent distincts (contraste d'au moins 3:1 entre une planche et le sol, vérifié par lumiere.test.ts). Le ciel est un
 * dégradé CSS (aucune texture) : nuit, crépuscule, jour, fondus selon la hauteur.
 *
 * Intensités de plein jour : celles d'avant T100 (ambiante 1,6, directe 1,8) : la scène de midi ne change pas.
 */
import type { PositionSoleil } from '@planif/core/soleil';

export interface Lumiere {
  /** Le soleil est sous l'horizon. */
  readonly nuit: boolean;
  readonly directionnelle: {
    readonly couleur: string;
    readonly intensite: number;
    /** Direction du soleil, unitaire, dans le repère de la scène (x est, y haut, z sud). */
    readonly position: readonly [number, number, number];
  };
  readonly ambiante: { readonly couleur: string; readonly intensite: number };
  /** Dégradé du ciel, de l'horizon (`bas`) au zénith (`haut`). */
  readonly ciel: { readonly haut: string; readonly bas: string };
}

/** Une couleur de la lumière ou du ciel, en 0xRRGGBB : une teinte physique de la scène, pas un jeton de l'interface. */
type Teinte = number;

const RAD = Math.PI / 180;

const INTENSITE_DIRECTE_JOUR = 1.8;
const INTENSITE_AMBIANTE_JOUR = 1.6;
const INTENSITE_AMBIANTE_NUIT = 1.45;
const AMBIANTE_NUIT: Teinte = 0xB4C4F0;
const BLANC: Teinte = 0xFFFFFF;
const SOLEIL_BAS: Teinte = 0xFF9A4D;

interface CielTeintes {
  readonly haut: Teinte;
  readonly bas: Teinte;
}
const CIEL_NUIT: CielTeintes = { haut: 0x070D24, bas: 0x16224A };
const CIEL_CREPUSCULE: CielTeintes = { haut: 0x2B3F7A, bas: 0xE9885A };
const CIEL_JOUR: CielTeintes = { haut: 0x4F9BE0, bas: 0xCBE6F7 };
const H_NUIT = -14;
const H_CREPUSCULE = -3;
const H_JOUR = 12;

const borne = (x: number, min: number, max: number): number => Math.min(max, Math.max(min, x));
/** Fondu doux de 0 (en dessous de `a`) à 1 (au-dessus de `b`). */
function lisse(a: number, b: number, x: number): number {
  const t = borne((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function canaux(n: Teinte): [number, number, number] {
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Mélange de deux teintes en sRGB ; `t` = 0 donne `a`, 1 donne `b` ; rend « #rrggbb ». */
export function melanger(a: Teinte, b: Teinte, t: number): string {
  const [ar, ag, ab] = canaux(a);
  const [br, bg, bb] = canaux(b);
  const v = (x: number, y: number): string => Math.round(x + (y - x) * t).toString(16).padStart(2, '0');
  return `#${v(ar, br)}${v(ag, bg)}${v(ab, bb)}`.toUpperCase();
}

function cielA(hauteurDeg: number): Lumiere['ciel'] {
  if (hauteurDeg <= H_CREPUSCULE) {
    const t = lisse(H_NUIT, H_CREPUSCULE, hauteurDeg);
    return { haut: melanger(CIEL_NUIT.haut, CIEL_CREPUSCULE.haut, t), bas: melanger(CIEL_NUIT.bas, CIEL_CREPUSCULE.bas, t) };
  }
  const t = lisse(H_CREPUSCULE, H_JOUR, hauteurDeg);
  return { haut: melanger(CIEL_CREPUSCULE.haut, CIEL_JOUR.haut, t), bas: melanger(CIEL_CREPUSCULE.bas, CIEL_JOUR.bas, t) };
}

export function lumiereDe({ hauteurDeg, azimutDeg }: PositionSoleil): Lumiere {
  const h = hauteurDeg * RAD;
  const a = azimutDeg * RAD;
  const est = Math.sin(a) * Math.cos(h);
  const nord = Math.cos(a) * Math.cos(h);
  const jour = lisse(-6, 10, hauteurDeg);
  return {
    nuit: hauteurDeg < 0,
    directionnelle: {
      couleur: melanger(SOLEIL_BAS, BLANC, lisse(0, 25, hauteurDeg)),
      intensite: INTENSITE_DIRECTE_JOUR * lisse(-1, 12, hauteurDeg),
      position: [est, Math.sin(h), -nord],
    },
    ambiante: {
      couleur: melanger(AMBIANTE_NUIT, BLANC, jour),
      intensite: INTENSITE_AMBIANTE_NUIT + (INTENSITE_AMBIANTE_JOUR - INTENSITE_AMBIANTE_NUIT) * jour,
    },
    ciel: cielA(hauteurDeg),
  };
}
