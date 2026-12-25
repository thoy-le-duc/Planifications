/**
 * T152 — une gouttière se compte en pains, une planche ou un rang en mètres. La porte annule la
 * transaction qui laisserait une culture, en cours ou à venir, dans l'autre unité : le serveur la
 * refuserait (apps/api/src/sync/hors-sol.ts), après un « Annulé » ou un « Enregistré » à l'écran.
 * Ce qui était déjà dans ce cas ne bloque rien.
 */
import { finOccupationSqlite } from '@planif/core';

export type CultureMalComptee = Readonly<Record<string, string | number | null>> & { readonly id: string; readonly emplacement_id: string; readonly code: string; readonly sorte: string };

/** Rien n'est écrit. `cultures` : les occupations telles qu'elles auraient été, avec leur emplacement ; `series` : leurs séries, de même. */
export class UniteImpossible extends Error {
  readonly cultures: readonly CultureMalComptee[];
  readonly series: readonly Readonly<Record<string, string | number | null>>[];
  readonly gerant: boolean;
  /** Jour où elles ont été jugées en cours ou à venir, 'AAAA-MM-JJ'. */
  readonly jour: string;
  constructor(cultures: readonly CultureMalComptee[], series: UniteImpossible['series'], gerant: boolean, jour: string) {
    const [codes, enPains] = [[...new Set(cultures.map((c) => c.code))].join(', '), cultures[0]?.sorte === 'gouttiere'];
    super(`${codes} se compte en ${enPains ? 'pains' : 'mètres'}, pas cette culture. ${gerant ? 'Comptez-la autrement dans « Ma ferme »' : 'Demandez au gérant de le faire : lui seul peut la convertir'}.`);
    // Reconnue par son nom : un écran n'importe la synchro que pour ses types.
    this.name = 'UniteImpossible';
    this.cultures = cultures;
    this.series = series;
    this.gerant = gerant;
    this.jour = jour;
  }
}

type Lire = <T>(sql: string, parametres?: readonly unknown[]) => Promise<T[]>;

export const TOUCHE_UNITES = /\b(INTO|UPDATE)\s+(occupation|emplacement)\b/i;

export const culturesMalComptees = (lire: Lire, jour: string): Promise<CultureMalComptee[]> =>
  lire(
    `SELECT o.*, e.code, e.sorte, e.longueur_m AS capacite_m, e.nombre_pains FROM occupation o JOIN emplacement e ON e.id = o.emplacement_id
     WHERE o.supprime_le IS NULL AND e.supprime_le IS NULL AND ${finOccupationSqlite('o')} > ? AND (e.sorte = 'gouttiere') = (o.longueur_m IS NOT NULL)`,
    [jour],
  );

/** `avant` : celles qui l'étaient déjà, avant les ordres. */
export async function exigerUnites(lire: Lire, jour: string, avant: readonly CultureMalComptee[], utilisateurId: string): Promise<void> {
  const cle = (c: CultureMalComptee): string => c.id + c.emplacement_id;
  const deja = new Set(avant.map(cle));
  const cultures = (await culturesMalComptees(lire, jour)).filter((c) => !deja.has(cle(c)));
  if (cultures[0] === undefined) return;
  const gerant = await lire("SELECT id FROM membre WHERE utilisateur_id = ? AND ferme_id = ? AND role = 'gerant' AND etat = 'accepte' AND supprime_le IS NULL", [utilisateurId, cultures[0].ferme_id]);
  const series = await lire<UniteImpossible['series'][number]>('SELECT * FROM serie WHERE id IN (SELECT value FROM json_each(?))', [JSON.stringify(cultures.map((c) => c.serie_id))]);
  throw new UniteImpossible(cultures, series, gerant.length > 0, jour);
}
