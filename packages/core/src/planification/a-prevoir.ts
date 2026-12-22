/**
 * T120 — « À prévoir » : les semis et plantations d'une période, avec leurs quantités, et le total
 * par culture et variété. Les quantités viennent de `besoinsSerie` (T05) : entiers, chaque série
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
  /** Plants à mettre en place, marge comprise. */
  readonly plants?: number;
  /** `'quantite'` : rien ne se calcule pour cette série. */
  readonly manque: 'quantite' | null;
}

export interface TotalAPrevoir {
  readonly especeId: Id<'Espece'>;
  readonly varieteId: Id<'Variete'> | null;
  readonly graines?: number;
  readonly poidsDg?: number;
  readonly plants?: number;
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

type Unite = 'graines' | 'poidsDg' | 'plants';
type Quantites = Partial<Record<Unite, number>>;

/** Les unités que chaque sorte d'opération doit donner : une absente rend le total incomplet. */
const UNITES: Readonly<Record<SorteAPrevoir, readonly Unite[]>> = {
  semis_direct: ['graines', 'poidsDg'],
  semis_pepiniere: ['graines', 'poidsDg'],
  plantation: ['plants'],
};

function semences(b: BesoinsSerie): Quantites {
  return {
    ...('graines' in b ? { graines: b.graines } : {}),
    // La clé est absente sans poids de mille graines.
    ...('poidsDg' in b ? { poidsDg: b.poidsDg } : {}),
  };
}

/** Plants à mettre en place, marge comprise (les mottes préparées pour le plant maison). */
function plantsAPlanter(it: ItineraireBesoins, b: BesoinsSerie): Quantites {
  if (b.mode === 'plant_achete') return { plants: b.plantsACommander };
  if (b.mode === 'plant_maison') return { plants: b.mottesAPlanter * (it.mode === 'plant_maison' ? it.plantsParMotte : 1) };
  return {};
}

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
  readonly incompletes: Set<Id<'Serie'>>;
}

function total(c: Cumul): TotalAPrevoir {
  const sommes: Quantites = {};
  for (const [unite, valeur] of Object.entries(c.sommes) as [Unite, number][]) if (!c.trouees.has(unite)) sommes[unite] = valeur;
  return { especeId: c.especeId, varieteId: c.varieteId, ...sommes, series: c.series.size, incompletes: c.incompletes.size };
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
      const quantites: Quantites = b === null || s.itineraire === null ? {} : sorte === 'plantation' ? plantsAPlanter(s.itineraire, b) : semences(b);
      const manque = Object.keys(quantites).length === 0 ? 'quantite' : null;
      operations.push({ serieId: s.serieId, especeId: s.especeId, varieteId: s.varieteId, sorte, date, semaine: semaineIso(date), ...quantites, manque });

      const cle = `${s.especeId}|${s.varieteId ?? ''}`;
      let c = cumuls.get(cle);
      if (c === undefined) {
        c = { especeId: s.especeId, varieteId: s.varieteId, sommes: {}, trouees: new Set(), series: new Set(), incompletes: new Set() };
        cumuls.set(cle, c);
      }
      if (manque !== null) {
        c.incompletes.add(s.serieId);
        continue;
      }
      c.series.add(s.serieId);
      for (const unite of UNITES[sorte]) {
        const valeur = quantites[unite];
        if (valeur === undefined) c.trouees.add(unite);
        else c.sommes[unite] = (c.sommes[unite] ?? 0) + valeur;
      }
    }
  }
  operations.sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));
  return { operations, totaux: [...cumuls.values()].map(total), incompletes: operations.filter((o) => o.manque !== null), faites };
}
