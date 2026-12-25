/**
 * T119 — ce que la fiche d'une planche dit à la semaine affichée, tiré du plan de la 2D (les barres,
 * déjà calculées) : aucun calcul agronomique. Pur. Contrat : ./test/contrat-planche.ts.
 */
import { centimetresOfferts, centimetresPris, placeLibreEntiere } from '@planif/core/place-libre';
import type { BarrePlan, LigneEmplacementPlan, Plan } from '../plan/calculs.ts';

export interface CultureFiche {
  readonly occupationId: string;
  readonly serieId: string | null;
  /** T154 : absent : pas une plantation. */
  readonly plantationId?: string;
  readonly libelle: string;
  /** T142 : « plantée en 2019 » pour une culture pérenne. */
  readonly plantee?: string;
  readonly du: string;
  readonly au: string | null;
  readonly etat: 'reel' | 'prevu';
  /** T157 : « peut-être encore occupée ». */
  readonly aVerifier?: true;
  readonly arracheeLe?: string;
}

export interface ContenuFiche {
  readonly code: string;
  readonly zone: string;
  readonly actuelle: CultureFiche | null;
  readonly aussi: readonly CultureFiche[];
  readonly suivante: CultureFiche | null;
  /** T157 : finie d'après ce qui est noté, et peut-être encore là la semaine affichée. */
  readonly encore?: CultureFiche;
}

/** T157 : la culture finie avant le jour `jour` de la saison, et peut-être encore sur la planche. */
const encoreLa = (ligne: LigneEmplacementPlan, jour: number): BarrePlan | undefined => ligne.barres.findLast((b) => b.aVerifier === true && b.finJour <= jour) ?? ligne.encore;

const culture = (b: BarrePlan): CultureFiche => ({ occupationId: b.occupationId, serieId: b.serieId, ...(b.plantationId === null ? {} : { plantationId: b.plantationId }), libelle: b.libelle, ...(b.plantee === undefined ? {} : { plantee: b.plantee }), du: b.du, au: b.au, etat: b.etat, ...(b.aVerifier === undefined ? {} : { aVerifier: b.aVerifier }), ...(b.arracheeLe === undefined ? {} : { arracheeLe: b.arracheeLe }) });

/** La barre qui couvre le plus de jours de la semaine qui commence au jour `debut`. */
function principale(barres: readonly BarrePlan[], debut: number): BarrePlan | null {
  const jours = (b: BarrePlan) => Math.min(debut + 7, b.finJour) - Math.max(debut, b.debutJour);
  return barres.reduce<BarrePlan | null>((m, b) => (m === null || jours(b) > jours(m) ? b : m), null);
}

function lignePlanche(plan: Plan, plancheId: string) {
  const ligne = plan.lignes.find((l) => l.sorte === 'emplacement' && l.id === plancheId);
  return ligne?.sorte === 'emplacement' ? ligne : null;
}

export function contenuFiche(plan: Plan, plancheId: string, semaine: number, occupationId: string | null): ContenuFiche | null {
  const ligne = lignePlanche(plan, plancheId);
  if (ligne === null) return null;
  const nomDe = (id: string | null): string[] => plan.lignes.flatMap((l) => (l.sorte !== 'emplacement' && l.id === id ? [l.nom] : []));
  const debut = 7 * semaine;
  const cetteSemaine = ligne.barres.filter((b) => b.debutJour < debut + 7 && b.finJour > debut);
  // La culture que la scène montre ; à défaut (« Prévu seul ») celle qui est là : une planche occupée n'est pas dite libre.
  const actuelle = cetteSemaine.find((b) => b.occupationId === occupationId) ?? principale(cetteSemaine, debut);
  // Les barres sont triées : libre, la référence est la prochaine à venir.
  const reference = actuelle ?? ligne.barres.find((b) => b.debutJour >= debut + 7) ?? null;
  // Ce qui partage la planche avec elle (demi-planche, chevauchement), même si cela ne démarre que plus tard.
  const aussi =
    reference === null
      ? []
      : ligne.barres.filter((b) => b !== reference && b.finJour > debut && (cetteSemaine.includes(b) || (b.debutJour < reference.finJour && b.finJour > reference.debutJour)));
  const suivante = actuelle === null ? reference : (ligne.barres.find((b) => b !== actuelle && !aussi.includes(b) && b.debutJour >= actuelle.finJour) ?? null);
  const encore = encoreLa(ligne, debut);
  return {
    code: ligne.code,
    zone: [...nomDe(ligne.zoneId), ...nomDe(ligne.chapelleId)].join(' · '),
    actuelle: actuelle === null ? null : culture(actuelle),
    // T144 : une série en deux morceaux sur la planche n'est qu'une culture.
    aussi: aussi.filter((b, i) => b.serieId === null || (b.serieId !== reference?.serieId && aussi.findIndex((x) => x.serieId === b.serieId) === i)).map(culture),
    suivante: suivante === null ? null : culture(suivante),
    ...(encore === undefined ? {} : { encore: culture(encore) }),
  };
}

/**
 * La première semaine, à partir de `depuis`, où il reste de la place sur la planche, tous les jours
 * de la semaine, et combien (mètres ou pains) ; `null` : aucune dans la saison. `quantites` : ce que
 * chaque occupation prend (inconnu : toute la planche) ; `positions` : où, si c'est noté.
 */
export function premierCreneau(
  plan: Plan,
  plancheId: string,
  depuis: number,
  quantites: ReadonlyMap<string, number | null>,
  capacite: number,
  positions: ReadonlyMap<string, number | null> = new Map(),
): { readonly semaine: number; readonly libre: number; readonly aVerifier?: true } | null {
  const ligne = lignePlanche(plan, plancheId);
  if (ligne === null) return null;
  // T143 : la règle du cœur, la même qu'à la voix ; en centièmes (de mètre ou de pain).
  const offert = centimetresOfferts(capacite);
  const troncons = ligne.barres.map((b) => {
    const position = positions.get(b.occupationId) ?? null;
    return { debut: b.debutJour, fin: b.finJour, quantite: centimetresPris(quantites.get(b.occupationId) ?? capacite), position: position === null ? null : centimetresOfferts(position) };
  });
  for (let semaine = depuis; semaine < plan.semaines.length; semaine += 1) {
    const { libre } = placeLibreEntiere(troncons, offert, 7 * semaine, 7 * semaine + 6);
    if (libre > 0) return { semaine, libre: libre / 100, ...(encoreLa(ligne, 7 * semaine) === undefined ? {} : { aVerifier: true as const }) };
  }
  return null;
}
