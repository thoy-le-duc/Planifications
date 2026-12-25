# T164 — Principes de design, et l'écran Planches refait

**Demande de Théophane (25 décembre).** Notre style, en plus clair : une seule action principale par écran, le résumé chiffré toujours visible, trois tons par culture.

**Maquettes** : https://claude.ai/artifact/97f5q34GEgTXxZ2NkoJJiL (« Planches », téléphone, ordinateur et nuit), dessinées avec nos jetons (`apps/web/src/ui/jetons.ts`). **À préciser : l'accord de Théophane sur ces maquettes. Ne pas commencer avant.**

**Constat (captures de la démo, 25 décembre).** Au téléphone (390 × 844), 3 planches et demie sont visibles : l'en-tête, la légende et la carte des retards prennent le reste. À l'ordinateur (1 440 × 900), 5 planches. Deux cultures qui se chevauchent se dessinent l'une sur l'autre.

**Dépend de** : T157 (mêmes fichiers), T172 (les dessins). Normal : affichage seulement. **Périmètre** : `apps/web/src/ecrans/plan/`, `apps/web/src/ui/`, la coquille de navigation, `docs/design.md` (nouveau).

## Les principes, à écrire dans `docs/design.md`

1. **Une seule action principale par écran**, seul bouton plein. Au téléphone, en bas, sous le pouce.
2. **Le résultat chiffré reste visible** pendant toute la saisie, à côté du bouton qui valide.
3. **La couleur dit la famille botanique** (la rotation se lit d'un coup d'œil). **Le ton dit le moment** : pépinière en trait fin, car elle n'occupe pas la planche ; en planche, la couleur claire ; récolte, la couleur pleine. Le texte reste sombre sur fond clair.
4. **L'état ne repose jamais sur la couleur seule** : coche et bord plein quand c'est fait, bord en tirets quand c'est prévu, mot écrit pour un retard ou un chevauchement.
5. **Rien ne se cache** : deux cultures en même temps sur une planche se partagent la hauteur de la ligne.
6. **Le contenu d'abord** : l'en-tête, la légende et les rappels laissent au moins 55 % de la hauteur au plan au téléphone.
7. **Un refus dit pourquoi, et propose une suite.** Un écran vide dit quoi faire. Un chargement ne montre jamais un faux zéro.
8. **Au doigt, avec des gants** : 48 px au moins, 56 px pour les gestes du champ. Rien d'accessible seulement au survol.
9. **Une donnée se corrige là où elle s'affiche.**
10. **Clair et sombre**, contraste AA (4,5:1).
11. **Du beau, au service de la lecture** : un dessin par culture (T172), un paysage de ferme dans l'en-tête, des formes rondes, peu de traits. Une image n'est jamais seule à porter une information, et ne retarde jamais l'affichage.

## Les barres qui poussent

Chaque planche est une ligne de terre. La culture y **pousse** : trait pointillé au ras du sol en pépinière, puis une forme qui monte de la plantation à la première récolte, puis un plateau de couleur pleine pendant la récolte, avec le dessin de la culture (T172) à son début. Prévu : contour en tirets. Fait : coche.

- **La forme illustre, elle ne mesure rien** : ni taille, ni rendement. Les bords gauche et droit restent les dates exactes, au jour près.
- Le nom tient toujours dans la partie basse. « En retard » et « Chevauche » s'écrivent sous le code de la planche.
- Dessin en CSS ou en une seule forme par barre : le défilement de la grande ferme garde ses bornes. Sinon, revenir à des barres droites, et le dire.

## Règles pour Planches

1. En-tête sur deux rangées : titre, saison, recherche, 3D ; puis les zones.
2. **Recherche** par culture, variété ou code : le plan va à la planche et la montre ; plusieurs résultats se parcourent ; aucun résultat est dit en toutes lettres.
3. Les retards deviennent un bouton « 5 en retard », qui ouvre leur liste.
4. À l'ordinateur : navigation à gauche, fiche de la série touchée à droite, sans quitter le plan.
5. « Culture pérenne » entre dans « Nouvelle série » (T165). Tant que T165 n'est pas fait, le bouton reste accessible.
6. Mètres libres de la semaine écrits à côté du nom de chaque zone, calculés par le cœur (T143).

## Critères d'acceptation

- [ ] Tests rouges d'abord : au moins 8 planches visibles à 390 × 844 et 14 à 1 440 × 900, sur la démo.
- [ ] Deux cultures qui se chevauchent : deux barres lisibles et touchables. Trois aussi.
- [ ] Contraste AA de chaque ton de chaque famille, clair et sombre (test sur les jetons).
- [ ] Ouverture et défilement du plan : bornes inchangées. Poids de démarrage : budget inchangé.
- [ ] Mode sombre refait avec le même soin (maquette « Planches, la nuit »).
- [ ] Couleurs de famille : si elles s'adoucissent comme sur les maquettes, les essais de contraste et de distinction des jetons passent toujours, vision des couleurs réduite comprise.
- [ ] Captures avant et après, dans la PR.
