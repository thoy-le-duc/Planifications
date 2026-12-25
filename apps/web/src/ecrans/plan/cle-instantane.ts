/**
 * Clé de l'instantané du début du plan d'un utilisateur (T11g, ./instantane.ts). Seule dans son
 * fichier : la déconnexion (connexion/deconnexion.ts) l'efface sans charger l'écran.
 */
export const cleInstantanePlan = (utilisateurId: string): string => `planif.plan.${utilisateurId}`;
/** T157 : le dernier geste groupé (arrachages) de cette ferme : de quoi l'annuler après une coupure. */
export const cleGesteGroupe = (fermeId: string): string => `planif.arrachages.${fermeId}`;
