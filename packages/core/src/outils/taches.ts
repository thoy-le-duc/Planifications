/**
 * T143 — les travaux à faire, par le semainier de T06 : aucune règle de date ici, seulement les lignes de
 * la base mises au format du moteur. Les mêmes lignes et le même résultat que l'écran Aujourd'hui
 * (`calculerJournee`), vérifié par apps/web/src/ecrans/dicter/taches-comme-aujourdhui.test.ts.
 */
import { ajouterJours, estDateValide, lundiDeSemaine, semaineIso, type DateCalendaire } from '../dates/index.ts';
import type { CategorieIntervention, DatesPrevuesSerie, Id, ModeItineraire, TailleSerie } from '../domaine/index.ts';
import type { EtapeSerie } from '../planification/dates-serie.ts';
import { resteAArracher } from '../planification/occupations-reelles.ts';
import { semainier, type CampagneSemainier, type EmplacementConcerne, type InterventionRealisee, type SerieSemainier, type TacheSemainier } from '../planification/semainier.ts';
import { validerTravauxPrevus } from '../saisies/travaux.ts';
import { nombreOuNul, texte, texteOuNul, type LigneOutil, type LignesTaches } from './donnees.ts';
import type { Periode } from './periode.ts';

const MODES: readonly ModeItineraire[] = ['semis_direct', 'plant_maison', 'plant_achete'];
const CATEGORIES: readonly CategorieIntervention[] = ['travail_sol', 'couverture', 'fertilisation', 'amendement', 'entretien'];
const ETAPES: Readonly<Record<string, EtapeSerie>> = { semis_pepiniere: 'semisPepiniere', semis_direct: 'miseEnPlace', plantation: 'miseEnPlace', arrachage: 'finRecolte' };

const date = (v: LigneOutil[string]): DateCalendaire | null => {
  const t = texte(v);
  return estDateValide(t) ? t : null;
};

function parametresDe(v: LigneOutil[string]): Pick<SerieSemainier, 'mode' | 'travauxPrevus'> | null {
  let p: unknown;
  try {
    p = JSON.parse(texte(v));
  } catch {
    return null;
  }
  if (typeof p !== 'object' || p === null) return null;
  const { mode: dit, travauxPrevus } = p as { readonly mode?: unknown; readonly travauxPrevus?: unknown };
  const mode = MODES.find((m) => m === dit);
  if (mode === undefined) return null;
  const lus = travauxPrevus == null ? null : validerTravauxPrevus(travauxPrevus, { mode });
  return { mode, ...(lus?.ok === true && lus.valeur.length > 0 ? { travauxPrevus: lus.valeur } : {}) };
}

/** Les emplacements de chaque série (ou plantation), une fois chacun. */
function emplacementsPar(occupations: readonly LigneOutil[], cle: 'serie_id' | 'plantation_id'): (id: string) => readonly EmplacementConcerne[] {
  const par = new Map<string, Map<string, EmplacementConcerne>>();
  for (const o of occupations) {
    const id = texteOuNul(o[cle]);
    if (id === null || (cle === 'plantation_id' && texteOuNul(o.serie_id) !== null)) continue;
    const siens = par.get(id) ?? new Map<string, EmplacementConcerne>();
    siens.set(texte(o.emplacement_id), { id: texte(o.emplacement_id) as Id<'Emplacement'>, code: texte(o.code), zone: texte(o.zone) });
    par.set(id, siens);
  }
  return (id) => [...(par.get(id)?.values() ?? [])];
}

/**
 * T157 : les planches de chaque arrachage en vigueur d'une série, telles que la base les agrège : un tableau
 * JSON de listes (en texte JSON, ou déjà lues) et de nuls. Absent ou illisible : une saisie sans planche.
 */
export function listesArrachees(v: unknown): readonly (readonly string[])[] {
  const lire = (x: unknown): unknown => {
    try {
      return typeof x === 'string' ? (JSON.parse(x) as unknown) : x;
    } catch {
      return null;
    }
  };
  const listes = lire(v);
  if (!Array.isArray(listes)) return [[]];
  return listes.map((x: unknown) => {
    const l = lire(x);
    return Array.isArray(l) ? l.filter((id): id is string => typeof id === 'string') : [];
  });
}

/** Les tâches de la période, et celles en retard si aujourd'hui en fait partie, dans l'ordre du semainier. */
export function tachesDeLaPeriode(l: LignesTaches, periode: Periode, aujourdhui: DateCalendaire): readonly TacheSemainier[] {
  const especes = new Map(l.especes.map((e) => [texte(e.id), texte(e.nom)]));
  const varietes = new Map(l.varietes.map((v) => [texte(v.id), texteOuNul(v.nom)]));
  const deLaSerie = emplacementsPar(l.occupations, 'serie_id');
  const deLaPlantation = emplacementsPar(l.occupations, 'plantation_id');

  const series = l.series.flatMap((s): SerieSemainier[] => {
    const statut = s.statut === 'prevue' || s.statut === 'en_cours' ? s.statut : null;
    const lus = parametresDe(s.parametres);
    const miseEnPlace = date(s.prevu_mise_en_place);
    const debutRecolte = date(s.prevu_debut_recolte);
    const finRecolte = date(s.prevu_fin_recolte);
    if (statut === null || lus === null || miseEnPlace === null || debutRecolte === null || finRecolte === null) return [];
    const semis = lus.mode === 'plant_maison' ? date(s.prevu_semis_pepiniere) : null;
    const datesPrevues: DatesPrevuesSerie = { ...(semis === null ? {} : { semisPepiniere: semis }), miseEnPlace, debutRecolte, finRecolte };
    const longueurM = nombreOuNul(s.longueur_m);
    const taille: TailleSerie = longueurM === null ? { unite: 'plants', nombrePlants: nombreOuNul(s.nombre_plants) ?? 0 } : { unite: 'longueur', longueurM };
    const id = texte(s.id);
    return [{ id: id as Id<'Serie'>, statut, ...lus, culture: especes.get(texte(s.espece_id)) ?? 'Culture', variete: varietes.get(texte(s.variete_id)) ?? null, datesPrevues, taille, emplacements: deLaSerie(id) }];
  });
  const campagnes = l.campagnes
    .filter((c) => !(texte(c.date_arrachage) !== '' && texte(c.date_arrachage) <= aujourdhui))
    .map(
      (c): CampagneSemainier => ({
        id: texte(c.id) as Id<'Campagne'>,
        culture: texte(c.espece) || 'Culture',
        variete: texteOuNul(c.variete),
        debutRecoltePrevu: date(c.debut_recolte_prevu),
        finRecoltePrevue: date(c.fin_recolte_prevue),
        nombrePlants: nombreOuNul(c.nombre_plants) ?? 0,
        emplacements: deLaPlantation(texte(c.plantation_id)),
      }),
    );

  const faits = { series: new Map<Id<'Serie'>, Partial<Record<EtapeSerie, DateCalendaire>>>(), campagnes: new Map<Id<'Campagne'>, DateCalendaire>(), interventions: new Map<Id<'Serie'>, InterventionRealisee[]>() };
  // T157 : la série n'est arrachée qu'une fois toutes ses planches faites ; d'ici là, seules celles qui restent sont à faire.
  const aArracher = new Map<string, readonly string[]>();
  const plusTot = (a: DateCalendaire | undefined, b: DateCalendaire) => (a === undefined || b < a ? b : a);
  for (const r of l.realises) {
    const le = date(r.date);
    const serie = texteOuNul(r.serie_id) as Id<'Serie'> | null;
    const campagne = texteOuNul(r.campagne_id) as Id<'Campagne'> | null;
    const etape = r.type === 'recolte' ? 'debutRecolte' : ETAPES[texte(r.etape)];
    if (le === null || etape === undefined) continue;
    if (serie !== null) {
      if (r.etape === 'arrachage') {
        const planches = deLaSerie(serie).map((e) => e.id);
        const reste = resteAArracher(planches, listesArrachees(r.arrachees));
        if (reste.length > 0 && reste.length < planches.length) {
          aArracher.set(serie, reste);
          continue;
        }
      }
      const siens = faits.series.get(serie) ?? {};
      siens[etape] = plusTot(siens[etape], le);
      faits.series.set(serie, siens);
    } else if (campagne !== null && r.type === 'recolte') faits.campagnes.set(campagne, plusTot(faits.campagnes.get(campagne), le));
  }
  for (const i of l.interventions) {
    const le = date(i.date);
    const serie = texteOuNul(i.serie_id) as Id<'Serie'> | null;
    const categorie = CATEGORIES.find((c) => c === i.categorie);
    if (le === null || serie === null || categorie === undefined) continue;
    const siennes = faits.interventions.get(serie) ?? [];
    siennes.push({ date: le, categorie, type: texte(i.type_intervention), occurrenceVisee: date(i.occurrence_visee) });
    faits.interventions.set(serie, siennes);
  }

  const restante = (t: TacheSemainier): TacheSemainier => {
    const reste = t.etape === 'arrachage' && t.cible.sorte === 'serie' ? aArracher.get(t.cible.serieId) : undefined;
    return reste === undefined ? t : { ...t, emplacements: t.emplacements.filter((e) => reste.includes(e.id)) };
  };
  // Une semaine à la fois ; un retard, repris chaque semaine par le semainier, ne compte que pour aujourd'hui.
  const retards: TacheSemainier[] = [];
  const aVenir: TacheSemainier[] = [];
  const { annee, semaine } = semaineIso(periode.du);
  for (let lundi = lundiDeSemaine(annee, semaine); lundi <= periode.au; lundi = ajouterJours(lundi, 7)) {
    const dimanche = ajouterJours(lundi, 6);
    const lesRetards = lundi <= aujourdhui && aujourdhui <= dimanche && periode.du <= aujourdhui && aujourdhui <= periode.au;
    for (const t of semainier(semaineIso(lundi), series, campagnes, faits, aujourdhui)) {
      if (t.enRetard && lesRetards) retards.push(t);
      else if (t.datePrevue >= lundi && t.datePrevue <= dimanche && t.datePrevue >= periode.du && t.datePrevue <= periode.au && !(t.enRetard && periode.au >= aujourdhui)) aVenir.push(t);
    }
  }
  return [...retards, ...aVenir].map(restante);
}
