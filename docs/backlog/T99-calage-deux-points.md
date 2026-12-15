# T99 — Importer un plan : calage en deux taps sur la photo — **critique** (import de fichiers)

## Objectif

Le calage sur un bâtiment déjà placé (T96) suppose que ce bâtiment soit exactement à sa place sur la photo. Chez Théophane, ce n'est pas le cas : tout le plan importé est tombé à côté, et le recaler à la main est trop laborieux (« c'est trop laborieux, j'en ai marre », 2026-12-15). Ce ticket ajoute un calage sans aucun réglage : on touche deux points connus de la photo, et le plan entier se pose de lui-même.

## Dépend de

T95, T96 (faits).

## Périmètre

- `packages/core/src/placement/plan-prepare.ts` : lecture de la clé facultative `reperes` (format version 1, rétrocompatible) et calcul pur de la pose par deux points.
- `apps/web/src/ecrans/placement/import-plan.tsx` (fiche chargée à la demande), et le minimum indispensable dans l'éditeur pour recevoir deux touchers sur la carte. L'éditeur doit rester sous le plafond de T13r : si c'est impossible, le dire avant de relever.
- Tests, `docs/plan-prepare.md`, `docs/backlog/README.md`, `docs/journal.md`.

## Règles métier

1. **Repères du fichier.** Clé facultative `reperes` : exactement 2 objets `{ "nom": texte, "x": nombre, "y": nombre }`, dans le repère du plan. Mêmes protections de texte et de bornes que T95. Les deux points doivent être distants d'au moins 10 m. Sans `reperes`, on prend par défaut les deux extrémités du grand axe du plus grand bâtiment du plan, nommées « bout ouest de <nom> » et « bout est de <nom> » selon leur x.
2. **Choix du calage.** Quand le plan a des repères, « Caler sur » propose en premier « 2 points sur la photo » et le choisit par défaut. Les calages de T96 et « Centre de la vue » restent proposés.
3. **Les deux taps.** « Poser » ferme la fiche et affiche un bandeau : « Touchez sur la photo : <nom du repère 1> ». Au premier toucher sur la carte : « Touchez : <nom du repère 2> ». Au second, le plan se pose. Le bandeau a un bouton « Abandonner », qui annule sans rien poser. Pendant ces deux taps, le plan ne bouge pas et rien d'autre n'est sélectionné.
4. **Pose par deux points.** On cherche la similitude (translation, rotation, échelle uniforme `k`) qui envoie le repère 1 sur le premier point touché et le repère 2 sur le second. Tout le plan suit : centres, contours, caps, et les longueurs comme les largeurs multipliées par `k`. Les règles se lisent ainsi :
   - si `k` sort de [0,8 ; 1,25], le plan n'est pas posé : « Les deux points touchés ne correspondent pas au plan (échelle ×k) : recommencez » ;
   - si `k` est entre 0,8 et 1,25 mais pas entre 0,98 et 1,02, l'aperçu du brouillon signale « Plan mis à l'échelle ×k » sans bloquer.

   Exemple chiffré : repères (0 ; 0) et (100 ; 0) dans le plan (y vers le sud), points touchés (10 ; 20) et (10 ; 120) dans la ferme (y vers le nord). On obtient `k` = 1 et une rotation qui envoie l'est du plan vers le nord de la ferme. Les tests fixent les valeurs exactes en suivant les conventions de `poserPlan`.
5. **Le reste ne change pas.** Éléments déjà présents (T96), limites de T95 (500 écritures, 5 000 m, refus de l'appli) : tout s'applique après la mise à l'échelle. Un seul lot, et « Annuler l'enregistrement » reste possible.

## Critères d'acceptation

- [ ] Cœur : lecture des `reperes` avec leurs refus, repères par défaut, similitude avec l'exemple chiffré, échelle hors bornes refusée, avertissement à ×1,05.
- [ ] Écran : choix par défaut « 2 points sur la photo », bandeau en deux étapes, deux touchers qui posent le plan au bon endroit, « Abandonner » qui ne pose rien, puis « Enregistrer » et « Annuler ».
- [ ] `pnpm verif` passe en entier. Poids de l'éditeur sous le plafond de T13r.

## Hors périmètre

- Plus de deux points.
- Déformation non uniforme.
