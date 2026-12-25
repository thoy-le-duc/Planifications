/**
 * Irrigation et fertirrigation (T57, T56) : ce que lisent et écrivent le formulaire (./SaisieIrrigation.tsx) et la
 * dictée (../dicter/terrain.ts, T143d). Une seule écriture de ces règles : ce qui se dicte et ce qui se tape donnent
 * le même événement.
 */
import { PLAFONDS_SAISIES, validerRecetteFertirrigation, type DateCalendaire, type DetailIrrigation, type RecetteFertirrigationEcrite, type SourceSaisie } from '@planif/core';
import type { RequeteSurveillee, SaisieEvenement } from '@planif/sync';

type Requete<T> = RequeteSurveillee<T> & { readonly convertir: (l: Readonly<Record<string, unknown>>) => T };

export interface VanneLue {
  readonly id: string;
  readonly numero: number | null;
  readonly nom: string;
  readonly debit: number | null;
}

export interface RecetteLue {
  readonly id: string;
  readonly nom: string;
  readonly archivee: boolean;
  readonly recette: RecetteFertirrigationEcrite | null;
}

const texte = (v: unknown): string => (typeof v === 'string' ? v : '');
const nombre = (v: unknown): number | null => (typeof v === 'number' ? v : null);

export const requeteVannes = (fermeId: string): Requete<VanneLue> => ({
  sql: 'SELECT id, numero_vanne, nom, debit_litres_heure FROM secteur_irrigation WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY numero_vanne, id',
  parametres: [fermeId],
  tables: ['secteur_irrigation'],
  convertir: (l) => ({ id: texte(l.id), numero: nombre(l.numero_vanne), nom: texte(l.nom), debit: nombre(l.debit_litres_heure) }),
});

export const requeteRecettes = (fermeId: string): Requete<RecetteLue> => ({
  sql: 'SELECT id, ferme_id, nom, taux_injection, engrais, ec_cible, ph_cible, supprime_le FROM recette_fertirrigation WHERE ferme_id = ? ORDER BY nom, id',
  parametres: [fermeId],
  tables: ['recette_fertirrigation'],
  convertir: (l) => {
    const r = validerRecetteFertirrigation({ ...l });
    return { id: texte(l.id), nom: texte(l.nom), archivee: l.supprime_le !== null && l.supprime_le !== undefined, recette: r.ok ? r.valeur : null };
  },
});

/** Archivés compris : une recette peut porter un engrais retiré de la liste. */
export const requeteNomsEngrais = (fermeId: string): Requete<readonly [string, string]> => ({
  sql: 'SELECT id, nom FROM produit_fertilisant WHERE ferme_id = ?',
  parametres: [fermeId],
  tables: ['produit_fertilisant'],
  convertir: (l) => [String(l.id).toLowerCase(), texte(l.nom)] as const,
});

const deux = (n: number) => String(n).padStart(2, '0');
/** « 20 min », « 1 h », « 1 h 30 ». */
export function texteDureeIrrigation(minutes: number): string {
  if (minutes < 60) return `${String(minutes)} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${String(h)} h` : `${String(h)} h ${deux(m)}`;
}

/** Durée tapée, en minutes entières de 1 à 24 h ; sinon le message à montrer. */
export function lireDuree(saisie: string): { readonly ok: true; readonly minutes: number } | { readonly ok: false; readonly message: string } {
  const t = saisie.trim();
  if (!/^\d+$/.test(t)) return { ok: false, message: 'Indiquez la durée en minutes entières (par exemple 20).' };
  const minutes = Number(t);
  if (minutes < 1) return { ok: false, message: 'La durée doit être d’au moins 1 minute.' };
  if (minutes > PLAFONDS_SAISIES.irrigationMinutes) return { ok: false, message: 'La durée ne peut pas dépasser 24 h (1 440 min).' };
  return { ok: true, minutes };
}

/** L'événement d'une irrigation ; `remplace` : son annulation. */
export function saisieIrrigation(date: string, detail: DetailIrrigation, remplace: SaisieEvenement['remplaceEvenement'], source: SourceSaisie = 'tap'): SaisieEvenement {
  return { type: 'irrigation', date: date as DateCalendaire, source, culture: null, emplacementIds: [], note: null, photos: [], remplaceEvenement: remplace, detail };
}
