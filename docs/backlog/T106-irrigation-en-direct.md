# T106 — Irrigation en direct : l'application d'irrigation envoie, Planifications reçoit — critique

## Objectif

La 3D montre en direct ce qui arrose. L'état des vannes vient de l'application d'irrigation de Théophane, qui pilote ses 60 vannes. Décision du 2026-12-17 : **c'est l'application d'irrigation qui envoie**. Planifications ne détient aucune clé de l'application d'irrigation et ne pilote jamais rien.

## Dépend de

T57 (vannes), T103 (la ferme vit : rendu « en cours »), T09 et T94 (comptes, jetons).

## Périmètre

- `apps/api/src/` : une route de dépôt des états de vannes.
- `packages/db/migrations/` : table des états reçus et clés de dépôt (empreinte seulement, jamais la clé en clair).
- `apps/web/src/` : créer et révoquer une clé dans « Ferme » (gérant seulement) ; affichage dans la 3D et la fiche de la vanne.
- `docs/irrigation-envoi.md` (nouveau) : le contrat d'envoi, avec un exemple d'appel, pour que Théophane l'ajoute à son application.
- `docs/modele-donnees.md`, `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **Clé de dépôt** : créée par le gérant dans « Ferme », montrée une seule fois, stockée en empreinte. Elle ne sert **qu'à déposer des états de vannes de sa ferme** : aucune lecture, aucune autre écriture. Révocable d'un tap ; une clé révoquée est refusée tout de suite.
2. **Envoi** : `POST` d'une liste d'états `{ vanne, etat: "ouverte" | "fermee", depuis }`. `vanne` est le nom ou le numéro de la vanne dans Planifications (T57). Une vanne inconnue est refusée ligne à ligne, sans bloquer les autres. Au plus 200 états par envoi ; au plus 1 envoi par seconde et par clé.
3. **Isolement** : la ferme vient de la clé, jamais du contenu. Une clé d'une ferme ne peut rien déposer dans une autre.
4. **Fraîcheur** : un état de plus de 15 minutes sans nouvel envoi s'affiche « état inconnu depuis 8 h 05 », jamais « en cours » par défaut.
5. **Affichage** : une vanne ouverte s'allume dans la 3D et ses planches montrent l'arrosage (rendu de T103). La fiche de la vanne dit « Ouverte depuis 8 h 05 (application d'irrigation) ».
6. **Aucun pilotage** : aucune route, aucun bouton n'ouvre ni ne ferme une vanne.
7. **Aucun secret dans le dépôt** : la clé n'apparaît que dans l'appli, au moment de sa création.

## Critères d'acceptation

- [ ] Tests rouges du testeur d'abord : clé d'une autre ferme, clé révoquée, sans clé, vanne inconnue, plafonds, la clé ne permet aucune lecture.
- [ ] Test : un état de plus de 15 min est « inconnu ».
- [ ] `docs/irrigation-envoi.md` contient un exemple d'appel complet (sans vraie clé).
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

L'historique des arrosages (volumes, durées) et le pilotage des vannes.
