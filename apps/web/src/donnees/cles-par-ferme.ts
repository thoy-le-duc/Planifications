/**
 * Clés du stockage local qui gardent quelque chose d'UNE ferme (T125), réunies ici : quand le compte
 * n'en est plus membre, tout ce qu'elles gardent est effacé (./fermes-quittees.ts). Une clé de plus
 * par ferme s'ajoute à `EFFACEURS` (même fichier que l'effacement) ; toute clé « planif… » se classe
 * dans `CLES_CONNUES`, sinon fermes-quittees.test.ts échoue. Noms seuls ici : les écrans s'en servent
 * (jusqu'au morceau de la vue 3D), sans embarquer l'effacement.
 */
/** Imports de tableur (T14b) : passés, et modèles de correspondance. */
export const cleHistoriqueImport = (fermeId: string): string => `planif:import:historique:${fermeId}`;
export const cleModelesImport = (fermeId: string): string => `planif:import:modeles:${fermeId}`;
/** Parcours « Démarrer votre ferme » replié (T65). */
export const cleRepliDemarrer = (fermeId: string): string => `planif.demarrer.replie.${fermeId}`;
/** Phrases dictées pas encore validées (T105) : un objet dont chaque champ est « compte/ferme ». */
export const CLE_PHRASES_DICTEES = 'planif.dictee.attente';
export const champPhrases = (utilisateurId: string, fermeId: string): string => `${utilisateurId}/${fermeId}`;

/** T163 : la nouvelle série pas encore planifiée, une par compte et par ferme. */
export const prefixeBrouillonSerie = (utilisateurId: string): string => `planif.brouillon.serie.${utilisateurId}.`;
export const cleBrouillonSerie = (utilisateurId: string, fermeId: string): string => `${prefixeBrouillonSerie(utilisateurId)}${fermeId}`;

/** T196 : volume de bouillie à l'hectare et contenance de la cuve. */
export const cleBouillie = (fermeId: string): string => `planif.bouillie.${fermeId}`;

/** Préfixes de toutes les clés de l'appli : gardent-elles quelque chose d'une ferme ? */
export const CLES_CONNUES: Readonly<Record<string, 'ferme' | 'compte' | 'appareil'>> = {
  'planif.aujourdhui.': 'ferme',
  'planif.plan.': 'ferme',
  'planif:import:': 'ferme',
  'planif.demarrer.replie.': 'ferme',
  'planif.dictee.attente': 'ferme',
  'planif.arrachages.': 'ferme',
  'planif.brouillon.serie.': 'ferme',
  'planif.bouillie.': 'ferme',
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
