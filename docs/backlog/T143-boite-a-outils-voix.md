# T143 — Une seule boîte à outils pour la voix et pour MCP — critique

**Demande de Théophane (24 décembre)** : « la voix, que ça puisse agir un peu comme un MCP, avoir accès à plusieurs outils ».

**Constat.** La dictée connaît 4 actions (`planter`, `semer`, `recolter`, `fait`), avec une seule réponse JSON du modèle. Le serveur MCP a 7 outils de lecture, sans lien avec elle.

**Dépend de** : T105, T142. **Critique** : comptes, isolement entre fermes.

## Règles

1. **Un registre d'outils unique** dans le cœur : nom, description, schéma d'entrée, lecture ou écriture. La dictée et `apps/mcp` le lisent tous les deux.
2. **Lecture** : exécutée tout de suite, dans la ferme du jeton. « Combien de mètres libres en E1 ? », « Qu'est-ce qu'il y a à faire aujourd'hui en serre à légumes ? »
3. **Écriture** : l'outil ne fait que **préparer**. Même écran de confirmation, même annulation. Aucun outil n'écrit en base, y compris par MCP.
4. **Nouvelles actions** : traitement (le délai avant récolte vient du code et d'e-phy, jamais du modèle), irrigation et apport, état de serre, observation, travail non prévu, arrachage. Un champ obligatoire manquant est demandé, jamais inventé.
5. Au plus 5 allers-retours avec le modèle et 20 secondes par phrase ; la limite d'appels par heure reste. Rien de plus que les noms utiles ne part chez DeepSeek.

## Critères d'acceptation

- [ ] Tests avec un faux DeepSeek : une question, une écriture de chaque nouvelle sorte, un outil inconnu, une autre ferme, la boucle arrêtée à 5.
- [ ] Un test prouve que tout outil d'écriture rend une proposition et n'écrit rien.
- [ ] Test e2e : poser une question et voir la réponse ; dicter un traitement, le corriger, valider, annuler.

**À découper avant de commencer** si le registre et les nouvelles actions ne tiennent pas dans une PR relisible : d'abord le registre avec les questions, puis les écritures.
