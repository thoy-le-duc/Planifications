/**
 * T119 — ce que la fiche d'une planche dit à la semaine affichée, tiré du plan de la 2D (les barres,
 * déjà calculées) : aucun calcul agronomique. Pur. Contrat : ./test/contrat-planche.ts.
 */
import type { BarrePlan, Plan } from '../plan/calculs.ts';

export interface CultureFiche {
  readonly occupationId: string;
  readonly serieId: string | null;
  readonly libelle: string;
  readonly du: string;
  readonly au: string | null;
  readonly etat: 'reel' | 'prevu';
}

export interface ContenuFiche {
  readonly code: string;
  readonly zone: string;
  readonly actuelle: CultureFiche | null;
  readonly aussi: readonly CultureFiche[];
  readonly suivante: CultureFiche | null;
}

const culture = (b: BarrePlan): CultureFiche => ({ occupationId: b.occupationId, serieId: b.serieId, libelle: b.libelle, du: b.du, au: b.au, etat: b.etat });

export function contenuFiche(plan: Plan, plancheId: string, semaine: number, occupationId: string | null): ContenuFiche | null {
  const ligne = plan.lignes.find((l) => l.sorte === 'emplacement' && l.id === plancheId);
  if (ligne?.sorte !== 'emplacement') return null;
  const nomDe = (id: string | null): string[] => plan.lignes.flatMap((l) => (l.sorte !== 'emplacement' && l.id === id ? [l.nom] : []));
  const debut = 7 * semaine;
  const actuelle = ligne.barres.find((b) => b.occupationId === occupationId) ?? null;
  const aussi = actuelle === null ? [] : ligne.barres.filter((b) => b !== actuelle && b.debutJour < debut + 7 && b.finJour > debut);
  // Libre : la prochaine à venir ; occupée : la première qui s'installe quand celle-ci part. Les barres sont triées.
  const depuis = actuelle === null ? debut + 7 : actuelle.finJour;
  const suivante = ligne.barres.find((b) => b !== actuelle && !aussi.includes(b) && b.debutJour >= depuis) ?? null;
  return {
    code: ligne.code,
    zone: [...nomDe(ligne.zoneId), ...nomDe(ligne.chapelleId)].join(' · '),
    actuelle: actuelle === null ? null : culture(actuelle),
    aussi: aussi.map(culture),
    suivante: suivante === null ? null : culture(suivante),
  };
}
