/**
 * T120 — « À prévoir » : les semis et plantations d'une période, avec leurs quantités, et le total
 * par culture et variété. Plants achetés et mottes élevées ici restent séparés. Les quantités viennent de `besoinsSerie` (T05) : entiers, chaque série
 * arrondie comme au formulaire, puis additionnée telle quelle. Grammes (en dixièmes), graines et
 * plants sont des totaux distincts. Une série dont une donnée manque est listée à part et n'est
 * jamais comptée zéro ; un total qui serait incomplet dans une unité n'est pas donné.
 */
import { semaineIso } from '../dates/index.ts';
import type { DateCalendaire, SemaineIso } from '../dates/index.ts';
import type { Id, ModeItineraire } from '../domaine/index.ts';
import { besoinsSerie, type BesoinsSerie, type ItineraireBesoins } from './besoins.ts';

export type SorteAPrevoir = 'semis_direct' | 'semis_pepiniere' | 'plantation';

export interface SerieAPrevoir {
  readonly serieId: Id<'Serie'>;
  readonly especeId: Id<'Espece'>;
  readonly varieteId: Id<'Variete'> | null;
  /** `null` : itinéraire illisible. */
  readonly mode: ModeItineraire | null;
  /** `null` : densité incomplète, les quantités ne se calculent pas. */
  readonly itineraire: ItineraireBesoins | null;
  /** Étendue de la série : centimètres de planche, ou nombre de contenants (T51). */
  readonly etendue: number;
  /** Semis en pépinière prévu ; `null` hors plant maison. */
  readonly semisPepiniere: DateCalendaire | null;
  /** Semis direct ou plantation prévus. */
  readonly miseEnPlace: DateCalendaire | null;
  /** Étapes déjà réalisées : plus à prévoir. */
  readonly faites: ReadonlySet<SorteAPrevoir>;
}

export type OriginePlants = 'achat' | 'maison';

export interface OperationAPrevoir {
  readonly serieId: Id<'Serie'>;
  readonly especeId: Id<'Espece'>;
  readonly varieteId: Id<'Variete'> | null;
  readonly sorte: SorteAPrevoir;
  readonly date: DateCalendaire;
  readonly semaine: SemaineIso;
  /** Semences à semer. */
  readonly graines?: number;
  /** Poids des semences en dixièmes de gramme ; absent sans poids de mille graines. */
  readonly poidsDg?: number;
  /** Plantation : plants achetés ou élevés ici ; `null` : l'itinéraire ne le dit pas. */
  readonly origine?: OriginePlants | null;
  /** Plants à acheter, marge comprise. */
  readonly plantsAAcheter?: number;
  /** Mottes élevées ici à planter, marge comprise : jamais additionnées aux plants achetés. */
  readonly mottesAPlanter?: number;
  /** Semaine du semis en pépinière des mottes à planter. */
  readonly semisLe?: SemaineIso;
  /** `'quantite'` : rien ne se calcule pour cette série. */
  readonly manque: 'quantite' | null;
}

export interface TotalAPrevoir {
  readonly especeId: Id<'Espece'>;
  readonly varieteId: Id<'Variete'> | null;
  readonly graines?: number;
  readonly poidsDg?: number;
  readonly plantsAAcheter?: number;
  readonly mottesAPlanter?: number;
  /** Semaines de semis en pépinière des plants maison à planter, dans l'ordre. */
  readonly semisMaison?: readonly SemaineIso[];
  /** Séries comptées dans les totaux. */
  readonly series: number;
  /** Séries de la période laissées de côté (donnée manquante). */
  readonly incompletes: number;
}

export interface APrevoir {
  /** Opérations de la période, par date. */
  readonly operations: readonly OperationAPrevoir[];
  readonly totaux: readonly TotalAPrevoir[];
  /** Les opérations de `operations` sans quantité. */
  readonly incompletes: readonly OperationAPrevoir[];
  /** Opérations de la période déjà réalisées (hors liste). */
  readonly faites: number;
}

type Unite = 'graines' | 'poidsDg' | 'plantsAAcheter' | 'mottesAPlanter';
type Quantites = Partial<Record<Unite, number>>;

/** Les unités qu'une opération doit donner : une absente rend le total incomplet. */
function unites(sorte: SorteAPrevoir, origine: OriginePlants | null): readonly Unite[] {
  if (sorte !== 'plantation') return ['graines', 'poidsDg'];
  return origine === 'achat' ? ['plantsAAcheter'] : ['mottesAPlanter'];
}

function semences(b: BesoinsSerie): Quantites {
  return {
    ...('graines' in b ? { graines: b.graines } : {}),
    // La clé est absente sans poids de mille graines.
    ...('poidsDg' in b ? { poidsDg: b.poidsDg } : {}),
  };
}

/** Ce qu'il y a à planter, marge comprise, comme la fiche d'une planche le dit (T05). */
function aPlanter(b: BesoinsSerie): Quantites {
  if (b.mode === 'plant_achete') return { plantsAAcheter: b.plantsACommander };
  if (b.mode === 'plant_maison') return { mottesAPlanter: b.mottesAPlanter };
  return {};
}

const origineDe = (mode: ModeItineraire | null): OriginePlants | null => (mode === 'plant_achete' ? 'achat' : mode === 'plant_maison' ? 'maison' : null);

/** Les besoins de la série, ou `null` si une donnée manque. */
function besoinsDe(s: SerieAPrevoir): BesoinsSerie | null {
  if (s.itineraire === null || !(s.etendue > 0)) return null;
  try {
    return besoinsSerie(s.itineraire, s.etendue);
  } catch {
    return null;
  }
}

function etapes(s: SerieAPrevoir): readonly (readonly [SorteAPrevoir, DateCalendaire | null])[] {
  const semisDirect = s.mode === 'semis_direct';
  return [
    ['semis_pepiniere', semisDirect ? null : s.semisPepiniere],
    [semisDirect ? 'semis_direct' : 'plantation', s.miseEnPlace],
  ];
}

interface Cumul {
  readonly especeId: Id<'Espece'>;
  readonly varieteId: Id<'Variete'> | null;
  readonly sommes: Quantites;
  /** Unités pour lesquelles une opération comptée ne donne rien : le total serait trop faible. */
  readonly trouees: Set<Unite>;
  readonly series: Set<Id<'Serie'>>;
  /** Semaines de semis des plants maison, par 'année-semaine'. */
  readonly semisMaison: Map<string, SemaineIso>;
  readonly incompletes: Set<Id<'Serie'>>;
}

function total(c: Cumul): TotalAPrevoir {
  const sommes: Quantites = {};
  for (const [unite, valeur] of Object.entries(c.sommes) as [Unite, number][]) if (!c.trouees.has(unite)) sommes[unite] = valeur;
  const semis = [...c.semisMaison].sort(([a], [b]) => a.localeCompare(b)).map(([, s]) => s);
  return { especeId: c.especeId, varieteId: c.varieteId, ...sommes, ...(semis.length === 0 ? {} : { semisMaison: semis }), series: c.series.size, incompletes: c.incompletes.size };
}

/** Les semis et plantations prévus du `du` au `au` compris. */
export function aPrevoir(series: readonly SerieAPrevoir[], { du, au }: { readonly du: DateCalendaire; readonly au: DateCalendaire }): APrevoir {
  const operations: OperationAPrevoir[] = [];
  const cumuls = new Map<string, Cumul>();
  let faites = 0;
  for (const s of series) {
    const b = besoinsDe(s);
    for (const [sorte, date] of etapes(s)) {
      if (date === null || date < du || date > au) continue;
      if (s.faites.has(sorte)) {
        faites += 1;
        continue;
      }
      const quantites: Quantites = b === null ? {} : sorte === 'plantation' ? aPlanter(b) : semences(b);
      const origine = sorte === 'plantation' ? origineDe(s.mode) : null;
      const semisLe = origine === 'maison' && s.semisPepiniere !== null ? semaineIso(s.semisPepiniere) : undefined;
      const manque = Object.keys(quantites).length === 0 ? 'quantite' : null;
      operations.push({ serieId: s.serieId, especeId: s.especeId, varieteId: s.varieteId, sorte, date, semaine: semaineIso(date), ...quantites, ...(sorte === 'plantation' ? { origine } : {}), ...(semisLe === undefined ? {} : { semisLe }), manque });

      const cle = `${s.especeId}|${s.varieteId ?? ''}`;
      let c = cumuls.get(cle);
      if (c === undefined) {
        c = { especeId: s.especeId, varieteId: s.varieteId, sommes: {}, trouees: new Set(), series: new Set(), semisMaison: new Map(), incompletes: new Set() };
        cumuls.set(cle, c);
      }
      if (manque !== null) {
        c.incompletes.add(s.serieId);
        continue;
      }
      c.series.add(s.serieId);
      if (semisLe !== undefined) c.semisMaison.set(`${String(semisLe.annee)}-${String(semisLe.semaine).padStart(2, '0')}`, semisLe);
      for (const unite of unites(sorte, origine)) {
        const valeur = quantites[unite];
        if (valeur === undefined) c.trouees.add(unite);
        else c.sommes[unite] = (c.sommes[unite] ?? 0) + valeur;
      }
    }
  }
  operations.sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));
  return { operations, totaux: [...cumuls.values()].map(total), incompletes: operations.filter((o) => o.manque !== null), faites };
}
