/**
 * T152 — planche cultivée passée en gouttière. Contrat : planche-en-gouttiere.integration.test.ts.
 *
 * Garde-fou de fin de lot : aucune écriture ne LAISSE, en cours ou à venir, une occupation comptée en
 * mètres sur une gouttière, ni en pains sur une planche ou un rang. Seul ce que le lot fait naître est refusé : chaque écriture note ici ce
 * qu'elle a pu créer, et l'état final est relu une fois tout le lot écrit, quel que soit son ordre. Un
 * emplacement qui était déjà dans ce cas n'est ni corrigé ni bloqué.
 *
 * La même fin de lot juge les occupations qui changent d'unité sur place (mètres ↔ pains) : avec leur
 * emplacement, c'est la déclaration ou son annulation, réservées au gérant ; et l'occupation d'une
 * plantation pérenne ne change d'unité que là.
 */
import { finOccupationPostgres, periodeOccupation, type DateCalendaire, type Id } from '@planif/core';
import { sql } from 'drizzle-orm';
import type { Refus } from './motifs.ts';
import type { TransactionDb } from './references.ts';

type Ligne = Readonly<Record<string, unknown>>;
interface Note {
  /** Rang de l'écriture qui porte le refus. */
  readonly index: number;
  readonly fermeId: string;
}

/** Ce que le lot a écrit et qui se vérifie à sa fin. Clés : ids. */
export interface SuiviHorsSol {
  /** Emplacements qui changent d'unité, créés ou rétablis. */
  readonly emplacements: Map<string, Note>;
  /** Emplacements passés en gouttière, ou qui ont cessé d'en être. */
  readonly sortes: Set<string>;
  /** Occupations qui n'étaient pas déjà, en cours ou à venir, dans cette unité sur ce même emplacement. */
  readonly occupations: Map<string, Note>;
  /** Occupations passées de mètres en pains, ou l'inverse, sur le même emplacement. */
  readonly unites: Map<string, Note>;
}
export const aucunHorsSol = (): SuiviHorsSol => ({ emplacements: new Map(), sortes: new Set(), occupations: new Map(), unites: new Map() });

const PRECISION_SEUL_LE_GERANT_HORS_SOL = 'seul le gérant peut déclarer une planche cultivée hors-sol, ou revenir en arrière';
export const PRECISION_PLACE_DE_PLANTATION = 'la place d’une plantation ne change pas : elle s’arrache, ou s’annule';
/** L'emplacement a changé de sorte, ses cultures non : l'emplacement reste ce qu'il était. */
const precisionSorte = (code: string, gouttiere: boolean): string =>
  gouttiere
    ? `la gouttière ${code} porterait une culture comptée en mètres : déclarez-la hors-sol, avec ses pains, depuis la fiche de la planche`
    : `la planche ${code} porterait une culture comptée en pains : repassez-la en planche dans « Ma ferme », appli à jour`;
/** Une culture créée, déplacée ou rouverte dans la mauvaise unité. Un vieux téléphone la lit aussi : un geste qu'il peut faire. */
const precisionCulture = (code: string, gouttiere: boolean): string =>
  gouttiere
    ? `la gouttière ${code} se compte en pains, pas en mètres : mettez l’appli à jour, puis demandez au gérant de recommencer`
    : `la planche ${code} se compte en mètres, pas en pains : mettez l’appli à jour, puis demandez au gérant de recommencer`;

const invalide = (precision: string, fermeId: string): Refus => ({ motif: 'ecriture_invalide', precision, fermeId });
const active = (l: Ligne): boolean => l.supprime_le == null;

/** Après l'écriture d'un emplacement (`avant` : null à la création). */
export function noterEmplacement(suivi: SuiviHorsSol, l: Ligne, avant: Ligne | null, note: Note): void {
  const id = String(l.id);
  const change = avant !== null && (l.sorte === 'gouttiere') !== (avant.sorte === 'gouttiere');
  if (change) suivi.sortes.add(id);
  if (active(l) && (change || avant === null || !active(avant))) suivi.emplacements.set(id, note);
}

/** L'occupation finit-elle après `jour` ? Par la règle du cœur. */
function aCourir(l: Ligne, jour: string): boolean {
  const date = (v: unknown): DateCalendaire | null => (typeof v === 'string' ? (v as DateCalendaire) : null);
  const [prevuDu, prevuAu, du] = [date(l.prevu_du), date(l.prevu_au), date(l.reel_du)];
  if (prevuDu === null || prevuAu === null) return true;
  const { au } = periodeOccupation({
    ...(typeof l.serie_id === 'string' ? { occupant: { sorte: 'serie' as const, serieId: l.serie_id as Id<'Serie'> } } : {}),
    prevuDu,
    prevuAu,
    reel: du === null ? null : { du, au: date(l.reel_au) },
  });
  return au === null || au > jour;
}
const enMetres = (l: Ligne): boolean => l.longueur_m != null;

/** Après l'écriture d'une occupation (`avant` : null à la création). */
export function noterOccupation(suivi: SuiviHorsSol, l: Ligne, avant: Ligne | null, jour: string, note: Note): void {
  const id = String(l.id);
  const surPlace = avant !== null && avant.emplacement_id === l.emplacement_id;
  const memeUnite = avant !== null && enMetres(avant) === enMetres(l);
  if (surPlace && !memeUnite) suivi.unites.set(id, note);
  if (!(surPlace && memeUnite && active(avant) && aCourir(avant, jour))) suivi.occupations.set(id, note);
}

/** L'occupation d'une plantation passe-t-elle de mètres en pains ou l'inverse, sur la même planche ? Jugé en fin de lot. */
export function changeDUnite(avant: Ligne, recu: Ligne): boolean {
  const apres = { ...avant, ...recu };
  return avant.emplacement_id === apres.emplacement_id && enMetres(avant) !== enMetres(apres) && enMetres(apres) !== (apres.nombre_places != null);
}

/** Fin de lot : null si tout va bien, sinon l'écriture fautive et le refus. `jour` : celui du serveur. */
export async function verifierHorsSolFinDeLot(tx: TransactionDb, suivi: SuiviHorsSol, gerees: ReadonlySet<string>, jour: string): Promise<{ readonly index: number; readonly refus: Refus } | null> {
  const refuser = (note: Note, precision: string) => ({ index: note.index, refus: invalide(precision, note.fermeId) });
  if (suivi.unites.size > 0) {
    const r = await tx.execute<{ id: string; emplacement_id: string; de_plantation: boolean; accordee: boolean }>(
      sql`SELECT o.id::text AS id, o.emplacement_id::text AS emplacement_id, o.plantation_id IS NOT NULL AS de_plantation,
                 (o.nombre_places IS NOT NULL) = (e.sorte = 'gouttiere') AS accordee
          FROM occupation o JOIN emplacement e ON e.id = o.emplacement_id AND e.ferme_id = o.ferme_id
          WHERE o.id = ANY(${sql.param([...suivi.unites.keys()])}::uuid[]) ORDER BY o.id`,
    );
    for (const o of r.rows) {
      const note = suivi.unites.get(o.id);
      if (note === undefined) continue;
      // Une pérenne ne change d'unité que pour prendre celle de sa planche.
      if (o.de_plantation && !o.accordee) return refuser(note, PRECISION_PLACE_DE_PLANTATION);
      if ((suivi.sortes.has(o.emplacement_id) || o.de_plantation) && !gerees.has(note.fermeId)) return refuser(note, PRECISION_SEUL_LE_GERANT_HORS_SOL);
    }
  }
  // De même en deux envois : un emplacement cultivé ne change d'unité que par le gérant.
  const changes = [...suivi.emplacements].filter(([id, note]) => suivi.sortes.has(id) && !gerees.has(note.fermeId)).map(([id]) => id);
  if (changes.length > 0) {
    const r = await tx.execute<{ id: string }>(
      sql`SELECT o.emplacement_id::text AS id FROM occupation o
          WHERE o.emplacement_id = ANY(${sql.param(changes)}::uuid[]) AND o.supprime_le IS NULL AND ${sql.raw(finOccupationPostgres('o'))} > ${jour}::date
          ORDER BY o.emplacement_id LIMIT 1`,
    );
    const note = suivi.emplacements.get(r.rows[0]?.id ?? '');
    if (note !== undefined) return refuser(note, PRECISION_SEUL_LE_GERANT_HORS_SOL);
  }
  if (suivi.emplacements.size === 0 && suivi.occupations.size === 0) return null;
  const r = await tx.execute<{ id: string; emplacement_id: string; code: string; gouttiere: boolean }>(
    sql`SELECT o.id::text AS id, o.emplacement_id::text AS emplacement_id, e.code, e.sorte = 'gouttiere' AS gouttiere
        FROM occupation o JOIN emplacement e ON e.id = o.emplacement_id AND e.ferme_id = o.ferme_id
        WHERE (o.id = ANY(${sql.param([...suivi.occupations.keys()])}::uuid[]) OR o.emplacement_id = ANY(${sql.param([...suivi.emplacements.keys()])}::uuid[]))
          AND (e.sorte = 'gouttiere') = (o.longueur_m IS NOT NULL) AND e.supprime_le IS NULL
          AND o.supprime_le IS NULL AND ${sql.raw(finOccupationPostgres('o'))} > ${jour}::date
        ORDER BY e.code, o.id LIMIT 1`,
  );
  const [fautive] = r.rows;
  if (fautive === undefined) return null;
  const emplacement = suivi.emplacements.get(fautive.emplacement_id);
  const note = emplacement ?? suivi.occupations.get(fautive.id);
  if (note === undefined) return null;
  const code = fautive.code.slice(0, 24);
  return refuser(note, (emplacement === undefined ? precisionCulture : precisionSorte)(code, fautive.gouttiere));
}
