/**
 * T142 — ce qu'il faut pour choisir où est une plantation pérenne : planches, gouttières ET rangs de la
 * ferme, leur place sur le plan, ce qui les occupe, et les espèces pérennes. Même calcul de position que
 * le serveur (@planif/core/plantation).
 */
import { periodeOccupation } from '@planif/core';
import { planchesSurLePlan, porteurDeZone, type SurPlan } from '@planif/core/plantation';
import type { PorteDonnees } from '@planif/sync';
import type { Bibliotheque, OccupationLue, PlancheLue } from '../serie/calculs.ts';

export interface PlancheAPlanter extends PlancheLue {
  readonly surPlan: SurPlan | null;
  readonly rang: boolean;
  /** Une plantation y est en place : hors du « reste ». */
  readonly occupee: boolean;
  readonly occupations: readonly OccupationLue[];
}

export interface DonneesPlantation {
  /** Actives, triées par code. */
  readonly planches: readonly PlancheAPlanter[];
}

type LigneLocale = Readonly<Record<string, string | number | null>>;
const texteOuNul = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

function contourDe(v: unknown): readonly { readonly x: number; readonly y: number }[] | null {
  if (typeof v !== 'string') return null;
  try {
    const l = JSON.parse(v) as unknown;
    if (!Array.isArray(l)) return null;
    const points = l.flatMap((p: unknown) => {
      const { x, y } = (typeof p === 'object' && p !== null ? p : {}) as { readonly x?: unknown; readonly y?: unknown };
      return typeof x === 'number' && typeof y === 'number' ? [{ x, y }] : [];
    });
    return points.length === l.length ? points : null;
  } catch {
    return null;
  }
}

/** `bib` : la bibliothèque du formulaire d'une série, déjà lue. */
export async function lirePlantables(porte: PorteDonnees, fermeId: string, aujourdhui: string, bib: Bibliotheque): Promise<DonneesPlantation> {
  const [zonesLues, batimentsLus] = await Promise.all([
    porte.lire<LigneLocale>('SELECT id, zone_parente_id, contour FROM zone WHERE ferme_id = ? AND supprime_le IS NULL', [fermeId]),
    porte.lire<LigneLocale>('SELECT zone_id, centre_x_m, centre_y_m, orientation_deg FROM batiment WHERE ferme_id = ? AND zone_id IS NOT NULL AND supprime_le IS NULL ORDER BY nom, id', [fermeId]),
  ]);
  const zones = zonesLues.map((z) => ({ id: String(z.id), zoneParenteId: texteOuNul(z.zone_parente_id), contour: contourDe(z.contour) }));
  const batiments = batimentsLus.map((b) => ({ zoneId: texteOuNul(b.zone_id), centre: { x: Number(b.centre_x_m), y: Number(b.centre_y_m) }, orientationDeg: Number(b.orientation_deg) }));
  const toutes = [...bib.planches, ...(bib.rangs ?? [])].filter((p) => p.proposee);
  const surPlan = new Map(
    [...new Set(toutes.map((p) => p.zoneId))].flatMap((zoneId) => {
      const { zone, batiment } = porteurDeZone(zoneId, zones, batiments);
      const siennes = toutes.filter((p) => p.zoneId === zoneId).map(({ id, code, emplacement: e }) => ({ id, code, placementXM: e.placementXM ?? null, placementYM: e.placementYM ?? null, orientationDeg: e.orientationDeg ?? null }));
      return planchesSurLePlan(zone, batiment, siennes).map((p) => [p.id, p.surPlan] as const);
    }),
  );
  const enPlace = ({ occupation }: OccupationLue): boolean => {
    if (occupation.occupant.sorte !== 'plantation') return false;
    const { au } = periodeOccupation(occupation);
    return au === null || au > aujourdhui;
  };
  return {
    planches: toutes.map((p) => {
      const occupations = bib.occupationsPar.get(p.id) ?? [];
      return { ...p, rang: p.sorte === 'rang', surPlan: surPlan.get(p.id) ?? null, occupations, occupee: occupations.some(enPlace) };
    }),
  };
}
