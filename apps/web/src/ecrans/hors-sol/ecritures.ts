/**
 * T152 — écrire une déclaration hors-sol, et l'annuler : UNE transaction chacune, donc un seul envoi que
 * le serveur accepte ou refuse en entier. Chacune relit la ferme DANS la transaction : si elle a changé
 * depuis l'aperçu (synchro, autre onglet), rien ne s'écrit.
 */
import type { OrdreEcriture, PorteDonnees } from '@planif/sync';
import { objetJson } from '../serie/calculs.ts';
import type { LigneLocale } from '../plan/calculs.ts';
import { preparer, type Choix, type Ecriture } from './calculs.ts';
import { lireHorsSol, type Lire } from './donnees.ts';

/** La ferme n'est plus celle de l'aperçu : la phrase se montre telle quelle. */
export class FermeChangee extends Error {}

export interface ContexteHorsSol {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly aujourdhui: string;
  readonly maintenant: () => Date;
}

function ordre(e: Ecriture, valeurs: LigneLocale, iso: string): OrdreEcriture {
  const colonnes = Object.keys(valeurs);
  return { sql: `UPDATE ${e.table} SET ${colonnes.map((c) => `${c} = ?`).join(', ')}, modifie_le = ? WHERE id = ?`, parametres: [...Object.values(valeurs), iso, e.id] };
}

/** Une valeur, quel que soit l'ordre des clés d'un JSON que le serveur a pu ranger autrement. */
function canonique(colonne: string, v: unknown): string {
  const trier = (x: unknown): unknown =>
    Array.isArray(x) ? x.map(trier) : typeof x === 'object' && x !== null ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)).map(([c, y]) => [c, trier(y)])) : x;
  return JSON.stringify(trier(colonne === 'parametres' && typeof v === 'string' ? objetJson(v) : (v ?? null)));
}

/** Chaque ligne déclarée est restée telle quelle, et rien d'autre n'a été posé en pains sur ces planches. */
async function exigerIntacte(lire: Lire, ecritures: readonly Ecriture[]): Promise<void> {
  const changee = new FermeChangee('Une de ces planches ou de ces séries a changé depuis : rien n’a été défait. Corrigez-la dans « Ma ferme » ou dans Planches.');
  for (const e of ecritures) {
    const [l] = await lire<LigneLocale>(`SELECT * FROM ${e.table} WHERE id = ? AND supprime_le IS NULL`, [e.id]);
    if (l === undefined || Object.entries(e.apres).some(([c, v]) => canonique(c, l[c]) !== canonique(c, v))) throw changee;
  }
  const connues = new Set(ecritures.filter((e) => e.table === 'occupation').map((e) => e.id));
  for (const { id } of ecritures.filter((e) => e.table === 'emplacement')) {
    const enPains = await lire<{ readonly id: string }>('SELECT id FROM occupation WHERE emplacement_id = ? AND supprime_le IS NULL AND nombre_places IS NOT NULL', [id]);
    if (enPains.some((o) => !connues.has(o.id))) throw changee;
  }
}

/** Écrit la déclaration ; rend de quoi l'annuler, ou null quand une gouttière en défaut est corrigée (le serveur ne laisse plus y revenir). */
export async function declarer(ctx: ContexteHorsSol, choix: Choix, ecritures: readonly Ecriture[]): Promise<(() => Promise<void>) | null> {
  const iso = ctx.maintenant().toISOString();
  await ctx.porte.ecrireEnsemble(
    ecritures.map((e) => ordre(e, e.apres, iso)),
    async (lire) => {
      const relue = preparer(await lireHorsSol(lire, ctx.fermeId, ctx.aujourdhui), choix, ctx.aujourdhui);
      if (!relue.ok || JSON.stringify(relue.ecritures) !== JSON.stringify(ecritures)) throw new FermeChangee('Ces planches viennent de changer : rien n’a été écrit. Fermez, rouvrez, et relisez l’aperçu.');
    },
  );
  const devenues = new Set(ecritures.filter((e) => e.table === 'emplacement' && e.avant.sorte !== 'gouttiere').map((e) => e.id));
  if (choix.ids.some((id) => !devenues.has(id))) return null;
  return async () => {
    const isoAnnulation = ctx.maintenant().toISOString();
    await ctx.porte.ecrireEnsemble(
      ecritures.map((e) => ordre(e, e.avant, isoAnnulation)),
      (lire) => exigerIntacte(lire, ecritures),
    );
  };
}
