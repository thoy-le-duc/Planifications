/**
 * T174 — une culture retirée par « Jamais plantée », et pourtant notée plantée (./preuves.ts : une preuve, pas un indice) : un collègue l'avait noté hors
 * ligne, sa saisie est arrivée ensuite. Rien ne se corrige seul : l'écran le signale, « Rétablir la culture » la rend au
 * plan, avec les dates réelles de la saisie, et s'annule. Seules les séries abandonnées sont regardées, par leur index.
 */
import type { PorteDonnees } from '@planif/sync';
import type { ContexteEcriture, RaisonDeRester, Retablissement } from '../serie/ecritures.ts';
import type { ArrachageNote } from './arrachage-serie.ts';
import { jourDit } from '../../ui/jour-dit.ts';
import { seriesPlantees } from './preuves.ts';

export interface CultureRetiree {
  readonly serieId: string;
  readonly libelle: string;
  /** Codes des emplacements : ceux qu'elle retrouverait, et ceux qu'elle a eus et ne retrouverait pas. */
  readonly reviennent: readonly string[];
  readonly restent: readonly string[];
  /** Les mêmes, par raison : « retirée avant ». */
  readonly raisons: readonly { readonly codes: readonly string[]; readonly raison: string }[];
  /** « Plantation notée le 10 septembre ». */
  readonly preuve: string;
  /** Planches de `reviennent` où une autre culture est aujourd'hui, ou est prévue avant la fin de celle-ci (`aPartirDu` : « 1er juillet »). */
  readonly reprises: readonly { readonly code: string; readonly par: string; readonly aPartirDu: string | null }[];
}

/** Séries abandonnées de cette ferme qui ont au moins une saisie. Paramètre : la ferme. */
export const SQL_RETIREES = `SELECT s.id FROM serie s WHERE s.ferme_id = ? AND s.statut = 'abandonnee' AND s.supprime_le IS NULL
  AND EXISTS (SELECT 1 FROM evenement e WHERE e.serie_id = s.id AND e.ferme_id = s.ferme_id)`;

/** Les écritures d'une série, avec le formulaire : pas dans ce que Planches charge d'abord (T12). */
const series = () => import('../serie/ecritures.ts');
const contexte = (porte: PorteDonnees, fermeId: string): ContexteEcriture => ({ porte, fermeId, maintenant: () => new Date() });

const RAISONS: readonly (readonly [RaisonDeRester, string, string])[] = [
  ['pas_plantee', 'pas notée plantée', 'pas notées plantées'],
  ['retiree_avant', 'retirée avant', 'retirées avant'],
  ['supprimee', 'plus dans la ferme', 'plus dans la ferme'],
];

async function decrire(porte: PorteDonnees, fermeId: string, aujourdhui: string, serieId: string, r: Retablissement): Promise<CultureRetiree> {
  const [noms, emplacements, autres] = await Promise.all([
    porte.lire<{ readonly espece: string | null; readonly variete: string | null }>('SELECT e.nom AS espece, v.nom AS variete FROM serie s LEFT JOIN espece e ON e.id = s.espece_id LEFT JOIN variete v ON v.id = s.variete_id WHERE s.id = ? AND +s.ferme_id = ?', [serieId, fermeId]),
    porte.lire<{ readonly id: string; readonly code: string }>('SELECT id, code FROM emplacement WHERE id IN (SELECT value FROM json_each(?)) AND +ferme_id = ?', [JSON.stringify([...r.reviennent, ...r.restent.map((x) => x.emplacementId)]), fermeId]),
    porte.lire<{ readonly emplacement_id: string; readonly du: string; readonly espece: string | null; readonly variete: string | null }>(
      `SELECT DISTINCT o.emplacement_id, coalesce(o.reel_du, o.prevu_du) AS du, e.nom AS espece, v.nom AS variete FROM occupation o JOIN serie moi ON moi.id = ?1
         LEFT JOIN serie s ON s.id = o.serie_id LEFT JOIN plantation p ON p.id = o.plantation_id
         LEFT JOIN espece e ON e.id = coalesce(s.espece_id, p.espece_id) LEFT JOIN variete v ON v.id = coalesce(s.variete_id, p.variete_id)
       WHERE o.emplacement_id IN (SELECT value FROM json_each(?2)) AND +o.ferme_id = ?3 AND o.supprime_le IS NULL AND o.serie_id IS NOT ?1
         AND coalesce(o.reel_du, o.prevu_du) <= max(moi.prevu_fin_recolte, ?4) AND coalesce(o.reel_au, o.prevu_au, '9999') > max(moi.prevu_mise_en_place, ?4)`,
      [serieId, JSON.stringify(r.reviennent), fermeId, aujourdhui],
    ),
  ]);
  const code = new Map(emplacements.map((e) => [e.id, e.code]));
  const codes = (ids: readonly string[]) => ids.flatMap((id) => code.get(id) ?? []).sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
  const nom = (l: { readonly espece: string | null; readonly variete: string | null } | undefined): string => [l?.espece ?? 'une autre culture', l?.variete ?? ''].join(' ').trim();
  return {
    serieId,
    libelle: nom(noms[0]),
    reviennent: codes(r.reviennent),
    restent: codes(r.restent.map((x) => x.emplacementId)),
    raisons: RAISONS.flatMap(([raison, une, plusieurs]) => {
      const siens = codes(r.restent.flatMap((x) => (x.raison === raison ? [x.emplacementId] : [])));
      return siens.length === 0 ? [] : [{ codes: siens, raison: siens.length > 1 ? plusieurs : une }];
    }),
    preuve: `${r.preuve.quoi} le ${jourDit(r.preuve.date, aujourdhui)}`,
    reprises: autres.map((o) => ({ code: code.get(o.emplacement_id) ?? '', par: nom(o), aPartirDu: o.du > aujourdhui ? jourDit(o.du, aujourdhui) : null })).sort((a, b) => a.code.localeCompare(b.code, 'fr', { numeric: true })),
  };
}

export async function lireRetirees(porte: PorteDonnees, fermeId: string, aujourdhui: string): Promise<readonly CultureRetiree[]> {
  const ids = (await porte.lire<{ readonly id: string }>(SQL_RETIREES, [fermeId])).map((l) => l.id);
  const plantees = await seriesPlantees((sql, p) => porte.lire(sql, p), fermeId, ids);
  if (plantees.size === 0) return [];
  const { preparerRetablissement } = await series();
  const lues: CultureRetiree[] = [];
  for (const id of plantees) {
    const r = await preparerRetablissement({ porte, fermeId }, id);
    if (r !== null) lues.push(await decrire(porte, fermeId, aujourdhui, id, r));
  }
  return lues.sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr') || (a.serieId < b.serieId ? -1 : 1));
}

const PLANCHES_DITES = 4;
export const planchesEnClair = (codes: readonly string[]): string => (codes.length > PLANCHES_DITES + 1 ? `${codes.slice(0, PLANCHES_DITES).join(', ')} et ${String(codes.length - PLANCHES_DITES)} autres` : codes.join(', '));

/** Refusée (`SerieRefusee`) : rien n'est écrit, et le message dit pourquoi. */
export async function retablirCulture(porte: PorteDonnees, fermeId: string, c: CultureRetiree): Promise<ArrachageNote> {
  const { defaireSerie, retablir } = await series();
  const ctx = contexte(porte, fermeId);
  const { ecriture, converti } = await retablir(ctx, c.serieId);
  return {
    titre: 'Culture rétablie',
    texte: [`${c.libelle} · ${c.reviennent.length === 0 ? 'sans planche' : planchesEnClair(c.reviennent)}.`, ...c.raisons.map((x) => `Pas remise sur ${planchesEnClair(x.codes)}, ${x.raison}.`), ...(converti === undefined ? [] : [`${converti}.`])].join(' '),
    annuler: async () => {
      const dit = await defaireSerie(ctx, ecriture);
      return typeof dit === 'string' ? dit : null;
    },
  };
}
