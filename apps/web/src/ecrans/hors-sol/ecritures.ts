/**
 * T152 — écrire une déclaration hors-sol, et l'annuler : UNE transaction chacune, donc un seul envoi que
 * le serveur accepte ou refuse en entier. Chacune relit la ferme DANS la transaction : si elle a changé
 * depuis l'aperçu (synchro, autre onglet), rien ne s'écrit.
 */
import type { OrdreEcriture, PorteDonnees } from '@planif/sync';
import { objetJson } from '../serie/calculs.ts';
import type { LigneLocale } from '../plan/calculs.ts';
import { preparer, type Choix, type Ecriture, type Preparation } from './calculs.ts';
import { lireAnciennes, lireHorsSol, type Lire } from './donnees.ts';
import { preparerRetour, type ChoixRetour, type RetourAEcrire } from './retour.ts';

/** La ferme n'est plus celle de l'aperçu : la phrase se montre telle quelle. */
export class FermeChangee extends Error {}

export interface ContexteHorsSol {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly aujourdhui: string;
  readonly maintenant: () => Date;
}

export function ordre(e: Pick<Ecriture, 'table' | 'id'>, valeurs: LigneLocale, iso: string): OrdreEcriture {
  const colonnes = Object.keys(valeurs);
  return { sql: `UPDATE ${e.table} SET ${colonnes.map((c) => `${c} = ?`).join(', ')}, modifie_le = ? WHERE id = ?`, parametres: [...Object.values(valeurs), iso, e.id] };
}

/** Une valeur, quel que soit l'ordre des clés d'un JSON que le serveur a pu ranger autrement. */
function canonique(colonne: string, v: unknown): string {
  const trier = (x: unknown): unknown =>
    Array.isArray(x) ? x.map(trier) : typeof x === 'object' && x !== null ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)).map(([c, y]) => [c, trier(y)])) : x;
  return JSON.stringify(trier(colonne === 'parametres' && typeof v === 'string' ? objetJson(v) : (v ?? null)));
}

/** Chaque ligne écrite est restée telle quelle, et rien d'autre n'a été posé depuis sur ces planches dans leur nouvelle unité. */
async function exigerIntacte(lire: Lire, ecritures: readonly Ecriture[], dejaLa: readonly string[]): Promise<void> {
  const changee = new FermeChangee('Une de ces planches ou de ces séries a changé depuis : rien n’a été défait. Pour revenir en arrière, modifiez la planche dans « Ma ferme » : toutes ses cultures suivront.');
  for (const e of ecritures) {
    const [l] = await lire<LigneLocale>(`SELECT * FROM ${e.table} WHERE id = ? AND supprime_le IS NULL`, [e.id]);
    if (l === undefined || Object.entries(e.apres).some(([c, v]) => canonique(c, l[c]) !== canonique(c, v))) throw changee;
  }
  const connues = new Set(ecritures.filter((e) => e.table === 'occupation').map((e) => e.id));
  for (const { id, apres } of ecritures.filter((e) => e.table === 'emplacement')) {
    const posees = await lire<{ readonly id: string }>(`SELECT id FROM occupation WHERE emplacement_id = ? AND supprime_le IS NULL AND ${apres.sorte === 'gouttiere' ? 'nombre_places' : 'longueur_m'} IS NOT NULL AND id NOT IN (SELECT value FROM json_each(?))`, [id, JSON.stringify([...connues, ...dejaLa])]);
    if (posees.length > 0) throw changee;
  }
}

/**
 * Écrit une conversion, après avoir refait `relire` dans la transaction ; rend de quoi l'annuler en entier,
 * ou null quand un emplacement déjà en défaut est corrigé (le serveur ne laisse plus y revenir).
 */
export async function convertirPlanches(ctx: ContexteHorsSol, ids: readonly string[], ecritures: readonly Ecriture[], relire: (lire: Lire) => Promise<Preparation | RetourAEcrire>): Promise<(() => Promise<void>) | null> {
  const iso = ctx.maintenant().toISOString();
  const marques = ids.map(() => '?').join(', ');
  // Cultures passées, dans leur unité d'alors : elles ne disent rien d'un changement fait depuis.
  const dejaLa = (await ctx.porte.lire<{ readonly id: string }>(`SELECT id FROM occupation WHERE emplacement_id IN (${marques}) AND supprime_le IS NULL`, ids)).map((o) => o.id);
  await ctx.porte.ecrireEnsemble(
    ecritures.map((e) => ordre(e, e.apres, iso)),
    async (lire) => {
      const relue = await relire(lire);
      if (!relue.ok || JSON.stringify(relue.ecritures) !== JSON.stringify(ecritures)) throw new FermeChangee('Ces planches viennent de changer : rien n’a été écrit. Fermez, rouvrez, et relisez l’aperçu.');
    },
  );
  const changees = new Set(ecritures.filter((e) => e.table === 'emplacement' && e.avant.sorte !== e.apres.sorte).map((e) => e.id));
  if (ids.some((id) => !changees.has(id))) return null;
  return async () => {
    const isoAnnulation = ctx.maintenant().toISOString();
    await ctx.porte.ecrireEnsemble(
      ecritures.map((e) => ordre(e, e.avant, isoAnnulation)),
      (lire) => exigerIntacte(lire, ecritures, dejaLa),
    );
  };
}

export const declarer = (ctx: ContexteHorsSol, choix: Choix, ecritures: readonly Ecriture[]): Promise<(() => Promise<void>) | null> =>
  convertirPlanches(ctx, choix.ids, ecritures, async (lire) => preparer(await lireHorsSol(lire, ctx.fermeId, ctx.aujourdhui), choix, ctx.aujourdhui));

export const revenirEnPlanche = (ctx: ContexteHorsSol, choix: ChoixRetour, ecritures: readonly Ecriture[]): Promise<(() => Promise<void>) | null> =>
  convertirPlanches(ctx, choix.ids, ecritures, async (lire) => preparerRetour(await lireHorsSol(lire, ctx.fermeId, ctx.aujourdhui), await lireAnciennes(lire, ctx.fermeId), choix, ctx.aujourdhui));
