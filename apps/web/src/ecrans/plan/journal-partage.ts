/**
 * T157 — le journal de toute la ferme (`lireJournalDeFerme`), lu une fois et gardé en mémoire : le plan complet de
 * Planches et la voix s'en servent, au lieu de relire l'histoire à chaque question. Oublié dès que le journal ou les
 * occupations changent. Un témoin (la dernière saisie de la ferme, une recherche d'index) évite de répondre avec un
 * journal d'avant pendant l'instant où le changement n'est pas encore signalé.
 */
import type { SaisieDeCulture } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';
import { lireJournalDeFerme, type JournalReel } from './journal-reel.ts';

type Ligne = Readonly<Record<string, unknown>>;

interface Partage {
  /** Ses changements sont suivis : sinon, rien n'est gardé. */
  suivi: boolean;
  /** Changements signalés depuis le début. */
  changements: number;
  lu: { readonly journal: JournalReel; readonly temoin: string; parSerie: ReadonlyMap<string, readonly SaisieDeCulture[]> | null } | null;
  enCours: Promise<JournalReel> | null;
}

const partages = new WeakMap<PorteDonnees, Map<string, Partage>>();

function partageDe(porte: PorteDonnees, fermeId: string): Partage {
  let parFerme = partages.get(porte);
  if (parFerme === undefined) partages.set(porte, (parFerme = new Map<string, Partage>()));
  let p = parFerme.get(fermeId);
  if (p === undefined) parFerme.set(fermeId, (p = { suivi: false, changements: 0, lu: null, enCours: null }));
  return p;
}

/** Qui surveille déjà le journal et les occupations (le cache du plan) le dit ici à chaque changement. */
export function annoncerChangements(porte: PorteDonnees, fermeId: string): () => void {
  const p = partageDe(porte, fermeId);
  p.suivi = true;
  return () => {
    p.changements++;
    p.lu = null;
  };
}

/** Sans personne pour le dire (la voix, Planches jamais ouvert) : une surveillance à lui. */
function suivre(porte: PorteDonnees, fermeId: string): Partage {
  const p = partageDe(porte, fermeId);
  if (p.suivi) return p;
  const change = annoncerChangements(porte, fermeId);
  let commencee = false;
  porte.surveiller({ sql: 'SELECT 1 AS signal', tables: ['evenement', 'occupation'] }, () => {
    if (commencee) change();
    commencee = true;
  });
  return p;
}

const lireTemoin = async (porte: PorteDonnees, fermeId: string): Promise<string> =>
  (await porte.lire<{ readonly temoin: string | null }>('SELECT MAX(horodatage) AS temoin FROM evenement WHERE ferme_id = ?', [fermeId]))[0]?.temoin ?? '';

/** Lit le journal de la ferme et le garde. Toujours une vraie lecture : l'appelant sait qu'il a changé. */
export function lireEtGarder(porte: PorteDonnees, fermeId: string, occupations: Promise<readonly Ligne[]> | readonly Ligne[], patienter?: () => Promise<void>): Promise<JournalReel> {
  const p = partageDe(porte, fermeId);
  const { changements } = p;
  const lecture = (async () => {
    const lues = await occupations;
    const temoin = await lireTemoin(porte, fermeId);
    const journal = await lireJournalDeFerme(porte, fermeId, lues, patienter);
    if (p.suivi && p.changements === changements) p.lu = { journal, temoin, parSerie: null };
    return journal;
  })();
  p.enCours = lecture;
  const finir = (): void => {
    if (p.enCours === lecture) p.enCours = null;
  };
  lecture.then(finir, finir);
  return lecture;
}

/** Prépare le journal de la ferme pour les questions à venir, s'il n'est pas déjà lu ou en train de l'être. */
export async function preparerJournal(porte: PorteDonnees, fermeId: string, patienter?: () => Promise<void>): Promise<void> {
  const p = suivre(porte, fermeId);
  if (p.lu !== null) return;
  await (p.enCours ??
    lireEtGarder(porte, fermeId, porte.lire<Ligne>('SELECT serie_id, emplacement_id, prevu_au FROM occupation WHERE ferme_id = ? AND serie_id IS NOT NULL AND supprime_le IS NULL', [fermeId]), patienter));
}

/** Les saisies de ces séries, si le journal gardé est à jour ; sinon null (à lire). */
export async function journalPret(porte: PorteDonnees, fermeId: string, serieIds: readonly string[]): Promise<readonly SaisieDeCulture[] | null> {
  const p = partageDe(porte, fermeId);
  const { lu } = p;
  if (lu === null) return null;
  const temoin = await lireTemoin(porte, fermeId);
  if (temoin !== lu.temoin || p.lu !== lu) return null;
  if (lu.parSerie === null) {
    const parSerie = new Map<string, SaisieDeCulture[]>();
    for (const s of lu.journal.saisies) {
      const siennes = parSerie.get(s.serieId);
      if (siennes === undefined) parSerie.set(s.serieId, [s]);
      else siennes.push(s);
    }
    lu.parSerie = parSerie;
  }
  const { parSerie } = lu;
  return serieIds.flatMap((id) => parSerie.get(id) ?? []);
}
