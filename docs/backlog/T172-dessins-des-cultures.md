# T172 — Un dessin par culture

**Demande de Théophane (25 décembre).** Reconnaître une culture d'un coup d'œil, dans des écrans plus beaux.

**Constat.** Aucun écran ne montre d'image d'une culture ; rien n'était prévu.

**Dépend de** : rien ; T161 pour la règle 6. Normal. **Périmètre** : `apps/web/public/cultures/` (nouveau), `apps/web/src/ui/`, listes de cultures, puis Planches et la série (T164, T165).

**Style de référence** : les maquettes https://claude.ai/artifact/97f5q34GEgTXxZ2NkoJJiL (23 premiers dessins, faits pour l'appli, dont cinq tomates différentes). **Dessins originaux seulement** : ni image, ni dessin pris à un autre logiciel ou sur le web.

## Règles

1. Un dessin SVG par espèce de la bibliothèque (35), plus fraise, kiwi, pivoine et asperge. Même lumière, même trait, lisible à 20 px comme à 240 px.
2. Une espèce sans dessin : celui de sa famille, sinon une pousse. Jamais une case vide ni le mauvais légume.
3. Une espèce créée par la ferme : on choisit un dessin dans la liste, ou sa photo (T173).
4. **Variétés** : le dessin peut prendre la couleur de la variété (tomate rouge, noire, jaune, verte ; aubergine violette ou blanche), choisie dans une courte liste et enregistrée avec elle. Sans choix : la couleur de l'espèce. Si cela demande une colonne, elle est additive et le ticket devient **critique**.
5. Hors ligne dès la première ouverture, sans retarder l'affichage : hors du JavaScript de démarrage, 150 Kio en tout au plus une fois compressés.
6. **Récolter en images** (maquette « Récolter ») : le choix de la culture devient une grille de grandes cartes, dessin, variété, espèce et planche. On touche, puis « Peser » ouvre le pavé actuel. Après T161, dont il garde les règles et l'ordre.
7. Le nom reste toujours écrit. Le dessin est ignoré par le lecteur d'écran.

## Critères d'acceptation

- [x] Tests rouges d'abord : chaque espèce de la bibliothèque a son dessin ; espèce inconnue ; poids total ; budget de démarrage inchangé.
- [x] Visible dans le choix de la culture et la récolte, sur fond clair et sombre.
- [x] Planche de tous les dessins à 20 et 240 px dans la PR, pour l'œil de Théophane.

**Livré** : règles 1, 2, 5 et 7. **Reste** : règles 3 et 4 dans T172b (critique), règle 6 après T161.
