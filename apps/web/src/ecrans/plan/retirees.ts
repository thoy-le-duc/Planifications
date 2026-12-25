/**
 * T174 — une culture retirée par « Jamais plantée », et que le journal dit pourtant plantée : un collègue l'avait noté hors
 * ligne, sa saisie est arrivée ensuite. Rien ne se corrige seul : l'écran le signale, « Rétablir la culture » la rend au
 * plan, avec les dates réelles de la saisie, et s'annule. Seules les séries abandonnées sont regardées, par leur index.
 */
import type { PorteDonnees } from '@planif/sync';
import type { ContexteEcriture } from '../serie/ecritures.ts';
import type { ArrachageNote } from './arrachage-serie.ts';
import { seriesPlantees } from './preuves.ts';

export interface CultureRetiree {
  readonly serieId: string;
  readonly libelle: string;
  /** Codes des emplacements : ceux qu'elle retrouverait, et ceux qu'elle a eus et ne retrouverait pas. */
  readonly reviennent: readonly string[];
  readonly restent: readonly string[];
}

/** Séries abandonnées de cette ferme qui ont au moins une saisie. Paramètre : la ferme. */
export const SQL_RETIREES = `SELECT s.id FROM serie s WHERE s.ferme_id = ? AND s.statut = 'abandonnee' AND s.supprime_le IS NULL
  AND EXISTS (SELECT 1 FROM evenement e WHERE e.serie_id = s.id AND e.ferme_id = s.ferme_id)`;

/** Les écritures d'une série, avec le formulaire : pas dans ce que Planches charge d'abord (T12). */
const series = () => import('../serie/ecritures.ts');
const contexte = (porte: PorteDonnees, fermeId: string): ContexteEcriture => ({ porte, fermeId, maintenant: () => new Date() });

async function decrire(porte: PorteDonnees, fermeId: string, serieId: string, r: { readonly reviennent: readonly string[]; readonly restent: readonly string[] }): Promise<CultureRetiree> {
  const [noms, emplacements] = await Promise.all([
    porte.lire<{ readonly espece: string | null; readonly variete: string | null }>('SELECT e.nom AS espece, v.nom AS variete FROM serie s LEFT JOIN espece e ON e.id = s.espece_id LEFT JOIN variete v ON v.id = s.variete_id WHERE s.id = ? AND +s.ferme_id = ?', [serieId, fermeId]),
    porte.lire<{ readonly id: string; readonly code: string }>('SELECT id, code FROM emplacement WHERE id IN (SELECT value FROM json_each(?)) AND +ferme_id = ?', [JSON.stringify([...r.reviennent, ...r.restent]), fermeId]),
  ]);
  const code = new Map(emplacements.map((e) => [e.id, e.code]));
  const codes = (ids: readonly string[]) => ids.flatMap((id) => code.get(id) ?? []).sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
  return { serieId, libelle: [noms[0]?.espece ?? 'Culture', noms[0]?.variete ?? ''].join(' ').trim(), reviennent: codes(r.reviennent), restent: codes(r.restent) };
}

export async function lireRetirees(porte: PorteDonnees, fermeId: string): Promise<readonly CultureRetiree[]> {
  const ids = (await porte.lire<{ readonly id: string }>(SQL_RETIREES, [fermeId])).map((l) => l.id);
  const plantees = await seriesPlantees((sql, p) => porte.lire(sql, p), fermeId, ids);
  if (plantees.size === 0) return [];
  const { preparerRetablissement } = await series();
  const lues: CultureRetiree[] = [];
  for (const id of plantees) {
    const r = await preparerRetablissement({ porte, fermeId }, id);
    if (r !== null) lues.push(await decrire(porte, fermeId, id, r));
  }
  return lues.sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr') || (a.serieId < b.serieId ? -1 : 1));
}

const PLANCHES_DITES = 6;
export const planchesEnClair = (codes: readonly string[]): string => (codes.length > PLANCHES_DITES ? `${codes.slice(0, PLANCHES_DITES).join(', ')} et ${String(codes.length - PLANCHES_DITES)} autres` : codes.join(', '));

/** Ce qui manquerait, ou manque, au retour ; vide : tout est revenu. */
export const manqueDit = (restent: readonly string[], fait: boolean): string =>
  restent.length === 0 ? '' : ` ${planchesEnClair(restent)}, retirée${restent.length > 1 ? 's' : ''} avant ou supprimée${restent.length > 1 ? 's' : ''}, ${fait ? `n’${restent.length > 1 ? 'ont' : 'a'} pas été rendue${restent.length > 1 ? 's' : ''}` : `ne reviendr${restent.length > 1 ? 'ont' : 'a'} pas`}.`;

/** Refusée (`SerieRefusee`) : rien n'est écrit, et le message dit pourquoi. */
export async function retablirCulture(porte: PorteDonnees, fermeId: string, c: CultureRetiree): Promise<ArrachageNote> {
  const { defaireSerie, retablir } = await series();
  const ctx = contexte(porte, fermeId);
  const { ecriture, converti, ...r } = await retablir(ctx, c.serieId);
  const { reviennent, restent } = await decrire(porte, fermeId, c.serieId, r);
  return {
    titre: 'Culture rétablie',
    texte: `${c.libelle}${reviennent.length === 0 ? ', sans planche' : ` · ${planchesEnClair(reviennent)}`}.${manqueDit(restent, true)}${converti === undefined ? '' : ` ${converti}.`}`,
    annuler: async () => {
      const dit = await defaireSerie(ctx, ecriture);
      return typeof dit === 'string' ? dit : null;
    },
  };
}
