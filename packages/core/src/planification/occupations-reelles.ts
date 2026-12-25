/**
 * T157 — la place suit la vraie vie : la période réelle de chaque occupation, d'après le journal. UNE
 * fonction, pour Planches, la 3D, la voix, MCP, les conflits, la rotation et « Remplir ». Pure : le prévu
 * (`prevuDu`, `prevuAu`) reste, le réel va dans `reel`. Contrat : ./occupations-reelles.test.ts.
 *
 * Séries seulement ; une pérenne finit par sa propre date d'arrachage (T154), une bâche par sa durée.
 *   - Mise en place notée : elle remplace la date prévue. Plus tard que prévu, la fin recule d'autant ; plus
 *     tôt, la fin prévue reste (on n'annonce jamais libre plus tôt que ce que le plan disait).
 *   - Arrachage noté : la planche est libre LE JOUR MÊME (intervalles de T03), sur les seules planches de la
 *     saisie. Noté deux fois pour la même planche (deux téléphones hors ligne) : le premier jour compte.
 *   - `aVerifier`, « peut-être encore occupée » : fin prévue atteinte sans arrachage, récolte datée après
 *     l'arrachage, arrachage sans planche ou daté d'avant la mise en place. Levé quand une autre culture,
 *     qui ne tient pas à côté, a pris la suite sur la planche.
 *   - Cette suite notée en place prouve l'arrachage : une fois sa fin prévue passée, la précédente finit la veille.
 *     Fin prévue encore à venir : les deux se chevauchent, le conflit le dit (planche mal notée, arrachage oublié).
 */
import { ajouterJours, ecartEnJours, estDateValide, type DateCalendaire } from '../dates/index.ts';
import type { Emplacement, EtapeRealisee, Occupation } from '../domaine/index.ts';
import { enVigueurDesTraitements } from '../phyto/index.ts';
import { centimetres, periodeOccupation } from './occupations.ts';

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
  readonly journal: readonly SaisieDeCulture[];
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

interface Lue {
  readonly occupation: Occupation;
  /** Une mise en place ou une récolte dit qu'elle a vraiment poussé là. */
  readonly enTerre: boolean;
  /** Le jour de sa mise en place, noté. */
  readonly posee: DateCalendaire | null;
}

function lireOccupation(o: Occupation, notes: NotesDeSerie | undefined, aujourdhui: string, close: boolean): Lue {
  if (o.reel?.au != null) return { occupation: o, enTerre: true, posee: o.reel.du };
  const planche = o.emplacementId;
  const { poses, arrachages, recoltes }: NotesDeSerie = notes ?? { poses: [], arrachages: [], recoltes: [] };
  const plusTot = (d: DateCalendaire | null): DateCalendaire | null => (d !== null && d < o.prevuDu ? d : null);
  const pose = o.reel?.du ?? premiere(poses, (n) => viseOuToutes(n, planche));
  const recolte = premiere(recoltes, (n) => viseOuToutes(n, planche));
  // Une mise en place notée sur d'autres planches de la série seulement : elle ne peut qu'avancer celle-ci.
  const debut = pose ?? plusTot(premiere(poses, () => true)) ?? (recolte === null ? null : (plusTot(recolte) ?? o.prevuDu));
  const enTerre = pose !== null || recolte !== null;

  const arrachage = premiereNote(arrachages, (n) => vise(n, planche) && (pose === null || n.date >= pose));
  if (arrachage !== null) {
    const arracheeLe = arrachage.date;
    const du = debut !== null && debut <= arracheeLe ? debut : o.prevuDu < arracheeLe ? o.prevuDu : arracheeLe;
    const doute = !close && notes !== undefined && recoltes.some((r) => contredit(r, planche, arracheeLe, notes));
    return { occupation: { ...o, reel: { du, au: arracheeLe }, arracheeLe, arrachageId: arrachage.id, ...(doute ? { aVerifier: true as const } : {}) }, enTerre: true, posee: pose };
  }
  // Une date réelle déjà portée par l'occupation (import) ne déplace pas la fin prévue, elle non plus réécrite.
  const retard = o.reel === null && debut !== null && estDateValide(o.prevuDu) && estDateValide(o.prevuAu) ? ecartEnJours(o.prevuDu, debut) : 0;
  const fin = retard > 0 ? ajouterJours(o.prevuAu, retard) : o.prevuAu;
  const doute = !close && (fin <= aujourdhui || arrachages.some((n) => viseOuToutes(n, planche)));
  if (debut === null && !doute) return { occupation: o, enTerre, posee: pose };
  return { occupation: { ...o, reel: debut === null || o.reel !== null ? o.reel : { du: debut, au: retard > 0 ? fin : null }, ...(doute ? { aVerifier: true as const } : {}) }, enTerre, posee: pose };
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

/** `suivante` a-t-elle pris la suite de `o` sur la planche ? Notée en place après elle ; ou, d'après le plan, venue après sa fin et finie à son tour. */
function succede({ occupation: suivante, enTerre }: Lue, o: Occupation, aujourdhui: string, emplacement: Emplacement | undefined): boolean {
  if (suivante === o || suivante.supprimeLe !== null) return false;
  const [s, p] = [periodeOccupation(suivante), periodeOccupation(o)];
  if (s.du > aujourdhui) return false;
  const certaine = suivante.occupant.sorte !== 'serie' || enTerre;
  const apres = certaine ? s.du > p.du : s.au !== null && s.au <= aujourdhui && p.au !== null && s.du >= p.au;
  return apres && incompatibles(suivante, o, emplacement);
}

export function occupationsReelles({ occupations, journal, aujourdhui, closes, emplacements }: DemandeOccupationsReelles): readonly Occupation[] {
  const notes = notesParSerie(journal);
  const lues = occupations.map((o): Lue => {
    if (o.occupant.sorte !== 'serie') return { occupation: o, enTerre: true, posee: null };
    const { serieId } = o.occupant;
    return lireOccupation(o, notes.get(o.fermeId)?.get(serieId), aujourdhui, closes?.has(serieId) === true);
  });
  if (!lues.some((l) => l.occupation.aVerifier === true)) return lues.map((l) => l.occupation);

  const parPlanche = new Map<string, Lue[]>();
  for (const l of lues) {
    const siennes = parPlanche.get(l.occupation.emplacementId);
    if (siennes === undefined) parPlanche.set(l.occupation.emplacementId, [l]);
    else siennes.push(l);
  }
  const parId = new Map<string, Emplacement>();
  for (const e of emplacements ?? []) parId.set(e.id, e);
  return lues.map(({ occupation: o }) => {
    if (o.aVerifier !== true) return o;
    const suites = parPlanche.get(o.emplacementId)?.filter((l) => succede(l, o, aujourdhui, parId.get(o.emplacementId))) ?? [];
    if (suites.length === 0) return o;
    const sure = { ...o };
    delete (sure as { aVerifier?: true }).aVerifier;
    // Un arrachage noté garde sa date ; sinon, la première suite notée en place la donne, si elle vient avant la fin.
    const { du, au } = periodeOccupation(o);
    const suite = suites.reduce<DateCalendaire | null>((min, { posee }) => (posee !== null && (min === null || posee < min) ? posee : min), null);
    return o.arracheeLe !== undefined || suite === null || au === null || suite >= au ? sure : { ...sure, reel: { du, au: suite } };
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
