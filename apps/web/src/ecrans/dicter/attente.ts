/**
 * T105 — ce que la dictée garde sur l'appareil : l'accord (envoi à DeepSeek) et les phrases dictées sans
 * réseau, chacune avec son compte et sa ferme : jamais renvoyée pour un autre. Effacées à la
 * déconnexion (connexion/deconnexion.ts, clés « planif.dictee… »). Stockage indisponible : rien n'est gardé.
 */
import type { DemandeDictee } from '@planif/core/dictee';

export type StockageDictee = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const CLE_ACCORD = 'planif.dictee.accord';
const CLE_ATTENTE = 'planif.dictee.attente';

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

/** Phrases en attente, par « utilisateur/ferme ». */
type Attentes = Readonly<Record<string, DemandeDictee>>;

function lireTout(s: StockageDictee): Attentes {
  try {
    const v = JSON.parse(s.getItem(CLE_ATTENTE) ?? '{}') as unknown;
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Attentes) : {};
  } catch {
    return {};
  }
}

const cleDe = (utilisateurId: string, fermeId: string): string => `${utilisateurId}/${fermeId}`;

export function phraseEnAttente(s: StockageDictee, utilisateurId: string, fermeId: string): DemandeDictee | null {
  const d: Partial<DemandeDictee> | undefined = lireTout(s)[cleDe(utilisateurId, fermeId)];
  if (typeof d?.texte !== 'string' || typeof d.aujourdhui !== 'string') return null;
  return { texte: d.texte, aujourdhui: d.aujourdhui, ...(typeof d.ici === 'string' ? { ici: d.ici } : {}) };
}

/** Garde (ou retire, avec null) la phrase de ce compte pour cette ferme ; vrai si c'est fait. */
export function garderPhrase(s: StockageDictee, utilisateurId: string, fermeId: string, demande: DemandeDictee | null): boolean {
  const cle = cleDe(utilisateurId, fermeId);
  const autres = Object.fromEntries(Object.entries(lireTout(s)).filter(([c]) => c !== cle));
  const suite: Attentes = demande === null ? autres : { ...autres, [cle]: demande };
  try {
    if (Object.keys(suite).length === 0) s.removeItem(CLE_ATTENTE);
    else s.setItem(CLE_ATTENTE, JSON.stringify(suite));
    return true;
  } catch {
    return false;
  }
}
