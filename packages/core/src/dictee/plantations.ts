/**
 * T142 — les plantations pérennes d'une phrase dictée : la date (année seule ou jour) et les planches,
 * « les 13 à droite », « le reste », comptées sur toute la phrase, zone par zone.
 */
import type { DateCalendaire } from '../dates/index.ts';
import { choisirPlanches, datePlantationDe, type DatePlantation, type ErreurChoix, type GroupePlanches } from '../plantation/index.ts';
import { dateDictee, nombre, type DateDictee } from './dates.ts';
import { motsDe } from './noms.ts';
import type { ActionModele, ActionProposee, EmplacementDictee, FermeDictee, ProblemeDictee, TypeAction } from './types.ts';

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

/** L'année de la date retenue n'est pas celle dite à part : « hier » et « en 2025 » ne vont pas ensemble. */
const discordante = (date: string, annee: number | null | undefined): boolean => annee != null && Number(date.slice(0, 4)) !== annee;

/** Le jour dit, complété de l'année rendue à part (« le 12 mars » et 2019). */
const quandComplet = (a: ActionModele): string => {
  const dit = a.quand?.trim() ?? '';
  return dit !== '' && a.annee != null && !/\d{4}/.test(dit) ? `${dit} ${String(a.annee)}` : dit;
};

/** Rien de dit sur le jour : la question est posée (une pérenne est souvent là depuis des années). */
export function datePlantee(a: ActionModele, aujourdhui: string): DatePlantee {
  const jour = aujourdhui as DateCalendaire;
  const juger = (d: DatePlantation): DatePlantee =>
    d.datePlantation > aujourdhui
      ? { ...d, probleme: 'date_future', possibles: [] }
      : { ...d, probleme: discordante(d.datePlantation, a.annee) ? 'date_discordante' : null, possibles: [d.datePlantation] };
  const dit = a.quand?.trim() ?? '';
  const decalage = a.decalageJours ?? null;
  const annee = dit === '' ? (decalage === null ? (a.annee ?? null) : null) : anneeDite(dit, aujourdhui);
  const seule = annee === null ? null : datePlantationDe({ annee });
  if (seule !== null) return juger(seule);
  if (dit === '' && decalage === null) return { datePlantation: jour, precisionDate: 'jour', probleme: 'date_incomprise', possibles: [] };
  const d = dateDictee({ quand: quandComplet(a), decalageJours: decalage, temps: a.temps ?? 'passe', dejaFait: false }, jour);
  // « mars 2019 » : le jour ne se sait pas, l'année si.
  const deRepli = d.probleme === 'date_incomprise' && a.annee != null ? datePlantationDe({ annee: a.annee }) : null;
  if (deRepli !== null) return juger(deRepli);
  if (d.probleme === null) return juger({ datePlantation: d.date, precisionDate: 'jour' });
  return { datePlantation: d.date, precisionDate: 'jour', probleme: d.probleme, possibles: d.possibles };
}

/**
 * La date de tout le reste (série, récolte, travail) : il leur faut un jour. L'année seule est rendue
 * (`annee`) et le jour demandé, jamais « aujourd'hui » à la place.
 */
export function dateAvecAnnee(a: ActionModele, aujourdhui: string, dejaFait: boolean): DateDictee & { readonly annee: number | null } {
  const annee = a.annee ?? null;
  const quand = quandComplet(a);
  if (annee !== null && quand === '' && a.decalageJours == null) return { date: aujourdhui as DateCalendaire, possibles: [], probleme: 'date_incomprise', annee };
  const d = dateDictee({ quand: quand === '' ? null : quand, decalageJours: a.decalageJours ?? null, temps: a.temps ?? null, dejaFait }, aujourdhui as DateCalendaire);
  if (d.probleme === 'date_incomprise') return { ...d, annee };
  return d.probleme === null && discordante(d.date, annee) ? { ...d, probleme: 'date_discordante', annee: null } : { ...d, annee: null };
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
  // « 12 kg » rendu deux fois : c'est la quantité, pas un nombre de planches.
  const n = cote === null && a.type !== 'arracher' && a.nombre != null && a.nombre === a.quantite ? null : (a.nombre ?? null);
  if (a.reste === true) return liste || cote !== null ? 'incomplet' : { sorte: 'reste' };
  // T154 : « les 2 rangs, 3 et 4 » : les planches nommées font foi (`nombreDiscordant` sinon).
  if (cote === null && (n === null || liste)) return null;
  // « 13 rangs » sans côté, « à droite » sans nombre : on ne devine pas l'autre moitié.
  return cote === null || n === null || liste ? 'incomplet' : { sorte: 'cote', cote, nombre: n };
}

/** Le nombre dit ne va pas avec les planches nommées : à rendre, pour que l'écran le dise. */
export function nombreDiscordant(a: ActionModele, planches: number): { readonly nombreDit?: number } {
  const nommees = (a.planches?.length ?? 0) > 0 || (a.rangs?.length ?? 0) > 0;
  const n = a.nombre ?? null;
  return !nommees || n === null || n === planches || n === (a.quantite ?? null) || groupeDit(a) !== null ? {} : { nombreDit: n };
}

/** T154 : cette planche porte-t-elle, en terre, la culture dite ? Espèce pas comprise : n'importe quelle plantation. */
export function porte(e: Pick<EmplacementDictee, 'especesEnPlace' | 'varietesEnPlace'>, c: CultureArrachee): boolean {
  const especes = e.especesEnPlace ?? [];
  if (c.especeId === null ? especes.length === 0 : !especes.includes(c.especeId)) return false;
  return c.varieteId === null || e.varietesEnPlace === undefined || e.varietesEnPlace.includes(c.varieteId);
}

export interface CultureArrachee {
  readonly especeId: string | null;
  readonly varieteId: string | null;
}

/**
 * Ce que le groupe désigne : la place d'une pérenne (rangs compris ; une espèce pas encore comprise en est
 * peut-être une), celle d'une série, ou des planches où un geste est fait. 'arracher' (T154), 'recolter' (T182, une
 * pérenne) : compté parmi les seules planches qui portent la culture.
 */
export type SorteGroupe = 'perenne' | 'planter' | 'autre' | 'arracher' | 'recolter';

export function sorteGroupe(type: TypeAction, especeId: string | null, perenne: boolean): SorteGroupe {
  if (type === 'arracher') return 'arracher';
  if (type === 'recolter' && perenne) return 'recolter';
  if (type === 'planter') return perenne || especeId === null ? 'perenne' : 'planter';
  return type === 'semer' ? 'planter' : 'autre';
}

interface ARepartir {
  readonly zoneId: string;
  readonly groupe: GroupePlanches;
  readonly sorte: SorteGroupe;
  /** Sortes 'arracher' et 'recolter' : la culture dont il s'agit. */
  readonly arrachee?: CultureArrachee;
  /** Sorte 'recolter' : les planches qui la portent le jour de la récolte (le téléphone les lit) ; absent : `porte`. */
  readonly porteuses?: readonly string[];
}
interface Repartie {
  readonly emplacementIds: readonly string[];
  readonly probleme: ProblemeDictee | null;
  readonly enCause: readonly string[];
}
const bloquee = (probleme: ProblemeDictee, enCause: readonly string[] = []): Repartie => ({ emplacementIds: [], probleme, enCause });

/**
 * Les planches de chaque groupe (même ordre), zone par zone. Ce qui se plante ou se sème prend de la
 * place : compté ensemble, sans chevauchement. Récolter ou travailler peut revenir sur les mêmes planches.
 * « Le reste » se compte après tout ce que la phrase désigne dans la zone ; s'il n'y a rien d'autre, il
 * n'a de sens que pour une pérenne (ce qui n'est pas encore planté). `citees` : planches nommées ailleurs
 * dans la phrase. `incertaines` : zones où des planches dites n'ont pas été trouvées.
 */
export function repartir(
  groupes: readonly ARepartir[],
  emplacements: FermeDictee['emplacements'],
  options: { readonly citees?: readonly string[]; readonly incertaines?: ReadonlySet<string>; readonly droiteVers?: ReadonlyMap<string, 'nord' | 'sud'> } = {},
): readonly Repartie[] {
  const resultat: Repartie[] = groupes.map(() => bloquee('emplacement_manquant'));
  for (const zoneId of new Set(groupes.map((g) => g.zoneId))) {
    const siens = emplacements.filter((e) => e.zoneId === zoneId);
    const planches = siens.map((e) => ({ id: e.id, code: e.code, surPlan: e.surPlan ?? null }));
    const occupees = siens.filter((e) => e.occupee === true).map((e) => e.id);
    const citees = new Set((options.citees ?? []).filter((id) => siens.some((e) => e.id === id)));
    const vers = options.droiteVers?.get(zoneId);
    const choisir = (g: readonly GroupePlanches[], prises: readonly string[]) => choisirPlanches(planches, g, { occupees: prises, ...(vers === undefined ? {} : { droiteVers: vers }) });
    const portantes = (g: ARepartir): readonly string[] => siens.filter((e) => g.porteuses?.includes(e.id) ?? porte(e, g.arrachee ?? { especeId: null, varieteId: null })).map((e) => e.id);
    // Aucune pérenne de cette espèce ici : une récolte comme une autre.
    const ici = groupes.flatMap((g, i) => (g.zoneId === zoneId ? [{ i, ...g, ...(g.sorte === 'recolter' && portantes(g).length === 0 ? { sorte: 'autre' as const } : {}) }] : []));
    // Une série ne se met pas sur un rang : là où il y en a, « les 3 à droite » se compte de deux façons.
    const rangs = siens.some((e) => e.rang === true);
    let incertaine = options.incertaines?.has(zoneId) === true;
    const estReste = (g: ARepartir): boolean => g.groupe.sorte === 'reste';
    /** T182 : « les 3 rangs de droite » d'asperges se comptent parmi les rangs d'asperges, et un arrachage peut suivre sur les mêmes. */
    const recolter = (g: (typeof ici)[number]): void => {
      const siennes = portantes(g);
      const r = estReste(g) && (incertaine || citees.size === 0) ? null : choisirPlanches(planches.filter((p) => siennes.includes(p.id)), [g.groupe], { occupees: [...citees], ...(vers === undefined ? {} : { droiteVers: vers }) });
      resultat[g.i] = r === null ? bloquee('planche_ambigue') : r.ok ? { emplacementIds: r.groupes[0] ?? [], probleme: null, enCause: [] } : bloquee(PROBLEMES_CHOIX[r.erreur], r.planches);
      if (r?.ok === true) for (const id of r.groupes[0] ?? []) citees.add(id);
      else incertaine = true;
    };
    for (const g of ici) if (g.sorte === 'recolter' && !estReste(g)) recolter(g);
    // T154 : les arrachages d'abord, culture par culture, parmi les planches qui la portent.
    const arrachages = ici.filter((g) => g.sorte === 'arracher');
    const cleArrachage = (g: ARepartir): string => `${g.arrachee?.especeId ?? ''}:${g.arrachee?.varieteId ?? ''}`;
    for (const cle of new Set(arrachages.map(cleArrachage))) {
      const memes = arrachages.filter((g) => cleArrachage(g) === cle);
      const culture = memes[0]?.arrachee ?? { especeId: null, varieteId: null };
      const porteuses = siens.filter((e) => porte(e, culture)).map((e) => e.id);
      if (porteuses.length === 0) {
        for (const g of memes) resultat[g.i] = bloquee('rien_a_arracher');
        continue;
      }
      const r = choisirPlanches(planches.filter((p) => porteuses.includes(p.id)), memes.map((g) => g.groupe), { occupees: [...citees], ...(vers === undefined ? {} : { droiteVers: vers }) });
      memes.forEach((g, k) => {
        if (!r.ok) resultat[g.i] = bloquee(PROBLEMES_CHOIX[r.erreur], r.planches);
        else if (incertaine && g.groupe.sorte === 'reste') resultat[g.i] = bloquee('planche_inconnue');
        else resultat[g.i] = { emplacementIds: r.groupes[k] ?? [], probleme: null, enCause: [] };
      });
      if (r.ok) for (const id of r.groupes.flat()) citees.add(id);
      else incertaine = true;
    }
    const comptables = ici.filter((g) => {
      if (g.sorte === 'arracher' || g.sorte === 'recolter') return false;
      if (rangs && g.sorte !== 'perenne') resultat[g.i] = bloquee('planche_ambigue');
      return !(rangs && g.sorte !== 'perenne');
    });

    for (const g of comptables.filter((x) => x.sorte === 'autre' && !estReste(x))) {
      const r = choisir([g.groupe], []);
      if (r.ok) for (const id of r.groupes[0] ?? []) citees.add(id);
      else incertaine = true;
      resultat[g.i] = r.ok ? { emplacementIds: r.groupes[0] ?? [], probleme: null, enCause: [] } : bloquee(PROBLEMES_CHOIX[r.erreur], r.planches);
    }

    const places = comptables.filter((g) => g.sorte !== 'autre');
    const seul = citees.size === 0 && !places.some((g) => !estReste(g));
    const plantes = places.filter((g) => {
      if (seul && estReste(g) && g.sorte === 'planter') resultat[g.i] = bloquee('planche_ambigue');
      return !(seul && estReste(g) && g.sorte === 'planter');
    });
    if (plantes.length > 0) {
      const r = choisir(plantes.map((g) => g.groupe), [...occupees, ...citees]);
      plantes.forEach((g, k) => {
        if (!r.ok) resultat[g.i] = bloquee(PROBLEMES_CHOIX[r.erreur], r.planches);
        else if (incertaine && estReste(g)) resultat[g.i] = bloquee('planche_inconnue');
        else {
          const ids = r.groupes[k] ?? [];
          resultat[g.i] = { emplacementIds: ids, probleme: null, enCause: [] };
          for (const id of ids) citees.add(id);
        }
      });
      if (!r.ok) incertaine = true;
    }

    for (const g of ici) if (g.sorte === 'recolter' && estReste(g)) recolter(g);
    for (const g of comptables.filter((x) => x.sorte === 'autre' && estReste(x))) {
      const r = incertaine || citees.size === 0 ? null : choisir([g.groupe], [...citees]);
      resultat[g.i] = r === null ? bloquee('planche_ambigue') : r.ok ? { emplacementIds: r.groupes[0] ?? [], probleme: null, enCause: [] } : bloquee(PROBLEMES_CHOIX[r.erreur], r.planches);
    }
  }
  return resultat;
}

/** Les groupes d'une phrase, répartis ensemble ; les autres actions intactes. */
export function repartirActions(actions: readonly ActionProposee[], ferme: FermeDictee, ignorees: ReadonlySet<ActionProposee>): readonly ActionProposee[] {
  const perennes = new Set(ferme.especes.filter((e) => e.perenne === true).map((e) => e.id));
  const groupes = actions.flatMap((a) => {
    const g = a.plantation === undefined ? a.groupe : { zoneId: a.plantation.zoneId, planches: a.plantation.groupe };
    return g === undefined || ignorees.has(a) ? [] : [{ a, zoneId: g.zoneId, groupe: g.planches, sorte: sorteGroupe(a.type, a.especeId, a.especeId !== null && perennes.has(a.especeId)), arrachee: { especeId: a.especeId, varieteId: a.varieteId } }];
  });
  const incertaines = new Set(
    [...ignorees].flatMap((a) => a.plantation?.zoneId ?? a.groupe?.zoneId ?? ferme.emplacements.find((e) => a.emplacementIds.includes(e.id))?.zoneId ?? []),
  );
  const citees = actions.filter((a) => a.plantation === undefined && a.groupe === undefined).flatMap((a) => a.emplacementIds);
  const parties = repartir(groupes, ferme.emplacements, { citees, incertaines });
  return actions.map((a) => {
    const partie = parties[groupes.findIndex((x) => x.a === a)];
    if (partie === undefined) return a;
    // Le lieu se lit avant la date, comme pour les autres actions.
    const lieu = partie.probleme === null || a.problemes.includes(partie.probleme) ? [] : [partie.probleme];
    return { ...a, emplacementIds: partie.emplacementIds, problemes: [...a.problemes, ...lieu], ...(partie.enCause.length === 0 ? {} : { planchesEnCause: partie.enCause }) };
  });
}
