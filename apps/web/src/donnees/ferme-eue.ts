/**
 * T125 : ce téléphone a déjà montré une ferme à ce compte. Sans ferme ensuite, son accès a été retiré
 * (ou la ferme supprimée) : l'écran le dit, au lieu de seulement proposer d'en créer une. Effacé à la
 * déconnexion (connexion/deconnexion.ts). JavaScript de démarrage : aucun import.
 */
export const cleFermeEue = (utilisateurId: string): string => `planif.ferme-eue.${utilisateurId}`;

export function noterFermeEue(stockage: Pick<Storage, 'setItem'>, utilisateurId: string): void {
  try {
    stockage.setItem(cleFermeEue(utilisateurId), '1');
  } catch {
    // Stockage refusé : seul le message de retrait manquera.
  }
}

export function aEuUneFerme(stockage: Pick<Storage, 'getItem'>, utilisateurId: string): boolean {
  try {
    return stockage.getItem(cleFermeEue(utilisateurId)) !== null;
  } catch {
    return false;
  }
}
