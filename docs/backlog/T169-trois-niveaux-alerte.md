# T169 — Trois niveaux d'alerte : impossible, risqué, bon à savoir

**Demande de Théophane (25 décembre).** Que l'appli ait du bon sens, sans noyer les vrais problèmes.

**Dépend de** : T157, T162. Normal : règles d'affichage et de confirmation. **Le serveur ne refuse rien de nouveau** : un conflit de place reste une alerte (T10e, règle 7). **Périmètre** : `packages/core/src/planification/` (une seule liste d'alertes), écrans série, plantation, dictée.

## Règles

1. **Impossible** (refus, avec la raison et une suite) : seulement ce qui est déjà refusé, date illisible, longueur nulle, culture sans itinéraire.
2. **Risqué** (une question, « Planifier quand même ») : chevauchement ou manque de place ; retour trop court de la même famille, délai minimal ; date hors de la période d'usage de l'itinéraire ; culture d'abri prévue en plein champ.
3. **Bon à savoir** (une ligne, sans question) : délai de rotation conseillé mais pas minimal ; plantation notée alors que le semis ne l'est pas ; plus de 10 % de plants manquants par rapport à la marge.
4. **Hors saison** : `periodeUsage` de l'itinéraire, qui peut chevaucher l'année. Exemple : usage S10 à S14, plantation S50 → question. À une semaine près (S9 ou S15) : bon à savoir. Période absente : rien.
5. **Une question à la fois** : tous les risques dans une seule fenêtre, le plus grave d'abord. La réponse est gardée avec la série et ne se repose pas tant que rien ne change.
6. Les mêmes niveaux partout : formulaire, voix, « Remplir les planches », décaler (T167), échelonner (T166).
7. Le gel et la météo ne sont pas dans ce ticket : l'appli ne les connaît pas.

## Critères d'acceptation

- [ ] Tests rouges d'abord : chaque alerte et son niveau ; période à cheval sur deux années ; deux risques ensemble, une seule question.
- [ ] Sur la ferme de démonstration, le nombre de questions est relevé dans la PR : trop d'alertes, et personne ne les lit.
