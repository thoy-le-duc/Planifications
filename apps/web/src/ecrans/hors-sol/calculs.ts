/**
 * T152 — ce qu'une déclaration hors-sol montre avant d'écrire, et ce qu'elle écrit. Pur : les pains de
 * chaque occupation viennent du cœur (`preparerDeclarationHorsSol`), « plants par pain » de la série ou
 * d'un itinéraire, jamais d'ici.
 */
import { BORNES_CONTENANTS, ECRITURES_MAX_PAR_LOT, painsParDefaut, plantsParTrouDe, validerSerie, type DensiteContenants } from '@planif/core';
import { gouttieresSansPlaces, planchesEnPains, occupationACourir, preparerDeclarationHorsSol } from '@planif/core/hors-sol';
import { modeDe, normaliser, objetJson } from '../serie/calculs.ts';
import type { LigneLocale } from '../plan/calculs.ts';
import { densiteEnPains, estEnPains, type Densite, type DonneesHorsSol, type OccupationLue, type PlancheLue } from './donnees.ts';

export interface Choix {
  /** Emplacements cochés. */
  readonly ids: readonly string[];
  readonly pains: Readonly<Record<string, number>>;
  /** Par culture (`CultureASaisir.cle`). */
  readonly saisies: Readonly<Record<string, SaisieCulture | undefined>>;
}

/** Null : pas saisi. */
export interface SaisieCulture {
  readonly plants: number | null;
  /** Demandé seulement pour une série semée en place. */
  readonly graines: number | null;
}

/** Une culture des planches cochées, ce qu'il faut en savoir et ce qui peut se proposer (null : rien de sûr). */
export interface CultureASaisir {
  readonly cle: string;
  readonly libelle: string;
  /** Une série déjà en pains (gouttière en défaut) : sa valeur à elle, gardée si on n'y touche pas. */
  readonly dejaEnPains: boolean;
  readonly plantsProposes: number | null;
  readonly semee: boolean;
  readonly grainesProposees: number | null;
}

export interface Ecriture {
  readonly table: 'emplacement' | 'serie' | 'occupation';
  readonly id: string;
  readonly avant: LigneLocale;
  readonly apres: LigneLocale;
}

/** Une série qui occupe aussi une planche non cochée. */
export interface Blocage {
  readonly plancheId: string;
  readonly code: string;
  readonly libelle: string;
  /** Faux : la planche a été supprimée, elle ne se coche plus. */
  readonly ajoutable: boolean;
}

export interface LigneApercu {
  readonly id: string;
  readonly code: string;
  readonly libelle: string;
  /** Null : planche sans culture en cours ni à venir. */
  readonly places: number | null;
  readonly plants: number | null;
  /** La série était déjà en pains, à une autre valeur : « 8 plants par pain deviennent 10 ». */
  readonly change: string | null;
}

export type Preparation = { readonly ok: true; readonly lignes: readonly LigneApercu[]; readonly ecritures: readonly Ecriture[] } | { readonly ok: false; readonly message: string };

export const trouver = (d: DonneesHorsSol, id: string): PlancheLue[] => {
  const p = d.planches.get(id);
  return p === undefined ? [] : [p];
};
export const parCode = (a: PlancheLue, b: PlancheLue): number => a.emplacement.code.localeCompare(b.emplacement.code, 'fr', { numeric: true });

export const occupationsDe = (d: DonneesHorsSol, ids: readonly string[]): readonly OccupationLue[] => d.occupations.filter((o) => ids.includes(o.occupation.emplacementId));
/** Celles qui passeront de mètres en pains. */
const aConvertir = (d: DonneesHorsSol, ids: readonly string[], jour: string): readonly OccupationLue[] =>
  occupationsDe(d, ids).filter((o) => o.occupation.place.unite === 'longueur' && o.occupation.occupant.sorte !== 'couverture' && occupationACourir(o.occupation, jour));

/** Gouttières déjà cultivées sans places. */
export function sansPlaces(d: DonneesHorsSol, jour: string): ReadonlySet<string> {
  return new Set(gouttieresSansPlaces([...d.planches.values()].filter((p) => !p.supprimee).map((p) => p.emplacement), d.occupations.map((o) => o.occupation), jour));
}

/** Planches et rangs cultivés en pains : leurs cultures s'y liraient « 0 m ». */
export function enPainsSurPlanche(d: DonneesHorsSol, jour: string): ReadonlySet<string> {
  return new Set(planchesEnPains([...d.planches.values()].filter((p) => !p.supprimee).map((p) => p.emplacement), d.occupations.map((o) => o.occupation), jour));
}

/** Les planches de la zone qui peuvent se déclarer, et celles ajoutées d'ailleurs, par code. */
export function planchesProposees(d: DonneesHorsSol, depart: string, ajoutees: readonly string[], jour: string): readonly PlancheLue[] {
  const zone = d.planches.get(depart)?.emplacement.zoneId;
  const defaut = sansPlaces(d, jour);
  return [...d.planches.values()]
    .filter((p) => {
      const { id, zoneId, sorte } = p.emplacement;
      if (p.supprimee || (sorte === 'gouttiere' && !defaut.has(id))) return false;
      return id === depart || ajoutees.includes(id) || (zoneId === zone && p.enService);
    })
    .sort(parCode);
}

/** Pains proposés : ceux de la gouttière, sinon 1 par mètre. */
export const painsProposes = ({ emplacement: e }: PlancheLue): number => (e.sorte === 'gouttiere' ? e.nombrePains : painsParDefaut(e.longueurM));

export const parametresDe = (d: DonneesHorsSol, o: OccupationLue): Readonly<Record<string, unknown>> | null => {
  const { occupant } = o.occupation;
  return occupant.sorte === 'serie' ? objetJson(d.series.get(occupant.serieId)?.parametres as string | null) : null;
};

export const plantsDe = (densite: Densite): number => Number(densite.trousParContenant) * plantsParTrouDe(densite as unknown as DensiteContenants);
export const grainesDe = (densite: Densite): number => Number(densite.grainesParTrou);

/** La valeur sur laquelle toute la série, sinon tous les itinéraires les plus précis de la culture, sont d'accord ; sinon null. */
export function valeurConnue(d: DonneesHorsSol, o: OccupationLue, lire: (densite: Densite) => number): number | null {
  const sienne = densiteEnPains(parametresDe(d, o));
  const nom = normaliser(o.nomEspece);
  const memeCulture = d.itineraires.filter((i) => estEnPains(i.densite) && (i.especeId === o.especeId || normaliser(i.nomEspece) === nom));
  const groupes = [
    sienne === null ? [] : [sienne],
    ...[true, false].flatMap((ferme) => [
      memeCulture.filter((i) => i.deLaFerme === ferme && i.varieteId !== null && i.varieteId === o.varieteId).map((i) => i.densite),
      memeCulture.filter((i) => i.deLaFerme === ferme && i.varieteId === null).map((i) => i.densite),
    ]),
  ];
  for (const g of groupes) {
    const valeurs = new Set(g.map(lire).filter((n) => Number.isSafeInteger(n) && n > 0));
    if (valeurs.size > 0) return valeurs.size === 1 ? ([...valeurs][0] ?? null) : null;
  }
  return null;
}

/** Même espèce, même variété ; une série déjà en pains est à part, avec sa valeur. */
function cleCulture(d: DonneesHorsSol, o: OccupationLue): string {
  const sienne = densiteEnPains(parametresDe(d, o));
  return [o.especeId, o.varieteId ?? '', sienne === null ? '' : JSON.stringify([plantsDe(sienne), sienne.grainesParTrou ?? null]), estSemee(d, o) ? 'semee' : ''].join('|');
}
const estSemee = (d: DonneesHorsSol, o: OccupationLue): boolean => modeDe(parametresDe(d, o)) === 'semis_direct';

/** Un champ par culture présente sur ces planches. */
export function culturesASaisir(d: DonneesHorsSol, ids: readonly string[], jour: string): readonly CultureASaisir[] {
  const cultures = new Map<string, CultureASaisir>();
  for (const o of aConvertir(d, ids, jour)) {
    const [cle, semee] = [cleCulture(d, o), estSemee(d, o)];
    if (!cultures.has(cle)) cultures.set(cle, { cle, libelle: o.libelle, dejaEnPains: densiteEnPains(parametresDe(d, o)) !== null, plantsProposes: valeurConnue(d, o, plantsDe), semee, grainesProposees: semee ? valeurConnue(d, o, grainesDe) : null });
  }
  return [...cultures.values()].sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr'));
}

/** Une série se compte en pains partout ou nulle part : les planches qu'il lui manque, une fois chacune. */
export function blocages(d: DonneesHorsSol, ids: readonly string[], jour: string): readonly Blocage[] {
  const series = new Set(aConvertir(d, ids, jour).flatMap(({ occupation: { occupant: o } }) => (o.sorte === 'serie' ? [o.serieId as string] : [])));
  const trouves = new Map<string, Blocage>();
  for (const { occupation: o, libelle } of d.occupations) {
    if (o.occupant.sorte !== 'serie' || !series.has(o.occupant.serieId) || ids.includes(o.emplacementId)) continue;
    const [p] = trouver(d, o.emplacementId);
    // Une gouttière va déjà, sauf si la série y est encore en mètres.
    if (p === undefined || (p.emplacement.sorte === 'gouttiere' && !(o.place.unite === 'longueur' && occupationACourir(o, jour)))) continue;
    trouves.set(o.emplacementId, { plancheId: o.emplacementId, code: p.emplacement.code, libelle, ajoutable: !p.supprimee });
  }
  return [...trouves.values()].sort((a, b) => a.code.localeCompare(b.code, 'fr', { numeric: true }));
}

/** La série comptée en pains ; ou pourquoi elle ne le peut pas. */
export function serieEnPains(serie: LigneLocale, libelle: string, pains: number, { plants: n, graines: g }: SaisieCulture): Ecriture | string {
  if (n === null || !Number.isSafeInteger(n) || n < 1 || n > BORNES_CONTENANTS.trousParContenantMax) return `Donnez les plants par pain (${libelle}) : un nombre entier, de 1 à ${String(BORNES_CONTENANTS.trousParContenantMax)}.`;
  const texteAvant = typeof serie.parametres === 'string' ? serie.parametres : null;
  const parametres = objetJson(texteAvant);
  if (parametres === null) return `La série ${libelle} est illisible sur ce téléphone.`;
  const semee = modeDe(parametres) === 'semis_direct';
  if (semee && (g === null || !Number.isSafeInteger(g) || g < 1 || g > BORNES_CONTENANTS.grainesParTrouMax)) {
    return `${libelle} se sème en place : donnez les graines par trou, un nombre entier de 1 à ${String(BORNES_CONTENANTS.grainesParTrouMax)}.`;
  }
  const actuelle = densiteEnPains(parametres);
  const garde = actuelle !== null && plantsDe(actuelle) === n && (!semee || grainesDe(actuelle) === g);
  const densite = { facon: 'contenants', trousParContenant: n, ...(semee ? { grainesParTrou: g } : {}) };
  const apres = { parametres: garde ? texteAvant : JSON.stringify({ ...parametres, densite }), longueur_m: null, nombre_plants: pains * n };
  // Les règles que le serveur rejouera.
  const lue = validerSerie({ ...serie, ...apres });
  if (!lue.ok) return `La série ${libelle} ne peut pas se compter en pains : ${lue.erreur.message}.`;
  return { table: 'serie', id: String(serie.id), avant: { parametres: texteAvant, longueur_m: serie.longueur_m ?? null, nombre_plants: serie.nombre_plants ?? null }, apres };
}

/** L'aperçu et les écritures : l'emplacement, ses séries, ses occupations. Au moindre doute, une phrase et rien. */
export function preparer(d: DonneesHorsSol, choix: Choix, jour: string): Preparation {
  const planches = choix.ids.flatMap((id) => trouver(d, id)).sort(parCode);
  if (planches.length === 0) return { ok: false, message: 'Cochez au moins une planche.' };
  const occupations = occupationsDe(d, choix.ids);
  const r = preparerDeclarationHorsSol({ emplacements: planches.map((p) => p.emplacement), pains: choix.pains, occupations: occupations.map((o) => o.occupation), aujourdhui: jour });
  if (!r.ok) return r;

  const places = new Map(r.occupations.map((o) => [o.id, o.nombrePlaces]));
  const converties = occupations.filter((o) => places.has(o.occupation.id));
  const ecritures: Ecriture[] = planches.flatMap((p) => {
    const nombre_pains = choix.pains[p.emplacement.id] ?? null;
    return p.avant.sorte === 'gouttiere' && p.avant.nombre_pains === nombre_pains ? [] : [{ table: 'emplacement' as const, id: p.emplacement.id, avant: p.avant, apres: { sorte: 'gouttiere', nombre_pains } }];
  });

  const saisieDe = (o: OccupationLue): SaisieCulture => choix.saisies[cleCulture(d, o)] ?? { plants: null, graines: null };
  const series = new Map(converties.flatMap((o) => (o.occupation.occupant.sorte === 'serie' ? [[o.occupation.occupant.serieId as string, o] as const] : [])));
  for (const [serieId, premiere] of series) {
    const { libelle } = premiere;
    const serie = d.series.get(serieId);
    if (serie === undefined) return { ok: false, message: `La série ${libelle} est introuvable sur ce téléphone.` };
    // Tous ses pains : ceux d'ici, et ceux des gouttières où elle est déjà.
    const pains = d.occupations.reduce((t, { occupation: o }) => (o.occupant.sorte === 'serie' && o.occupant.serieId === serieId ? t + (places.get(o.id) ?? (o.place.unite === 'places' ? o.place.nombrePlaces : 0)) : t), 0);
    const e = serieEnPains(serie, libelle, pains, saisieDe(premiere));
    if (typeof e === 'string') return { ok: false, message: e };
    ecritures.push(e);
  }
  for (const o of converties) ecritures.push({ table: 'occupation', id: o.occupation.id, avant: o.avant, apres: { longueur_m: null, nombre_places: places.get(o.occupation.id) ?? null, position_m: null } });
  if (ecritures.length > ECRITURES_MAX_PAR_LOT) return { ok: false, message: 'Trop de planches d’un coup : déclarez-les en plusieurs fois.' };

  const change = (o: OccupationLue): string | null => {
    const [avant, { plants, graines }] = [densiteEnPains(parametresDe(d, o)), saisieDe(o)];
    if (avant === null) return null;
    const dits = [
      ...(plantsDe(avant) === plants ? [] : [`${String(plantsDe(avant))} plants par pain deviennent ${String(plants)}`]),
      ...(estSemee(d, o) && grainesDe(avant) !== graines ? [`${String(grainesDe(avant))} graines par trou deviennent ${String(graines)}`] : []),
    ];
    return dits.length === 0 ? null : dits.join(', ');
  };
  const lignes = planches.flatMap((p): LigneApercu[] => {
    // Une planche déjà cultivée en pains garde ses pains : elle seule change de sorte.
    const siennes = occupations.filter((o) => o.occupation.emplacementId === p.emplacement.id && occupationACourir(o.occupation, jour));
    const { id, code } = p.emplacement;
    if (siennes.length === 0) return [{ id, code, libelle: 'aucune culture en cours ni à venir', places: null, plants: null, change: null }];
    return siennes.map((o) => {
      const converti = places.get(o.occupation.id);
      const nombre = converti ?? (o.occupation.place.unite === 'places' ? o.occupation.place.nombrePlaces : null);
      const { plants } = saisieDe(o);
      return { id: o.occupation.id, code, libelle: o.libelle, places: nombre, plants: converti === undefined || plants === null ? null : converti * plants, change: converti === undefined ? null : change(o) };
    });
  });
  return { ok: true, lignes, ecritures };
}
