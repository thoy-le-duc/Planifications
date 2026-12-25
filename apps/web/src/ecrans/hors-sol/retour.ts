/**
 * T152 (point 2) — une gouttière cultivée redevient une planche : ses cultures en pains se comptent en
 * mètres. Les mètres et la densité d'avant viennent de l'historique ; sinon la part de pains, et la densité
 * de l'itinéraire de la série ou d'un itinéraire au sol à choisir. Pur ; rien n'est deviné en silence.
 */
import { ECRITURES_MAX_PAR_LOT, validerSerie } from '@planif/core';
import { occupationACourir, preparerRetourEnPlanche, type MetresConnus } from '@planif/core/hors-sol';
import { modeDe, normaliser } from '../serie/calculs.ts';
import { enPainsSurPlanche, occupationsDe, parametresDe, parCode, trouver, type Blocage, type Ecriture } from './calculs.ts';
import { densiteEnPains, estEnPains, type Anciennes, type Densite, type DonneesHorsSol, type ItineraireLu, type OccupationLue } from './donnees.ts';

export interface ChoixRetour {
  readonly ids: readonly string[];
  /** Itinéraire au sol choisi, par série dont la densité d'avant n'est pas connue. */
  readonly itineraires: Readonly<Record<string, string | undefined>>;
}
export interface LigneRetour {
  readonly id: string;
  readonly code: string;
  readonly libelle: string;
  readonly pains: number;
  readonly longueurM: number;
  /** Les mètres d'avant la déclaration, pas une part calculée. */
  readonly reprise: boolean;
}
export type RetourAEcrire = { readonly ok: true; readonly lignes: readonly LigneRetour[]; readonly ecritures: readonly Ecriture[] } | { readonly ok: false; readonly message: string };

const aRendre = (d: DonneesHorsSol, ids: readonly string[], jour: string): readonly OccupationLue[] => occupationsDe(d, ids).filter((o) => o.occupation.place.unite === 'places' && occupationACourir(o.occupation, jour));
const serieDe = (o: OccupationLue): string | null => (o.occupation.occupant.sorte === 'serie' ? o.occupation.occupant.serieId : null);

/** Densité au sol d'avant : l'historique, sinon l'itinéraire de la série (la déclaration ne le change pas). */
function densiteConnue(d: DonneesHorsSol, anciennes: Anciennes, serieId: string): Densite | null {
  const ancienne = anciennes.densites.get(serieId);
  if (ancienne !== undefined) return ancienne;
  const sien = d.itineraires.find((i) => i.id === d.series.get(serieId)?.itineraire_id);
  return sien === undefined || estEnPains(sien.densite) ? null : sien.densite;
}

/** Les séries dont la densité au sol est à choisir, avec les itinéraires au sol de la même culture. */
export function densitesAChoisir(d: DonneesHorsSol, anciennes: Anciennes, ids: readonly string[], jour: string): readonly { readonly serieId: string; readonly libelle: string; readonly choix: readonly ItineraireLu[] }[] {
  const series = new Map(aRendre(d, ids, jour).flatMap((o) => (serieDe(o) === null ? [] : [[serieDe(o) ?? '', o] as const])));
  return [...series].flatMap(([serieId, o]) => {
    const parametres = parametresDe(d, o);
    if (densiteEnPains(parametres) === null || densiteConnue(d, anciennes, serieId) !== null) return [];
    const nom = normaliser(o.nomEspece);
    return [{ serieId, libelle: o.libelle, choix: d.itineraires.filter((i) => !estEnPains(i.densite) && i.mode === modeDe(parametres) && (i.especeId === o.especeId || normaliser(i.nomEspece) === nom)) }];
  });
}

/** Une série se compte en mètres partout ou nulle part : les autres gouttières où elle est encore. */
export function blocagesRetour(d: DonneesHorsSol, ids: readonly string[], jour: string): readonly Blocage[] {
  const series = new Set(aRendre(d, ids, jour).map(serieDe).filter((s) => s !== null));
  const trouves = new Map<string, Blocage>();
  for (const o of d.occupations) {
    const { emplacementId, place } = o.occupation;
    if (!series.has(serieDe(o) ?? '') || ids.includes(emplacementId) || place.unite !== 'places' || !occupationACourir(o.occupation, jour)) continue;
    const [p] = trouver(d, emplacementId);
    if (p !== undefined) trouves.set(emplacementId, { plancheId: emplacementId, code: p.emplacement.code, libelle: o.libelle, ajoutable: !p.supprimee });
  }
  return [...trouves.values()].sort((a, b) => a.code.localeCompare(b.code, 'fr', { numeric: true }));
}

/** La série comptée au sol, avec cette densité ; ou pourquoi elle ne le peut pas. */
export function serieAuSol(serie: Readonly<Record<string, string | number | null>>, parametres: Readonly<Record<string, unknown>>, libelle: string, densite: Densite, longueurM: number): Ecriture | string {
  const apres = { parametres: JSON.stringify({ ...parametres, densite }), longueur_m: longueurM, nombre_plants: null };
  const lue = validerSerie({ ...serie, ...apres });
  if (!lue.ok) return `La série ${libelle} ne peut pas se compter en mètres : ${lue.erreur.message}.`;
  return { table: 'serie', id: String(serie.id), avant: { parametres: serie.parametres ?? null, longueur_m: serie.longueur_m ?? null, nombre_plants: serie.nombre_plants ?? null }, apres };
}

/** Pour quelques occupations (`cultures`, telles qu'elles seront) : mètres repris ou calculés. */
export function metresConnus(anciennes: Anciennes, occupations: readonly { readonly id: string; readonly pains: number }[]): Readonly<Record<string, MetresConnus>> {
  return Object.fromEntries(
    occupations.flatMap(({ id, pains }) => {
      const a = anciennes.metres.get(id);
      return a?.pains === pains ? [[id, { longueurM: a.longueurM, positionM: a.positionM }] as const] : [];
    }),
  );
}

export function preparerRetour(d: DonneesHorsSol, anciennes: Anciennes, choix: ChoixRetour, jour: string): RetourAEcrire {
  const planches = choix.ids.flatMap((id) => trouver(d, id)).sort(parCode);
  if (planches.length === 0) return { ok: false, message: 'Cochez au moins une planche.' };
  const occupations = occupationsDe(d, choix.ids);
  const rendues = aRendre(d, choix.ids, jour);
  const painsDe = (o: OccupationLue): number => (o.occupation.place.unite === 'places' ? o.occupation.place.nombrePlaces : 0);
  const connus = metresConnus(anciennes, rendues.map((o) => ({ id: o.occupation.id, pains: painsDe(o) })));
  const r = preparerRetourEnPlanche({ emplacements: planches.map((p) => p.emplacement), metresConnus: connus, occupations: occupations.map((o) => o.occupation), aujourdhui: jour });
  if (!r.ok) return r;
  const metres = new Map(r.occupations.map((o) => [o.id, o]));

  const ecritures: Ecriture[] = planches.flatMap((p) =>
    p.avant.sorte === 'gouttiere' ? [{ table: 'emplacement' as const, id: p.emplacement.id, avant: { ...p.avant, nombre_places: p.anciennesPlaces }, apres: { sorte: 'planche', nombre_pains: null, nombre_places: null } }] : [],
  );
  for (const serieId of new Set(rendues.map(serieDe).filter((s) => s !== null))) {
    const siennes = d.occupations.filter((o) => serieDe(o) === serieId);
    const [premiere] = siennes;
    const serie = d.series.get(serieId);
    const parametres = premiere === undefined ? null : parametresDe(d, premiere);
    if (premiere === undefined || serie === undefined || parametres === null) return { ok: false, message: 'Une de ces séries est illisible sur ce téléphone.' };
    // Déjà au sol : seule sa place était en pains.
    const choisie = choix.itineraires[serieId];
    const densite = densiteEnPains(parametres) === null ? (parametres.densite as Densite) : (densiteConnue(d, anciennes, serieId) ?? d.itineraires.find((i) => i.id === choisie)?.densite ?? null);
    if (densite === null) return { ok: false, message: `Choisissez comment compter ${premiere.libelle} au sol.` };
    const total = siennes.reduce((t, { occupation: o }) => t + Math.round((metres.get(o.id)?.longueurM ?? (o.place.unite === 'longueur' ? o.place.longueurM : 0)) * 100), 0) / 100;
    const e = serieAuSol(serie, parametres, premiere.libelle, densite, total);
    if (typeof e === 'string') return { ok: false, message: e };
    ecritures.push(e);
  }
  for (const o of rendues) {
    const m = metres.get(o.occupation.id);
    if (m !== undefined) ecritures.push({ table: 'occupation', id: o.occupation.id, avant: o.avant, apres: { longueur_m: m.longueurM, nombre_places: null, position_m: m.positionM } });
  }
  if (ecritures.length > ECRITURES_MAX_PAR_LOT) return { ok: false, message: 'Trop de planches d’un coup : faites-le en plusieurs fois.' };
  if (ecritures.length === 0) return { ok: false, message: 'Rien à changer sur ces planches.' };
  return {
    ok: true,
    ecritures,
    lignes: rendues.map((o) => {
      const m = metres.get(o.occupation.id);
      const longueurM = m?.longueurM ?? 0;
      return { id: o.occupation.id, code: d.planches.get(o.occupation.emplacementId)?.emplacement.code ?? '', libelle: o.libelle, pains: painsDe(o), longueurM, reprise: connus[o.occupation.id]?.longueurM === longueurM };
    }),
  };
}

/** Les gouttières de la zone, et les planches déjà cultivées en pains, qui peuvent (re)devenir des planches. */
export function gouttieresProposees(d: DonneesHorsSol, depart: string, ajoutees: readonly string[], jour: string) {
  const zone = d.planches.get(depart)?.emplacement.zoneId;
  const defaut = enPainsSurPlanche(d, jour);
  return [...d.planches.values()]
    .filter((p) => !p.supprimee && (p.emplacement.sorte === 'gouttiere' || defaut.has(p.emplacement.id)) && (p.emplacement.id === depart || ajoutees.includes(p.emplacement.id) || (p.emplacement.zoneId === zone && p.enService)))
    .sort(parCode);
}
