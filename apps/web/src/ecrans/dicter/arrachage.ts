/**
 * T183 — un arrachage dicté ne s'écrit en un tap que s'il est PROUVÉ : la grammaire du cœur (`comprendreArrachage`)
 * comprend chaque mot de la partie d'arrachage, le code trouve ce qu'elle désigne parmi ce qui est en terre, et la
 * réponse de l'assistant est la même. Sinon il se DEMANDE : la fiche s'ouvre, rien de coché, et on touche ce qui est
 * arraché. Rien d'autre ne coche une planche ni n'efface ce que le serveur a signalé. Pur.
 *
 * Une pérenne (geste « arracher ») et une série (son travail prévu « arrachage ») suivent la même règle.
 */
import type { DateCalendaire } from '@planif/core';
import { cleNom, comprendreArrachage, dateDeLaPhrase, dateDictee, enTeteSimple, gesteDuTravail, Lecture, lemme, motsDe, numeroPlanche, planchesDansPhrase, repartir, zonesEntendues, type ActionProposee, type Geste, type NomsArrachage, type ObjetArrache, type PhraseArrachage, type ProblemeDictee } from '@planif/core/dictee';
import type { TacheJour } from '../aujourdhui/calculs.ts';
import type { Ligne } from './analyse.ts';
import type { DonneesDictee } from './lecture.ts';
import { codesDe, dansLaZone } from './traitement.ts';

/** Le geste que dit la phrase pour cette action : l'arrachage d'une série, rendu comme un travail, est un arrachage. */
export const gesteDe = (a: Pick<ActionProposee, 'type' | 'tache'>): Geste => (a.type === 'fait' ? gesteDuTravail(a.tache) : a.type);
export const estArrachage = (l: Pick<Ligne, 'action'>): boolean => gesteDe(l.action) === 'arracher';

// ── En terre ─────────────────────────────────────────────────────────────────────────────────

export interface EnTerre {
  readonly sorte: 'plantation' | 'serie';
  readonly id: string;
  readonly especeId: string;
  readonly varieteId: string | null;
  readonly emplacementIds: ReadonlySet<string>;
}

const nomEspece = (d: DonneesDictee, id: string | null): string => d.bib.especes.find((e) => e.id === id)?.nom ?? '';
const enArrachage = (d: DonneesDictee): readonly TacheJour[] => d.taches.filter((t) => t.tache.etape === 'arrachage');

/** Ce qui est en terre ce jour-là : les plantations, les séries dont l'arrachage est à faire, et celles qui poussent encore. */
export function enTerre(d: DonneesDictee, date: string): readonly EnTerre[] {
  const tout = new Map<string, EnTerre & { readonly emplacementIds: Set<string> }>();
  const ajouter = (x: Omit<EnTerre, 'emplacementIds'>, planche: string): void => {
    const la = tout.get(x.id) ?? { ...x, emplacementIds: new Set<string>() };
    la.emplacementIds.add(planche);
    tout.set(x.id, la);
  };
  for (const p of d.plantables.planches) for (const x of p.enTerre) ajouter({ sorte: 'plantation', id: x.plantationId, especeId: x.especeIds.find((e) => d.bib.especes.some((y) => y.id === e)) ?? '', varieteId: x.varieteId }, p.id);
  for (const { culture: c } of enArrachage(d)) for (const e of c.emplacements) ajouter({ sorte: 'serie', id: c.cibleId, especeId: c.especeId, varieteId: c.varieteId }, e.id);
  for (const [planche, cultures] of d.enPlace) {
    for (const { culture: c, du, au } of cultures) {
      const faits = d.series.get(c.cibleId)?.faits;
      if (c.cible.sorte === 'serie' && du <= date && (au === null || au > date) && (faits?.has('plantation') === true || faits?.has('semis_direct') === true)) ajouter({ sorte: 'serie', id: c.cibleId, especeId: c.especeId, varieteId: c.varieteId }, planche);
    }
  }
  return [...tout.values()];
}

/** La même culture, par son nom (homonymes de la bibliothèque compris) ; une ligne sans culture ou sans variété les prend toutes. */
export const deLaCulture = (d: DonneesDictee, x: EnTerre, l: Pick<Ligne, 'especeId' | 'varieteId'>): boolean => (l.especeId === null || x.especeId === l.especeId || cleNom(nomEspece(d, x.especeId)) === cleNom(nomEspece(d, l.especeId))) && (l.varieteId === null || x.varieteId === l.varieteId);

/** Les travaux d'arrachage prévus de cette série. */
export const travailDArrachage = (d: DonneesDictee, serieId: string): TacheJour | undefined => enArrachage(d).find((t) => t.culture.cibleId === serieId);

/** Où cette ligne peut arracher quelque chose. */
export function planchesAArracher(d: DonneesDictee, l: Ligne, aujourdhui: string): ReadonlySet<string> {
  return new Set(enTerre(d, l.date > aujourdhui ? aujourdhui : l.date).filter((x) => deLaCulture(d, x, l)).flatMap((x) => [...x.emplacementIds]));
}

// ── Ce que la phrase désigne ─────────────────────────────────────────────────────────────────

export interface ContexteArrachage {
  readonly d: DonneesDictee;
  readonly phrase: string;
  readonly lecture: Lecture;
  readonly presents: ReadonlySet<Geste>;
  readonly aujourdhui: string;
  /** Le jour où la phrase a été dite. */
  readonly jourDicte: string;
  /** « Dicter ici » : la planche ou la zone ouverte. */
  readonly ici: string | null;
}

function nomsDe(d: DonneesDictee, sol: readonly EnTerre[]): NomsArrachage {
  const especes = new Set(d.bib.especes.map((e) => e.nom));
  // Une variété que rien ne porte en terre n'est pas comprise : elle se demande.
  return { zones: [...d.bib.zones.values()], especes: [...especes], varietes: d.bib.varietes.filter((v) => sol.some((x) => x.varieteId === v.id)).map((v) => ({ nom: v.nom, espece: nomEspece(d, v.especeId) })) };
}

/** Un objet de la phrase, trouvé en terre. `ids` null : ce qu'il désigne n'est pas sûr. */
interface Designe {
  readonly occupants: readonly EnTerre[];
  readonly ids: ReadonlySet<string> | null;
  /** Le côté ne se compte pas encore (rangs est-ouest, pas placés) : la question du serveur reste posée. */
  readonly probleme: ProblemeDictee | null;
  readonly pourquoi: string;
}

function designer({ d, ici }: ContexteArrachage, o: ObjetArrache, sol: readonly EnTerre[]): Designe {
  const varietes = new Set(d.bib.varietes.filter((v) => v.nom === o.variete).map((v) => v.id));
  const occupants = sol.filter((x) => (o.espece === null || cleNom(nomEspece(d, x.especeId)) === cleNom(o.espece)) && (o.variete === null || (x.varieteId !== null && varietes.has(x.varieteId))));
  const rien = (pourquoi: string, probleme: ProblemeDictee | null = null): Designe => ({ occupants, ids: null, probleme, pourquoi });
  const portees = new Set(occupants.flatMap((x) => [...x.emplacementIds]));
  const zones = [...d.bib.zones].flatMap(([id, nom]) => (nom === o.zone ? [id] : []));
  const plancheIci = d.plantables.planches.some((p) => p.id === ici);
  const la = d.plantables.planches.filter((p) => portees.has(p.id) && (o.zone !== null ? zones.some((z) => dansLaZone(d, p.zoneId, z)) : ici === null || (plancheIci ? p.id === ici : dansLaZone(d, p.zoneId, ici))));
  const quoi = o.espece ?? 'Rien';
  if (la.length === 0) return rien(`${quoi} : rien en place là.`);
  // Sans zone dite, la culture n'est que dans une.
  if (o.zone === null && new Set(la.map((p) => p.zoneId)).size > 1) return rien(`${quoi} : à plusieurs endroits.`);
  if (o.cote !== null) {
    const zoneIds = [...new Set(la.map((p) => p.zoneId))];
    const [zoneId] = zoneIds;
    if (zoneId === undefined || zoneIds.length > 1) return rien(`${quoi} : à plusieurs endroits.`);
    const [partie] = repartir([{ zoneId, groupe: { sorte: 'cote', ...o.cote }, sorte: 'recolter', porteuses: la.map((p) => p.id) }], d.plantables.planches);
    return partie?.probleme !== null ? rien('Le côté ne se compte pas ici.', partie?.probleme ?? null) : { occupants, ids: new Set(partie.emplacementIds), probleme: null, pourquoi: '' };
  }
  if (o.compte !== null && o.compte !== la.length) return rien(`${quoi} : ${String(la.length)} en place, pas ${String(o.compte)}.`);
  if (o.numeros === null) return { occupants, ids: new Set(la.map((p) => p.id)), probleme: null, pourquoi: '' };
  const parNumero = o.numeros.map((n) => ({ n, siennes: la.filter((p) => numeroPlanche(p.code) === n) }));
  const absentes = parNumero.filter((x) => x.siennes.length === 0).map((x) => x.n);
  if (absentes.length > 0) return rien(`${quoi} : pas en place au numéro ${absentes.join(', ')}.`);
  if (parNumero.some((x) => x.siennes.length > 1)) return rien(`${quoi} : plusieurs planches portent ce numéro.`);
  return { occupants, ids: new Set(parNumero.flatMap((x) => x.siennes.map((p) => p.id))), probleme: null, pourquoi: '' };
}

/** Une culture arrachée d'après la phrase : ses planches, et le jour de chacune (null : pas sûr). */
interface Attendue {
  readonly espece: string;
  readonly varietes: Set<string>;
  readonly occupants: Map<string, EnTerre>;
  readonly jours: Map<string, string | null>;
  probleme: ProblemeDictee | null;
  pourquoi: string;
}

function attendre(contexte: ContexteArrachage, lue: PhraseArrachage, texte: string, sol: readonly EnTerre[]): readonly Attendue[] {
  const { d, jourDicte } = contexte;
  const parCulture = new Map<string, Attendue>();
  const de = (espece: string): Attendue => {
    const cle = cleNom(espece);
    const x = parCulture.get(cle) ?? { espece, varietes: new Set<string>(), occupants: new Map<string, EnTerre>(), jours: new Map<string, string | null>(), probleme: null, pourquoi: '' };
    parCulture.set(cle, x);
    return x;
  };
  for (const o of lue.objets) {
    const { occupants, ids, probleme, pourquoi } = designer(contexte, o, sol);
    // « Arraché » est au passé : « lundi » est le dernier.
    const lu = o.jour === null ? null : dateDictee({ quand: texte.slice(o.jour.debut, o.jour.fin), decalageJours: null, temps: 'passe', dejaFait: true }, jourDicte as DateCalendaire);
    const jour = lu?.probleme === null ? lu.date : null;
    if (ids === null) {
      const x = de(o.espece ?? '');
      x.pourquoi = pourquoi;
      x.probleme = probleme;
      continue;
    }
    for (const occupant of occupants) {
      const siennes = [...occupant.emplacementIds].filter((id) => ids.has(id));
      if (siennes.length === 0) continue;
      const x = de(nomEspece(d, occupant.especeId));
      if (o.variete !== null && occupant.varieteId !== null) x.varietes.add(occupant.varieteId);
      x.occupants.set(occupant.id, occupant);
      // La même planche dite deux fois (« les 3 de gauche et les 3 de droite », et il y en a cinq) : on ne sait plus.
      if (siennes.some((id) => x.jours.has(id))) x.pourquoi = `${x.espece} : une planche dite deux fois.`;
      for (const id of siennes) x.jours.set(id, jour);
    }
  }
  return [...parCulture.values()];
}

// ── Prouver, ou demander ─────────────────────────────────────────────────────────────────────

const DU_LIEU: ReadonlySet<ProblemeDictee> = new Set<ProblemeDictee>(['zone_inconnue', 'zone_manquante', 'planche_inconnue', 'planche_ambigue', 'rangs_sans_planche', 'emplacement_manquant', 'rien_a_arracher', 'rangs_est_ouest', 'planches_non_placees', 'trop_peu_de_planches', 'cote_ambigu', 'groupes_chevauches']);
const DE_LA_CULTURE: ReadonlySet<ProblemeDictee> = new Set<ProblemeDictee>(['culture_manquante', 'espece_inconnue']);
const sansCle = (a: ActionProposee, ...cles: readonly string[]): ActionProposee => Object.fromEntries(Object.entries(a).filter(([k]) => !cles.includes(k))) as unknown as ActionProposee;

/** Rien de coché : la ligne garde sa culture si la phrase la dit, et tout ce qui était signalé. */
function demander(l: Ligne, dite: boolean, texte: string, compris = true): Ligne {
  const culture = dite ? { especeId: l.especeId, varieteId: l.varieteId } : { especeId: null, varieteId: null };
  const aCorriger = [...l.aCorriger, ...(l.aCorriger.some((p) => DU_LIEU.has(p)) ? [] : ['emplacement_manquant' as const]), ...(culture.especeId === null && !l.aCorriger.some((p) => DE_LA_CULTURE.has(p)) ? ['culture_manquante' as const] : [])];
  const dit = { ...l.action.dit, zone: null, ...(dite ? {} : { espece: null, variete: null }) };
  return { ...l, ...culture, emplacementIds: [], groupe: null, aCorriger, arrachage: { prouve: false, compris, texte }, action: { ...sansCle(l.action, 'groupe', 'nombreDit'), ...culture, dit, emplacementIds: [] } };
}

/** La phrase prouve ces planches et cette culture : ce que le serveur ne savait pas dire du lieu et de la culture tombe. */
function prouver(l: Ligne, x: Attendue, sorte: EnTerre['sorte'], ids: readonly string[], cle: number = l.cle): Ligne {
  const [occupant] = x.occupants.values();
  const quoi = { especeId: l.especeId ?? occupant?.especeId ?? null, varieteId: l.varieteId, emplacementIds: ids };
  const problemes = l.aCorriger.filter((p) => !DU_LIEU.has(p) && !DE_LA_CULTURE.has(p));
  // « Inverser droite et gauche » reste possible.
  const garde = l.groupe?.planches.sorte === 'cote' ? { groupe: l.groupe } : { groupe: null };
  return {
    ...l, ...quoi, ...garde, cle, planchesEnCause: [], aCorriger: problemes, arrachage: { prouve: true, compris: true, texte: '' },
    action: { ...(garde.groupe === null ? sansCle(l.action, 'groupe', 'planchesEnCause') : l.action), ...quoi, problemes, ...(sorte === 'plantation' ? { type: 'arracher', tache: null } : { type: 'fait', tache: 'arrachage' }) },
  };
}

/** Les jours dits, planche par planche : celui de la ligne est prouvé, ou se demande. */
function dater(l: Ligne, x: Attendue, jours: number): Ligne {
  if (jours === 0) return l;
  const siens = new Set(l.emplacementIds.map((id) => x.jours.get(id) ?? null));
  const [jour] = siens;
  if (jour !== undefined && jour !== null && siens.size === 1) {
    // Un seul jour dit : il est déjà lu. Plusieurs : chacun le sien.
    if (jours > 1) return { ...l, date: jour, aCorriger: l.aCorriger.filter((p) => p !== 'date_ambigue'), action: { ...l.action, date: jour, problemes: l.action.problemes.filter((p) => p !== 'date_ambigue') } };
    if (l.date === jour) return l;
  }
  return l.aCorriger.includes('date_ambigue') ? l : { ...l, aCorriger: [...l.aCorriger, 'date_ambigue'] };
}

/** Les lignes d'arrachage d'une réponse, prouvées ou à remplir ; les autres intactes. */
export function preparerArrachages(contexte: ContexteArrachage, lignes: readonly Ligne[], nouvelleCle: () => number): readonly Ligne[] {
  const { d, phrase, lecture, presents, aujourdhui } = contexte;
  const siennes = lignes.filter(estArrachage);
  const [premiere] = siennes;
  if (premiere === undefined) return lignes;
  const sol = enTerre(d, premiere.date > aujourdhui ? aujourdhui : premiere.date);
  const noms = nomsDe(d, sol);
  const texte = lecture.partieDe('arracher', presents, false);
  const seul = texte === phrase || enTeteSimple(phrase.slice(0, lecture.finEnTete()), noms);
  const lue = seul ? comprendreArrachage(texte, noms) : null;
  const extrait = texte.replace(/[\s,;.’']*ø+[\s,;.’']*/gu, ' ').trim().replace(/^(?:et|puis|ensuite) /u, '');
  const lesDites = new Lecture(texte);
  const dite = (l: Ligne): boolean => l.especeId !== null && (lesDites.nomsDits([nomEspece(d, l.especeId)]).length > 0 || d.bib.varietes.some((v) => v.id === l.varieteId && lesDites.nomsDits([v.nom]).length > 0));

  if (lue === null) {
    const pourquoi = lecture.verbesDits(new Set(['arracher'])).length === 0 ? 'La phrase ne dit pas « arraché ». Si c’en est un, touchez' : `« ${extrait} » : touchez`;
    return lignes.map((l) => (siennes.includes(l) ? demander(l, dite(l), `${pourquoi} ce qui est arraché, puis « Valider ».`, false) : l));
  }

  const attendues = attendre(contexte, lue, texte, sol);
  const portees = (l: Ligne, x: Attendue): readonly string[] => {
    const la = new Set([...x.occupants.values()].flatMap((o) => [...o.emplacementIds]));
    // Une zone rendue entière désigne ce que la culture y occupe ; une planche en trop, non.
    return l.action.type === 'arracher' ? l.emplacementIds : l.emplacementIds.filter((id) => la.has(id) || sol.some((o) => deLaCulture(d, o, l) && o.emplacementIds.has(id)));
  };
  const toutes = attendues.flatMap((x) => [...x.jours.keys()]);
  /** L'assistant n'a rien rendu du lieu, ou le serveur ne l'a pas trouvé : la phrase, elle, le prouve. */
  const muette = (l: Ligne): boolean => l.emplacementIds.length === 0 && l.aCorriger.some((p) => DU_LIEU.has(p));
  const nature = (x: Attendue): EnTerre['sorte'] | null => { const s = new Set([...x.occupants.values()].map((o) => o.sorte)); return s.size === 1 ? ([...s][0] ?? null) : null; };
  const montrer = (x: Attendue): string => (x.pourquoi !== '' ? x.pourquoi : `La phrase dit ${codesDe(d, [...x.jours.keys()]).join(', ')} (${x.espece}), l’assistant a compris autre chose.`);
  const touchez = (x: Attendue): string => `${montrer(x)} Touchez ce qui est arraché, puis « Valider ».`;

  const remplacees = new Map<Ligne, readonly Ligne[]>();
  // « On a tout arraché en E1 » : une ligne par culture, si l'assistant a bien compris tout E1.
  const [seule, ...autres] = siennes;
  const sansNom = seule?.especeId === null && seule.action.dit.espece === null && seule.action.dit.variete === null;
  if (lue.objets.every((o) => o.espece === null) && seule !== undefined && autres.length === 0 && sansNom && attendues.every((x) => x.pourquoi === '' && nature(x) !== null)) {
    const la = seule.emplacementIds.filter((id) => sol.some((o) => o.emplacementIds.has(id)));
    if (muette(seule) || (la.length === toutes.length && la.every((id) => toutes.includes(id)))) {
      const rang = (x: Attendue): number => d.plantables.planches.findIndex((p) => x.jours.has(p.id));
      return lignes.flatMap((l) => (l !== seule ? [l] : [...attendues].sort((a, b) => rang(a) - rang(b)).map((x, i) => dater(prouver(l, x, nature(x) ?? 'plantation', [...x.jours.keys()], i === 0 ? l.cle : nouvelleCle()), x, lue.jours))));
    }
  }

  const ajoutees: Ligne[] = [];
  for (const x of attendues) {
    const ses = siennes.filter((l) => l.especeId !== null && cleNom(nomEspece(d, l.especeId)) === cleNom(x.espece));
    if (ses.length === 0) {
      // Dite, et oubliée par l'assistant : elle se remplit, elle ne se perd pas.
      const [occupant] = x.occupants.values();
      const especeId = occupant?.especeId ?? d.bib.especes.find((e) => cleNom(e.nom) === cleNom(x.espece))?.id ?? null;
      if (especeId !== null && !sansNom) ajoutees.push(demander({ ...premiere, cle: nouvelleCle(), especeId, varieteId: null, planchesEnCause: [], quantite: null, aCorriger: premiere.aCorriger.filter((p) => !DU_LIEU.has(p) && !DE_LA_CULTURE.has(p)), action: { ...sansCle(premiere.action, 'planchesEnCause'), especeId, varieteId: null, dit: { ...premiere.action.dit, espece: x.espece, variete: null } } }, true, touchez(x)));
      continue;
    }
    const sorte = nature(x);
    const varietesDites = ses.every((l) => l.varieteId === null || x.varietes.has(l.varieteId));
    const [une] = ses;
    // Le côté dit est celui rendu, mais il ne se compte pas : la question du serveur, telle quelle.
    const cote = lue.objets.find((o) => o.espece !== null && cleNom(o.espece) === cleNom(x.espece))?.cote;
    if (x.probleme !== null && ses.length === 1 && une?.groupe?.planches.sorte === 'cote' && une.groupe.planches.cote === cote?.cote && une.groupe.planches.nombre === cote.nombre && une.aCorriger.includes(x.probleme)) {
      remplacees.set(une, [{ ...une, arrachage: { prouve: true, compris: true, texte: '' } }]);
      continue;
    }
    const attendu = [...x.jours.keys()];
    const rendues = ses.map((l) => portees(l, x));
    const union = new Set(rendues.flat());
    const pareil = x.pourquoi === '' && sorte !== null && varietesDites && attendu.length > 0;
    if (pareil && ses.every((l) => !l.aCorriger.some((p) => DU_LIEU.has(p))) && union.size === attendu.length && attendu.every((id) => union.has(id))) {
      ses.forEach((l, i) => remplacees.set(l, [dater(prouver(l, x, sorte, rendues[i] ?? []), x, lue.jours)]));
    } else if (pareil && ses.length === 1 && une !== undefined && muette(une)) remplacees.set(une, [dater(prouver(une, x, sorte, attendu), x, lue.jours)]);
    else for (const l of ses) remplacees.set(l, [demander(l, true, touchez(x))]);
  }
  const inventee = 'La phrase ne dit pas cette culture arrachée : retirez la ligne, ou touchez ce qui est arraché.';
  const dernier = siennes.at(-1);
  return lignes.flatMap((l) => [...(remplacees.get(l) ?? (siennes.includes(l) ? [demander(l, false, l.especeId === null ? `« ${extrait} » : touchez ce qui est arraché, puis « Valider ».` : inventee)] : [l])), ...(l === dernier ? ajoutees : [])]);
}

/** « Il faut arracher », « pas arraché » : pas fait, quoi que dise l'assistant. « Arracher les kiwis » : à demander. */
export function tempsArrachage(a: ActionProposee, partie: string, jour: DateCalendaire): ActionProposee {
  const lu = dateDeLaPhrase(partie, jour);
  if (lu.pasFait) return { ...a, temps: 'futur' };
  return lu.incertain && a.temps === 'passe' ? { ...a, temps: null } : a;
}

/** Une planche touchée à la main dit aussi sa culture, s'il n'y en a qu'une dessus. */
export function toucher(d: DonneesDictee, l: Ligne, aujourdhui: string): Ligne {
  if (!estArrachage(l) || l.especeId !== null || l.emplacementIds.length === 0) return l;
  const sol = enTerre(d, l.date > aujourdhui ? aujourdhui : l.date);
  const claire = l.emplacementIds.every((id) => sol.filter((x) => x.emplacementIds.has(id)).length === 1);
  return claire ? { ...l, aCorriger: l.aCorriger.filter((p) => !DE_LA_CULTURE.has(p)) } : l;
}

// ── Relire ───────────────────────────────────────────────────────────────────────────────────

/** Les mots d'un arrachage : une part, un reste, une planche. Aucun ne nomme un autre geste. */
const DE_LA_FICHE = new Set(['rang', 'rangs', 'planche', 'planches', 'gouttiere', 'gouttieres', 'pied', 'pieds', 'plant', 'plants', 'champ', 'parcelle', 'plantation', 'zone', 'tout', 'toute', 'tous', 'toutes', 'entier', 'entiere', 'reste', 'restent', 'restant', 'autre', 'autres', 'moitie', 'tiers', 'partie', 'bout', 'debut', 'milieu', 'quelques', 'plusieurs', 'sauf', 'hormis', 'moins', 'seulement', 'juste', 'presque', 'premier', 'premiers', 'dernier', 'derniers', 'droite', 'gauche', 'cote', 'sont', 'ete', 'pas', 'encore', 'fini']);
const NOMBRES = /^(?:\d{1,2}|un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)$/;

/**
 * Coche les mots que l'arrachage explique. Compris par la grammaire : tous. Sinon la fiche n'explique que les siens :
 * le verbe, sa culture, les planches, le lieu, le jour. Tout autre mot (« et mis du soufre ») reste à relire, même une
 * fois les planches touchées : un geste oublié par l'assistant ne se perd pas.
 */
export function cocherArrachages({ d, lecture, presents }: Pick<ContexteArrachage, 'd' | 'lecture' | 'presents'>, toutes: readonly Ligne[], quantiteDite: boolean): void {
  const jugees = toutes.filter((l) => estArrachage(l) && l.arrachage !== undefined);
  const sansVerbe = lecture.verbesDits(new Set(['arracher'])).length === 0;
  // « 5 kilos d'asperges », rendu comme un arrachage : la quantité reste à relire.
  if (jugees.length === 0 || (quantiteDite && sansVerbe)) return;
  const texte = lecture.partieDe('arracher', presents, false);
  const siens = new Lecture(texte);
  const couvrir = (xs: readonly { readonly debut: number; readonly fin: number }[]): void => {
    for (const x of xs) lecture.etendue(x.debut, x.fin);
  };
  if (jugees.every((l) => l.arrachage?.compris === true)) {
    couvrir(siens.mots.filter((m) => !/^ø+$/.test(m.mot)));
    return;
  }
  const portees = new Set(toutes.flatMap((l) => (l.especeId === null ? [] : [cleNom(nomEspece(d, l.especeId))])));
  const zones = [...d.bib.zones.values()];
  const especes = [...new Set(d.bib.especes.map((e) => e.nom))];
  couvrir(siens.nomsDits([...especes, ...zones]).filter((x) => !especes.includes(x.nom) || portees.has(cleNom(x.nom))));
  const motsDeZones = new Set(zonesEntendues(texte, zones).flatMap((z) => motsDe(z)).filter((m) => /\p{L}/u.test(m) && !especes.some((e) => lemme(motsDe(e)[0] ?? '') === lemme(m))));
  couvrir(planchesDansPhrase(texte, zones));
  siens.mots.forEach((m, i) => {
    const suivant = siens.mots[i + 1]?.mot ?? '';
    // « 2 rangs », « deux pieds » ; « la 12 » n'est pas un compte de rangs.
    const compte = NOMBRES.test(m.mot) && /^(?:rangs?|planches?|gouttieres?|pieds?|plants?|premiers|derniers)$/.test(suivant);
    // « Enlevé les kiwis » : la fiche demande déjà si c'est un arrachage.
    const verbe = sansVerbe && /^(?:enlev|retir|vir)ee?s?$/.test(m.mot) && siens.nomsDits(especes).some((c) => c.debut > m.debut && siens.mots.filter((x) => x.debut >= m.fin && x.debut < c.debut).every((x) => DE_LA_FICHE.has(x.mot) || /^(?:les?|la|l|d|des?|du|un|\d+)$/.test(x.mot)));
    if (DE_LA_FICHE.has(m.mot) || motsDeZones.has(m.mot) || compte || verbe) lecture.etendue(m.debut, m.fin);
  });
}
