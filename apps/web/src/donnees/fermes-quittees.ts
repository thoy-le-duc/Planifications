/**
 * Fermes quittées (T125) : la synchro retire leurs lignes de la base du téléphone ; ce module efface
 * ce que le stockage local en gardait à côté (./cles-par-ferme.ts). Contrat : fermes-quittees.test.ts.
 *
 * Jamais sur un doute, car une phrase dictée pas encore validée n'existe que là : il faut la synchro à
 * jour, la ferme absente de la base du téléphone, ET absente de la réponse du serveur (GET /moi). Une
 * liste pas encore arrivée, vide par erreur ou un téléphone hors ligne n'effacent rien ; on réessaie
 * à la prochaine synchro.
 */
import { cleInstantane } from '../ecrans/aujourdhui/cle-instantane.ts';
import { cleGesteGroupe, cleInstantanePlan } from '../ecrans/plan/cle-instantane.ts';
import { champPhrases, CLE_PHRASES_DICTEES, cleBouillie, cleBrouillonSerie, cleHistoriqueImport, cleModelesImport, cleRepliDemarrer, prefixeBrouillonSerie } from './cles-par-ferme.ts';

/** Le localStorage ; `key`, `length` et `removeItem` manquent aux stockages de repli, qui ne gardent rien. */
export type StockageFermes = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem' | 'key' | 'length'>>;

const objet = (brut: string | null): Readonly<Record<string, unknown>> => {
  try {
    const lu: unknown = JSON.parse(brut ?? '{}');
    return typeof lu === 'object' && lu !== null && !Array.isArray(lu) ? (lu as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** Une façon de ranger par ferme : les fermes qu'on y trouve pour ce compte, et comment en effacer une. */
interface Effaceur {
  readonly fermes: (s: StockageFermes, utilisateurId: string) => readonly string[];
  readonly effacer: (s: StockageFermes, utilisateurId: string, fermeId: string) => void;
}

/** Clé du compte qui garde UNE ferme à la fois, dite dans sa valeur (`fermeId`). */
const parValeur = (cleDe: (utilisateurId: string) => string): Effaceur => ({
  fermes: (s, u) => {
    const { fermeId } = objet(s.getItem(cleDe(u)));
    return typeof fermeId === 'string' ? [fermeId] : [];
  },
  effacer: (s, u, f) => {
    if (objet(s.getItem(cleDe(u))).fermeId === f) s.removeItem?.(cleDe(u));
  },
});

/** Une clé par ferme, l'id en fin de clé. */
const parCle = (cleDe: (fermeId: string) => string): Effaceur => ({
  fermes: (s) => {
    const prefixe = cleDe('');
    return Array.from({ length: s.length ?? 0 }, (_, i) => s.key?.(i) ?? '').flatMap((c) => (c.startsWith(prefixe) ? [c.slice(prefixe.length)] : []));
  },
  effacer: (s, _u, f) => {
    s.removeItem?.(cleDe(f));
  },
});

/** T163 : une clé par compte et par ferme. */
const BROUILLON: Effaceur = {
  fermes: (s, u) => {
    const prefixe = prefixeBrouillonSerie(u);
    return Array.from({ length: s.length ?? 0 }, (_, i) => s.key?.(i) ?? '').flatMap((c) => (c.startsWith(prefixe) ? [c.slice(prefixe.length)] : []));
  },
  effacer: (s, u, f) => {
    s.removeItem?.(cleBrouillonSerie(u, f));
  },
};

const PHRASES: Effaceur = {
  fermes: (s, u) => Object.keys(objet(s.getItem(CLE_PHRASES_DICTEES))).flatMap((c) => (c.startsWith(champPhrases(u, '')) ? [c.slice(u.length + 1)] : [])),
  effacer: (s, u, f) => {
    const tout = objet(s.getItem(CLE_PHRASES_DICTEES));
    const champ = champPhrases(u, f);
    if (!Object.hasOwn(tout, champ)) return;
    const reste = Object.entries(tout).filter(([c]) => c !== champ);
    if (reste.length === 0) s.removeItem?.(CLE_PHRASES_DICTEES);
    else s.setItem(CLE_PHRASES_DICTEES, JSON.stringify(Object.fromEntries(reste)));
  },
};

const EFFACEURS: readonly Effaceur[] = [
  parValeur(cleInstantane),
  parValeur(cleInstantanePlan),
  parCle(cleHistoriqueImport),
  parCle(cleModelesImport),
  parCle(cleRepliDemarrer),
  parCle(cleGesteGroupe),
  parCle(cleBouillie),
  PHRASES,
  BROUILLON,
];

/** Fermes dont le stockage garde quelque chose pour ce compte ; aucune si le stockage est illisible. */
export function fermesRangees(s: StockageFermes, utilisateurId: string): readonly string[] {
  try {
    return [...new Set(EFFACEURS.flatMap((e) => e.fermes(s, utilisateurId)))].filter((f) => f !== '');
  } catch {
    return [];
  }
}

/** Efface tout ce que le stockage garde de cette ferme pour ce compte. */
export function effacerFerme(s: StockageFermes, utilisateurId: string, fermeId: string): void {
  for (const e of EFFACEURS) {
    try {
      e.effacer(s, utilisateurId, fermeId);
    } catch {
      // Stockage refusé : rien de lisible à retirer.
    }
  }
}

export interface OptionsFermesQuittees {
  readonly stockage: StockageFermes;
  readonly utilisateurId: string;
  /** Première synchro finie et service connecté, à l'instant de l'appel. */
  readonly synchronise: () => boolean;
  readonly fermesDeLaBase: () => Promise<readonly string[]>;
  /** Fermes du compte d'après le serveur ; null sans réponse sûre. */
  readonly fermesDuServeur: () => Promise<readonly string[] | null>;
}

export async function effacerFermesQuittees(o: OptionsFermesQuittees): Promise<void> {
  const absentes = async (): Promise<readonly string[]> => {
    const rangees = fermesRangees(o.stockage, o.utilisateurId);
    if (rangees.length === 0) return [];
    const deLaBase = await o.fermesDeLaBase();
    return rangees.filter((f) => !deLaBase.includes(f));
  };
  if (!o.synchronise() || (await absentes()).length === 0) return;
  const duServeur = await o.fermesDuServeur();
  if (duServeur === null) return;
  // Relues après la réponse : une ferme a pu arriver, la synchro se perdre.
  const quittees = (await absentes()).filter((f) => !duServeur.includes(f));
  if (!o.synchronise()) return;
  for (const f of quittees) effacerFerme(o.stockage, o.utilisateurId, f);
}
