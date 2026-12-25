/**
 * T152 — déclarer des planches en gouttière (hors-sol) sans rien perdre : les occupations en cours et à
 * venir, comptées en mètres, deviennent des pains entiers ; les passées gardent leurs mètres. Pur : ni
 * base, ni réseau, ni horloge. Contrat : ./hors-sol.test.ts.
 */
import { jourAbsolu } from '../dates/index.ts';
import type { DateCalendaire } from '../dates/index.ts';
import { BORNES_CONTENANTS, painsParDefaut } from '../domaine/densite.ts';
import type { Emplacement, Occupation } from '../domaine/index.ts';
import { centimetres, debutCertain, periodeOccupation, type OccupationDatee } from '../planification/occupations.ts';

export interface DeclarationHorsSol {
  /** Planches, rangs, ou gouttières déjà en défaut. */
  readonly emplacements: readonly Emplacement[];
  /** Pains choisis, par id d'emplacement. */
  readonly pains: Readonly<Record<string, number>>;
  /** Toutes les occupations de ces emplacements. */
  readonly occupations: readonly Occupation[];
  /** 'AAAA-MM-JJ'. */
  readonly aujourdhui: string;
}

export type DeclarationPreparee =
  | {
      readonly ok: true;
      readonly emplacements: readonly { readonly id: string; readonly nombrePains: number }[];
      readonly occupations: readonly { readonly id: string; readonly nombrePlaces: number }[];
    }
  | { readonly ok: false; readonly message: string };

/** En cours ou à venir : non supprimée, et sa période effective (réel compris) finit après aujourd'hui. */
export function occupationACourir(o: OccupationDatee & Pick<Occupation, 'supprimeLe'>, aujourdhui: string): boolean {
  const { au } = periodeOccupation(o);
  return o.supprimeLe === null && (au === null || au > aujourdhui);
}

/** Ce qu'une occupation prend sur la planche, avant puis après conversion. */
interface Part {
  readonly id: string;
  readonly debut: number;
  readonly fin: number;
  /** Centimètres ; null : déjà en pains, rien à convertir. */
  readonly cm: number | null;
  /** Ce que l'arrondi inférieur laisse de côté, en `longueur`-ièmes de pain. */
  readonly reste: number;
  places: number;
}

const jour = (d: DateCalendaire | null): number => (d === null ? Number.POSITIVE_INFINITY : jourAbsolu(d));

/** La plus grande somme de `valeur` prise le même jour, parmi les jours où une part de `parts` commence, dans [debut, fin[. */
function maximum(parts: readonly Part[], valeur: (p: Part) => number, debut = Number.NEGATIVE_INFINITY, fin = Number.POSITIVE_INFINITY): number {
  const sommeLe = (j: number): number => parts.reduce((s, p) => (p.debut <= j && j < p.fin ? s + valeur(p) : s), 0);
  const jours = [debut, ...parts.map((p) => p.debut)].filter((j) => Number.isFinite(j) && debut <= j && j < fin);
  return Math.max(0, ...jours.map(sommeLe));
}

/** Les pains de chaque occupation à convertir d'une planche ; ou pourquoi c'est impossible. */
function convertir(e: Emplacement, pains: number, occupations: readonly Occupation[]): readonly { readonly id: string; readonly nombrePlaces: number }[] | string {
  const enMetres = occupations.filter((o) => o.place.unite === 'longueur');
  if (enMetres.length === 0) return [];
  if (enMetres.some((o) => o.occupant.sorte === 'couverture')) {
    return `${e.code} est sous une bâche ou une couverture en ce moment : elle ne se déclare hors-sol qu’une fois découverte.`;
  }
  const longueur = centimetres(e.longueurM);
  if (!(longueur > 0)) return `La longueur de ${e.code} n’est pas renseignée : corrigez-la d’abord.`;
  const parts = occupations.map((o): Part => {
    const commun = { id: o.id, debut: jour(debutCertain(o)), fin: jour(periodeOccupation(o).au) };
    if (o.place.unite === 'places') return { ...commun, cm: null, reste: 0, places: o.place.nombrePlaces };
    // Entiers d'un bout à l'autre : centimètres × pains, divisés par la longueur.
    const cm = centimetres(o.place.longueurM);
    const plein = Math.floor((cm * pains) / longueur);
    return { ...commun, cm, reste: plein === 0 ? 0 : (cm * pains) % longueur, places: Math.max(1, plein) };
  });
  if (maximum(parts, (p) => p.cm ?? 0) > longueur) {
    return `${e.code} porte déjà plus de cultures qu’elle n’a de longueur : corrigez les séries qui se gênent, puis recommencez.`;
  }
  if (maximum(parts, (p) => p.places) > pains) {
    return `Pas assez de pains sur ${e.code} pour les cultures qui y sont en même temps : ajoutez des pains.`;
  }
  // Les plus près du pain suivant d'abord ; jamais un pain de plus que la gouttière n'en a.
  for (const p of parts.filter((x) => x.reste > 0).sort((a, b) => b.reste - a.reste)) {
    if (maximum(parts, (x) => x.places, p.debut, p.fin) < pains) p.places += 1;
  }
  return parts.flatMap((p) => (p.cm === null ? [] : [{ id: p.id, nombrePlaces: p.places }]));
}

/**
 * Les planches déclarées (avec leurs pains) et les occupations à compter en pains : `longueur_m` et
 * `position_m` s'effacent. Au moindre cas impossible, rien : la phrase dit quelle planche et pourquoi.
 */
export function preparerDeclarationHorsSol({ emplacements, pains, occupations, aujourdhui }: DeclarationHorsSol): DeclarationPreparee {
  const planches: { id: string; nombrePains: number }[] = [];
  const converties: { id: string; nombrePlaces: number }[] = [];
  for (const e of emplacements) {
    const n = pains[e.id] ?? Number.NaN;
    if (!Number.isSafeInteger(n) || n < 1 || n > BORNES_CONTENANTS.painsMax) {
      return { ok: false, message: `Le nombre de pains de ${e.code} est un nombre entier, 1 au moins.` };
    }
    const r = convertir(e, n, occupations.filter((o) => o.emplacementId === e.id && occupationACourir(o, aujourdhui)));
    if (typeof r === 'string') return { ok: false, message: r };
    planches.push({ id: e.id, nombrePains: n });
    converties.push(...r);
  }
  return { ok: true, emplacements: planches, occupations: converties };
}

// ── Le chemin inverse : une gouttière cultivée redevient une planche ─────────────────────────

export interface MetresConnus {
  readonly longueurM: number;
  readonly positionM: number | null;
}

export interface RetourEnPlanche {
  /** Gouttières à rendre planches, ou planches déjà cultivées en pains. */
  readonly emplacements: readonly Emplacement[];
  /** Les mètres d'avant la déclaration, par id d'occupation, quand ils sont connus et que ses pains n'ont pas changé. */
  readonly metresConnus: Readonly<Record<string, MetresConnus>>;
  readonly occupations: readonly Occupation[];
  readonly aujourdhui: string;
}

export type RetourPrepare = { readonly ok: true; readonly occupations: readonly { readonly id: string; readonly longueurM: number; readonly positionM: number | null }[] } | { readonly ok: false; readonly message: string };

/** Pains → mètres, en cours et à venir ; les passées restent en pains. Contrat : ./retour.test.ts. */
export function preparerRetourEnPlanche({ emplacements, metresConnus, occupations, aujourdhui }: RetourEnPlanche): RetourPrepare {
  const rendues: { id: string; longueurM: number; positionM: number | null }[] = [];
  for (const e of emplacements) {
    const longueur = centimetres(e.longueurM);
    const siennes = occupations.filter((o) => o.emplacementId === e.id && occupationACourir(o, aujourdhui));
    const parts = siennes.map((o): Part => {
      const commun = { id: o.id, debut: jour(debutCertain(o)), fin: jour(periodeOccupation(o).au), reste: 0 };
      return o.place.unite === 'places' ? { ...commun, cm: null, places: o.place.nombrePlaces } : { ...commun, cm: centimetres(o.place.longueurM), places: 0 };
    });
    const portes = maximum(parts, (p) => p.places);
    const pains = e.sorte === 'gouttiere' ? e.nombrePains : Math.max(painsParDefaut(e.longueurM), portes);
    if (!(longueur > 0) || portes > pains) return { ok: false, message: `${e.code} porte plus de cultures qu’elle n’a de pains : corrigez les séries qui se gênent, puis recommencez.` };
    const enCm = (connus: boolean): Part[] =>
      parts.map((p) => {
        const connue = connus ? metresConnus[p.id]?.longueurM : undefined;
        return { ...p, cm: p.cm ?? (connue === undefined ? Math.max(1, Math.floor((p.places * longueur) / pains)) : centimetres(connue)) };
      });
    let [converties, repris] = [enCm(true), true];
    if (maximum(converties, (p) => p.cm ?? 0) > longueur) [converties, repris] = [enCm(false), false];
    if (maximum(converties, (p) => p.cm ?? 0) > longueur) return { ok: false, message: `${e.code} n’est pas assez longue pour les cultures qui y sont en même temps.` };
    rendues.push(...converties.filter((p) => p.places > 0).map((p) => ({ id: p.id, longueurM: (p.cm ?? 0) / 100, positionM: repris ? (metresConnus[p.id]?.positionM ?? null) : null })));
  }
  return { ok: true, occupations: rendues };
}

/** Planches et rangs cultivés en pains : une occupation en cours ou à venir s'y lirait « 0 m ». */
export function planchesEnPains(emplacements: readonly Emplacement[], occupations: readonly Occupation[], aujourdhui: string): readonly string[] {
  const enPains = new Set<string>(occupations.filter((o) => o.place.unite === 'places' && occupationACourir(o, aujourdhui)).map((o) => o.emplacementId));
  return emplacements.filter((e) => e.sorte !== 'gouttiere' && enPains.has(e.id)).map((e) => e.id);
}

/** Règle 5 : les gouttières cultivées sans places (une occupation en cours ou à venir encore en mètres). */
export function gouttieresSansPlaces(emplacements: readonly Emplacement[], occupations: readonly Occupation[], aujourdhui: string): readonly string[] {
  const enDefaut = new Set<string>(occupations.filter((o) => o.place.unite === 'longueur' && occupationACourir(o, aujourdhui)).map((o) => o.emplacementId));
  return emplacements.filter((e) => e.sorte === 'gouttiere' && enDefaut.has(e.id)).map((e) => e.id);
}
