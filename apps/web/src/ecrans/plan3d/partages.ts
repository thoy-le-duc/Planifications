/**
 * T122a — les planches partagées : une culture qui ne prend qu'une partie de sa planche, ou plusieurs cultures ensemble. Chacune
 * reçoit son segment, pour que l'image dise vrai. La place vient de l'occupation (mètres ou pains) et de sa position quand elle est
 * saisie ; sinon, un ordre stable : la plus ancienne d'abord, chacune à la première place libre pendant tout son séjour. Une culture
 * ne change donc pas de place quand sa voisine est arrachée. Pur : ni React, ni three, ni horloge.
 */
import type { DateCalendaire } from '@planif/core';
import { cultureAu, sansCueillettes, type CultureLue, type CulturesLues } from './donnees-plants.ts';
import { concordent, prevuesSeules, type EntreePlantsSemaine, type ModeDates } from './deroule-plants.ts';
import { plantsDePlanche, type PlantsPlanche } from './plants.ts';
import type { VolumeScene } from './scene.ts';

/** Une culture sur une partie de la planche : `de` et `a`, en mètres depuis son début. */
export interface PartPlanche {
  readonly occupationId: string;
  readonly plants: PlantsPlanche;
  readonly de: number;
  readonly a: number;
}

interface Sejour {
  readonly id: string;
  readonly culture: CultureLue;
  readonly du: string;
  /** Jour de l'arrachage, exclu ; vide : pas de fin. */
  readonly au: string;
  readonly longueur: number;
  /** Nulle : plus de place libre pendant ce séjour. */
  de: number | null;
}

const JEU = 1e-6;
const ensemble = (a: Sejour, b: Sejour): boolean => (b.au === '' || a.du < b.au) && (a.au === '' || b.du < a.au);
const seTouchent = (de: number, longueur: number, b: Sejour): boolean => b.de !== null && de < b.de + b.longueur - JEU && b.de < de + longueur - JEU;

function longueurPrise(c: CultureLue, longueur: number, pains: number | undefined): number {
  const p = c.place;
  if (p === undefined || p.quantite <= 0) return longueur;
  if (p.unite === 'longueur') return Math.min(longueur, p.quantite);
  return pains === undefined || pains <= 0 ? longueur : longueur * Math.min(1, p.quantite / pains);
}

function sejoursDe(ids: readonly string[], cultures: CulturesLues, v: VolumeScene, mode: ModeDates): Sejour[] {
  const sejours = ids.flatMap((id): Sejour[] => {
    const lue = cultures.parOccupation.get(id);
    if (lue === undefined) return [];
    const culture = mode !== 'prevu' ? lue : sansCueillettes(lue.annuelle === null ? lue : { ...lue, annuelle: prevuesSeules(lue.annuelle) });
    const a = culture.annuelle;
    const du = a === null ? culture.perenne?.datePlantation : (a.miseEnPlace.reelle ?? a.miseEnPlace.prevue);
    if (du === undefined || du === null) return [];
    const au = a === null ? culture.perenne?.dateArrachage : (a.arrachage.reelle ?? a.arrachage.prevue);
    return [{ id, culture, du, au: au ?? '', longueur: longueurPrise(culture, v.longueur, cultures.pains?.get(v.id)), de: null }];
  });
  sejours.sort((x, y) => (x.du < y.du ? -1 : x.du > y.du ? 1 : x.id < y.id ? -1 : 1));
  // Les places saisies d'abord : les autres se rangent autour.
  for (const s of sejours) {
    const p = s.culture.place?.positionM ?? null;
    if (p !== null) s.de = Math.max(0, Math.min(p, v.longueur - s.longueur));
  }
  const poses = sejours.filter((s) => s.de !== null);
  for (const s of sejours) {
    if (s.de !== null) continue;
    const voisins = poses.filter((b) => ensemble(s, b));
    const libres = [0, ...voisins.map((b) => (b.de ?? 0) + b.longueur)].filter((de) => de + s.longueur <= v.longueur + JEU && !voisins.some((b) => seTouchent(de, s.longueur, b)));
    if (libres.length > 0) s.de = Math.min(...libres);
    poses.push(s);
  }
  return sejours;
}

/** Les places ne dépendent pas de la semaine : calculées une fois par lecture de la base et par option de dates. */
const memoire = new WeakMap<CulturesLues, Map<string, readonly Sejour[]>>();
function sejoursMemorises(v: VolumeScene, ids: readonly string[], cultures: CulturesLues, mode: ModeDates): readonly Sejour[] {
  let m = memoire.get(cultures);
  if (m === undefined) memoire.set(cultures, (m = new Map<string, readonly Sejour[]>()));
  const cle = `${mode}/${v.id}/${String(v.longueur)}/${ids.join()}`;
  let s = m.get(cle);
  if (s === undefined) m.set(cle, (s = sejoursDe(ids, cultures, v, mode)));
  return s;
}

function plantsDe(s: Sejour, v: VolumeScene, jour: DateCalendaire, cultures: CulturesLues): PlantsPlanche | null {
  return plantsDePlanche({ volume: v, culture: cultureAu(s.culture, jour), jour, horsSol: cultures.horsSol.has(v.id), aujourdhui: cultures.aujourdhui });
}

type Partages = ReadonlyMap<string, readonly PartPlanche[]>;
/** T132 : la dernière semaine calculée. Pendant la lecture, c'est la suivante, préparée au repos et reprise telle quelle quand elle s'affiche. */
const derniers = new WeakMap<CulturesLues, { readonly entree: EntreePlantsSemaine; readonly partages: Partages }>();

/** Les planches partagées de la semaine ; absente : une seule culture, sur toute la planche. */
export function partagesDeLaSemaine(e: EntreePlantsSemaine): Partages {
  const dernier = derniers.get(e.cultures);
  if (dernier !== undefined && concordent(dernier.entree, e)) return dernier.partages;
  const partages = calculerPartages(e);
  derniers.set(e.cultures, { entree: e, partages });
  return partages;
}

function calculerPartages(e: EntreePlantsSemaine): Partages {
  const partages = new Map<string, readonly PartPlanche[]>();
  for (const v of e.scene.volumes) {
    const ids = e.occupations.get(v.id) ?? [];
    if (v.occupationId === null || ids.length === 0) continue;
    const sejours = sejoursMemorises(v, ids, e.cultures, e.mode);
    // La culture que la scène montre, et celles qui sont là en même temps qu'elle : une succession n'est pas un partage.
    const montree = sejours.find((s) => s.id === v.occupationId);
    if (montree === undefined) continue;
    const compagnes = sejours.filter((s) => ensemble(s, montree));
    if (compagnes.length === 1 && montree.longueur >= v.longueur - JEU) continue;
    const presentes = compagnes.flatMap((s) => {
      const plants = plantsDe(s, v, e.jour, e.cultures);
      return plants === null ? [] : [{ s, plants }];
    });
    const [seule] = presentes;
    if (seule === undefined || (presentes.length === 1 && seule.s.longueur >= v.longueur - JEU)) continue;
    const serrees = presentes.some(({ s }, i) => s.de === null || presentes.some(({ s: b }, k) => k < i && seTouchent(s.de ?? 0, s.longueur, b)));
    // Plus de cultures que de place : elles se la partagent en proportion, dans le même ordre ; aucune ne disparaît.
    const total = presentes.reduce((n, { s }) => n + s.longueur, 0);
    let suite = 0;
    partages.set(
      v.id,
      presentes
        .map(({ s, plants }): PartPlanche => {
          const longueur = serrees ? (s.longueur * v.longueur) / Math.max(total, v.longueur) : s.longueur;
          const de = serrees ? suite : (s.de ?? 0);
          suite += longueur;
          return { occupationId: s.id, plants, de, a: de + longueur };
        })
        .sort((x, y) => x.de - y.de),
    );
  }
  return partages;
}

/** La planche réduite au segment [de, a] ; son début est à l'opposé de son cap. */
export function segmentDe(v: VolumeScene, de: number, a: number): VolumeScene {
  const dx = (de + a) / 2 - v.longueur / 2;
  return { ...v, x: v.x + dx * Math.cos(v.angle), z: v.z - dx * Math.sin(v.angle), longueur: a - de };
}
