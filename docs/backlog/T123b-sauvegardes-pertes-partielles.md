# T123b — Sauvegardes : repérer une perte partielle, guide plus sûr (suites de T123) — critique

## Objectif

La contre-relecture de T123 a montré que « moins de la moitié de la précédente » voit mal une vraie perte : toutes les séries disparues, la copie garde 74 % de son poids, la nuit reste verte, et les bonnes copies partent après 30 jours.

## Dépend de

T123.

## Règles

1. **Compter, pas peser** : le nombre de lignes de `ferme`, `serie`, `evenement` et `emplacement`, lu dans la copie avant chiffrement, est gardé avec elle. Une forte baisse par rapport au **maximum des 30 derniers jours** rend la nuit rouge et suspend l'effacement ; une baisse par paliers est vue aussi.
2. Le fichier « baisse voulue » est accepté même si Windows ajoute une extension (`.txt.txt`).
3. Le bloc SQL du guide ne traite que les schémas du compte courant, et le guide couvre « role already exists ».
4. Le contrat et le guide disent ce que la règle ne voit pas.

## Critères d'acceptation

- [ ] Tests rouges d'abord : séries effacées, ferme recréée dans une base vidée, paliers 1000 → 550 → 300, extension doublée, schéma d'un autre propriétaire.
- [ ] Les copies faites avant ce ticket, sans compte, restent restaurables et ne bloquent pas.
