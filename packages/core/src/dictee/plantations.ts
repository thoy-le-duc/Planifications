/**
 * T142 — les plantations pérennes d'une phrase dictée : la date (année seule ou jour) et les planches,
 * « les 13 à droite », « le reste », comptées sur toute la phrase, zone par zone.
 */
import type { DateCalendaire } from '../dates/index.ts';
import { choisirPlanches, datePlantationDe, type DatePlantation, type ErreurChoix, type GroupePlanches } from '../plantation/index.ts';
import { dateDictee, nombre, type DateDictee } from './dates.ts';
import { motsDe } from './noms.ts';
import type { ActionModele, ActionProposee, FermeDictee, PlantationProposee, ProblemeDictee } from './types.ts';

/** L'année seule dite dans `quand` : « en 2019 », « l'année dernière », « il y a cinq ans » ; sinon null. */
function anneeDite(quand: string, aujourdhui: string): number | null {
  const t = motsDe(quand).filter((m) => !['en', 'l', 'cette', 'de'].includes(m)).join(' ');
  const cetteAnnee = Number(aujourdhui.slice(0, 4));
  if (/^\d{4}$/.test(t)) return Number(t);
  if (t === 'annee') return cetteAnnee;
  if (/^(annee|an) (derniere|dernier|passee|passe)$/.test(t)) return cetteAnnee - 1;
  const n = nombre(/^il y a (\w+) (?:ans?|annees?)$/.exec(t)?.[1]);
  return n === null ? null : cetteAnnee - n;
}

export interface DatePlantee extends DatePlantation {
  readonly probleme: DateDictee['probleme'];
  readonly possibles: DateDictee['possibles'];
}

/** Rien de dit sur le jour : la question est posée (une pérenne est souvent là depuis des années). */
export function datePlantee(a: ActionModele, aujourdhui: string): DatePlantee {
  const jour = aujourdhui as DateCalendaire;
  const juger = (d: DatePlantation): DatePlantee => (d.datePlantation > aujourdhui ? { ...d, probleme: 'date_future', possibles: [] } : { ...d, probleme: null, possibles: [d.datePlantation] });
  const dit = a.quand?.trim() ?? '';
  const decalage = a.decalageJours ?? null;
  const annee = dit === '' ? (decalage === null ? (a.annee ?? null) : null) : anneeDite(dit, aujourdhui);
  const seule = annee === null ? null : datePlantationDe({ annee });
  if (seule !== null) return juger(seule);
  if (dit === '' && decalage === null) return { datePlantation: jour, precisionDate: 'jour', probleme: 'date_incomprise', possibles: [] };
  // « le 12 mars » et l'année rendue à part : ensemble.
  const quand = dit !== '' && a.annee != null && !/\d{4}/.test(dit) ? `${dit} ${String(a.annee)}` : dit;
  const d = dateDictee({ quand, decalageJours: decalage, temps: a.temps ?? 'passe', dejaFait: false }, jour);
  // « mars 2019 » : le jour ne se sait pas, l'année si.
  const deRepli = d.probleme === 'date_incomprise' && a.annee != null ? datePlantationDe({ annee: a.annee }) : null;
  if (deRepli !== null) return juger(deRepli);
  if (d.probleme === null) return juger({ datePlantation: d.date, precisionDate: 'jour' });
  return { datePlantation: d.date, precisionDate: 'jour', probleme: d.probleme, possibles: d.possibles };
}

/** Problème montré pour chaque erreur du choix des planches. */
export const PROBLEMES_CHOIX: Readonly<Record<ErreurChoix, ProblemeDictee>> = {
  rangs_est_ouest: 'rangs_est_ouest',
  planches_non_placees: 'planches_non_placees',
  trop_peu_de_planches: 'trop_peu_de_planches',
  cote_ambigu: 'cote_ambigu',
  aucune_planche: 'emplacement_manquant',
  chevauchement: 'groupes_chevauches',
  planche_inconnue: 'planche_inconnue',
};

/** Le groupe demandé quand il ne se lit pas comme une liste : « à droite », « le reste » ; ou ce qui manque. */
export function groupeDit(a: ActionModele): GroupePlanches | 'incomplet' | null {
  const liste = (a.planches?.length ?? 0) > 0 || (a.rangs?.length ?? 0) > 0;
  const cote = a.cote ?? null;
  const n = a.nombre ?? null;
  if (a.reste === true) return liste || cote !== null ? 'incomplet' : { sorte: 'reste' };
  if (cote === null && n === null) return null;
  // « 13 rangs » sans côté, « à droite » sans nombre : on ne devine pas l'autre moitié.
  return cote === null || n === null || liste ? 'incomplet' : { sorte: 'cote', cote, nombre: n };
}

type Planches = Pick<PlantationProposee, 'zoneId' | 'groupe'>;
interface Repartie {
  readonly emplacementIds: readonly string[];
  readonly probleme: ProblemeDictee | null;
  readonly enCause: readonly string[];
}

/**
 * Les planches de chaque plantation (même ordre), celles d'une zone comptées ensemble. `citees` :
 * planches nommées ailleurs dans la phrase, hors du « reste ». `incertaines` : zones où une plantation
 * désigne des planches qu'on n'a pas trouvées ; « le reste » ne s'y compte pas.
 */
export function repartir(
  plantations: readonly Planches[],
  emplacements: FermeDictee['emplacements'],
  options: { readonly citees?: readonly string[]; readonly incertaines?: ReadonlySet<string>; readonly droiteVers?: ReadonlyMap<string, 'nord' | 'sud'> } = {},
): readonly Repartie[] {
  const resultat: Repartie[] = plantations.map(() => ({ emplacementIds: [], probleme: 'emplacement_manquant', enCause: [] }));
  for (const zoneId of new Set(plantations.map((p) => p.zoneId))) {
    const rangs = plantations.flatMap((p, i) => (p.zoneId === zoneId ? [i] : []));
    const siens = emplacements.filter((e) => e.zoneId === zoneId);
    const vers = options.droiteVers?.get(zoneId);
    const groupes = rangs.flatMap((i) => plantations[i]?.groupe ?? []);
    const r = choisirPlanches(
      siens.map((e) => ({ id: e.id, code: e.code, surPlan: e.surPlan ?? null })),
      groupes,
      { occupees: [...siens.filter((e) => e.occupee === true).map((e) => e.id), ...(options.citees ?? [])], ...(vers === undefined ? {} : { droiteVers: vers }) },
    );
    rangs.forEach((i, k) => {
      if (!r.ok) resultat[i] = { emplacementIds: [], probleme: PROBLEMES_CHOIX[r.erreur], enCause: r.planches };
      else if (options.incertaines?.has(zoneId) === true && groupes[k]?.sorte === 'reste') resultat[i] = { emplacementIds: [], probleme: 'planche_inconnue', enCause: [] };
      else resultat[i] = { emplacementIds: r.groupes[k] ?? [], probleme: null, enCause: [] };
    });
  }
  return resultat;
}

/** Les plantations d'une phrase, réparties ensemble ; les autres actions intactes. */
export function repartirActions(actions: readonly ActionProposee[], emplacements: FermeDictee['emplacements'], ignorees: ReadonlySet<ActionProposee>): readonly ActionProposee[] {
  const deplantation = actions.flatMap((a) => (a.plantation === undefined || ignorees.has(a) ? [] : [{ a, p: a.plantation }]));
  const incertaines = new Set([...ignorees].flatMap((a) => (a.plantation === undefined ? [] : [a.plantation.zoneId])));
  const citees = actions.filter((a) => a.plantation === undefined).flatMap((a) => a.emplacementIds);
  const parties = repartir(deplantation.map(({ p }) => p), emplacements, { citees, incertaines });
  return actions.map((a) => {
    const partie = parties[deplantation.findIndex((x) => x.a === a)];
    if (partie === undefined) return a;
    return {
      ...a,
      emplacementIds: partie.emplacementIds,
      problemes: partie.probleme === null || a.problemes.includes(partie.probleme) ? a.problemes : [...a.problemes, partie.probleme],
      ...(partie.enCause.length === 0 ? {} : { planchesEnCause: partie.enCause }),
    };
  });
}
