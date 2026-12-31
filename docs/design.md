# Principes de design

Ticket T164, demande de Théophane du 25 décembre 2026 : notre style, en plus clair. Maquettes validées le 26 décembre : `docs/maquettes/2026-12-25/`. Les couleurs, polices, rayons et espacements viennent des jetons (`apps/web/src/ui/jetons.ts`), jamais d'une valeur écrite dans un écran.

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

## Planches : les barres qui poussent

- Trait pointillé au ras du sol en pépinière (du semis à la mise en place), puis une forme qui monte jusqu'à la première récolte, puis un plateau plein pendant la récolte, avec le dessin de la culture à son début.
- La forme illustre, elle ne mesure rien. Les bords gauche et droit d'une barre sont ses dates, au jour près.
- Les trois tons (prévu, pousse, récolte) mêlent la couleur de la famille à la surface, dans les proportions des jetons `TONS` et `TONS_SOMBRES` ; l'encre se lit sur chacun.
- Le paysage de l'en-tête (`apps/web/public/decor/`) est une image de fond posée après le plan.

## Limite connue

Deux ou trois cultures en même temps sur une planche se partagent une ligne de 48 px : chacune n'a alors que 22 ou 14 px de haut à toucher. Le principe 5 et le principe 8 se contredisent sur ce cas.
