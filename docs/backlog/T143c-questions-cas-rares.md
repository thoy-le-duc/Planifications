# T143c — Questions à la voix : cas rares — critique

**Dépend de** : T143. Restes de sa contre-relecture (25 décembre).

1. `packages/core/src/outils/reponses.ts`, `aRecolter` : un traitement est oublié si sa seule planche a été supprimée depuis, ou si la planche est traitée le jour même de l'arrachage noté. Répondre « Pas sûr ».
2. `apps/web/src/ecrans/dicter/EcranDicter.tsx`, `valider` : téléphone qui ne répond pas, ou phrase déjà notée → effacer la réponse au lieu de garder l'ancien chiffre.
3. « Qu'est-ce qu'il y **avait** en E1 en mai ? » dit en juin est lu en mai de l'an prochain. Suivre le temps du verbe.
4. Zone ou date absente de la phrase mais rendue par le modèle : le signaler.
5. Première réponse après l'ouverture : 0,6 à 0,7 s mesurés avant les correctifs, pour 300 ms visés.

## Critères d'acceptation

- [ ] Un test rouge par point, avec ses dates. Première réponse chiffrée avant et après.
