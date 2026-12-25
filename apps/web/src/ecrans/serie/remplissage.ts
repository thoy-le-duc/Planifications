/**
 * T144 — un nombre de plants réparti sur les planches choisies, pour l'écran : le formulaire d'une série et
 * la dictée. Tout le calcul est dans le cœur (`remplir`) ; ici, la densité saisie et les mots. Pur.
 */
import type { DatesSerie } from '@planif/core';
import { densiteEnPlants, remplir, type DensiteEnPlants, type ManqueDensite, type PlantsNotes } from '@planif/core/remplissage';
import type { OccupationLue, PlancheLue } from './calculs.ts';

/** Ce que l'itinéraire ne dit pas et qui a été saisi : sert au calcul, jamais écrit dans la série. */
export interface DensiteSaisie {
  readonly rangs?: number | null;
  readonly ecartementCm?: number | null;
  readonly plantsParPain?: number | null;
}

export type SorteBande = 'pris' | 'nouveau' | 'libre';
export interface TrancheBande {
  readonly sorte: SorteBande;
  readonly de: number;
  readonly a: number;
}

export interface ApercuPlanche {
  readonly id: string;
  readonly code: string;
  readonly nomZone: string;
  readonly unite: 'cm' | 'pains';
  readonly plants: number;
  readonly quantite: number;
  /** Libre et assez long pour un plant de plus. */
  readonly libre: number;
  /** Trop court pour un plant. */
  readonly perdu: number;
  readonly capacite: number;
  readonly bande: readonly TrancheBande[];
  /** Une culture en place n'a pas sa position notée : elle est supposée au début de la planche. */
  readonly supposee: boolean;
  /** 'ecartee' : de la mauvaise sorte, ou hors service à ces dates ; 'pleine' : aucune place avant même de remplir. */
  readonly etat: 'ouverte' | 'pleine' | 'ecartee';
}

export interface PlacePlants {
  readonly id: string;
  /** Mètres, ou pains sur une gouttière. */
  readonly quantite: number;
  readonly positionM: number | null;
}

export interface RemplissageCalcule {
  readonly manque: readonly ManqueDensite[];
  readonly places: readonly PlacePlants[];
  readonly planches: readonly ApercuPlanche[];
  readonly plants: number;
  readonly manquants: number;
}

const complete = (saisie: DensiteSaisie, parametres: unknown): DensiteEnPlants | readonly ManqueDensite[] => {
  const lue = densiteEnPlants(parametres);
  if (lue.facon !== 'manque') return lue;
  const reste = lue.manque.filter((m) => (m === 'rangs' ? saisie.rangs : m === 'ecartement' ? saisie.ecartementCm : saisie.plantsParPain) == null);
  if (reste.length > 0) return reste;
  if (lue.manque.includes('plants_par_pain')) return { facon: 'pains', plantsParPain: saisie.plantsParPain ?? 0 };
  // Ce que l'itinéraire dit déjà reste ; seul ce qui manque vient de la saisie.
  const d = ((parametres as { readonly densite?: unknown } | null)?.densite ?? {}) as { readonly rangsParPlanche?: number; readonly ecartementSurRangCm?: number };
  return {
    facon: 'rangs',
    rangs: lue.manque.includes('rangs') ? (saisie.rangs ?? 0) : (d.rangsParPlanche ?? 0),
    ecartementCm: lue.manque.includes('ecartement') ? (saisie.ecartementCm ?? 0) : (d.ecartementSurRangCm ?? 0),
  };
};

/** Ce qui manque pour compter, une fois la saisie prise en compte. */
export function densiteManquante(parametres: unknown, saisie: DensiteSaisie): readonly ManqueDensite[] {
  const d = complete(saisie, parametres);
  return 'facon' in d ? [] : d;
}

/** Les tranches de la planche : ce qui était pris, ce que la nouvelle culture prend, ce qui reste. */
function bandeDe(capacite: number, offerts: readonly { readonly de: number; readonly a: number }[], nouveaux: readonly { readonly de: number; readonly a: number }[]): TrancheBande[] {
  const bande: TrancheBande[] = [];
  const poser = (sorte: SorteBande, de: number, a: number): void => {
    if (a > de) bande.push({ sorte, de, a });
  };
  let bord = 0;
  for (const o of offerts) {
    poser('pris', bord, o.de);
    bord = o.de;
    for (const n of nouveaux) {
      if (n.de < o.de || n.a > o.a) continue;
      poser('libre', bord, n.de);
      poser('nouveau', n.de, n.a);
      bord = n.a;
    }
    poser('libre', bord, o.a);
    bord = o.a;
  }
  poser('pris', bord, capacite);
  return bande;
}

/** `planches` : dans l'ordre du remplissage. `occupationsDe` : tout ce qui occupe une planche, saisies de la même dictée comprises. */
export function calculerRemplissage(
  plants: number,
  densiteSaisie: DensiteSaisie,
  parametres: unknown,
  planches: readonly PlancheLue[],
  occupationsDe: (id: string) => readonly OccupationLue[],
  dates: DatesSerie,
): RemplissageCalcule {
  const densite = complete(densiteSaisie, parametres);
  if (!('facon' in densite)) return { manque: densite, places: [], planches: [], plants: 0, manquants: 0 };
  const r = remplir({
    demandes: [{ cle: '', plants }],
    densite,
    planches: planches.map((p) => ({ emplacement: p.emplacement, occupations: occupationsDe(p.id).map((o) => o.occupation) })),
    periode: { du: dates.miseEnPlace, au: dates.finRecolte },
  });
  const restes = new Map(r.restes.map((x) => [x.emplacementId as string, x]));
  const siens = new Map<string, (typeof r.placements)[number][]>();
  for (const p of r.placements) siens.set(p.emplacementId, [...(siens.get(p.emplacementId) ?? []), p]);
  const unite = densite.facon === 'pains' ? 'pains' : 'cm';
  return {
    manque: [],
    places: r.placements.map((p) => ({ id: p.emplacementId, quantite: p.unite === 'cm' ? p.quantite / 100 : p.quantite, positionM: p.positionCm === null ? null : p.positionCm / 100 })),
    planches: planches.map(({ id, code, nomZone }): ApercuPlanche => {
      const reste = restes.get(id);
      if (reste === undefined) return { id, code, nomZone, unite, plants: 0, quantite: 0, libre: 0, perdu: 0, capacite: 0, bande: [], supposee: false, etat: 'ecartee' };
      const placements = siens.get(id) ?? [];
      // Des pains n'ont pas de place dans la gouttière : ils se montrent après ceux qui sont pris.
      const nouveaux = placements.map((p) => ({ de: p.positionCm ?? reste.offerts[0]?.de ?? 0, a: (p.positionCm ?? reste.offerts[0]?.de ?? 0) + p.quantite }));
      const pleine = reste.offerts.length === 0;
      return {
        id,
        code,
        nomZone,
        unite,
        plants: placements.reduce((n, p) => n + p.plants, 0),
        quantite: placements.reduce((n, p) => n + p.quantite, 0),
        libre: reste.libre - reste.inutilisable,
        perdu: reste.inutilisable,
        capacite: reste.capacite,
        bande: bandeDe(reste.capacite, reste.offerts, nouveaux),
        supposee: reste.supposee && !pleine && unite === 'cm',
        etat: pleine ? 'pleine' : 'ouverte',
      };
    }),
    plants: r.placements.reduce((n, p) => n + p.plants, 0),
    manquants: r.manquants.reduce((n, m) => n + m.plants, 0),
  };
}

/** T144 : ce que la série garde des plants dits ; la densité, seulement ce que l'itinéraire ne disait pas. */
export function plantsANoter(r: RemplissageCalcule, parametres: unknown, saisie: DensiteSaisie): PlantsNotes {
  const manque = densiteManquante(parametres, {});
  return {
    nombre: r.plants + r.manquants,
    sansPlace: r.manquants,
    ...(manque.includes('rangs') && saisie.rangs != null ? { rangs: saisie.rangs } : {}),
    ...(manque.includes('ecartement') && saisie.ecartementCm != null ? { ecartementCm: saisie.ecartementCm } : {}),
    ...(manque.includes('plants_par_pain') && saisie.plantsParPain != null ? { plantsParPain: saisie.plantsParPain } : {}),
  };
}

// ── Les mots ─────────────────────────────────────────────────────────────────────────────────

const NOMBRE = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const pluriel = (n: number, mot: string): string => `${NOMBRE.format(n)} ${mot}${n >= 2 ? 's' : ''}`;

/** « 20,1 m », « 30 cm » ; « 26 pains ». */
export const etendueEnClair = (n: number, unite: 'cm' | 'pains'): string => (unite === 'pains' ? pluriel(n, 'pain') : n < 100 ? `${NOMBRE.format(n)} cm` : `${NOMBRE.format(n / 100)} m`);
/** « 10 m libres », « 1 m libre ». */
export const libreEnClair = (n: number, unite: 'cm' | 'pains'): string => `${etendueEnClair(n, unite)} ${(unite === 'pains' ? n : n < 100 ? n : n / 100) >= 2 ? 'libres' : 'libre'}`;
export const plantsEnClair = (n: number): string => pluriel(n, 'plant');
/** « 40 plants ne rentrent pas ». */
export const manquantsEnClair = (n: number): string => `${plantsEnClair(n)} ne ${n >= 2 ? 'rentrent' : 'rentre'} pas`;

/** Nombre de plants tapé : entier de 1 à 1 000 000, null si le champ est vide, NaN sinon. */
export function lirePlants(saisie: string | undefined): number | null {
  const t = (saisie ?? '').replace(/\s/g, '');
  if (t === '') return null;
  const n = /^\d+$/.test(t) ? Number(t) : Number.NaN;
  return n >= 1 && n <= 1_000_000 ? n : Number.NaN;
}
