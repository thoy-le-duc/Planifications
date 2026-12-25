# T170 — Les semaines à venir, et leurs heures

**Demande de Théophane (25 décembre).** Voir la pointe de mars avant d'y être.

**Constat.** Aujourd'hui ne montre que la semaine en cours. Le moteur sait additionner les temps (`chargeSemaine`), mais aucun des 266 travaux de la bibliothèque n'a de durée.

**Dépend de** : rien pour la vue ; les durées de Théophane (Q69) pour les heures. Normal : lecture seule, et durées des itinéraires. **Périmètre** : `packages/core/src/planification/semainier.ts`, `apps/web/src/ecrans/aujourdhui/`, `apps/web/src/ecrans/itineraires/`.

## Règles

1. « Semaines à venir » depuis Aujourd'hui : les 12 prochaines, une ligne chacune, avec le nombre de travaux et les heures. Toucher une semaine ouvre ses travaux.
2. **Jamais un total qui ment** : « 14 h, et 6 travaux sans durée ». Sans aucune durée : le nombre de travaux seulement.
3. Semis, plantation, récolte et arrachage peuvent aussi avoir une durée ; aujourd'hui, seuls les travaux de l'itinéraire en ont une.
4. Une durée se saisit une fois par type de travail (« binage : 20 min par planche ») et s'applique à tous les itinéraires de la ferme qui n'en ont pas.
5. Une semaine très au-dessus des autres (plus de 1,5 fois la médiane des 12) est marquée, avec le mot « chargée ».
6. Noter « Fait » reste possible seulement sur la semaine en cours et les retards.

## Critères d'acceptation

- [ ] Tests rouges d'abord : total partiel ; semaine 53 ; durée par planche et par 100 m ; semaine chargée à la limite exacte.
- [ ] Grande ferme : 12 semaines en moins de 300 ms sur téléphone moyen, sans tâche longue. L'ouverture d'Aujourd'hui ne ralentit pas.
- [ ] Hors ligne.
