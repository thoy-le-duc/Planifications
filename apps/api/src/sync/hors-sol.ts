/**
 * T152 — planche cultivée passée en gouttière. Contrat : planche-en-gouttiere.integration.test.ts.
 *
 * Garde-fou de fin de lot : aucune écriture ne LAISSE une gouttière avec, en cours ou à venir, une
 * occupation comptée en mètres. Seul ce que le lot fait naître est refusé : chaque écriture note ici ce
 * qu'elle a pu créer, et l'état final est relu une fois tout le lot écrit, quel que soit son ordre. Une
 * gouttière qui était déjà dans ce cas n'est ni corrigée ni bloquée.
 *
 * La même fin de lot juge les occupations qui changent d'unité sur place (mètres ↔ pains) : avec leur
 * emplacement, c'est la déclaration ou son annulation, réservées au gérant ; et l'occupation d'une
 * plantation pérenne ne change d'unité que là.
 */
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
  /** Emplacements devenus gouttières, ou gouttières rétablies. */
  readonly gouttieres: Map<string, Note>;
  /** Emplacements passés en gouttière, ou qui ont cessé d'en être. */
  readonly sortes: Set<string>;
  /** Occupations qui n'étaient pas, avant, en mètres en cours ou à venir sur ce même emplacement. */
  readonly occupations: Map<string, Note>;
  /** Occupations passées de mètres en pains, ou l'inverse, sur le même emplacement. */
  readonly unites: Map<string, Note>;
}
export const aucunHorsSol = (): SuiviHorsSol => ({ gouttieres: new Map(), sortes: new Set(), occupations: new Map(), unites: new Map() });

const PRECISION_SEUL_LE_GERANT_HORS_SOL = 'seul le gérant peut déclarer une planche cultivée hors-sol, ou revenir en arrière';
export const PRECISION_PLACE_DE_PLANTATION = 'la place d’une plantation ne change pas : elle s’arrache, ou s’annule';
const precisionSansPlaces = (code: string): string => `la gouttière ${code.slice(0, 24)} porterait une culture comptée en mètres : déclarez-la hors-sol, avec ses pains, depuis la fiche de la planche`;

const invalide = (precision: string, fermeId: string): Refus => ({ motif: 'ecriture_invalide', precision, fermeId });
const active = (l: Ligne): boolean => l.supprime_le == null;

/** Après l'écriture d'un emplacement (`avant` : null à la création). */
export function noterEmplacement(suivi: SuiviHorsSol, l: Ligne, avant: Ligne | null, note: Note): void {
  const id = String(l.id);
  const [apres, etait] = [l.sorte === 'gouttiere', avant?.sorte === 'gouttiere'];
  if (avant !== null && apres !== etait) suivi.sortes.add(id);
  if (apres && active(l) && !(etait && avant !== null && active(avant))) suivi.gouttieres.set(id, note);
}

/** L'occupation finit-elle après `jour` ? Le réel prime sur le prévu, comme dans le cœur. */
const aCourir = (l: Ligne, jour: string): boolean => String(l.reel_au ?? l.prevu_au) > jour;
const enMetres = (l: Ligne): boolean => l.longueur_m != null;

/** Après l'écriture d'une occupation (`avant` : null à la création). */
export function noterOccupation(suivi: SuiviHorsSol, l: Ligne, avant: Ligne | null, jour: string, note: Note): void {
  const id = String(l.id);
  const surPlace = avant !== null && avant.emplacement_id === l.emplacement_id;
  if (surPlace && enMetres(avant) !== enMetres(l)) suivi.unites.set(id, note);
  if (!(surPlace && active(avant) && enMetres(avant) && aCourir(avant, jour))) suivi.occupations.set(id, note);
}

/** L'occupation d'une plantation passe-t-elle de mètres en pains ou l'inverse, sur la même planche ? Jugé en fin de lot. */
export function changeDUnite(avant: Ligne, recu: Ligne): boolean {
  const apres = { ...avant, ...recu };
  return avant.emplacement_id === apres.emplacement_id && enMetres(avant) !== enMetres(apres) && enMetres(apres) !== (apres.nombre_places != null);
}

/** Fin de lot : null si tout va bien, sinon l'écriture fautive et le refus. `jour` : celui du serveur. */
export async function verifierHorsSolFinDeLot(tx: TransactionDb, suivi: SuiviHorsSol, gerees: ReadonlySet<string>, jour: string): Promise<{ readonly index: number; readonly refus: Refus } | null> {
  if (suivi.unites.size > 0) {
    const r = await tx.execute<{ id: string; emplacement_id: string; de_plantation: boolean; en_places: boolean; gouttiere: boolean }>(
      sql`SELECT o.id::text AS id, o.emplacement_id::text AS emplacement_id, o.plantation_id IS NOT NULL AS de_plantation,
                 o.nombre_places IS NOT NULL AS en_places, e.sorte = 'gouttiere' AS gouttiere
          FROM occupation o JOIN emplacement e ON e.id = o.emplacement_id AND e.ferme_id = o.ferme_id
          WHERE o.id = ANY(${sql.param([...suivi.unites.keys()])}::uuid[]) ORDER BY o.id`,
    );
    for (const o of r.rows) {
      const note = suivi.unites.get(o.id);
      if (note === undefined) continue;
      const declaree = suivi.sortes.has(o.emplacement_id);
      // Une gouttière déjà en défaut se corrige sans changer de sorte ; une planche ne se rend aux mètres qu'en cessant d'être gouttière.
      if (o.de_plantation && (o.en_places !== o.gouttiere || (!o.en_places && !declaree))) return { index: note.index, refus: invalide(PRECISION_PLACE_DE_PLANTATION, note.fermeId) };
      if ((declaree || o.de_plantation) && !gerees.has(note.fermeId)) return { index: note.index, refus: invalide(PRECISION_SEUL_LE_GERANT_HORS_SOL, note.fermeId) };
    }
  }
  // De même en deux envois : une planche cultivée ne devient gouttière que par le gérant.
  const devenues = [...suivi.gouttieres].filter(([id, note]) => suivi.sortes.has(id) && !gerees.has(note.fermeId));
  if (devenues.length > 0) {
    const r = await tx.execute<{ id: string }>(
      sql`SELECT o.emplacement_id::text AS id FROM occupation o
          WHERE o.emplacement_id = ANY(${sql.param(devenues.map(([id]) => id))}::uuid[]) AND o.supprime_le IS NULL AND COALESCE(o.reel_au, o.prevu_au) > ${jour}::date
          ORDER BY o.emplacement_id LIMIT 1`,
    );
    const note = suivi.gouttieres.get(r.rows[0]?.id ?? '');
    if (note !== undefined) return { index: note.index, refus: invalide(PRECISION_SEUL_LE_GERANT_HORS_SOL, note.fermeId) };
  }
  if (suivi.gouttieres.size === 0 && suivi.occupations.size === 0) return null;
  const r = await tx.execute<{ id: string; emplacement_id: string; code: string }>(
    sql`SELECT o.id::text AS id, o.emplacement_id::text AS emplacement_id, e.code
        FROM occupation o JOIN emplacement e ON e.id = o.emplacement_id AND e.ferme_id = o.ferme_id
        WHERE (o.id = ANY(${sql.param([...suivi.occupations.keys()])}::uuid[]) OR o.emplacement_id = ANY(${sql.param([...suivi.gouttieres.keys()])}::uuid[]))
          AND e.sorte = 'gouttiere' AND e.supprime_le IS NULL
          AND o.supprime_le IS NULL AND o.longueur_m IS NOT NULL AND COALESCE(o.reel_au, o.prevu_au) > ${jour}::date
        ORDER BY e.code, o.id LIMIT 1`,
  );
  const [fautive] = r.rows;
  if (fautive === undefined) return null;
  const note = suivi.gouttieres.get(fautive.emplacement_id) ?? suivi.occupations.get(fautive.id);
  return note === undefined ? null : { index: note.index, refus: invalide(precisionSansPlaces(fautive.code), note.fermeId) };
}
