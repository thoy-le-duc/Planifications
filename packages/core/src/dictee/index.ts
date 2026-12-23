/**
 * T105 — « Jarvis » : vérifie ce que le modèle a compris d'une phrase dictée. Le modèle ne donne que
 * des mots ; ce code seul en tire des identifiants de la ferme et une date. Rien n'est deviné : ce qui
 * manque ou se lit de deux façons est signalé (`problemes`), l'écran le fait corriger. Pur.
 * Contrat : ./test/contrat.ts.
 */
import type { DateCalendaire } from '../dates/index.ts';
import { dateDictee } from './dates.ts';
import { designes, motsDe } from './noms.ts';
import { lireReponse } from './schema.ts';
import type { ActionModele, ActionProposee, ContexteDictee, FermeDictee, ProblemeDictee, ResultatProposition } from './types.ts';

export { designes, motsDe } from './noms.ts';
export { lundiApres } from './dates.ts';
export * from './types.ts';

type Emplacement = FermeDictee['emplacements'][number];

/** Numéro d'une planche : les derniers chiffres de son code (« T2-P01 » → 1). */
export function numeroPlanche(code: string): number | null {
  const m = /(\d+)\D*$/.exec(code);
  return m === null ? null : Number(m[1]);
}

const parNumero = (a: Emplacement, b: Emplacement): number =>
  (numeroPlanche(a.code) ?? Infinity) - (numeroPlanche(b.code) ?? Infinity) || a.code.localeCompare(b.code, 'fr', { numeric: true }) || (a.id < b.id ? -1 : 1);

/** Planches que « P3 », « 3 » ou « planche 3 » désignent parmi `parmi` : le code exact d'abord. */
function planchesDites(dit: string, parmi: readonly Emplacement[]): readonly Emplacement[] {
  const cle = motsDe(dit).join('');
  const exactes = parmi.filter((e) => motsDe(e.code).join('') === cle);
  if (exactes.length > 0) return exactes;
  const n = /^(?:planche|p)?0*(\d+)$/.exec(cle);
  return n === null ? [] : parmi.filter((e) => numeroPlanche(e.code) === Number(n[1]));
}

interface Culture {
  readonly especeId: string | null;
  readonly varieteId: string | null;
  readonly problemes: readonly ProblemeDictee[];
}

const dit = (v: string | null | undefined): string | null => (v == null || v.trim() === '' ? null : v.trim());

/**
 * Entre homonymes (« Tomate » de la ferme et de la bibliothèque commune) : celle qui a un itinéraire,
 * sinon la première de la liste (la ferme d'abord). Des noms différents ne se départagent pas.
 */
function homonyme(ids: readonly string[], ferme: FermeDictee): string | null {
  const noms = new Set(ids.map((id) => motsDe(ferme.especes.find((e) => e.id === id)?.nom ?? id).join(' ')));
  return noms.size > 1 ? null : (ids.find((id) => ferme.itineraires.some((i) => i.especeId === id)) ?? ids[0] ?? null);
}

/** La variété désignée et son espèce, ou null si elle est inconnue ou existe dans plusieurs espèces. */
function varieteDe(varietes: FermeDictee['varietes'], ferme: FermeDictee): Culture | null {
  const especeId = homonyme(varietes.map((v) => v.especeId), ferme);
  const v = varietes.find((x) => x.especeId === especeId);
  return v === undefined ? null : { especeId: v.especeId, varieteId: v.id, problemes: [] };
}

function culture(a: ActionModele, ferme: FermeDictee): Culture {
  const espece = dit(a.espece);
  const variete = dit(a.variete);
  if (espece === null && variete === null) return { especeId: null, varieteId: null, problemes: a.type === 'fait' ? [] : ['culture_manquante'] };
  if (espece !== null) {
    const especes = designes(espece, ferme.especes);
    const e = homonyme(especes.map((x) => x.id), ferme);
    if (e !== null) {
      if (variete === null) return { especeId: e, varieteId: null, problemes: [] };
      const v = varieteDe(designes(variete, ferme.varietes.filter((x) => especes.some((y) => y.id === x.especeId))), ferme);
      return v ?? { especeId: e, varieteId: null, problemes: ['variete_inconnue'] };
    }
    // Variété rangée comme une espèce (« cœur de pigeon ») : acceptée si elle est seule à porter ce nom.
    const seule = variete === null ? varieteDe(designes(espece, ferme.varietes), ferme) : null;
    return seule ?? { especeId: null, varieteId: null, problemes: ['espece_inconnue'] };
  }
  const v = designes(variete ?? '', ferme.varietes);
  return varieteDe(v, ferme) ?? { especeId: null, varieteId: null, problemes: [v.length === 0 ? 'variete_inconnue' : 'culture_manquante'] };
}

/** « Rang n » veut dire « planche n » seulement si tout itinéraire de la culture a un rang par planche. */
function unRangParPlanche(c: Culture, ferme: FermeDictee): boolean {
  const applicables = ferme.itineraires.filter((i) => i.especeId === c.especeId && (i.varieteId === null || i.varieteId === c.varieteId));
  return applicables.length > 0 && applicables.every((i) => i.rangsParPlanche === 1);
}

interface Lieu {
  readonly emplacements: readonly Emplacement[];
  readonly probleme: ProblemeDictee | null;
}

const lieu = (probleme: ProblemeDictee | null, emplacements: readonly Emplacement[] = []): Lieu => ({ emplacements, probleme });

function lieuDit(a: ActionModele, c: Culture, ferme: FermeDictee, ici: string | null): Lieu {
  const nomZone = dit(a.zone);
  const planches = (a.planches ?? []).filter((p) => p.trim() !== '');
  const rangs = a.rangs ?? [];
  const plancheIci = ferme.emplacements.find((e) => e.id === ici);

  let zoneId: string | null = null;
  if (nomZone !== null) {
    const zones = designes(nomZone, ferme.zones, true);
    // Deux zones du même nom : on ne choisit pas.
    if (zones.length !== 1) return lieu(zones.length === 0 ? 'zone_inconnue' : 'planche_ambigue');
    zoneId = zones[0]?.id ?? null;
  } else if (planches.length === 0 && rangs.length === 0) {
    if (plancheIci !== undefined) return lieu(null, [plancheIci]);
    if (ici === null) return lieu('emplacement_manquant');
    zoneId = ici;
  } else zoneId = plancheIci?.zoneId ?? ici;

  const deLaZone = ferme.emplacements.filter((e) => e.zoneId === zoneId);
  if (planches.length > 0) {
    const parmi = zoneId === null ? ferme.emplacements : deLaZone;
    const trouvees = planches.map((p) => planchesDites(p, parmi));
    if (trouvees.some((t) => t.length > 1)) return lieu('planche_ambigue');
    return lieu(trouvees.some((t) => t.length === 0) ? 'planche_inconnue' : null, trouvees.flat());
  }
  if (rangs.length > 0) {
    if (!unRangParPlanche(c, ferme)) return lieu('rangs_sans_planche');
    if (zoneId === null) return lieu('zone_manquante');
    const trouvees = rangs.map((r) => deLaZone.filter((e) => numeroPlanche(e.code) === r));
    if (trouvees.some((t) => t.length > 1)) return lieu('planche_ambigue');
    return lieu(trouvees.some((t) => t.length === 0) ? 'planche_inconnue' : null, trouvees.flat());
  }
  return deLaZone.length === 0 ? lieu('emplacement_manquant') : lieu(null, deLaZone);
}

function verifierAction(a: ActionModele, ferme: FermeDictee, contexte: ContexteDictee): ActionProposee {
  const c = culture(a, ferme);
  const l = lieuDit(a, c, ferme, contexte.ici);
  const d = dateDictee(
    { quand: dit(a.quand), decalageJours: a.decalageJours ?? null, temps: a.temps ?? null, dejaFait: a.type === 'recolter' || a.type === 'fait' },
    contexte.aujourdhui as DateCalendaire,
  );
  const quantite = a.quantite ?? null;
  const problemes: ProblemeDictee[] = [...c.problemes];
  if (l.probleme !== null) problemes.push(l.probleme);
  if (a.type === 'recolter' && quantite === null) problemes.push('quantite_manquante');
  if (d.probleme !== null) problemes.push(d.probleme);
  return {
    type: a.type,
    dit: { espece: dit(a.espece), variete: dit(a.variete), zone: dit(a.zone), quand: dit(a.quand) },
    especeId: c.especeId,
    varieteId: c.varieteId,
    emplacementIds: [...new Set([...l.emplacements].sort(parNumero).map((e) => e.id))],
    date: d.date,
    ...(d.probleme === null ? {} : { datesPossibles: d.possibles }),
    quantite,
    unite: a.unite ?? null,
    tache: dit(a.tache),
    temps: a.temps ?? null,
    semis: a.semis ?? null,
    problemes,
  };
}

/** `brut` : le JSON du modèle, déjà analysé. Hors schéma : rejeté en entier. */
export function verifierProposition(brut: unknown, ferme: FermeDictee, contexte: ContexteDictee): ResultatProposition {
  const actions = lireReponse(brut);
  if (actions === null) return { ok: false, erreur: 'hors_schema' };
  return { ok: true, actions: actions.map((a) => verifierAction(a, ferme, contexte)) };
}
