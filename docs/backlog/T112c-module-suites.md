# T112c — Serre-module : suites des relectures de T112b — critique

## Objectif

Fermer les cas laissés ouverts par T112b pour que le plan d'une serre-module reste toujours cohérent, même quand on retouche le module après coup.

## Dépend de

T112b.

## Périmètre

- `apps/api/src/sync/structure.ts` et ses tests ; `packages/sync/src/placement-creation.ts` et ses tests.
- `apps/web/src/ecrans/placement/` (avertissement ou proposition à l'écran).

## Constats à traiter (relectures du 2026-12-19)

1. Réduire `nb_chapelles` ou `nb_troncons` d'un module, ou supprimer son bâtiment, laisse des zones filles avec des chapelles hors grille (le cœur les met « sans case », rien n'est perdu, mais l'état est incohérent). Refuser, ou proposer de replacer les zones, côté téléphone et serveur.
2. Un équipier peut rétablir une zone supprimée qui a des chapelles mais pas de contour (`estPlacee`, structure.ts:177, ne regarde que le contour) ; `verifierPlaceDansLaSerre` ne contrôle pas le chevauchement avec une autre zone du module. Aligner sur la règle B1 (rétablir une ligne placée est réservé au gérant) et refuser le chevauchement.
3. Le journal « état d'abri » (`fait.detail.zoneId`) reste rattaché à l'ancienne zone de serre retirée par le regroupement : historique plus visible. Le rattacher au module, ou refuser le retrait tant qu'il existe.
4. Test manquant : un équipier peut encore changer la parente d'une zone sans chapelles (règle T10s).

## Critères d'acceptation

- [ ] Tests rouges du testeur d'abord pour 1, 2 et 4.
- [ ] Le maraîcher voit à l'écran un refus clair ou une proposition quand il réduit la grille d'un module occupé.
- [ ] `pnpm verif` et `pnpm e2e:synchro` passent.

## Question pour Théophane

Un équipier (pas le gérant) doit-il pouvoir déplacer une zone d'une serre à une autre (zones sans chapelles) ? Aujourd'hui le serveur l'accepte, le téléphone le réserve au gérant.
