# T123 — Sauvegarde chiffrée chaque nuit, hors de Neon, restauration vérifiée — critique

## Objectif

La base de production n'a aucune sauvegarde en dehors de Neon, dont l'offre gratuite a déjà dépassé son quota (Q59). Théophane va planifier sa saison 2027 dans l'appli : la perdre lui coûterait une saison de travail. Accord du 2026-12-22 (proposition de Q52).

## Dépend de

T44.

## Périmètre

- `.github/workflows/sauvegarde-production.yml` et `scripts/sauvegarde/` (nouveaux), `.github/workflows/ci.yml` pour l'essai de restauration.
- `docs/mise-en-ligne.md`, `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **Chaque nuit**, depuis `main` seulement, dans un environnement GitHub à part, `sauvegarde`, réservé à `main` et sans approbation manuelle (corrigé à la relecture du 2026-12-22 : `production` peut demander une approbation, qui protège les migrations mais bloquerait la copie chaque nuit ; ses protections ne changent pas) : copie complète et cohérente de la base (`pg_dump`, version du client au moins égale à celle du serveur). Lecture seule : rien n'est écrit en production.
2. **Chiffrée avant de quitter la machine**, avec une clé publique dédiée. La clé privée reste chez Théophane : ni le dépôt, ni GitHub, ni Claude ne l'ont. Le chiffrement détecte une copie abîmée ou modifiée. Aucune copie en clair ne sort de la machine.
3. **Rangée en UE**, chez un hébergeur compatible S3 choisi par Théophane, distinct de Neon. Jamais dans le dépôt ni dans les artefacts GitHub.
4. **Gardée 30 jours**. (Relecture : une base sans aucune ferme n'est pas une copie réussie ; une copie de moins de la moitié de la dernière bonne est gardée, mais rouge et sans effacement.) L'effacement ne touche que les fichiers de sauvegarde de plus de 30 jours, jamais les 7 dernières réussies, et seulement après une nouvelle copie réussie.
5. **Un échec se voit** : le workflow devient rouge si la copie, le chiffrement, l'envoi ou la vérification de la taille envoyée échoue, ou si la copie est vide. Réglages absents : arrêt propre qui dit clairement « AUCUNE SAUVEGARDE FAITE ».
6. **Restauration essayée en CI** à chaque PR : base fictive migrée et remplie → copie → chiffrement → déchiffrement → restauration dans une base vide → mêmes tables, mêmes nombres de lignes, même contenu.
7. **Guide** pour Théophane, pas à pas : créer l'espace de stockage, créer la paire de clés, poser les secrets, vérifier la première copie, restaurer. Avertir : sans la clé privée, une sauvegarde est illisible.
8. Aucune valeur de secret dans un fichier, un commit ou un journal de CI, y compris en cas d'erreur.

## Critères d'acceptation

- [ ] Tests rouges du testeur d'abord : aller-retour complet, copie altérée refusée, copie vide, envoi raté, réglages absents, règle des 30 jours et des 7 dernières, secrets jamais affichés.
- [ ] Le workflow ne peut pas tourner sur une PR ni sur une autre branche.
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

L'alerte sur la place occupée chez Neon (Q59.3), la restauration en un bouton.
