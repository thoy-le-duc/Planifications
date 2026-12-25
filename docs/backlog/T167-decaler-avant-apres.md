# T167 — Décaler une série en voyant l'avant et l'après

**Demande de Théophane (25 décembre).** Quand une plantation glisse, voir ce que ça change avant d'enregistrer, et déplacer la suite.

**Constat.** On rouvre le formulaire et on change la semaine : ni l'ancienne date, ni l'effet sur la culture suivante ne sont montrés ensemble.

**Dépend de** : T157, T163. Normal : modifie les dates prévues, historique et annulation existants. **Périmètre** : `packages/core/src/planification/`, `apps/web/src/ecrans/serie/`, la fiche de Planches et celle de la 3D.

## Règles

1. « Décaler les dates » depuis la fiche : − et + une semaine, ou une date.
2. **Avant → après** pour chaque date qui change : « Plantation : 12 avril → 26 avril ». Une étape déjà faite ne bouge jamais.
3. **Conséquences calculées** : conflits créés ou levés, alerte de rotation, récolte qui tombe sous un délai de traitement.
4. **La culture suivante** sur les mêmes planches gêne : proposer « Décaler aussi le haricot de 9 jours », coché par personne d'avance. Exemple : fin de récolte du 20 au 29 juin, suivante plantée le 21 juin → 9 jours. On remonte la chaîne tant qu'il y a conflit, 5 séries au plus, puis on le dit.
5. Une série déjà commencée n'est jamais décalée en suite : elle est signalée.
6. Une seule écriture et une seule annulation pour tout ce qui a été coché.

## Critères d'acceptation

- [ ] Tests rouges d'abord : exemple de la règle 4 ; chaîne de trois ; étape faite ; suivante commencée ; planche partagée en longueur, donc sans conflit.
- [ ] Rien n'est écrit avant « Décaler ». Annuler rend toutes les dates d'avant.
- [ ] Un seul écran au téléphone pour l'avant, l'après et le choix.
