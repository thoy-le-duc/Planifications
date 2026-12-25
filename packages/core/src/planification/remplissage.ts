/**
 * T144 — remplir des planches avec un nombre de plants : combien de mètres, où, et ce qui ne rentre pas.
 * La place libre est celle de ./place-libre.ts, la même que pour la voix et la fiche 3D. Pur, en entiers.
 * Contrat : ./remplissage.test.ts.
 */
import { ajouterJours, dateDepuisJourAbsolu, jourAbsolu, type DateCalendaire } from '../dates/index.ts';
import type { Emplacement, Id, Occupation } from '../domaine/index.ts';
import { peutEtreEncoreLa } from './occupations-reelles.ts';
import { morceauxLibres, placeLibre, rangement, enService, type Morceau } from './place-libre.ts';

export { avecDensiteNotee, lirePlantsNotes, noterPlants, reporterPlantsNotes, type PlantsNotes } from './plants-notes.ts';

export type ManqueDensite = 'rangs' | 'ecartement' | 'plants_par_pain';
export type DensiteEnPlants =
  | { readonly facon: 'rangs'; readonly rangs: number; readonly ecartementCm: number }
  | { readonly facon: 'pains'; readonly plantsParPain: number };

const entierPositif = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

/** Rangs et écartement (ou plants par pain) d'un instantané d'itinéraire. Ce qui n'y est pas est dit, jamais deviné. */
export function densiteEnPlants(parametres: unknown): DensiteEnPlants | { readonly facon: 'manque'; readonly manque: readonly ManqueDensite[] } {
  const lue = (parametres as { readonly densite?: unknown } | null | undefined)?.densite;
  const d = (typeof lue === 'object' && lue !== null ? lue : {}) as Readonly<Record<string, unknown>>;
  if (d.facon === 'contenants') {
    const parTrou = d.plantsParTrou ?? 1;
    if (!entierPositif(d.trousParContenant) || !entierPositif(parTrou)) return { facon: 'manque', manque: ['plants_par_pain'] };
    return { facon: 'pains', plantsParPain: d.trousParContenant * parTrou };
  }
  const { rangsParPlanche: rangs, ecartementSurRangCm: ecartementCm } = d;
  const ecartementLu = typeof ecartementCm === 'number' && Number.isFinite(ecartementCm) && ecartementCm > 0;
  if (entierPositif(rangs) && ecartementLu) return { facon: 'rangs', rangs, ecartementCm };
  return { facon: 'manque', manque: [...(entierPositif(rangs) ? [] : (['rangs'] as const)), ...(ecartementLu ? [] : (['ecartement'] as const))] };
}

export interface DemandeRemplissage {
  readonly demandes: readonly { readonly cle: string; readonly plants: number }[];
  readonly densite: DensiteEnPlants;
  /** Dans l'ordre du remplissage. */
  readonly planches: readonly { readonly emplacement: Emplacement; readonly occupations: readonly Occupation[] }[];
  /** `au` : le jour où la culture s'en va, non compris. */
  readonly periode: { readonly du: string; readonly au: string };
}

export interface Placement {
  readonly cle: string;
  readonly emplacementId: Id<'Emplacement'>;
  readonly unite: 'cm' | 'pains';
  /** Null sur une gouttière. */
  readonly positionCm: number | null;
  readonly quantite: number;
  readonly plants: number;
}

export interface ResteDePlanche {
  readonly emplacementId: Id<'Emplacement'>;
  readonly unite: 'cm' | 'pains';
  /** Pas pris une fois les plants placés, tous les jours de la période. */
  readonly libre: number;
  /** Ce qui, dans `libre`, est en morceaux plus courts qu'un écartement. */
  readonly inutilisable: number;
  readonly capacite: number;
  /** Où était la place avant de remplir. */
  readonly offerts: readonly Morceau[];
  /** Une culture présente n'a pas sa place notée : elle est supposée rangée depuis le début. */
  readonly supposee: boolean;
  /** T157 : une culture finie d'après le plan est peut-être encore sur la planche. */
  readonly aVerifier?: true;
}

export interface Remplissage {
  readonly placements: readonly Placement[];
  readonly manquants: readonly { readonly cle: string; readonly plants: number }[];
  /** Une par planche, sauf les écartées. */
  readonly restes: readonly ResteDePlanche[];
  /** De la mauvaise sorte, ou hors service pendant la culture. */
  readonly ecartes: readonly Id<'Emplacement'>[];
}

/** Un écartement décimal (12,5 cm) ne fait ni perdre ni gagner un plant aux erreurs de calcul près. */
const JEU = 1e-6;

/** Une ligne de plants tous les `pas`, `parPas` plants à chaque fois. */
interface Pas {
  readonly pas: number;
  readonly parPas: number;
}
const plantsSur = (longueur: number, { pas, parPas }: Pas): number => Math.floor(longueur / pas + JEU) * parPas;
const longueurPour = (plants: number, { pas, parPas }: Pas): number => Math.ceil(Math.ceil(plants / parPas) * pas - JEU);

export function remplir({ demandes, densite, planches, periode }: DemandeRemplissage): Remplissage {
  const enPains = densite.facon === 'pains';
  const unite = enPains ? 'pains' : 'cm';
  const pas: Pas = enPains ? { pas: 1, parPas: densite.plantsParPain } : { pas: densite.ecartementCm, parPas: densite.rangs };
  // Les règles de la place libre comptent leurs deux bornes ; la fin d'une culture n'est pas comprise.
  const veille = ajouterJours(periode.au as DateCalendaire, -1);
  const jours = { du: periode.du, au: veille < periode.du ? periode.du : veille };

  const aPlacer = demandes.filter((d) => d.plants > 0).map((d) => ({ ...d }));
  const placements: Placement[] = [];
  const restes: ResteDePlanche[] = [];
  const ecartes: Id<'Emplacement'>[] = [];
  for (const { emplacement, occupations } of planches) {
    if ((emplacement.sorte === 'gouttiere') !== enPains || !enService(emplacement, jours)) {
      ecartes.push(emplacement.id);
      continue;
    }
    const { capacite, libres: offerts, supposee } = morceauxLibres(emplacement, occupations, jours);
    let libre = 0;
    let inutilisable = 0;
    for (const { de, a } of offerts) {
      let debut = de;
      for (let d = aPlacer[0]; d !== undefined; d = aPlacer[0]) {
        const plants = Math.min(d.plants, plantsSur(a - debut, pas));
        if (plants === 0) break;
        const quantite = longueurPour(plants, pas);
        placements.push({ cle: d.cle, emplacementId: emplacement.id, unite, positionCm: enPains ? null : debut, quantite, plants });
        debut += quantite;
        d.plants -= plants;
        if (d.plants === 0) aPlacer.shift();
      }
      libre += a - debut;
      if (plantsSur(a - debut, pas) === 0) inutilisable += a - debut;
    }
    restes.push({ emplacementId: emplacement.id, unite, libre, inutilisable, capacite, offerts, supposee, ...(offerts.length > 0 && occupations.some((o) => o.emplacementId === emplacement.id && peutEtreEncoreLa(o, jours)) ? { aVerifier: true as const } : {}) });
  }
  return { placements, manquants: aPlacer.map(({ cle, plants }) => ({ cle, plants })), restes, ecartes };
}

export type MorceauDeBande =
  | { readonly sorte: 'pris'; readonly deCm: number; readonly aCm: number; readonly occupationId: Id<'Occupation'> }
  | { readonly sorte: 'libre'; readonly deCm: number; readonly aCm: number; readonly du: DateCalendaire | null; readonly au: DateCalendaire | null; /** T157 : une culture y est peut-être encore. */ readonly aVerifier?: true };

/**
 * La planche un jour donné, morceau par morceau depuis son début. Un morceau libre l'est depuis la dernière
 * culture qui y a fini, jusqu'à la prochaine qui y commence. Deux cultures superposées comptent chacune en
 * entier (`placeLibre`) : ce qui n'est alors pas sûr d'être libre n'est pas rendu. Vide pour une gouttière, une planche hors
 * service, ou une culture présente dont la place ne se lit pas.
 */
export function bandePlanche(emplacement: Emplacement, occupations: readonly Occupation[], jour: string): readonly MorceauDeBande[] {
  const ceJour = { du: jour, au: jour };
  if (emplacement.sorte === 'gouttiere' || !enService(emplacement, ceJour) || placeLibre(emplacement, occupations, ceJour).inconnue !== undefined) return [];
  const { capacite, libres } = morceauxLibres(emplacement, occupations, ceJour);
  const n = jourAbsolu(jour as DateCalendaire);
  const rangees = rangement(emplacement, occupations);
  const presents = rangees.filter((r) => r.debut <= n && r.fin > n).flatMap((r) => r.morceaux.map((m) => ({ ...m, occupationId: r.id })));
  // Sa place supposée ne suffit pas à dire quel morceau elle tient : tous sont alors à vérifier.
  const encore = new Set(occupations.filter((o) => peutEtreEncoreLa(o, ceJour)).map((o) => o.id));
  const douteuses = encore.size === 0 ? [] : rangees.filter((r) => encore.has(r.id));
  const bande: MorceauDeBande[] = [];
  const libre = (deCm: number, fin: number): void => {
    const aCm = libres.find((m) => m.de === deCm)?.a ?? deCm;
    if (fin <= deCm || aCm <= deCm) return;
    const siennes = rangees.filter((r) => r.morceaux.some((m) => m.de < aCm && m.a > deCm));
    const fins = siennes.flatMap((r) => (r.fin <= n ? [r.fin] : []));
    const debuts = siennes.flatMap((r) => (r.debut > n ? [r.debut] : []));
    bande.push({ sorte: 'libre', deCm, aCm, du: fins.length === 0 ? null : dateDepuisJourAbsolu(Math.max(...fins)), au: debuts.length === 0 ? null : dateDepuisJourAbsolu(Math.min(...debuts)), ...(douteuses.some((r) => !r.notee || siennes.includes(r)) ? { aVerifier: true as const } : {}) });
  };
  let bord = 0;
  for (const m of presents.sort((x, y) => x.de - y.de || y.a - x.a)) {
    libre(bord, m.de);
    // Deux cultures superposées : la seconde ne montre que ce qui dépasse.
    const deCm = Math.max(bord, m.de);
    if (m.a > deCm) bande.push({ sorte: 'pris', deCm, aCm: m.a, occupationId: m.occupationId });
    bord = Math.max(bord, m.a);
  }
  libre(bord, capacite);
  return bande;
}
