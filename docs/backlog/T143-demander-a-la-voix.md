# T143 — Demander à la voix, avec une boîte à outils commune à MCP — critique

**Demande de Théophane (24 décembre)** : « la voix, que ça puisse agir un peu comme un MCP, avoir accès à plusieurs outils ». Première des deux livraisons ; les nouvelles saisies sont dans T143b.

**Constat.** La dictée connaît quelques actions et écarte toute question (`apps/api/src/dictee/deepseek.ts`). Le serveur MCP (`apps/mcp`) a 7 outils de lecture, écrits à part.

**Dépend de** : T105, T142, T154. **Critique** : isolement entre fermes, données envoyées à un tiers.

## Choix d'architecture

**Le modèle comprend, le téléphone répond.** DeepSeek reçoit ce qu'il reçoit déjà (la phrase, les noms de zones, de planches et de cultures) et rend un outil et ses arguments. Le calcul se fait dans le cœur, sur la base locale du téléphone. Aucune donnée de la ferme en plus ne part ; aucun chiffre ne vient du modèle. Un seul appel par phrase.

## Règles

1. **Registre unique** dans `packages/core` : nom, description, schéma d'entrée, lecture ou écriture, fonction pure. La dictée et MCP le lisent. Les outils MCP actuels gardent leur nom et leur forme ; ceux qui ont la même question passent par la même fonction.
2. **Questions de cette livraison** :
   - place libre : « combien de mètres libres en E1 ? », avec une date ou une période ;
   - ce qu'il y a : « qu'est-ce qu'il y a en E1, planche 3 ? », « où sont mes tomates ? » ;
   - à faire : « qu'est-ce qu'il y a à faire aujourd'hui en serre à légumes ? » ;
   - récolté : « combien de fraises cette semaine ? » ;
   - récolte possible : « je peux récolter les tomates de E1 ? » : délai avant récolte calculé par le code existant, **jamais « oui » en cas de doute**.
3. **Réponse** : une phrase courte, le détail dessous, et « Voir dans la 3D » quand il y a des planches. Elle dit de quand datent les données si le téléphone n'est pas synchronisé.
4. Question non prévue, zone inconnue ou phrase ambiguë : le dire, avec deux exemples de ce qu'on peut demander. Jamais de réponse à côté.
5. Une phrase qui mêle question et saisie donne les deux ; la saisie attend toujours « Valider ».
6. Un ancien téléphone ne reçoit pas de question (champ `gestes`, T154). Hors ligne : la phrase est gardée, comme aujourd'hui.
7. Lecture à voix haute de la réponse par le téléphone, sur un bouton, sans jamais se déclencher seule.

## Critères d'acceptation

- [ ] Tests rouges d'abord : chaque question avec ses chiffres ; dates relatives ; trous dans une planche ; délai avant récolte en cours, inconnu ; outil inventé par le modèle ; arguments d'une autre ferme.
- [ ] Un test prouve que ce qui part chez DeepSeek n'a pas grandi.
- [ ] Même question par la voix et par MCP : même réponse.
- [ ] e2e au téléphone : poser, lire, voir dans la 3D. Réponse calculée en moins de 300 ms sur la grande ferme.
