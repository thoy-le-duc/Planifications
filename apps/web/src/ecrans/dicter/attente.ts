/**
 * T105 — ce que la dictée garde sur l'appareil : l'accord (envoi à DeepSeek) et les phrases dictées
 * jusqu'à « Valider » ou « Abandonner », chacune avec son identifiant, son jour, sa planche, son compte et sa ferme : jamais renvoyée pour
 * un autre, jamais datée d'un autre jour. Effacées à la déconnexion (connexion/deconnexion.ts, clés
 * « planif.dictee… »). Stockage indisponible : rien n'est gardé.
 */
import type { DemandeDictee } from '@planif/core/dictee';
import { champPhrases, CLE_PHRASES_DICTEES } from '../../donnees/cles-par-ferme.ts';

export type StockageDictee = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const CLE_ACCORD = 'planif.dictee.accord';
const CLE_ATTENTE = CLE_PHRASES_DICTEES;

/** Première ligne écrite pour une phrase : présente dans la base, la phrase est déjà notée. */
export interface Preuve {
  readonly table: 'serie' | 'evenement' | 'plantation';
  readonly id: string;
  /** T154 : la plantation existait déjà ; c'est son arrachage qui prouve l'écriture. */
  readonly arrachee?: true;
}

export interface PhraseGardee {
  /** Deux phrases identiques restent deux phrases. */
  readonly id: string;
  readonly texte: string;
  /** 'AAAA-MM-JJ' : le jour où elle a été dictée. */
  readonly jour: string;
  readonly ici: { readonly id: string; readonly nom: string } | null;
  /** Faute de réseau : elle repart d'elle-même. Sinon (refus, délai…), l'utilisateur la renvoie. */
  readonly automatique: boolean;
  /** Posée juste avant d'écrire : l'appli peut être fermée avant d'oublier la phrase. */
  readonly preuve?: Preuve;
}

export const demandeDe = (p: PhraseGardee): DemandeDictee => ({ texte: p.texte, aujourdhui: p.jour, ...(p.ici === null ? {} : { ici: p.ici.id }) });

export function accordDonne(s: StockageDictee): boolean {
  try {
    return s.getItem(CLE_ACCORD) !== null;
  } catch {
    return false;
  }
}

export function donnerAccord(s: StockageDictee): void {
  try {
    s.setItem(CLE_ACCORD, '1');
  } catch {
    // Accord redemandé à la prochaine ouverture.
  }
}

export function retirerAccord(s: StockageDictee): void {
  for (const cle of [CLE_ACCORD, CLE_ATTENTE]) {
    try {
      s.removeItem(cle);
    } catch {
      // Rien de lisible à retirer.
    }
  }
}

const objet = (v: unknown): Readonly<Record<string, unknown>> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function phrase(v: unknown): PhraseGardee | null {
  const p = objet(v);
  const ici = objet(p.ici);
  const preuve = objet(p.preuve);
  if (typeof p.id !== 'string' || typeof p.texte !== 'string' || typeof p.jour !== 'string') return null;
  return {
    id: p.id,
    texte: p.texte,
    jour: p.jour,
    ici: typeof ici.id === 'string' && typeof ici.nom === 'string' ? { id: ici.id, nom: ici.nom } : null,
    automatique: p.automatique === true,
    ...(typeof preuve.id === 'string' && (preuve.table === 'serie' || preuve.table === 'evenement' || preuve.table === 'plantation') ? { preuve: { table: preuve.table, id: preuve.id, ...(preuve.arrachee === true ? { arrachee: true } : {}) } } : {}),
  };
}

/** Toutes les phrases de l'appareil, par « utilisateur/ferme ». */
function lireTout(s: StockageDictee): Readonly<Record<string, unknown>> {
  try {
    return objet(JSON.parse(s.getItem(CLE_ATTENTE) ?? '{}') as unknown);
  } catch {
    return {};
  }
}

const cleDe = champPhrases;

/** Phrases gardées de ce compte pour cette ferme, la plus ancienne d'abord. */
export function phrasesGardees(s: StockageDictee, utilisateurId: string, fermeId: string): readonly PhraseGardee[] {
  const l = lireTout(s)[cleDe(utilisateurId, fermeId)];
  return Array.isArray(l) ? l.flatMap((v: unknown) => phrase(v) ?? []) : [];
}

function ranger(s: StockageDictee, utilisateurId: string, fermeId: string, liste: readonly PhraseGardee[]): boolean {
  const cle = cleDe(utilisateurId, fermeId);
  const autres = Object.entries(lireTout(s)).filter(([c]) => c !== cle);
  const suite = liste.length === 0 ? autres : [...autres, [cle, liste]];
  try {
    if (suite.length === 0) s.removeItem(CLE_ATTENTE);
    else s.setItem(CLE_ATTENTE, JSON.stringify(Object.fromEntries(suite)));
    return true;
  } catch {
    return false;
  }
}

/** Garde la phrase (à sa place si elle y est déjà) ; vrai si elle se relit (un stockage peut perdre l'écriture sans rien dire). */
export function garderPhrase(s: StockageDictee, utilisateurId: string, fermeId: string, p: PhraseGardee): boolean {
  const liste = phrasesGardees(s, utilisateurId, fermeId);
  return ranger(s, utilisateurId, fermeId, liste.some((x) => x.id === p.id) ? liste.map((x) => (x.id === p.id ? { ...x, ...p } : x)) : [...liste, p]) && phrasesGardees(s, utilisateurId, fermeId).some((x) => x.id === p.id);
}

export function oublierPhrase(s: StockageDictee, utilisateurId: string, fermeId: string, id: string): void {
  ranger(s, utilisateurId, fermeId, phrasesGardees(s, utilisateurId, fermeId).filter((x) => x.id !== id));
}

/** Une validation à la fois entre les onglets de l'appareil (sans verrou dans le navigateur : dans la page seulement). */
export async function chacunSonTour<T>(travail: () => Promise<T>): Promise<T> {
  const { locks } = navigator as { readonly locks?: LockManager | null };
  return locks == null ? travail() : await locks.request('planif-dictee', travail);
}
