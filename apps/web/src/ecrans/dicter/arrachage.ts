/**
 * T183 — un arrachage dicté n'arrache que ce que la phrase dit. Pur. Pour chaque culture dite arrachée, le code lit
 * dans SA partie de phrase les planches, le côté, la zone et le jour, puis cherche ce qui y est en terre : c'est ce que
 * les lignes doivent arracher, ni plus ni moins. Une pérenne (geste « arracher ») et une série (son travail prévu
 * « arrachage ») suivent la même règle : pour la phrase, c'est le même geste.
 *
 * Toute la culture ne s'arrache que si la phrase le dit : « les asperges », « tout » ; « des asperges », « un rang de
 * kiwis » se demandent.
 */
import type { DateCalendaire } from '@planif/core';
import { cleNom, dateDeLaPhrase, datesDites, gesteDuTravail, Lecture, nombreDeRangsDit, numeroPlanche, planchesDansPhrase, plate, rangsComptes, recoltesDites, zonesEntendues, type ActionProposee, type Clause, type Geste, type PlancheDansPhrase, type ProblemeDictee } from '@planif/core/dictee';
import type { TacheJour } from '../aujourdhui/calculs.ts';
import type { Ligne } from './analyse.ts';
import type { DonneesDictee } from './lecture.ts';
import { convient } from './recolte.ts';
import { codesDe, dansLaZone, type Ecart } from './traitement.ts';

/** Le geste que dit la phrase pour cette action : l'arrachage d'une série, rendu comme un travail, est un arrachage. */
export const gesteDe = (a: Pick<ActionProposee, 'type' | 'tache'>): Geste => (a.type === 'fait' ? gesteDuTravail(a.tache) : a.type);
export const estArrachage = (l: Ligne): boolean => gesteDe(l.action) === 'arracher';

// ── En terre ─────────────────────────────────────────────────────────────────────────────────

interface EnTerre {
  readonly sorte: 'plantation' | 'serie';
  readonly id: string;
  readonly especeId: string;
  readonly varieteId: string | null;
  readonly emplacementIds: Set<string>;
}

const nomEspece = (d: DonneesDictee, id: string | null): string => d.bib.especes.find((e) => e.id === id)?.nom ?? '';
const nomVariete = (d: DonneesDictee, id: string | null): string | null => d.bib.varietes.find((v) => v.id === id)?.nom ?? null;
const enArrachage = (d: DonneesDictee): readonly TacheJour[] => d.taches.filter((t) => t.tache.etape === 'arrachage');

/** Ce qui peut s'arracher ce jour-là : les plantations, les séries dont l'arrachage est à faire, et celles qui poussent encore. */
function enTerre(d: DonneesDictee, date: string): readonly EnTerre[] {
  const tout = new Map<string, EnTerre>();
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

/** Les planches que cette ligne arrachera : pour une série, celles où son arrachage est prévu. */
export function planchesArrachees(d: DonneesDictee, l: Ligne): readonly string[] {
  if (l.action.type === 'arracher') return l.emplacementIds;
  return [...new Set(enArrachage(d).filter((t) => convient(d, t.culture, l)).flatMap((t) => t.culture.emplacements.map((e) => e.id as string)))].filter((id) => l.emplacementIds.includes(id));
}

// ── Ce que la phrase dit ─────────────────────────────────────────────────────────────────────

/** Une partie de la phrase, et les lieux qu'elle dit. */
interface Partie extends Clause {
  readonly texte: string;
  readonly listes: readonly PlancheDansPhrase[];
  readonly cote: 'droite' | 'gauche' | null;
  readonly reste: boolean;
  readonly zones: readonly string[];
  /** Une culture y est dite. */
  readonly nomme: boolean;
}

/** Une culture dite arrachée ; `espece` null : aucune n'est dite, tout ce qui est là. */
interface Dite {
  readonly espece: string | null;
  readonly varietes: ReadonlySet<string>;
  /** Où elle est dite, avec ses lieux. */
  readonly parties: Set<Partie>;
  /** Une planche ou un côté dont on ne sait pas à quelle culture il va. */
  doute: boolean;
  /** « des asperges », « un rang de kiwis » : pas toute la culture. */
  partiel: string | null;
  /** « le rang de kiwis » : il faut qu'il n'y en ait qu'un. */
  seul: boolean;
}

/** « Le reste », « les autres » ; « il reste le rang 2 » dit le contraire. */
const RESTE = /(?<!\p{L})(?:(?:le|du) reste|restante?s?|autres)(?!\p{L})/u;
const DEFINIS = /^(?:le|la|les|l|mon|ma|mes|nos|notre|ces|cette|ce|tout|toute|tous|toutes)$/;
const ENSEMBLES = /^(?:plants?|pieds?|champs?|parcelles?|zones?|carres?|plantations?|cultures?|rangs|planches|gouttieres)$/;
const UN_SEUL = /^(?:rang|planche|gouttiere)$/;

/** « Les asperges », « tous les rangs de kiwis » disent toute la culture ; « des asperges », « trois pieds de kiwis », non. */
function quellePart(lecture: Lecture, texte: string, debut: number, connus: readonly Clause[]): 'toute' | 'une_seule' | 'partie' {
  const { mots } = lecture;
  const dansUnLieu = (i: number): boolean => connus.some((x) => (mots[i]?.debut ?? -1) >= x.debut && (mots[i]?.debut ?? -1) < x.fin);
  /** Rien devant qui réduise : le début, une virgule, le verbe, un jour ou un lieu. */
  const libre = (i: number): boolean => {
    const m = mots[i];
    return m === undefined || /[,.;:!?]/.test(texte.slice(m.fin, mots[i + 1]?.debut)) || /^ø+$/.test(m.mot) || dansUnLieu(i) || /^(?:droite|gauche|reste|et|puis|ensuite|ai|a|on)$/.test(m.mot) || gesteDuTravail(m.mot) === 'arracher';
  };
  const i = mots.findIndex((m) => m.debut === debut) - 1;
  const mot = (k: number): string => mots[k]?.mot ?? '';
  if (libre(i) || DEFINIS.test(mot(i))) return 'toute';
  if (!/^(?:de|d|des|du)$/.test(mot(i))) return 'partie';
  if (dansUnLieu(i - 1) || /^(?:droite|gauche|reste|arrachage)$/.test(mot(i - 1))) return 'toute';
  if (UN_SEUL.test(mot(i - 1)) && DEFINIS.test(mot(i - 2))) return 'une_seule';
  // « Les 4 rangs de kiwis » : le compte est vérifié avec les planches.
  const compte = rangsComptes(texte).some((x) => x.debut === mots[i - 2]?.debut || x.fin === mots[i - 1]?.fin);
  return ENSEMBLES.test(mot(i - 1)) && (DEFINIS.test(mot(i - 2)) || compte) ? 'toute' : 'partie';
}

/** Les cultures dites arrachées, chacune avec les lieux de sa partie de phrase. */
function lire(d: DonneesDictee, texte: string, clauses: readonly Clause[], lignes: readonly Ligne[], sol: readonly EnTerre[]): readonly Dite[] {
  const lecture = new Lecture(texte);
  const nomsZones = [...d.bib.zones.values()];
  const especes = [...new Set(d.bib.especes.map((e) => e.nom))];
  // Une variété sert à reconnaître ce qui est en terre, ou ce qu'une ligne rend.
  const varietes = d.bib.varietes.filter((v) => sol.some((x) => x.varieteId === v.id) || lignes.some((l) => l.varieteId === v.id));
  const dits = lecture.nomsDits([...especes, ...varietes.map((v) => v.nom), ...nomsZones]);
  const cultures = dits.filter((x) => especes.includes(x.nom) || varietes.some((v) => v.nom === x.nom));
  const listes = planchesDansPhrase(texte, nomsZones);
  const lieux: readonly Clause[] = [...listes, ...dits.filter((x) => !cultures.includes(x))];
  const debuts = clauses.map((c) => c.debut).filter((x) => !lieux.some((l) => l.debut < x && x < l.fin));
  const dite = plate(texte);
  /** « Asperges » est d'abord la culture, jamais « Asperges Sud » ; « le champ d'asperges », la zone du même nom aussi. */
  const sansCultures = cultures.reduce((t, c) => t.slice(0, c.debut) + '·'.repeat(c.fin - c.debut) + t.slice(c.fin), texte);
  const enZone = (nom: string, debut: number, fin: number): boolean => cultures.some((c) => c.debut >= debut && c.debut < fin && cleNom(c.nom) === cleNom(nom) && /(?:zone|champ|parcelle) (?:de |des |d')?$/.test(dite.slice(0, c.debut)));
  const parties = debuts.map((debut, i): Partie => {
    const fin = debuts[i + 1] ?? texte.length;
    const la = dite.slice(debut, fin);
    const cotes = [...la.matchAll(/(?<!\p{L})(droite|gauche)(?!\p{L})/gu)].map((m) => m[1]);
    return {
      debut, fin, texte: texte.slice(debut, fin),
      listes: listes.filter((x) => x.debut >= debut && x.debut < fin),
      cote: cotes.length === 1 && (cotes[0] === 'droite' || cotes[0] === 'gauche') ? cotes[0] : null,
      nomme: cultures.some((c) => c.debut >= debut && c.debut < fin),
      reste: RESTE.test(la),
      zones: [...zonesEntendues(sansCultures.slice(debut, fin), nomsZones), ...nomsZones.filter((z) => enZone(z, debut, fin))],
    };
  });

  const jours = datesDites(texte);
  const dites = new Map<string, Dite>();
  const parPartie = parties.map((p) => {
    const siennes = cultures.filter((c) => c.debut >= p.debut && c.debut < p.fin);
    const lues = siennes.map((c) => {
      const ids = varietes.filter((v) => v.nom === c.nom && !especes.includes(c.nom));
      return { c, ids, espece: cleNom(ids.length === 0 ? c.nom : nomEspece(d, ids[0]?.especeId ?? null)) };
    });
    return [...new Set(lues.flatMap(({ c, ids, espece }): readonly Dite[] => {
      const memes = lues.filter((x) => x.espece === espece && x.ids.length > 0);
      // « Les tomates Capriccio » : une seule culture.
      if (ids.length === 0 && memes.length > 0) return [];
      const cle = `${espece}:${ids.map((v) => v.id).join()}`;
      const g = dites.get(cle) ?? { espece, varietes: new Set(ids.map((v) => v.id)), parties: new Set<Partie>(), doute: false, partiel: null, seul: false };
      dites.set(cle, g);
      g.parties.add(p);
      const premiere = lues.find((x) => x.espece === espece)?.c ?? c;
      const part = quellePart(lecture, texte, premiere.debut, [...lieux, ...jours]);
      if (part === 'partie') {
        // « Un rang de kiwis », « des asperges ».
        const avant = lecture.mots.filter((m) => m.fin <= premiere.debut);
        const de = ENSEMBLES.test(avant.at(-2)?.mot ?? '') || UN_SEUL.test(avant.at(-2)?.mot ?? '') ? -3 : -1;
        g.partiel ??= texte.slice((avant.at(de) ?? avant.at(-1))?.debut ?? premiere.debut, c.fin);
      }
      if (part === 'une_seule') g.seul = true;
      return [g];
    }))];
  });
  if (dites.size === 0) {
    // « Tout arraché en E1 », « arraché la planche 3 de E1 » ; « arraché en E1 » ne dit pas quoi.
    const quoi = listes.length > 0 || /(?<!\p{L})(?:tout|toute|tous|toutes)(?!\p{L})/u.test(dite);
    return [{ espece: null, varietes: new Set(), parties: new Set(parties), doute: false, partiel: quoi ? null : '', seul: false }];
  }
  const arrache = (p: Partie): boolean => lecture.mots.some((m) => m.debut >= p.debut && m.debut < p.fin && gesteDuTravail(m.mot) === 'arracher');
  // Un lieu dit sans culture : celle d'avant ; en tête, celle d'après. Une zone en tête vaut pour toutes celles qui n'en disent pas.
  parties.forEach((p, i) => {
    const ici = parPartie[i] ?? [];
    const precise = p.listes.length > 0 || p.cote !== null || p.reste;
    if (ici.length > 1 && precise) for (const g of ici) g.doute = true;
    // « Les asperges et les kiwis rang 1 » : le rang 1 des deux ? « Les asperges et le rang 1 de kiwis » ne laisse aucun doute.
    const nom = cultures.find((c) => c.debut >= p.debut)?.debut ?? 0;
    const apres = p.listes.some((x) => x.debut > nom) || (p.cote !== null && dite.indexOf(p.cote, nom) < p.fin && dite.includes(p.cote, nom));
    if (ici.length > 0 && apres && !arrache(p)) for (const g of parPartie[i - 1] ?? []) if (!ici.includes(g) && [...g.parties].every((x) => x.listes.length === 0 && x.cote === null && !x.reste && x.zones.length === 0)) g.doute = true;
    if (ici.length > 0 || (!precise && p.zones.length === 0 && datesDites(p.texte).length === 0)) return;
    const avant = parPartie.slice(0, i).findLast((x) => x.length > 0);
    if (avant !== undefined) {
      // « … le rang 2 d'asperges et ce matin arraché le rang 3 » : le verbe recommence, la culture n'est pas redite.
      if (precise && (avant.length > 1 || (arrache(p) && parties.slice(0, i).some(arrache)))) for (const g of avant) g.doute = true;
      for (const g of avant) g.parties.add(p);
    } else if (precise) for (const g of parPartie.slice(i).find((x) => x.length > 0) ?? []) g.parties.add(p);
    else for (const g of dites.values()) if (![...g.parties].some((x) => x.zones.length > 0)) g.parties.add(p);
  });
  return [...dites.values()];
}

// ── Ce qu'il faut arracher ───────────────────────────────────────────────────────────────────

interface Attendu {
  /** null : la phrase ne suffit pas à le dire. */
  readonly ids: ReadonlySet<string> | null;
  /** Ce qui est là de cette culture. */
  readonly sol: readonly EnTerre[];
  /** Planches dites où elle n'est pas. */
  readonly absentes: readonly number[];
}

const correspond = (d: DonneesDictee, g: Dite, x: { readonly especeId: string | null; readonly varieteId: string | null }): boolean => g.espece === null || (cleNom(nomEspece(d, x.especeId)) === g.espece && (g.varietes.size === 0 || (x.varieteId !== null && g.varietes.has(x.varieteId))));

function chercher(d: DonneesDictee, g: Dite, sol: readonly EnTerre[], lignes: readonly Ligne[], ici: string | null): Attendu {
  const parties = [...g.parties];
  const zonesDites = new Set(parties.flatMap((p) => p.zones));
  const dans = (zoneId: string, nom: string): boolean => [...d.bib.zones].some(([id, n]) => n === nom && dansLaZone(d, zoneId, id));
  const siennes = sol.filter((x) => correspond(d, g, x));
  const portees = new Set(siennes.flatMap((x) => [...x.emplacementIds]));
  const la = d.plantables.planches.filter((p) => portees.has(p.id) && (zonesDites.size > 0 ? [...zonesDites].some((z) => dans(p.zoneId, z)) : ici === null || p.id === ici || !d.plantables.planches.some((x) => x.id === ici) && dansLaZone(d, p.zoneId, ici)));
  const listes = parties.flatMap((p) => p.listes);
  const absentes: number[] = [];
  const designees = (exclues: boolean): readonly string[] => listes.filter((x) => (x.exclue === true) === exclues).flatMap((x) => {
    const zone = x.zone !== null && zonesDites.has(x.zone) ? x.zone : null;
    const trouvees = la.filter((p) => numeroPlanche(p.code) === x.numero && (zone === null || dans(p.zoneId, zone)));
    if (trouvees.length === 0) absentes.push(x.numero);
    return trouvees.map((p) => p.id);
  });
  const nommees = designees(false);
  const exclues = new Set(designees(true));
  const ids = new Set(nommees);
  let sur = !g.doute;
  for (const p of parties) {
    if (p.cote === null) continue;
    // Le compte est celui de l'assistant, vérifié sur le plan : ses mots doivent être ceux de la phrase.
    const compte = lignes.find(({ action: { groupe }, groupe: garde }) => garde?.planches.sorte === 'cote' && groupe?.planches.sorte === 'cote' && groupe.planches.cote === p.cote && nombreDeRangsDit(p.texte, groupe.planches.nombre));
    const siennesLa = compte?.emplacementIds.filter((id) => la.some((x) => x.id === id)) ?? [];
    if (compte?.groupe?.planches.sorte !== 'cote' || siennesLa.length !== compte.groupe.planches.nombre) sur = false;
    for (const id of siennesLa) ids.add(id);
  }
  // Rien de précisé, ou « le reste » : tout ce qui est là.
  if (nommees.length === 0 && absentes.length === 0 && parties.every((p) => p.cote === null) || parties.some((p) => p.reste)) for (const p of la) ids.add(p.id);
  for (const id of exclues) ids.delete(id);
  // « Les 4 rangs de kiwis », et il y en a quatre ; à côté de numéros, autant de numéros. Un côté a déjà vérifié le sien.
  const mauvais = parties.some((p) => p.cote === null && rangsComptes(p.texte).some((x) => x.valeur !== (p.listes.length > 0 ? new Set(p.listes.map((y) => y.numero)).size : ids.size)));
  if (mauvais || (g.seul && ids.size !== 1)) sur = false;
  return { ids: sur && absentes.length === 0 ? ids : null, sol: siennes.filter((x) => la.some((p) => x.emplacementIds.has(p.id))), absentes };
}

export interface ContexteArrachage {
  readonly d: DonneesDictee;
  readonly lecture: Lecture;
  readonly presents: ReadonlySet<Geste>;
  readonly aujourdhui: string;
  /** Le jour où la phrase a été dite. */
  readonly jourDicte: string;
  /** « Dicter ici » : la planche ou la zone ouverte. */
  readonly ici: string | null;
}

/** Chaque culture dite arrachée, ce qu'elle désigne, et ses lignes. */
function relire({ d, lecture, presents, aujourdhui, ici }: ContexteArrachage, lignes: readonly Ligne[]): readonly { readonly g: Dite; readonly attendu: Attendu; readonly siennes: readonly Ligne[] }[] {
  const [premiere] = lignes;
  if (premiere === undefined) return [];
  const sol = enTerre(d, premiere.date > aujourdhui ? aujourdhui : premiere.date);
  return lire(d, lecture.partieDe('arracher', presents), lecture.clauses, lignes, sol).map((g) => {
    const siennes = lignes.filter((l) => g.espece === null || (cleNom(nomEspece(d, l.especeId)) === g.espece && (g.varietes.size === 0 || (l.varieteId !== null && g.varietes.has(l.varieteId)))));
    return { g, attendu: chercher(d, g, sol, siennes, ici), siennes };
  });
}

// ── Quel jour ────────────────────────────────────────────────────────────────────────────────

/** Le jour dit avec les planches de cette ligne, sinon avec sa culture, sinon en tête ; null : on ne sait pas. */
function jourDe(d: DonneesDictee, g: Dite, l: Ligne, jour: DateCalendaire): string | null {
  const siennes = planchesArrachees(d, l);
  const numeros = new Set(d.plantables.planches.filter((p) => siennes.includes(p.id)).map((p) => numeroPlanche(p.code)));
  const groupe = l.action.groupe?.planches;
  const parties = [...g.parties].sort((a, b) => a.debut - b.debut);
  const vide = (p: Partie): boolean => !p.nomme && p.listes.length === 0 && p.cote === null && !p.reste && p.zones.length === 0;
  const precises = parties.filter((p) => p.listes.some((x) => numeros.has(x.numero)) || (groupe?.sorte === 'cote' && p.cote === groupe.cote) || (groupe?.sorte === 'reste' && p.reste));
  for (const parmi of [precises, parties.filter((p) => p.nomme), parties]) {
    // « Arraché les kiwis lundi et mardi » : le second jour est seul dans sa partie.
    const lues = parmi.flatMap((p) => {
      const suite = parties.slice(parties.indexOf(p) + 1);
      const fin = suite.findIndex((x) => !vide(x));
      return [p, ...(fin < 0 ? suite : suite.slice(0, fin))].map((x) => dateDeLaPhrase(x.texte, jour)).filter((x) => x.quand !== null);
    });
    if (lues.length > 0) return lues.every((x) => x.probleme === null && x.date === lues[0]?.date) ? (lues[0]?.date ?? null) : null;
  }
  return null;
}
/** Les jours dits pour les arrachages. */
const joursDits = (partie: string, jour: DateCalendaire): ReadonlySet<string> => new Set(datesDites(partie).map((x) => dateDeLaPhrase(partie.slice(x.debut, x.fin), jour).date));

// ── Préparer ─────────────────────────────────────────────────────────────────────────────────

const DU_LIEU: ReadonlySet<ProblemeDictee> = new Set<ProblemeDictee>(['zone_inconnue', 'zone_manquante', 'planche_inconnue', 'planche_ambigue', 'rangs_sans_planche', 'emplacement_manquant', 'rien_a_arracher']);
const DE_LA_CULTURE: ReadonlySet<ProblemeDictee> = new Set<ProblemeDictee>(['culture_manquante', 'espece_inconnue']);

/** La ligne d'une culture en terre, sur ces planches : une pérenne s'arrache, une série a son travail prévu. */
function ligneSur(l: Ligne, x: EnTerre, ids: ReadonlySet<string>, cle: number): Ligne {
  const emplacementIds = [...x.emplacementIds].filter((id) => ids.has(id));
  const problemes = l.aCorriger.filter((p) => !DU_LIEU.has(p) && !DE_LA_CULTURE.has(p));
  const garde = Object.fromEntries(Object.entries(l.action).filter(([k]) => !['groupe', 'planchesEnCause', 'nombreDit'].includes(k))) as unknown as ActionProposee;
  const quoi = { especeId: x.especeId, varieteId: x.varieteId, emplacementIds };
  return { ...l, ...quoi, cle, groupe: null, planchesEnCause: [], aCorriger: problemes, action: { ...garde, ...quoi, problemes, ...(x.sorte === 'plantation' ? { type: 'arracher', tache: null } : { type: 'fait', tache: 'arrachage' }) } };
}

/**
 * Ce que la phrase suffit à dire, et que l'assistant ne pouvait pas rendre. « On a tout arraché en E1 » : une ligne par
 * culture en place. « Arraché les radis », « les 4 rangs de kiwis », sans lieu, ou une série rendue comme une pérenne : là où le code la trouve.
 */
export function preparerArrachages(contexte: ContexteArrachage, lignes: readonly Ligne[], nouvelleCle: () => number): readonly Ligne[] {
  const siennes = lignes.filter(estArrachage);
  if (siennes.length === 0) return lignes;
  const { d, lecture } = contexte;
  if (lecture.verbesDits(new Set(['arracher'])).length === 0) return lignes;
  const remplacees = new Map<Ligne, readonly Ligne[]>();
  const lues = relire(contexte, siennes);
  // « Les 2 rangs de gauche hier, le reste aujourd'hui » : à chacun le jour de sa partie.
  const jour = contexte.jourDicte as DateCalendaire;
  if (joursDits(lecture.partieDe('arracher', contexte.presents), jour).size > 1) {
    for (const { g, attendu, siennes: dites } of lues) {
      const ecrites = new Set(dites.flatMap((l) => planchesArrachees(d, l)));
      if (attendu.ids === null || g.partiel !== null || attendu.ids.size !== ecrites.size || [...attendu.ids].some((id) => !ecrites.has(id))) continue;
      for (const l of dites) {
        const date = l.aCorriger.includes('date_ambigue') ? jourDe(d, g, l, jour) : null;
        if (date !== null) remplacees.set(l, [{ ...l, date, aCorriger: l.aCorriger.filter((p) => p !== 'date_ambigue'), action: { ...l.action, date, problemes: l.action.problemes.filter((p) => p !== 'date_ambigue') } }]);
      }
    }
  }
  for (const { g, attendu, siennes: dites } of lues) {
    const { ids, sol } = attendu;
    // « Sauf le rang 2 » se décoche à la main.
    if (ids === null || ids.size === 0 || g.partiel !== null || [...g.parties].some((p) => p.listes.some((x) => x.exclue === true))) continue;
    const [seule, ...autres] = dites;
    if (seule === undefined || autres.length > 0) continue;
    const { espece, variete } = seule.action.dit;
    const tout = g.espece === null && seule.especeId === null && espece === null && variete === null;
    const autreNature = seule.especeId !== null && sol.every((x) => (x.sorte === 'plantation') !== (seule.action.type === 'arracher'));
    const sansLieu = seule.emplacementIds.length === 0 && seule.groupe === null;
    if (!tout && !(g.espece !== null && seule.especeId !== null && (autreNature || (sansLieu && sol.length === 1)))) continue;
    // Une par une : dans l'ordre des planches.
    const rang = (x: EnTerre): number => d.plantables.planches.findIndex((p) => x.emplacementIds.has(p.id) && ids.has(p.id));
    const touchees = sol.filter((x) => rang(x) >= 0).sort((a, b) => rang(a) - rang(b));
    remplacees.set(seule, touchees.map((x, i) => ligneSur(seule, x, ids, i === 0 ? seule.cle : nouvelleCle())));
  }
  return lignes.flatMap((l) => remplacees.get(l) ?? [l]);
}

/** « Il faut arracher », « pas arraché » : pas fait, quoi que dise l'assistant. « Arracher les kiwis » : à demander. */
export function tempsArrachage(a: ActionProposee, partie: string, jour: DateCalendaire): ActionProposee {
  const lu = dateDeLaPhrase(partie, jour);
  if (lu.pasFait) return { ...a, temps: 'futur' };
  return lu.incertain && a.temps === 'passe' ? { ...a, temps: null } : a;
}

// ── Relire ───────────────────────────────────────────────────────────────────────────────────

/** Ce que les lignes d'arrachage disent de plus, de moins ou d'autre que la phrase. Tout est coché dans la lecture. */
export function ecartsArrachage(contexte: ContexteArrachage & { readonly phrase: string }, lignes: readonly Ligne[]): readonly Ecart[] {
  const { d, phrase, lecture, presents, jourDicte } = contexte;
  const siennes = lignes.filter(estArrachage);
  if (siennes.length === 0) return [];
  if (lecture.verbesDits(new Set(['arracher'])).length === 0) {
    const [q] = recoltesDites(phrase).filter((x) => x.unite !== null);
    return [{ cle: 'arrachage', texte: q === undefined ? 'La phrase ne dit pas « arraché » : est-ce bien un arrachage ?' : `« ${q.texte} » : la phrase dit une récolte, pas un arrachage. Retirez la ligne et redites-la.`, ajouts: [] }];
  }
  const ecarts: Ecart[] = [];
  const dire = (cle: string, texte: string): void => {
    ecarts.push({ cle: `arrachage:${cle}`, texte, ajouts: [] });
  };
  const codes = (ids: Iterable<string>): string => codesDe(d, [...ids]).join(', ');
  const lues = relire(contexte, siennes);
  for (const l of siennes) {
    if (!lues.some((x) => x.siennes.includes(l))) dire(`culture:${String(l.cle)}:${l.especeId ?? ''}`, `${nomEspece(d, l.especeId) || 'Culture'} : la phrase ne la dit pas arrachée. Corrigez la ligne, ou retirez-la.`);
    // Une variété choisie à la main est voulue.
    const variete = l.varieteId === l.action.varieteId ? nomVariete(d, l.varieteId) : null;
    if (variete !== null && lecture.nomsDits([variete]).length === 0 && lues.some((x) => x.g.espece !== null)) dire(`variete:${String(l.cle)}`, `${variete} : variété pas dite. Corrigez la ligne.`);
  }
  const jours = joursDits(lecture.partieDe('arracher', presents), jourDicte as DateCalendaire);
  for (const { g, attendu, siennes: dites } of lues) {
    const nom = g.espece === null ? 'Arrachage' : (d.bib.especes.find((e) => cleNom(e.nom) === g.espece)?.nom ?? '');
    if (dites.length === 0) {
      dire(`oubli:${nom}`, `${nom} : dit arraché, et dans aucune ligne.`);
      continue;
    }
    const ecrites = new Set(dites.flatMap((l) => planchesArrachees(d, l)));
    // Le lieu ou la culture se demande déjà, ou rien ne s'écrira.
    if (ecrites.size === 0 || dites.some((l) => l.aCorriger.some((p) => DU_LIEU.has(p) || DE_LA_CULTURE.has(p)))) continue;
    const cle = `${nom}:${[...ecrites].sort().join()}`;
    if (g.partiel !== null) dire(`partie:${cle}`, `${g.espece === null ? 'Arraché, mais quoi ?' : `« ${g.partiel} » : tout, ou une partie ?`} La ligne arrache ${codes(ecrites)}. Vérifiez.`);
    else if (attendu.absentes.length > 0) dire(`lieu:${cle}`, `${nom} : pas en place planche ${attendu.absentes.join(', ')}. Corrigez la ligne.`);
    else if (attendu.ids === null) dire(`lieu:${cle}`, `${nom} : la ligne arrache ${codes(ecrites)}, la phrase ne le dit pas clairement. Vérifiez.`);
    else if (attendu.ids.size !== ecrites.size || [...attendu.ids].some((id) => !ecrites.has(id))) dire(`lieu:${cle}`, `${nom} : la phrase dit ${attendu.ids.size === 0 ? 'autre chose' : codes(attendu.ids)}, la ligne arrache ${codes(ecrites)}. Corrigez-la.`);
    // Plusieurs jours dits : à chaque ligne le sien, sauf si vous l'avez choisi.
    if (jours.size > 1) for (const l of dites) if (l.date === l.action.date && jourDe(d, g, l, jourDicte as DateCalendaire) !== l.date) dire(`jour:${String(l.cle)}:${l.date}`, `${nom} : plusieurs jours dits, vérifiez celui de cette ligne.`);
  }
  cocher(lecture, siennes, lecture.partieDe('arracher', presents));
  return ecarts;
}

/** Les mots du lieu et du « tout » : ce qu'ils désignent vient d'être comparé aux lignes. */
function cocher(lecture: Lecture, lignes: readonly Ligne[], partie: string): void {
  for (const x of rangsComptes(partie)) lecture.etendue(x.debut, x.fin);
  const cotes = lignes.flatMap(({ action: { groupe } }) => (groupe?.planches.sorte === 'cote' ? [groupe.planches] : []));
  const mots = new Set(['tout', 'toute', 'tous', 'toutes', 'entier', 'entiere', 'entierement', 'completement', 'partout', 'rang', 'rangs', 'planche', 'planches', 'gouttiere', 'gouttieres', 'plants', 'pieds', 'champ', 'zone', 'parcelle', 'plantation', 'culture', 'main', 'sont', 'ete', ...cotes.map((c) => c.cote), ...(cotes.length === 0 ? [] : ['cote', 'premiers', 'derniers']), ...(RESTE.test(plate(partie)) ? ['reste', 'restant', 'restants', 'restante', 'restantes', 'autres'] : [])]);
  for (const m of lecture.mots) if (lecture.gesteA(m.debut) === 'arracher' && (mots.has(m.mot) || cotes.some((c) => m.cle === String(c.nombre)))) lecture.etendue(m.debut, m.fin);
}
