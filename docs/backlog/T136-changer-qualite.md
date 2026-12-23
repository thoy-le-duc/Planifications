# T136 — Changer de qualité en pleine 3D ne délave plus l'image

**Pourquoi.** Trouvé par la relecture de T128 : en passant de « Champ » à « Belle » (ou l'inverse) pendant la vue, la nouvelle toile ne reçoit pas les réglages d'`onCreated` (`apps/web/src/ecrans/plan3d/toile-3d.ts:119-125`). Couleurs délavées, ombres refaites à chaque image (8 appels de dessin de plus), donc téléphone qui chauffe. Recharger corrige. La qualité peut changer seule quand l'appli juge le téléphone trop lent.

Cause probable, à vérifier : `render` part avant la fin de `configure`.

## Critères d'acceptation

1. Après un changement de qualité dans la vue, l'image est la même que si on avait ouvert directement dans cette qualité : espace de couleurs, exposition, ombres. Test sur les réglages du moteur, dans les deux sens.
2. Au repos, aucune image dessinée ni carte d'ombres refaite après le changement.
3. L'ancienne toile et ses matières sont libérées.
4. Une bascule automatique (téléphone trop lent) suit la même règle.
5. Bornes, budgets et tests existants inchangés.
