# T172 — Un dessin par culture

**Demande de Théophane (25 décembre).** Reconnaître une culture d'un coup d'œil, dans des écrans plus beaux.

**Constat.** Aucun écran ne montre d'image d'une culture ; rien n'était prévu.

**Dépend de** : rien. Normal. **Périmètre** : `apps/web/public/cultures/` (nouveau), `apps/web/src/ui/`, listes de cultures, puis Planches et la série (T164, T165).

**Style de référence** : les maquettes https://claude.ai/artifact/97f5q34GEgTXxZ2NkoJJiL (17 premiers dessins, faits pour l'appli). **Dessins originaux seulement** : ni image, ni dessin pris à un autre logiciel ou sur le web.

## Règles

1. Un dessin SVG par espèce de la bibliothèque (35), plus fraise, kiwi, pivoine et asperge. Même lumière, même trait, lisible à 20 px comme à 240 px.
2. Une espèce sans dessin : celui de sa famille, sinon une pousse. Jamais une case vide ni le mauvais légume.
3. Une espèce créée par la ferme : on choisit un dessin dans la liste, ou sa photo (T173).
4. Hors ligne dès la première ouverture, sans retarder l'affichage : hors du JavaScript de démarrage, 150 Kio en tout au plus une fois compressés.
5. Le nom reste toujours écrit. Le dessin est ignoré par le lecteur d'écran.

## Critères d'acceptation

- [ ] Tests rouges d'abord : chaque espèce de la bibliothèque a son dessin ; espèce inconnue ; poids total ; budget de démarrage inchangé.
- [ ] Visible dans le choix de la culture et la récolte, sur fond clair et sombre.
- [ ] Planche de tous les dessins à 20 et 240 px dans la PR, pour l'œil de Théophane.
