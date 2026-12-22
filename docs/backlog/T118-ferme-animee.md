# T118 — Jumeau 3D : la ferme s'anime (tracteurs, voitures, éclairages de nuit)

## Objectif

Idée de Théophane du 2026-12-21 : « des petits tracteurs qui vont à droite à gauche ; sur la route, des voitures ; une voiture qui va au magasin. Un truc très très beau. » Réponse à Q66 : « magasin plus tard, tu mettras des aléatoires pour le moment en circulation. C'est de l'artifice pour le moment. La nuit, il faut des éclairages. »

## Dépend de

T117, T100, T61.

## Périmètre

- `apps/web/src/ecrans/plan3d/` (véhicules, trajets, éclairages, calque « Circulation »).
- `apps/web/e2e/`, `docs/suivi/`, `docs/backlog/README.md`, `docs/journal.md`, `docs/questions.md`.

## Règles

1. **Décor, pas donnée** : véhicules purement décoratifs, aucune écriture en base, aucun lien avec les travaux ni le chiffre d'affaires (le magasin viendra plus tard). Le hasard est déterministe (graine fixe par ferme) pour que les tests soient reproductibles.
2. **Trajets** : sur les chemins de la ferme (T61) ; à défaut de chemin, le long du bord du plan (« route »), sans traverser bâtiments, serres ni planches. 2 à 4 tracteurs, 2 à 5 voitures selon la taille de la ferme ; une voiture fait de temps en temps l'aller-retour jusqu'au bâtiment « Magasin » s'il existe (sinon, rien de spécial). Ferme sans chemin ni bâtiment : quelques véhicules sur la route du bord seulement.
3. **Look « jeu vidéo propre »** (T101) : tracteur (cabine, grandes roues arrière) et voiture stylisés, couleurs franches, une géométrie instanciée par modèle. Au téléphone, au plus 2 appels de dessin de plus pour les véhicules.
4. **Nuit** (soleil de T100, heure réelle ou curseur) : phares et feux arrière des véhicules, lampadaires le long des chemins (un tous les 25 à 40 m environ), fenêtres éclairées des bâtiments (magasin, hangar). Lumières en matériaux émissifs et halos (sprites ou billboards instanciés), pas de vraies sources de lumière par lampe. Le jour, éteints. Au plus 2 appels de dessin de plus pour les éclairages.
5. **Calque « Circulation »** dans « Afficher » (T117), coché par défaut ; décoché, aucun véhicule ni animation. Les éclairages de nuit (lampadaires, fenêtres) restent visibles même décoché : ils font partie du décor.
6. **Batterie** : l'animation tourne quand on regarde et se fige 10 s après le dernier geste (toucher, molette, clavier) ; elle repart au prochain geste ; elle s'arrête quand l'onglet est caché. Une fois figée, plus aucune image redessinée (sobriété de T103 : adapter l'e2e de T103 pour attendre la fin de cette pause, en le justifiant).
7. **Vitesse** : mouvement fluide (interpolation par temps écoulé, pas par image), vitesse réaliste et lente (tracteur ≈ 3 m/s, voiture ≈ 8 m/s).

## Critères d'acceptation

- [ ] Tests unitaires : trajets générés sur les chemins, jamais dans une emprise de bâtiment, serre ou planche ; même graine → mêmes trajets ; ferme sans chemin → véhicules sur la route du bord ; voiture vers « Magasin » quand il existe.
- [ ] Test : éclairages allumés de nuit, éteints de jour (selon l'heure affichée).
- [ ] Test e2e (démo) : véhicules présents et qui bougent pendant un geste ; plus aucune image redessinée 10 s après le dernier geste (pause comprise) ; « Circulation » décoché → aucun véhicule.
- [ ] Budgets d'appels de dessin respectés (règles 3 et 4) ; tout relèvement de poids justifié.
- [ ] Captures téléphone de jour et de nuit (démo) dans `docs/suivi/`.
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

Véhicules liés aux vraies données (chiffre d'affaires, clients du magasin, travaux du jour) : plus tard, quand le magasin sera dans l'appli.
