# T111b — Retirer des arbres par groupe, vider un grand plan

## Objectif

Depuis T111, un import peut poser des centaines d'arbres. Pour en retirer beaucoup, il n'y a que deux gestes : un par un, ou « Vider le plan », qui retire tout. Et « Vider le plan » est refusé au-delà de 500 éléments : les arbres peuvent faire dépasser cette limite à une ferme qui passait avant.

## Dépend de

T111, T97.

## Périmètre

- `packages/core/src/placement/retrait.ts` et ses tests.
- `apps/web/src/ecrans/placement/` : fiche d'un arbre, confirmation, « Vider le plan ».
- `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **Retirer le groupe** : la fiche d'un arbre qui a un groupe (« Haie à l'ouest de la route ») propose « Retirer tout le groupe (22 arbres) ». Un arbre sans groupe ne le propose pas.
2. **Confirmé et annulable** : le nombre est annoncé avant, et une seule annulation remet tout le groupe.
3. **Vider le plan** : le bouton propose de vider seulement les arbres et les surfaces, ou tout le plan. Au-delà de 500 écritures, l'appli dit combien d'éléments dépassent et propose de commencer par les arbres.
4. La limite de 500 écritures par enregistrement ne change pas. Un groupe plus grand se retire en plusieurs enregistrements, annoncés avant de commencer.
5. Plan verrouillé (T87) et droits du gérant respectés ; tout reste filtré par ferme.

## Critères d'acceptation

- [ ] Tests rouges d'abord : retrait d'un groupe, annulation, arbres d'un autre groupe intacts, groupe de plus de 500 arbres.
- [ ] Test : un plan de 400 éléments et 171 arbres peut être vidé sans retirer les arbres un par un.
- [ ] `pnpm verif` passe en entier.
