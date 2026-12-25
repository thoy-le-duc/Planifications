# T171 — Copier une saison, conflits et rotation annoncés — critique

**Demande de Théophane (25 décembre).** Repartir du plan de l'an dernier, sans remettre les mêmes familles au même endroit.

**Dépend de** : T157, T167, T169. **Critique** : écrit des dizaines de séries d'un coup, et les annule. **Périmètre** : `packages/core/src/planification/`, `packages/sync/`, `apps/api/src/sync/`, écrans Planches et saisons.

## Règles

1. « Copier vers 2028 » depuis une saison : on choisit la saison d'arrivée et les cultures (toutes d'avance). Les pérennes restent en place et ne sont pas copiées.
2. **Dates** : même semaine ISO l'année d'arrivée ; semaine 53 absente → semaine 52.
3. Seul le prévu est copié : ni récoltes, ni travaux faits, ni traitements. Une série arrachée tôt ou ratée est décochée d'avance, avec la raison.
4. **Bilan avant d'écrire** : nombre de séries et de planches, conflits avec ce qui est déjà prévu, fautes de rotation, une par une et en total.
5. **Où** : « mêmes planches », « décaler pour la rotation » ou « sans planche ». Le décalage est calculé, dans l'ordre des planches de même sorte et de même abri ; ce qui ne trouve pas de place reste sans planche, et c'est dit.
6. **Une seule annulation** pour toute la copie, tant qu'aucune série copiée n'a de saisie. Sinon, seules les séries sans saisie sont annulées, et c'est annoncé.
7. Copier deux fois : l'appli le voit et prévient.
8. Écriture par lots (`ECRITURES_MAX_PAR_LOT`), reprise après coupure sans doublon.

## Critères d'acceptation

- [ ] Tests rouges du testeur d'abord : S53 ; coupure au milieu ; double copie ; saison d'arrivée déjà remplie ; annulation avec une série commencée ; deux téléphones.
- [ ] Rotation : une ferme de 18 zones, une famille par zone, copiée avec décalage, ne laisse aucune faute évitable.
- [ ] Le serveur ne crée jamais une série d'une autre ferme.
