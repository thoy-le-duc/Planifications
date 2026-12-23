/**
 * T105 — ce que la dictée garde sur l'appareil : l'accord (envoi à DeepSeek) et les phrases dictées
 * jusqu'à leur réponse, chacune avec son jour, sa planche, son compte et sa ferme : jamais renvoyée pour
 * un autre, jamais datée d'un autre jour. Effacées à la déconnexion (connexion/deconnexion.ts, clés
 * « planif.dictee… »). Stockage indisponible : rien n'est gardé.
 */
import type { DemandeDictee } from '@planif/core/dictee';

export type StockageDictee = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const CLE_ACCORD = 'planif.dictee.accord';
const CLE_ATTENTE = 'planif.dictee.attente';
/** Au-delà, les plus anciennes partent : une journée au champ sans réseau tient largement. */
const PHRASES_MAX = 30;

export interface PhraseGardee {
  readonly texte: string;
  /** 'AAAA-MM-JJ' : le jour où elle a été dictée. */
  readonly jour: string;
  readonly ici: { readonly id: string; readonly nom: string } | null;
  /** Faute de réseau : elle repart d'elle-même. Sinon (refus, délai…), l'utilisateur la renvoie. */
  readonly automatique: boolean;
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
  if (typeof p.texte !== 'string' || typeof p.jour !== 'string') return null;
  return { texte: p.texte, jour: p.jour, ici: typeof ici.id === 'string' && typeof ici.nom === 'string' ? { id: ici.id, nom: ici.nom } : null, automatique: p.automatique === true };
}

/** Toutes les phrases de l'appareil, par « utilisateur/ferme ». */
function lireTout(s: StockageDictee): Readonly<Record<string, unknown>> {
  try {
    return objet(JSON.parse(s.getItem(CLE_ATTENTE) ?? '{}') as unknown);
  } catch {
    return {};
  }
}

const cleDe = (utilisateurId: string, fermeId: string): string => `${utilisateurId}/${fermeId}`;

/** Phrases gardées de ce compte pour cette ferme, la plus ancienne d'abord. */
export function phrasesGardees(s: StockageDictee, utilisateurId: string, fermeId: string): readonly PhraseGardee[] {
  const l = lireTout(s)[cleDe(utilisateurId, fermeId)];
  return Array.isArray(l) ? l.flatMap((v: unknown) => phrase(v) ?? []) : [];
}

function ranger(s: StockageDictee, utilisateurId: string, fermeId: string, liste: readonly PhraseGardee[]): boolean {
  const cle = cleDe(utilisateurId, fermeId);
  const autres = Object.entries(lireTout(s)).filter(([c]) => c !== cle);
  const suite = liste.length === 0 ? autres : [...autres, [cle, liste.slice(-PHRASES_MAX)]];
  try {
    if (suite.length === 0) s.removeItem(CLE_ATTENTE);
    else s.setItem(CLE_ATTENTE, JSON.stringify(Object.fromEntries(suite)));
    return true;
  } catch {
    return false;
  }
}

/** Garde la phrase (à sa place si elle y est déjà) ; vrai si c'est fait. */
export function garderPhrase(s: StockageDictee, utilisateurId: string, fermeId: string, p: PhraseGardee): boolean {
  const liste = phrasesGardees(s, utilisateurId, fermeId);
  return ranger(s, utilisateurId, fermeId, liste.some((x) => x.texte === p.texte) ? liste.map((x) => (x.texte === p.texte ? p : x)) : [...liste, p]);
}

export function oublierPhrase(s: StockageDictee, utilisateurId: string, fermeId: string, texte: string): void {
  ranger(s, utilisateurId, fermeId, phrasesGardees(s, utilisateurId, fermeId).filter((x) => x.texte !== texte));
}
