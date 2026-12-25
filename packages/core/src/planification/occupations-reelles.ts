/**
 * T157 — la place suit la vraie vie. UNE règle, en deux temps, pures toutes les deux :
 *
 *   1. À L'ÉCRITURE, `datesARanger` tire du journal d'une série ce qui se range dans `occupation.reel_du` et
 *      `reel_au` : la porte du téléphone et le serveur l'appellent, chacun pour les seules séries touchées.
 *      - `du` : la mise en place notée (sur une autre planche de la série à défaut : une occupation ajoutée ou
 *        déplacée suit) ; sans elle, la date prévue, ou la première récolte ou l'arrachage si plus tôt. Une
 *        date CALCULÉE, donc parfois estimée : l'événement reste la preuve.
 *      - `au` : un arrachage NOTÉ seulement, sur les seules planches de la saisie. Noté deux fois (deux
 *        téléphones hors ligne) : le premier jour compte. Doute (récolte datée après, arrachage sans planche
 *        ou d'avant la mise en place) : vide, la planche reste occupée.
 *      - Série sans aucune saisie utile, pérenne (T154), couverture, occupation supprimée : jamais touchées.
 *   2. À LA LECTURE, `occupationsReelles` lit ces colonnes, sans journal, pour Planches, la 3D, la voix, MCP, les
 *      conflits, la rotation et « Remplir » :
 *      - plantée plus tard que prévu, la fin recule d'autant (`periodeOccupation`) ; plus tôt, elle reste ;
 *      - arrachée : libre LE JOUR MÊME (intervalles de T03) ;
 *      - `aVerifier`, « peut-être encore occupée » : fin atteinte sans arrachage. Levé quand une autre culture,
 *        qui ne tient pas à côté, a pris la suite ; une suite seulement prévue ne compte pas contre une culture
 *        vraiment plantée. Cette suite notée en place prouve l'arrachage : une fois la fin
 *        prévue passée, la précédente finit la veille. Fin encore à venir : le conflit reste affiché.
 * Contrat : ./occupations-reelles.test.ts.
 */
import { estDateValide, type DateCalendaire } from '../dates/index.ts';
import type { Emplacement, EtapeRealisee, Occupation } from '../domaine/index.ts';
import { enVigueurDesTraitements } from '../phyto/index.ts';
import { centimetres, periodeOccupation, type PeriodeOccupation } from './occupations.ts';

/** Un réalisé ou une récolte du journal, brut : corrections et annulations comprises. */
export interface SaisieDeCulture {
  readonly id: string;
  readonly fermeId: string;
  readonly serieId: string;
  readonly type: 'realise' | 'recolte';
  readonly etape: EtapeRealisee | null;
  readonly date: string;
  readonly horodatage: string;
  readonly emplacementIds: readonly string[];
  readonly remplaceSorte: 'correction' | 'annulation' | null;
  readonly remplaceEvenementId: string | null;
}

export interface DemandeOccupationsReelles {
  readonly occupations: readonly Occupation[];
  /** Vide : les dates rangées suffisent. Sinon, il complète ce qui n'est pas rangé (saisies d'avant T157). */
  readonly journal?: readonly SaisieDeCulture[];
  readonly aujourdhui: string;
  /** Séries terminées ou abandonnées : aucune réserve pour elles. */
  readonly closes?: ReadonlySet<string>;
  /** Les emplacements des occupations : dit si deux cultures tiennent côte à côte. */
  readonly emplacements?: Iterable<Emplacement>;
}

interface Note {
  readonly id: string;
  readonly date: DateCalendaire;
  readonly planches: readonly string[];
}
interface NotesDeSerie {
  readonly poses: Note[];
  readonly arrachages: Note[];
  readonly recoltes: Note[];
}

/**
 * Les saisies en vigueur d'une ferme (`enVigueurDesTraitements`, la seule règle). Une saisie que rien ne
 * remplace l'est d'office : seules les chaînes se démêlent, quelques-unes sur des milliers de saisies.
 */
function enVigueur(saisies: readonly SaisieDeCulture[]): readonly SaisieDeCulture[] {
  const visees = new Set<string>();
  for (const s of saisies) if (s.remplaceEvenementId !== null) visees.add(s.remplaceEvenementId.toLowerCase());
  if (visees.size === 0) return saisies.filter((s) => s.remplaceSorte === null);
  const seules: SaisieDeCulture[] = [];
  const chaines: SaisieDeCulture[] = [];
  for (const s of saisies) (s.remplaceSorte === null && s.remplaceEvenementId === null && !visees.has(s.id.toLowerCase()) ? seules : chaines).push(s);
  return [...seules, ...enVigueurDesTraitements(chaines)];
}

/** Les saisies en vigueur, par ferme et série. Chaque ferme juge ses chaînes seule : une autre ne peut rien y annuler. */
function notesParSerie(journal: readonly SaisieDeCulture[]): ReadonlyMap<string, ReadonlyMap<string, NotesDeSerie>> {
  const parFerme = new Map<string, SaisieDeCulture[]>();
  for (const s of journal) {
    const siennes = parFerme.get(s.fermeId);
    if (siennes === undefined) parFerme.set(s.fermeId, [s]);
    else siennes.push(s);
  }
  // Des milliers de saisies, quelques centaines de jours : une date ne se vérifie qu'une fois.
  const jours = new Map<string, DateCalendaire | null>();
  const jourDe = (d: string): DateCalendaire | null => {
    let lu = jours.get(d);
    if (lu === undefined) jours.set(d, (lu = estDateValide(d) ? d : null));
    return lu;
  };
  const toutes = new Map<string, ReadonlyMap<string, NotesDeSerie>>();
  for (const [fermeId, siennes] of parFerme) {
    const notes = new Map<string, NotesDeSerie>();
    toutes.set(fermeId, notes);
    for (const s of enVigueur(siennes)) {
      const date = jourDe(s.date);
      if (date === null || (s.type === 'realise' && (s.etape === null || s.etape === 'semis_pepiniere'))) continue;
      let n = notes.get(s.serieId);
      if (n === undefined) notes.set(s.serieId, (n = { poses: [], arrachages: [], recoltes: [] }));
      (s.type === 'recolte' ? n.recoltes : s.etape === 'arrachage' ? n.arrachages : n.poses).push({ id: s.id, date, planches: s.emplacementIds });
    }
  }
  return toutes;
}

const vise = (n: Note, planche: string): boolean => n.planches.includes(planche) || n.planches.some((p) => p.toLowerCase() === planche.toLowerCase());
const viseOuToutes = (n: Note, planche: string): boolean => n.planches.length === 0 || vise(n, planche);

function premiereNote(notes: readonly Note[], garder: (n: Note) => boolean): Note | null {
  let premiere: Note | null = null;
  for (const n of notes) if ((premiere === null || n.date < premiere.date || (n.date === premiere.date && n.id < premiere.id)) && garder(n)) premiere = n;
  return premiere;
}
const premiere = (notes: readonly Note[], garder: (n: Note) => boolean): DateCalendaire | null => premiereNote(notes, garder)?.date ?? null;

/**
 * Une récolte datée d'après l'arrachage de `planche` contredit-elle cet arrachage ? Non, si elle a pu venir
 * d'une autre de ses planches, pas encore arrachée ce jour-là (la récolte se note sur toute la série).
 */
const contredit = (r: Note, planche: string, arracheeLe: DateCalendaire, { arrachages }: NotesDeSerie): boolean =>
  r.date > arracheeLe && viseOuToutes(r, planche) && !r.planches.some((autre) => !arrachages.some((a) => a.date < r.date && vise(a, autre)));

interface Rangee {
  readonly du: DateCalendaire | null;
  readonly au: DateCalendaire | null;
  /** L'arrachage noté pour cette planche, même douteux. */
  readonly arrachage: Note | null;
  readonly doute: boolean;
}

/** Ce que les saisies en vigueur disent d'une occupation. `rangee` : sa mise en place déjà rangée, à garder ; null : tout vient des saisies. */
function ranger({ emplacementId: planche, prevuDu }: OccupationARanger, notes: NotesDeSerie, rangee: DateCalendaire | null): Rangee {
  const { poses, arrachages, recoltes } = notes;
  const sienne = rangee ?? premiere(poses, (n) => viseOuToutes(n, planche));
  const recolte = premiere(recoltes, (n) => viseOuToutes(n, planche));
  const auPlusTard = (d: DateCalendaire): DateCalendaire => (d < prevuDu ? d : prevuDu);
  const debut = sienne ?? premiere(poses, () => true) ?? (recolte === null ? null : auPlusTard(recolte));

  const vises = arrachages.filter((n) => vise(n, planche) && (sienne === null || n.date >= sienne));
  const sur = premiereNote(vises, (n) => !recoltes.some((r) => contredit(r, planche, n.date, notes)));
  if (sur === null) return { du: debut, au: null, arrachage: premiereNote(arrachages, (n) => vise(n, planche)), doute: arrachages.some((n) => viseOuToutes(n, planche)) };
  return { du: debut !== null && debut <= sur.date ? debut : auPlusTard(sur.date), au: sur.date, arrachage: sur, doute: false };
}

/** Ce que `datesARanger` regarde d'une occupation. */
export type OccupationARanger = Pick<Occupation, 'id' | 'fermeId' | 'emplacementId' | 'occupant' | 'prevuDu' | 'supprimeLe'>;
export interface DatesRangees {
  readonly du: DateCalendaire | null;
  readonly au: DateCalendaire | null;
}

/**
 * Ce qu'il faut ranger dans `reel_du` et `reel_au`, par occupation. `journal` : TOUTES les saisies des séries
 * concernées, corrections et annulations comprises. Absente du résultat : à laisser telle quelle.
 */
export function datesARanger(occupations: readonly OccupationARanger[], journal: readonly SaisieDeCulture[]): ReadonlyMap<string, DatesRangees> {
  const rangees = new Map<string, DatesRangees>();
  for (const [id, { du, au }] of rangerTout(occupations, journal)) rangees.set(id, { du, au });
  return rangees;
}

const RIEN: NotesDeSerie = { poses: [], arrachages: [], recoltes: [] };

function rangerTout<O extends OccupationARanger>(occupations: readonly O[], journal: readonly SaisieDeCulture[], dejaRangee: (o: O) => DateCalendaire | null = () => null): ReadonlyMap<string, Rangee> {
  const rangees = new Map<string, Rangee>();
  // Une saisie annulée compte ici : elle a pu ranger une date, qui doit repartir. La pépinière n'occupe rien.
  const saisies = new Set(journal.flatMap((s) => (s.type === 'recolte' || (s.etape !== null && s.etape !== 'semis_pepiniere') ? [`${s.fermeId}|${s.serieId}`] : [])));
  if (saisies.size === 0) return rangees;
  const notes = notesParSerie(journal);
  for (const o of occupations) {
    if (o.occupant.sorte !== 'serie' || o.supprimeLe !== null || !saisies.has(`${o.fermeId}|${o.occupant.serieId}`)) continue;
    rangees.set(o.id, ranger(o, notes.get(o.fermeId)?.get(o.occupant.serieId) ?? RIEN, dejaRangee(o)));
  }
  return rangees;
}

/** L'arrachage noté d'une planche, pour l'expliquer, le corriger ou l'annuler ; `doute` : il ne libère rien. `journal` : celui de la série. */
export function arrachageDePlanche(o: OccupationARanger, journal: readonly SaisieDeCulture[]): { readonly id: string | null; readonly date: string | null; readonly doute: boolean } {
  const r = rangerTout([o], journal).get(o.id);
  return { id: r?.arrachage?.id ?? null, date: r?.arrachage?.date ?? null, doute: r?.doute === true };
}

/** Ce que le journal dit d'une culture sur sa planche, pour savoir quoi proposer quand elle semble finie. */
export interface SuiviDeCulture {
  /** Une mise en place, une récolte ou un arrachage en vigueur, quelque part dans la série : elle a existé. */
  readonly plantee: boolean;
  readonly derniereRecolte: DateCalendaire | null;
  /** Arrachage noté, sans doute : la planche se libère ce jour-là. */
  readonly arracheeLe: DateCalendaire | null;
}

/** Par occupation de série. `journal` : toutes les saisies de ces séries. */
export function suiviDesCultures(occupations: readonly OccupationARanger[], journal: readonly SaisieDeCulture[]): ReadonlyMap<string, SuiviDeCulture> {
  const notes = notesParSerie(journal);
  return new Map(
    occupations.map((o) => {
      const n = (o.occupant.sorte === 'serie' ? notes.get(o.fermeId)?.get(o.occupant.serieId) : undefined) ?? RIEN;
      const derniereRecolte = n.recoltes.reduce<DateCalendaire | null>((max, r) => (viseOuToutes(r, o.emplacementId) && (max === null || r.date > max) ? r.date : max), null);
      return [o.id, { plantee: n.poses.length + n.recoltes.length + n.arrachages.length > 0, derniereRecolte, arracheeLe: ranger(o, n, null).au }] as const;
    }),
  );
}

/** Une occupation d'après ses colonnes : sa période, et le doute qui reste avant de regarder ce qui l'a suivie. */
interface Lue extends PeriodeOccupation {
  readonly occupation: Occupation;
  /** Une mise en place ou une récolte dit qu'elle a vraiment poussé là. */
  readonly enTerre: boolean;
  readonly doute: boolean;
}

/** `rangee` : ce que le journal vient de dire d'une occupation de série. */
function lireOccupation(o: Occupation, rangee: Rangee | undefined, aujourdhui: string, close: boolean): Lue {
  const lue: Occupation = rangee === undefined ? o : { ...o, reel: rangee.du === null ? null : { du: rangee.du, au: rangee.au }, ...(rangee.arrachage === null || rangee.doute ? {} : { arrachageId: rangee.arrachage.id }) };
  const { reel } = lue;
  const { du, au } = periodeOccupation(lue);
  if (reel?.au != null) return { occupation: { ...lue, arracheeLe: reel.au }, enTerre: true, doute: false, du, au };
  // La fin reculée se lit dans `reel`, comme les autres : qui lit l'occupation n'a pas à refaire le calcul.
  const occupation: Occupation = reel !== null && au !== null && au !== lue.prevuAu ? { ...lue, reel: { du: reel.du, au } } : lue;
  return { occupation, enTerre: reel !== null, doute: !close && (rangee?.doute === true || (au !== null && au <= aujourdhui)), du, au };
}

/** Ce que prend une occupation, en centimètres ou en pains. */
const prise = ({ place }: Occupation): number => (place.unite === 'longueur' ? centimetres(place.longueurM) : place.nombrePlaces);

/** Les deux cultures ne peuvent pas être ensemble sur la planche. */
function incompatibles(a: Occupation, b: Occupation, emplacement: Emplacement | undefined): boolean {
  if (a.place.unite !== b.place.unite) return false;
  if (a.place.unite === 'longueur' && a.positionM !== null && b.positionM !== null) {
    const [debutA, debutB] = [centimetres(a.positionM), centimetres(b.positionM)];
    return debutA < debutB + prise(b) && debutB < debutA + prise(a);
  }
  if (emplacement === undefined) return true;
  if ((emplacement.sorte === 'gouttiere') !== (a.place.unite === 'places')) return false;
  return prise(a) + prise(b) > (emplacement.sorte === 'gouttiere' ? emplacement.nombrePains : centimetres(emplacement.longueurM));
}

/** `s` a-t-elle pris la suite de `p` sur la planche ? Notée en place après elle ; ou, d'après le plan, venue après sa fin et finie à son tour, si rien n'est noté sur aucune des deux : une culture seulement prévue ne prouve pas le départ d'une culture vraiment plantée. */
function succede(s: Lue, p: Lue, aujourdhui: string, emplacement: Emplacement | undefined): boolean {
  if (s === p || s.du > aujourdhui || s.occupation.supprimeLe !== null) return false;
  const certaine = s.enTerre || s.occupation.occupant.sorte !== 'serie';
  const apres = certaine ? s.du > p.du : !p.enTerre && s.au !== null && s.au <= aujourdhui && p.au !== null && s.du >= p.au;
  return apres && incompatibles(s.occupation, p.occupation, emplacement);
}

export function occupationsReelles({ occupations, journal = [], aujourdhui, closes, emplacements }: DemandeOccupationsReelles): readonly Occupation[] {
  // Une date déjà rangée prime : le journal ne sert ici qu'à ce qui n'en porte pas.
  const rangees = rangerTout(
    occupations.filter((o) => o.reel?.au == null),
    journal,
    (o) => o.reel?.du ?? null,
  );
  const parPlanche = new Map<string, Lue[]>();
  const lues = occupations.map((o): Lue => {
    const l: Lue = o.occupant.sorte === 'serie' ? lireOccupation(o, rangees.get(o.id), aujourdhui, closes?.has(o.occupant.serieId) === true) : { occupation: o, enTerre: true, doute: false, ...periodeOccupation(o) };
    const siennes = parPlanche.get(o.emplacementId);
    if (siennes === undefined) parPlanche.set(o.emplacementId, [l]);
    else siennes.push(l);
    return l;
  });
  const parId = new Map<string, Emplacement>();
  for (const e of emplacements ?? []) parId.set(e.id, e);
  return lues.map((l) => {
    const { occupation: o, du, au } = l;
    if (!l.doute) return o;
    // La première suite notée en place donne la date, si elle vient avant la fin.
    let suivie = false;
    let suite: DateCalendaire | null = null;
    for (const s of parPlanche.get(o.emplacementId) ?? []) {
      if (!succede(s, l, aujourdhui, parId.get(o.emplacementId))) continue;
      suivie = true;
      if (s.enTerre && s.occupation.occupant.sorte === 'serie' && (suite === null || s.du < suite)) suite = s.du;
    }
    if (!suivie) return { ...o, aVerifier: true };
    return suite === null || au === null || suite >= au ? o : { ...o, reel: { du, au: suite } };
  });
}

/**
 * Une occupation à vérifier, finie d'après ce qu'on sait, pèse-t-elle sur la période ? Elle n'y est pas
 * comptée ; la place qu'elle laisse est annoncée avec cette réserve.
 */
export function peutEtreEncoreLa(o: Occupation, periode: { readonly du: string; readonly au: string }): boolean {
  if (o.aVerifier !== true || o.supprimeLe !== null) return false;
  const { du, au } = periodeOccupation(o);
  return au !== null && au <= periode.du && du <= periode.au;
}

/** Séries terminées ou abandonnées, d'après leur statut : plus rien d'elles en terre. */
export const serieClose = (statut: unknown): boolean => statut === 'terminee' || statut === 'abandonnee';

/** Planches d'une série encore à arracher ; `listes` : les planches de chaque arrachage en vigueur. Une saisie sans planche vaut pour toutes. */
export function resteAArracher(planches: readonly string[], listes: readonly (readonly string[])[]): readonly string[] {
  if (listes.some((l) => l.length === 0)) return [];
  const faites = new Set(listes.flat().map((id) => id.toLowerCase()));
  return planches.filter((id) => !faites.has(id.toLowerCase()));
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
