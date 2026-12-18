/**
 * Candidats de `trouver_emplacement` (T107), fonctions pures, sans base.
 *
 * Plafonds :
 *   - 2 000 candidats au plus par recherche (MAX_CANDIDATS), planches des zones comprises : une
 *     zone compte une unité par planche (une seule si elle est vide), un emplacement une unité.
 *     Au-delà, la liste est coupée et la réponse le dit (`coupe`), jamais en silence ;
 *   - 200 lignes au plus par page (TAILLE_PAGE) : une zone compte pour une ligne, plus une par
 *     planche imbriquée. Une grande zone se lit donc sur plusieurs pages : elle revient en tête
 *     de chaque page avec la suite de ses planches, sans perte ni doublon.
 *
 * Le décalage d'une page (jeton `suite`) compte des unités, pas des lignes.
 */
import { TAILLE_PAGE } from './pagination.ts';

/** Candidats lus au plus par recherche (au-delà, la liste est coupée et la réponse le dit). */
export const MAX_CANDIDATS = 2_000;

export interface EmplacementCandidat {
  readonly id: string;
  readonly code: string;
  readonly zone_id: string;
  readonly zone: string;
  readonly sorte: string;
}

export interface ZoneCandidate {
  readonly id: string;
  readonly nom: string;
}

export interface PlancheDeZone {
  readonly id: string;
  readonly code: string;
}

/** Une unité de la liste : un emplacement trouvé, ou une planche (ou l'absence de planche) d'une zone trouvée. */
export type Unite =
  | { readonly sorte: 'emplacement'; readonly emplacement: EmplacementCandidat }
  | { readonly sorte: 'zone'; readonly zone: ZoneCandidate; readonly planche: PlancheDeZone | null };

export interface LigneZone {
  readonly id: string;
  readonly sorte: 'zone';
  readonly zone_id: string;
  readonly zone: string;
  readonly planches: PlancheDeZone[];
}

export type LigneCandidat = EmplacementCandidat | LigneZone;

/** Ordre total et stable, indépendant de toute locale : comparaison des unités de code UTF-16. */
export function comparer(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Emplacements triés par zone (nom, puis id), code, puis id. */
export function trierEmplacements(liste: readonly EmplacementCandidat[]): EmplacementCandidat[] {
  return [...liste].sort((a, b) => comparer(a.zone, b.zone) || comparer(a.zone_id, b.zone_id) || comparer(a.code, b.code) || comparer(a.id, b.id));
}

export interface ListeCandidats {
  /** Unités gardées, MAX_CANDIDATS au plus. */
  readonly unites: readonly Unite[];
  /** Vrai quand des unités ont été écartées au-delà de MAX_CANDIDATS. */
  readonly coupe: boolean;
  /** Nombre de candidats (zones et emplacements), pour le verdict unique / ambigu / aucun. */
  readonly nombre: number;
}

/**
 * Liste des unités : les zones (triées par nom puis id), chacune avec ses planches (`planches`,
 * de n'importe quelle zone : seules les siennes sont gardées, triées par code puis id), puis les
 * emplacements trouvés par leur code, dans l'ordre reçu. Coupée à MAX_CANDIDATS.
 */
export function listeCandidats(zones: readonly ZoneCandidate[], planches: readonly EmplacementCandidat[], emplacements: readonly EmplacementCandidat[]): ListeCandidats {
  const unites: Unite[] = [];
  const parZone = new Map<string, EmplacementCandidat[]>();
  for (const p of planches) {
    const liste = parZone.get(p.zone_id);
    if (liste === undefined) parZone.set(p.zone_id, [p]);
    else liste.push(p);
  }
  const zonesTriees = [...zones].sort((a, b) => comparer(a.nom, b.nom) || comparer(a.id, b.id));
  for (const zone of zonesTriees) {
    const siennes = trierEmplacements(parZone.get(zone.id) ?? []);
    if (siennes.length === 0) unites.push({ sorte: 'zone', zone, planche: null });
    for (const p of siennes) unites.push({ sorte: 'zone', zone, planche: { id: p.id, code: p.code } });
  }
  for (const emplacement of emplacements) unites.push({ sorte: 'emplacement', emplacement });
  return { unites: unites.slice(0, MAX_CANDIDATS), coupe: unites.length > MAX_CANDIDATS, nombre: zones.length + emplacements.length };
}

export interface PageCandidats {
  readonly lignes: LigneCandidat[];
  /** Décalage (en unités) de la page suivante, ou null à la dernière page. */
  readonly prochain: number | null;
}

/**
 * Page des unités à partir de `decalage` : TAILLE_PAGE lignes au plus, une zone comptant pour
 * une ligne plus une par planche. Une page prend toujours au moins une unité.
 */
export function pageDeCandidats(unites: readonly Unite[], decalage: number): PageCandidats {
  const lignes: LigneCandidat[] = [];
  let poids = 0;
  let zoneCourante = null as LigneZone | null;
  let i = decalage;
  for (; i < unites.length; i++) {
    const u = unites[i];
    if (u === undefined) break;
    if (u.sorte === 'emplacement') {
      if (poids + 1 > TAILLE_PAGE) break;
      lignes.push(u.emplacement);
      poids += 1;
      zoneCourante = null;
      continue;
    }
    const nouvelle = zoneCourante?.id !== u.zone.id;
    const cout = (nouvelle ? 1 : 0) + (u.planche === null ? 0 : 1);
    if (poids + cout > TAILLE_PAGE) break;
    if (nouvelle || zoneCourante === null) {
      zoneCourante = { id: u.zone.id, sorte: 'zone', zone_id: u.zone.id, zone: u.zone.nom, planches: [] };
      lignes.push(zoneCourante);
    }
    if (u.planche !== null) zoneCourante.planches.push(u.planche);
    poids += cout;
  }
  return { lignes, prochain: i < unites.length ? i : null };
}

/** « 2 000 » : nombre écrit à la française, espace simple entre les milliers. */
export function enMilliers(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** Phrase de la réponse quand la liste est coupée. */
export const PHRASE_COUPE = `Liste coupée : plus de ${enMilliers(MAX_CANDIDATS)} candidats, seuls les ${enMilliers(MAX_CANDIDATS)} premiers sont rendus ; faites préciser la recherche.`;
