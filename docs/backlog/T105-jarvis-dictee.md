# T105 — « Jarvis » : dicter au champ, valider en un tap — critique, à préciser (Q61)

## Objectif

Théophane parle au téléphone : « Je suis en serre à légumes E. En E1, rangs 1 et 2, cœur de pigeon ; rangs 3 et 4, capriccio. » L'appli comprend, montre ce qu'elle va écrire (deux plantations, les bons rangs, les bonnes variétés, la date du jour), et il valide en un tap. Rien n'est écrit sans validation, tout reste annulable.

## Dépend de

T104 (lecture de la ferme et `trouver_emplacement`), T12 (séries), T13 (saisie terrain).

## À préciser (Q61)

Le modèle de langage (fournisseur, clé saisie par Théophane, coût par mois), la reconnaissance vocale (celle du téléphone ou celle d'un service), et le grain « rang » (rangs déjà créés comme emplacements, ou une série qui occupe une partie des rangs d'une planche).

## Règles (proposées)

1. La parole devient du texte ; le texte devient une **proposition** structurée par le modèle de langage, avec les outils de T104 ; **le code vérifie** chaque élément (emplacement existant, variété connue, dates calculées par le cœur, règles de T12).
2. **Écran de confirmation** : une ligne par écriture, en clair ; un élément ambigu ou inconnu est signalé et se corrige d'un tap. Rien n'est écrit avant « Valider ».
3. **Annuler** pendant 10 s après la validation, comme les autres saisies.
4. **Hors ligne** : le texte dicté est gardé et traité au retour du réseau ; la proposition attend alors la validation.
5. Aucune clé dans le dépôt : seulement le nom de la variable, que Théophane saisit dans Vercel.

## Critères d'acceptation

À écrire après la réponse à Q61.
