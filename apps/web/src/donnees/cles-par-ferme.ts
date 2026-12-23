/**
 * Clés du stockage local qui gardent quelque chose d'UNE ferme (T125), réunies ici : quand le compte
 * n'en est plus membre, tout ce qu'elles gardent est effacé (./fermes-quittees.ts). Une clé de plus
 * par ferme s'ajoute à `EFFACEURS` ; toute clé « planif… » se classe dans `CLES_CONNUES`, sinon
 * fermes-quittees.test.ts échoue.
 */
import { cleInstantane } from '../ecrans/aujourdhui/cle-instantane.ts';
import { cleInstantanePlan } from '../ecrans/plan/cle-instantane.ts';

/** Le localStorage ; `key`, `length` et `removeItem` manquent aux stockages de repli, qui ne gardent rien. */
export type StockageFermes = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem' | 'key' | 'length'>>;

/** Imports de tableur (T14b) : passés, et modèles de correspondance. */
export const cleHistoriqueImport = (fermeId: string): string => `planif:import:historique:${fermeId}`;
export const cleModelesImport = (fermeId: string): string => `planif:import:modeles:${fermeId}`;
/** Parcours « Démarrer votre ferme » replié (T65). */
export const cleRepliDemarrer = (fermeId: string): string => `planif.demarrer.replie.${fermeId}`;
/** Phrases dictées pas encore validées (T105) : un objet dont chaque champ est « compte/ferme ». */
export const CLE_PHRASES_DICTEES = 'planif.dictee.attente';
export const champPhrases = (utilisateurId: string, fermeId: string): string => `${utilisateurId}/${fermeId}`;

/** Préfixes de toutes les clés de l'appli : gardent-elles quelque chose d'une ferme ? */
export const CLES_CONNUES: Readonly<Record<string, 'ferme' | 'compte' | 'appareil'>> = {
  'planif.aujourdhui.': 'ferme',
  'planif.plan.': 'ferme',
  'planif:import:': 'ferme',
  'planif.demarrer.replie.': 'ferme',
  'planif.dictee.attente': 'ferme',
  // Un identifiant de ferme au plus, jamais une donnée ; le choix revient avec l'adhésion (T11).
  'planif.ferme-active.': 'compte',
  'planif.ferme-montree.': 'compte',
  'planif.ferme-creee.': 'compte',
  'planif.ferme-en-cours.': 'compte',
  'planif.ferme-eue.': 'compte',
  'planif.refus-vus.': 'compte',
  'planif.session': 'compte',
  'planif.effacement-en-attente': 'compte',
  'planif.dictee.accord': 'compte',
  'planif.theme': 'appareil',
  'planif.installation.': 'appareil',
  'planif.plan3d.': 'appareil',
  'planif.vue3d.': 'appareil',
  'planif:rechargement': 'appareil',
};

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
  PHRASES,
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
