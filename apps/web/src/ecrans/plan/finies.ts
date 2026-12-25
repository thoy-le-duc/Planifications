/** T157 — les cultures finies d'après le plan, dont l'arrachage n'est pas noté : ce que la ligne en tête compte, et que la liste coche. */
import type { BarrePlan, LigneEmplacementPlan, LignePlan } from './calculs.ts';

export interface CultureFinie {
  readonly cle: string;
  readonly serieId: string;
  readonly libelle: string;
  /** Zone racine, comme les puces. */
  readonly zoneId: string;
  readonly zone: string;
  readonly planches: readonly { readonly id: string; readonly code: string }[];
  /** Mise en place la plus tardive : un arrachage ne vient pas avant. */
  readonly du: string;
  /** Fin prévue, passée. */
  readonly fin: string;
}

const estFinie = (b: BarrePlan): boolean => b.aVerifier === true && b.arracheeLe === undefined && b.serieId !== null && b.au !== null;

/** Une ligne par série, zone et date de fin, dans l'ordre du plan. */
export function culturesFinies(lignes: readonly LignePlan[]): readonly CultureFinie[] {
  const parCle = new Map<string, CultureFinie & { planches: { id: string; code: string }[]; du: string }>();
  let zone = { id: '', nom: '' };
  for (const l of lignes) {
    if (l.sorte === 'zone') zone = l;
    if (l.sorte !== 'emplacement') continue;
    for (const b of l.encore === undefined ? l.barres : [...(l.encoreAussi ?? []), l.encore, ...l.barres]) {
      if (!estFinie(b) || b.serieId === null || b.au === null) continue;
      const cle = `${b.serieId}|${zone.id}|${b.au}`;
      const deja = parCle.get(cle);
      if (deja === undefined) parCle.set(cle, { cle, serieId: b.serieId, libelle: b.libelle, zoneId: zone.id, zone: zone.nom, planches: [{ id: l.id, code: l.code }], du: b.du, fin: b.au });
      else {
        deja.planches.push({ id: l.id, code: l.code });
        if (b.du > deja.du) deja.du = b.du;
      }
    }
  }
  return [...parCle.values()];
}

/**
 * La barre qui porte la marque « peut-être encore là » : la dernière culture notée en place, si elle est à vérifier ; sinon
 * la dernière prévue après elle.
 */
export function barreAMarquer(ligne: LigneEmplacementPlan): BarrePlan | null {
  const derniere = (barres: readonly BarrePlan[]): BarrePlan | null => barres.reduce<BarrePlan | null>((d, b) => (d === null || b.du >= d.du ? b : d), null);
  const plantee = derniere(ligne.barres.filter((b) => b.etat === 'reel'));
  if (plantee?.aVerifier === true) return plantee;
  return derniere(ligne.barres.filter((b) => b.aVerifier === true && (plantee === null || b.du >= plantee.du)));
}
