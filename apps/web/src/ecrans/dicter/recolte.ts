/**
 * T182 — récolter une pérenne à la voix : quelles cultures sont en place ce jour-là, et ce que la phrase dit
 * vraiment. Pur. Les pérennes sont celles du pavé d'Aujourd'hui (`lirePerennes`) : mêmes planches, même campagne.
 *
 * Jamais deviné : sans lieu dit, une seule culture possible est prise et montrée, plusieurs se choisissent ; une
 * planche, un côté, une culture ou une quantité que la phrase ne dit pas n'est pas gardée, et bloque.
 */
import { ecartEnJours, type DateCalendaire, type UniteRecolte } from '@planif/core';
import { apparier, cleNom, entendu, Lecture, nombreDeRangsDit, nomsNonRepris, numeroPlanche, planchesDansPhrase, recoltesDites, zoneEntendue, zonesEntendues, type ActionProposee, type ProblemeDictee, type RecolteDite } from '@planif/core/dictee';
import type { Culture, CultureRecoltee } from '../aujourdhui/calculs.ts';
import type { Ligne } from './analyse.ts';
import type { DonneesDictee } from './lecture.ts';

/**
 * Où la récolte se cherche : les planches nommées ou cochées ; celles de la zone qui portent la culture ; toute la
 * culture, aucun lieu n'étant dit ; 'a_choisir' : de même, mais l'assistant avait rendu un lieu que la phrase ne dit
 * pas : même seule, la culture se choisit.
 */
export type LieuRecolte = 'planches' | 'zone' | 'partout' | 'a_choisir';

export interface RecolteLigne {
  readonly lieu: LieuRecolte;
  /** Un nombre dit sans son unité : « 30 asperges ». */
  readonly uniteADire: boolean;
  /** Ce que l'assistant a rendu et que la phrase ne dit pas. */
  readonly pasDit: readonly string[];
  /** Relue dans la phrase : une pérenne est en jeu. */
  readonly relue: boolean;
  /** La culture rendue n'est pas dite : jetée, elle se demande, même si une seule pousse là. */
  readonly cultureJetee: boolean;
  /** La phrase, lettre pour lettre, sans ce qui est dit pour une autre récolte ou un autre geste. */
  readonly texte: string;
  /** T183b : chaque mot de la récolte a son sens. */
  readonly comprise?: boolean;
  /** T183b : rien ne dit la culture ni l'endroit : la culture d'abord, pas la liste de toute la ferme. */
  readonly cultureDAbord?: boolean;
  /** T183b : où chercher la culture à choisir. */
  readonly parmi?: readonly string[];
  /** T183b : l'écart avec l'assistant, ou ce que la fiche demande ; tu dès que la ligne ne suit plus la phrase. */
  readonly annonce?: string;
  /** T183b : « Salade : notée sur Batavia ». */
  readonly note?: string;
  /** T183b : seule la quantité diffère ; les deux se proposent, aucune n'est choisie. */
  readonly auChoix?: { readonly phrase: number; readonly assistant: number };
}

export const DU_LIEU: ReadonlySet<ProblemeDictee> = new Set<ProblemeDictee>(['zone_inconnue', 'zone_manquante', 'planche_inconnue', 'planche_ambigue', 'rangs_sans_planche', 'emplacement_manquant', 'rangs_est_ouest', 'planches_non_placees', 'trop_peu_de_planches', 'cote_ambigu', 'groupes_chevauches']);

export function recolteDe(a: ActionProposee): RecolteLigne | null {
  if (a.type !== 'recolter') return null;
  const nommees = a.planchesNommees === true || a.groupe !== undefined;
  const sansLieu = a.emplacementIds.length === 0 && a.dit.zone === null && !nommees && !a.problemes.some((p) => p !== 'emplacement_manquant' && DU_LIEU.has(p));
  return { lieu: sansLieu ? 'partout' : nommees || a.emplacementIds.length === 0 ? 'planches' : 'zone', uniteADire: false, pasDit: [], relue: false, cultureJetee: false, texte: '' };
}

// ── En place ce jour-là ──────────────────────────────────────────────────────────────────────

/** Récolte d'une série dont la fin prévue est passée depuis peu. */
export const APRES_FIN_MAX = 60;

/** T154 : la même espèce, ou une autre du même nom (ferme et bibliothèque) : le serveur n'en retient qu'une. */
export const memeEspece = (c: CultureRecoltee, especeId: string, nom: string): boolean => c.especeId === especeId || (nom !== '' && cleNom(c.espece) === cleNom(nom));

export const convient = (d: DonneesDictee, c: CultureRecoltee, l: Ligne): boolean => (l.especeId === null || memeEspece(c, l.especeId, d.bib.especes.find((e) => e.id === l.especeId)?.nom ?? '')) && (l.varieteId === null || c.varieteId === null || c.varieteId === l.varieteId);

export const especePerenne = (d: DonneesDictee, especeId: string | null): boolean => d.bib.especes.some((e) => e.id === especeId && e.perenne === true);

/** Un jour à venir est refusé : aujourd'hui suffit. */
const jourLu = (date: string, aujourdhui: string): string => (date > aujourdhui ? aujourdhui : date);

/** Les jours dont les pérennes en place sont à lire ; [] : aucune récolte. */
export const joursRecoltes = (lignes: readonly { readonly type: string; readonly date: string }[], aujourdhui: string): readonly string[] => [...new Set(lignes.filter((l) => l.type === 'recolter').map((l) => jourLu(l.date, aujourdhui)))];

/** Une culture à récolter, et ses planches dites (toutes si aucune ne l'est). */
export interface Recoltable {
  readonly culture: CultureRecoltee;
  readonly emplacements: CultureRecoltee['emplacements'];
}

/** Une planche arrachée par une autre ligne de la même phrase. */
export interface PlancheArrachee {
  readonly plantationId: string;
  readonly emplacementId: string;
  readonly date: string;
}

export interface Recoltables {
  /** Les pérennes de ce jour ne sont pas encore lues : rien ne s'écrit d'ici là. */
  readonly enLecture: boolean;
  readonly perennes: readonly Recoltable[];
  readonly series: readonly Recoltable[];
  /** Codes des planches de ces pérennes qu'une autre ligne arrache avant ce jour. */
  readonly arrachees: readonly string[];
}

/** Les cultures que cette ligne peut récolter, là où elle le dit. */
export function recoltables(d: DonneesDictee, l: Ligne, aujourdhui: string, arrachees: readonly PlancheArrachee[] = []): Recoltables {
  const lieu = l.recolte?.lieu ?? 'planches';
  // Sans culture dite, « partout » ne dit rien.
  const partout = lieu === 'partout' || lieu === 'a_choisir';
  const parmi = lieu === 'a_choisir' ? l.recolte?.parmi : undefined;
  const ids: ReadonlySet<string> | null = parmi !== undefined ? new Set(parmi) : partout ? null : new Set(l.emplacementIds);
  const perennesLues = partout && parmi === undefined && l.especeId === null ? [] : d.perennes?.get(jourLu(l.date, aujourdhui));
  const surPerenne = l.emplacementIds.some((id) => (d.bib.occupationsPar.get(id) ?? []).some((o) => o.occupation.occupant.sorte === 'plantation'));

  // Un seul nom cherché pour toute la ferme : des milliers d'occupations.
  const nom = d.bib.especes.find((e) => e.id === l.especeId)?.nom ?? '';
  const bonne = (c: CultureRecoltee): boolean => (l.especeId === null || memeEspece(c, l.especeId, nom)) && (l.varieteId === null || c.varieteId === null || c.varieteId === l.varieteId);
  const otees: string[] = [];
  const perennes = (perennesLues ?? []).flatMap((culture): readonly Recoltable[] => {
    if (!bonne(culture)) return [];
    const emplacements = culture.emplacements.filter((e) => {
      if (ids?.has(e.id) === false) return false;
      const otee = arrachees.some((a) => a.plantationId === culture.plantationId && a.emplacementId === e.id && a.date < l.date);
      if (otee) otees.push(e.code);
      return !otee;
    });
    // Une plantation sans aucune planche ne se trouve que si aucun lieu n'est dit.
    return emplacements.length > 0 || (ids === null && culture.emplacements.length === 0) ? [{ culture, emplacements }] : [];
  });

  // Les séries : sur chaque planche, la dernière mise en place avant la récolte.
  const trouvees = new Map<string, Culture>();
  // Aucun lieu dit et aucune pérenne : la planche se demande, il n'y a rien à chercher.
  for (const id of ids ?? (perennes.length > 0 ? d.enPlace.keys() : [])) {
    const possibles = (d.enPlace.get(id) ?? []).filter((c) => (d.perennes === null || c.culture.cible.sorte === 'serie') && c.du <= l.date && bonne(c.culture) && (c.au === null || ecartEnJours(c.au as DateCalendaire, l.date as DateCalendaire) <= APRES_FIN_MAX));
    const [derniere] = possibles.sort((a, b) => (a.du < b.du ? 1 : -1));
    if (derniere !== undefined) trouvees.set(derniere.culture.cibleId, derniere.culture);
  }
  return {
    enLecture: d.perennes !== null && perennesLues === undefined && (especePerenne(d, l.especeId) || surPerenne),
    perennes,
    series: [...trouvees.values()].map((culture) => ({ culture, emplacements: ids === null ? culture.emplacements : culture.emplacements.filter((e) => ids.has(e.id)) })),
    arrachees: otees,
  };
}

/** Les planches où cette culture est en place ce jour-là, dans les zones qui portent une pérenne : « les 3 rangs de droite » se comptent parmi elles. undefined : pas encore lu. */
export function porteusesDe(d: DonneesDictee, l: Ligne, aujourdhui: string): ReadonlySet<string> | undefined {
  const r = recoltables(d, l.recolte === null ? l : { ...l, recolte: { ...l.recolte, lieu: 'partout' } }, aujourdhui);
  if (d.perennes === null || r.enLecture) return undefined;
  const siennes = (x: readonly Recoltable[]): ReadonlySet<string> => new Set(x.flatMap((c) => c.emplacements.map((e) => e.id)));
  const [perennes, series] = [siennes(r.perennes), siennes(r.series)];
  const zones = new Set(d.plantables.planches.filter((p) => perennes.has(p.id)).map((p) => p.zoneId));
  return new Set(d.plantables.planches.filter((p) => zones.has(p.zoneId) && (perennes.has(p.id) || series.has(p.id))).map((p) => p.id));
}

/** Ce que la relecture de la phrase explique avec cette ligne ; null : pas la récolte d'une pérenne. */
export function lieuRecolte(d: DonneesDictee, l: Ligne, aujourdhui: string): { readonly nommees: readonly string[]; readonly toutes: readonly string[]; readonly partout: boolean } | null {
  if (l.recolte === null) return null;
  const r = recoltables(d, l, aujourdhui);
  if (r.perennes.length === 0 && !l.recolte.relue) return null;
  const choisies = [...r.perennes, ...r.series].filter((x) => l.cible === null || x.culture.cibleId === l.cible);
  return { nommees: l.recolte.lieu === 'planches' ? l.emplacementIds : [], toutes: choisies.flatMap((x) => x.emplacements.map((e) => e.id)), partout: l.recolte.lieu !== 'planches' };
}

// ── Ce que la phrase dit ─────────────────────────────────────────────────────────────────────

const memeRecolte = (q: RecolteDite, valeur: number, unite: UniteRecolte | null): boolean => q.valeur !== null && Math.abs(q.valeur - valeur) < 1e-6 && (unite === null || q.unite === null || q.unite === unite);
const FORMES: Readonly<Record<UniteRecolte, RegExp>> = { kg: /\b(?:kilos?|kg|kilogrammes?|grammes?)\b/i, botte: /\bbottes?\b/i, piece: /\bpi[eè]ces?\b/i, barquette: /\bbarquettes?\b/i };

/** Lettre pour lettre : ce qui est dit pour une autre récolte ne se lit pas pour celle-ci. */
const taire = (t: string, debut: number, fin: number): string => t.slice(0, debut) + '·'.repeat(Math.max(0, fin - debut)) + t.slice(fin);

const nomDeCulture = (d: DonneesDictee, nom: string): boolean => d.bib.especes.some((e) => cleNom(e.nom) === cleNom(nom));

/**
 * « 5 kilos sur le rang 1 et 3 kilos sur le rang 2 » : à chaque récolte le lieu qui touche sa quantité. Les lieux des
 * autres sont tus ; quand on ne sait pas auquel ils vont, tous le sont.
 */
function partieDe(d: DonneesDictee, partie: string, l: Ligne, recoltes: readonly Ligne[]): string {
  if (recoltes.length < 2) return partie;
  const quantites = recoltesDites(partie);
  const rangDe = (x: Ligne): number => (x.action.quantite === null ? -1 : quantites.findIndex((q) => memeRecolte(q, x.action.quantite ?? 0, x.action.unite)));
  const sien = rangDe(l);
  const uniques = recoltes.every((x) => rangDe(x) >= 0) && new Set(recoltes.map(rangDe)).size === recoltes.length;
  const lecture = new Lecture(partie);
  const lieux = [
    ...planchesDansPhrase(partie, [...d.bib.zones.values()]).map((p) => ({ debut: p.debut, fin: p.fin })),
    // « Asperges » est d'abord la culture : la zone du même nom n'est pas un lieu de plus.
    ...[...d.bib.zones.values()].filter((z) => !nomDeCulture(d, z)).flatMap((z) => lecture.nom(z).map((debut) => ({ debut, fin: debut + z.length }))),
    ...[...partie.matchAll(/droite|gauche/gi)].map((m) => ({ debut: m.index, fin: m.index + m[0].length })),
  ].sort((a, b) => a.debut - b.debut);
  if (!uniques || lieux.length === 0) return partie;
  const paires = apparier(lieux.map((x) => x.debut), quantites.map((q) => q.debut));
  if (paires.some((p) => p !== null)) return lieux.reduce((t, x, i) => (paires[i] === sien ? t : taire(t, x.debut, x.fin)), partie);
  // « 5 kilos d'asperges sur le rang 2 et 4 kilos de kiwis » : chacune sa partie de phrase, et l'en-tête pour toutes.
  const clause = (debut: number): number => lecture.clauses.findLastIndex((c) => c.debut <= debut);
  const siennes = recoltes.map((x) => clause(quantites[rangDe(x)]?.debut ?? 0));
  if (new Set(siennes).size < siennes.length) return lieux.reduce((t, x) => taire(t, x.debut, x.fin), partie);
  const enTete = Math.min(...siennes);
  const mienne = clause(quantites[sien]?.debut ?? 0);
  return lieux.reduce((t, x) => {
    const c = clause(x.debut);
    return c < enTete || (siennes.findLast((s) => s <= c) ?? enTete) === mienne ? t : taire(t, x.debut, x.fin);
  }, partie);
}

/** L'action telle que la ligne la garde : une valeur jetée n'explique plus aucun mot de la phrase. */
const sansLieu = (a: ActionProposee): ActionProposee => Object.fromEntries(Object.entries({ ...a, emplacementIds: [], dit: { ...a.dit, zone: null } }).filter(([k]) => !['groupe', 'planchesNommees', 'nombreDit', 'planchesEnCause'].includes(k))) as unknown as ActionProposee;

/**
 * Une récolte de pérenne n'est préremplie que de ce que la phrase dit : culture, variété, quantité, unité, lieu.
 * `partie` : ce que la phrase dit des récoltes, sans les autres gestes ; `phrase` : tout, au cas où un verbe serait mal
 * compris.
 */
export function entendreRecoltes(d: DonneesDictee, phrase: string, partie: string, lignes: readonly Ligne[], aujourdhui: string, ici: string | null): readonly Ligne[] {
  if (d.perennes === null) return lignes;
  const recoltes = lignes.filter((l) => l.recolte !== null);
  const dites = recoltesDites(partie);
  /** Une seule quantité dite pour plusieurs récoltes : à chacune, ou au total ? On ne sait pas. */
  const partagee = (l: Ligne): boolean => {
    const { quantite, unite } = l.action;
    const siennes = quantite === null ? [] : dites.filter((q) => memeRecolte(q, quantite, unite));
    // Une unité que l'assistant oublie sur l'une ne les distingue pas.
    return siennes.length > 0 && recoltes.filter((x) => siennes.some((q) => x.action.quantite !== null && memeRecolte(q, x.action.quantite, x.action.unite))).length > siennes.length;
  };
  const enTerre = (l: Ligne): boolean => {
    if (l.recolte === null) return false;
    const r = recoltables(d, ici !== null && l.emplacementIds.length === 0 ? { ...l, recolte: { ...l.recolte, lieu: 'planches' } } : l, aujourdhui);
    return r.perennes.length > 0 || especePerenne(d, l.especeId);
  };
  // Une pérenne rendue, ou dite dans la phrase : une réponse fausse ne choisit pas les règles qui la jugent.
  const noms = [...new Set([...d.perennes.values()].flat().flatMap((c) => [c.espece, ...(c.variete === null ? [] : [c.variete])]))];
  if (nomsNonRepris(phrase, [], noms).length === 0 && !recoltes.some(enTerre)) return lignes;
  return lignes.map((l) => (l.recolte === null ? l : entendreUne(d, l, l.recolte, { phrase, partie, texte: partieDe(d, partie, l, recoltes), dites, partagee: partagee(l), aujourdhui, ici })));
}

interface Entendue {
  readonly phrase: string;
  readonly partie: string;
  readonly texte: string;
  readonly dites: readonly RecolteDite[];
  readonly partagee: boolean;
  readonly aujourdhui: string;
  readonly ici: string | null;
}

function entendreUne(d: DonneesDictee, l: Ligne, recolte: RecolteLigne, { phrase, partie, texte, dites, partagee, aujourdhui, ici }: Entendue): Ligne {
  const { dit, quantite, unite } = l.action;
  const pasDit: string[] = [];
  let aCorriger = [...l.aCorriger];
  const corriger = (p: ProblemeDictee): void => {
    if (!aCorriger.includes(p)) aCorriger.push(p);
  };

  // La culture et la variété.
  // Aucune culture dans sa partie de phrase : elle est dite avec le reste (« les asperges, … »), et `lignesMelees` juge le partage.
  const ou = nomsNonRepris(partie, [], [...d.bib.especes, ...d.bib.varietes].map((x) => x.nom)).length > 0 ? partie : phrase;
  const nomme = (x: string | null | undefined): boolean => x != null && x !== '' && entendu(x, ou).texte !== '';
  const espece = d.bib.especes.find((e) => e.id === l.especeId)?.nom;
  const variete = d.bib.varietes.find((v) => v.id === l.varieteId)?.nom;
  const varieteDite = nomme(variete) || (l.varieteId === null && nomme(dit.variete));
  const rendue = l.especeId !== null || dit.espece !== null || dit.variete !== null;
  const cultureDite = !rendue || varieteDite || nomme(espece) || nomme(dit.espece);
  if (!cultureDite) {
    pasDit.push(espece ?? dit.espece ?? dit.variete ?? 'la culture');
    aCorriger = aCorriger.filter((p) => p !== 'espece_inconnue' && p !== 'variete_inconnue');
    corriger('culture_manquante');
  } else if (!varieteDite && (variete ?? dit.variete) !== null && (l.varieteId !== null || dit.variete !== null)) {
    pasDit.push(variete ?? dit.variete ?? '');
    aCorriger = aCorriger.filter((p) => p !== 'variete_inconnue');
  }

  // La quantité, avec son unité.
  const entendue = quantite === null || partagee ? undefined : dites.find((q) => memeRecolte(q, quantite, unite));
  if (quantite !== null && entendue === undefined) {
    pasDit.push(partagee && dites.some((q) => memeRecolte(q, quantite, unite)) ? `la quantité de chaque récolte (« ${dites.find((q) => memeRecolte(q, quantite, unite))?.texte ?? ''} » pour plusieurs)` : 'la quantité');
    corriger('quantite_manquante');
  }
  const uniteLue = quantite !== null ? (entendue?.unite ?? null) : unite !== null && FORMES[unite].test(partie) ? unite : null;

  const lu = situer(d, { ...l, especeId: cultureDite ? l.especeId : null, varieteId: cultureDite && varieteDite ? l.varieteId : null, recolte }, texte, aujourdhui, ici);
  if (lu.invente !== null) pasDit.push(lu.invente);
  if (lu.retire) aCorriger = aCorriger.filter((p) => !DU_LIEU.has(p));
  // `recoltables` cherche partout ; si la culture n'est nulle part, la planche se demande.
  if (lu.retire) corriger('emplacement_manquant');
  const action: ActionProposee = {
    ...(lu.retire ? sansLieu(l.action) : l.action),
    quantite: entendue === undefined ? null : quantite,
    unite: uniteLue,
    ...(cultureDite ? {} : { especeId: null, varieteId: null }),
  };
  return {
    ...l,
    action: { ...action, dit: { ...action.dit, ...(cultureDite ? (varieteDite ? {} : { variete: null }) : { espece: null, variete: null }) } },
    especeId: cultureDite ? l.especeId : null,
    varieteId: cultureDite && varieteDite ? l.varieteId : null,
    emplacementIds: lu.retire ? [] : l.emplacementIds,
    groupe: lu.retire ? null : l.groupe,
    planchesEnCause: lu.retire ? [] : l.planchesEnCause,
    quantite: entendue === undefined ? null : quantite,
    unite: uniteLue,
    aCorriger,
    recolte: { lieu: lu.lieu, uniteADire: entendue?.unite === null, pasDit, relue: true, cultureJetee: !cultureDite, texte },
  };
}

interface Situee {
  readonly lieu: LieuRecolte;
  /** Le lieu rendu est jeté : la phrase ne le dit pas. */
  readonly retire: boolean;
  /** Ce qui n'est pas dit, à montrer. */
  readonly invente: string | null;
}

/** Le lieu rendu est-il dit ? Une zone de trop s'oublie ; une planche ou un côté de trop se redemande. */
function situer(d: DonneesDictee, l: Ligne & { readonly recolte: RecolteLigne }, texte: string, aujourdhui: string, ici: string | null): Situee {
  const garder = (lieu: LieuRecolte): Situee => ({ lieu, retire: false, invente: null });
  const { dit, groupe, planchesNommees } = l.action;
  const nommees = planchesNommees === true || groupe !== undefined;
  const nomsZones = [...d.bib.zones.values()];
  const planches = l.emplacementIds.flatMap((id) => d.plantables.planches.find((p) => p.id === id) ?? []);

  // « 30 kilos d'asperges » ne dit pas la zone « Asperges » : le mot est celui de la culture, sauf redit.
  const noms = [d.bib.especes.find((e) => e.id === l.especeId)?.nom, dit.espece, dit.variete].flatMap((x) => (x == null ? [] : [cleNom(x)]));
  const deLaCulture = dit.zone !== null && noms.includes(cleNom(dit.zone)) && new Lecture(texte).nom(dit.zone).length < 2;
  const zoneDite = dit.zone !== null && !deLaCulture && zoneEntendue(dit.zone, texte, nomsZones) && !(nomsZones.includes(dit.zone) && !zonesEntendues(texte, nomsZones).includes(dit.zone));

  if (!nommees) {
    // « Dicter ici » : la planche ou la zone ouverte.
    if (ici !== null && dit.zone === null) return garder(l.emplacementIds.length === 0 ? 'planches' : 'zone');
    if (zoneDite) return garder(l.emplacementIds.length === 0 ? 'planches' : 'zone');
    if (dit.zone !== null) return { lieu: 'partout', retire: true, invente: null };
    if (l.emplacementIds.length === 0) return garder(l.recolte.lieu);
  }

  /** Zone pas dite : gardée si ces planches se retrouvent sans elle, la culture n'étant que là. */
  const seule = (): boolean => {
    const r = recoltables(d, { ...l, recolte: { ...l.recolte, lieu: 'partout' } }, aujourdhui);
    const siennes = new Set([...r.perennes, ...r.series].flatMap((x) => x.emplacements.map((e) => e.id as string)));
    return new Set(d.plantables.planches.filter((p) => siennes.has(p.id)).map((p) => p.zoneId)).size === 1;
  };
  const dites = planchesDansPhrase(texte, nomsZones).filter((p) => p.exclue !== true);
  const plancheDite = (p: (typeof planches)[number]): boolean => dites.some((x) => x.numero === numeroPlanche(p.code) && (x.zone === null || cleNom(x.zone) === cleNom(p.nomZone) || nomDeCulture(d, x.zone))) || nomsNonRepris(texte, [], [p.code]).length > 0;
  const cote = groupe?.planches.sorte === 'cote' ? groupe.planches : null;
  const lieuDit =
    cote !== null
      ? new RegExp(String.raw`(?<!\p{L})${cote.cote === 'droite' ? 'droite?' : 'gauche'}s?(?!\p{L})`, 'iu').test(texte) && nombreDeRangsDit(texte, cote.nombre)
      : groupe?.planches.sorte === 'reste'
        ? /(?<!\p{L})(?:restes?|restante?s?|autres)(?!\p{L})/iu.test(texte)
        : planches.length > 0
          ? planches.every(plancheDite)
          : dites.length > 0 || /(?<!\p{L})(?:droite|gauche|reste|restante?s?|autres)(?!\p{L})/iu.test(texte);
  if (lieuDit && (dit.zone === null || zoneDite || seule())) return garder('planches');
  return { lieu: 'a_choisir', retire: true, invente: cote !== null ? `les ${String(cote.nombre)} de ${cote.cote}` : planches.length > 0 ? planches.map((p) => p.code).join(', ') : 'le lieu' };
}
