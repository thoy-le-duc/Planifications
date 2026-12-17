# T105 — « Jarvis » : dicter au champ, valider en un tap — critique

## Objectif

Théophane parle au téléphone : « Je suis en serre à légumes E. En E1, rangs 1 et 2, cœur de pigeon ; rangs 3 et 4, capriccio. » L'appli comprend, montre ce qu'elle va écrire (une série de cœur de pigeon sur les planches 1 et 2 de E1, une de capriccio sur les planches 3 et 4, plantées aujourd'hui), et il valide en un tap. Rien n'est écrit sans validation, tout reste annulable.

## Dépend de

T104 (lecture de la ferme et `trouver_emplacement`), T12 (séries), T13 (saisie terrain).

## Décisions de Théophane (Q61, 2026-12-17)

- **Modèle de langage : DeepSeek**, pas l'API Claude. Appelé par notre serveur (`apps/api`), jamais depuis le téléphone. Clé dans la variable `DEEPSEEK_API_KEY`, que Théophane saisit lui-même dans Vercel ; jamais de valeur dans le dépôt.
- **Reconnaissance vocale : celle du téléphone** (API Web Speech du navigateur) pour commencer.
- **Grain** : E1 est une **zone** de 4 planches. Pour une culture à un rang par planche (tomate : réglage de l'itinéraire, T43), « rang 1 » veut dire **la planche 1** de la zone : « rangs 1 et 2 » = planches 1 et 2. Pour une culture à plusieurs rangs par planche, « rang » n'est jamais deviné : la proposition le signale et demande la planche.

## Périmètre

- `apps/api/src/` : route de traduction texte → proposition (authentifiée, ferme du jeton), appel DeepSeek.
- `apps/web/src/` : bouton micro, écran de confirmation.
- `packages/core/src/` : vérification d'une proposition (pur, testé).
- `docs/mise-en-ligne.md` : où saisir `DEEPSEEK_API_KEY` ; `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **La parole devient du texte** sur le téléphone. **Le texte devient une proposition** structurée (liste d'actions JSON à schéma fixe : `planter`, `semer`, `recolter`, `fait`) par DeepSeek, avec les outils de T104 pour connaître les zones, planches, espèces et variétés de la ferme.
2. **Le code vérifie tout** (cœur) : emplacement existant dans la ferme (codes par zone, Q27), variété connue de la ferme (sans accents ni casse ; inconnue → signalée, jamais créée en silence), dates calculées par le cœur, conflits de place (T03), règles de T12. Une réponse du modèle hors schéma est rejetée avec un message clair.
3. **Rang → planche** selon la décision ci-dessus, d'après le nombre de rangs de l'itinéraire de l'espèce.
4. **Écran de confirmation** : une ligne par écriture, en clair (« Cœur de pigeon — E1, planches 1 et 2 — planté le 17/12 ») ; un élément ambigu ou inconnu est en évidence et se corrige d'un tap. Rien n'est écrit avant « Valider ».
5. **Annuler** pendant 10 s après la validation, comme les autres saisies ; les écritures passent par les chemins existants (synchro, « déjà fait »).
6. **Hors ligne** : le texte dicté est gardé sur le téléphone et envoyé au retour du réseau ; la proposition attend alors la validation.
7. **Sécurité** : la route refuse sans jeton valide ; elle n'envoie à DeepSeek que le texte dicté et les noms utiles de la ferme du jeton (pas d'adresse mail, pas de données d'une autre ferme) ; texte plafonné à 1 000 caractères ; limite de 30 appels par heure et par compte ; aucune écriture côté serveur dans cette route (elle ne fait que proposer).
8. **Sans clé** (`DEEPSEEK_API_KEY` absente) : le bouton micro explique que l'assistant n'est pas configuré, rien ne plante.

## Critères d'acceptation

- [ ] Tests rouges du testeur d'abord, avec un faux DeepSeek (aucun appel réseau en test) : l'exemple ci-dessus donne deux séries sur les bonnes planches ; une variété inconnue est signalée ; une zone d'une autre ferme n'est jamais trouvée ; une réponse hors schéma est rejetée ; sans jeton → refus ; plafond de texte et de fréquence.
- [ ] Test : culture à plusieurs rangs par planche → « rang » signalé, pas deviné.
- [ ] Test e2e : dicter (texte simulé), confirmer, voir les séries dans Planches, annuler.
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

Les questions à voix haute (« qu'est-ce que je récolte demain ? »), l'irrigation (T106).
