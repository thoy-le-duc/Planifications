# T117 — 3D épurée : la ferme d'abord, les informations à la demande

## Objectif

Demande de Théophane du 2026-12-21 : « il y a plein d'informations à l'écran qui empêchent de naviguer, de zoomer, et c'est pas très fonctionnel… je veux un truc vraiment sexy ». Sur sa ferme réelle (`docs/suivi/T117-avant-ferme-reelle.png`), les noms de zones recouvrent les parcelles et la vue est presque à plat ; sur la démo au téléphone (`docs/suivi/T117-avant-demo.png`), huit couches sont posées sur la scène (bandeau « Essayez… », « Irrigation », noms, pastilles de travaux, vannes, barre des travaux, barre de lecture, menu du bas) et la ferme n'a plus que la moitié de l'écran. Sur ordinateur, des noms se chevauchent et « Travaux du jour » couvre un tiers de la vue.

## Dépend de

T113, T114, T103.

## Périmètre

- `apps/web/src/ecrans/plan3d/` (calques, étiquettes, barres, caméra d'ouverture).
- L'écran qui affiche le bandeau « Essayez… » (seulement pour le retirer de la 3D).
- `apps/web/e2e/`, `docs/suivi/`, `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **Ouverture épurée** : à l'ouverture, on voit la ferme seule : ni noms, ni pastilles de travaux, ni repères de vannes, ni lueurs d'état.
2. **Un seul bouton « Afficher »** (petit, dans un coin) ouvre une liste à cocher : Noms, Travaux, Vannes, Arrosage et chauffage. Le choix est retenu sur l'appareil (stockage local, sans danger s'il est indisponible). Le bouton « Irrigation » actuel entre dans cette liste (Vannes) au lieu d'occuper un coin.
3. **Les gestes passent partout** : pincer, glisser, tourner fonctionnent même quand le doigt commence sur une étiquette, une pastille ou un repère. Un tap franc (sans déplacement) sur une étiquette ouvre toujours sa fiche.
4. **Pas de bandeau « Essayez… »** dans la 3D.
5. **Barres repliées** : la barre des travaux et la barre de lecture des semaines se replient en une seule ligne fine en bas (semaine affichée + bouton pour déplier). Dépliée, elles restent comme aujourd'hui.
6. **Étiquettes sobres** (quand « Noms » est coché) : plus petites ; quand deux se chevauchent à l'écran, une seule reste ; elles disparaissent quand la caméra est loin, et la zone sous le doigt reste lisible.
7. **Vue d'ouverture de trois quarts** : caméra inclinée (environ 35 à 45° au-dessus de l'horizon) et cadrée sur toute la ferme, pour que les volumes (serres, bâtiments, plants) se lisent ; « Vue d'ensemble » revient à cette vue.
8. **Sobriété et budgets** : aucune image redessinée sans geste ni changement ; aucun budget relevé sans justification.

## Critères d'acceptation

- [ ] Test e2e au téléphone (Pixel 7, démo) : à l'ouverture, aucune étiquette, pastille ni repère visible ; la toile occupe au moins 80 % de la hauteur entre l'en-tête de l'appli et le menu du bas, hors la ligne repliée.
- [ ] Test e2e : un pincement et un glissé qui commencent sur une étiquette (Noms coché) changent bien la caméra ; un tap sur la même étiquette ouvre sa fiche.
- [ ] Test : le choix des calques est retenu après réouverture.
- [ ] Test : deux étiquettes qui se chevauchent → une seule affichée.
- [ ] Captures avant/après au téléphone et sur ordinateur dans `docs/suivi/`.
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

Tracteurs, voitures et animations de la ferme (T118, à préciser : Q66).
