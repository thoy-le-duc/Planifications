# T97 — Retirer un bâtiment, vider le plan — **critique** (base, annulation)

## Objectif

Théophane veut pouvoir retirer ce qu'il a posé sur le plan, jusqu'à repartir de zéro (« je veux pouvoir retirer le plan », 2026-12-14). Aujourd'hui, l'appli ne supprime ni un bâtiment ni une serre, et une zone abritée par une serre ne se supprime donc pas non plus. Ce ticket ajoute deux gestes à l'éditeur de placement : **« Retirer ce bâtiment »** et **« Vider le plan »**. Tous deux sont confirmés, écrits en un seul lot et annulables, et ils ne perdent jamais l'historique de culture.

## Dépend de

T87 (plan verrouillé), T89 (création au brouillon, un seul lot annulable), T61 (chemins, bâtiments, lieux de rangement).

## Périmètre

- `packages/core/src/placement/` : calcul pur de ce qui sera retiré et de ce qui sera gardé (nouveau module, par exemple `retrait.ts`).
- `apps/web/src/ecrans/placement/` : les deux gestes, la fenêtre de confirmation chargée à la demande, et le passage au lot existant (`porte.placer` ou le chemin d'écriture de l'éditeur, soft delete par `supprime_le`). L'éditeur reste sous le plafond de T13r : ce qui s'ajoute va dans un morceau chargé à la demande.
- `apps/api/src/sync/` : seulement si le serveur refuse aujourd'hui un retrait nécessaire. Le retrait d'un bâtiment par `supprime_le` est déjà accepté (`plan-chemins-retrait.integration.test.ts`).
- Tests correspondants, `docs/backlog/README.md`, `docs/journal.md`.

## Règles métier

1. **Ce qui retient une zone ou une planche** : une série prévue ou en cours, une occupation, une plantation en place, ou un assolement d'une saison non finie. Ce sont les règles de `verifierZoneVide` et de « ce qui retient une planche », dans `apps/web/src/ecrans/parcellaire/ecritures.ts`. Les deux gestes ne retirent jamais un élément retenu ni ses ancêtres : une zone qui garde une planche retenue est gardée, comme sa zone parente.
2. **« Retirer ce bâtiment »** : le bouton apparaît dans la fiche d'un bâtiment sélectionné, en mode édition, pour le gérant, plan déverrouillé. Il retire :
   - le bâtiment ;
   - sa zone abritée, ses sous-zones et leurs planches, sauf ce que retient la règle 1 ;
   - ses lieux de rangement d'outils (T61).

   Une zone abritée gardée reste sans bâtiment : elle apparaît dans « À placer », comme toute zone sans forme.
3. **« Vider le plan »** : un bouton dans le menu de l'éditeur, en mode édition, pour le gérant. Il retire en un seul lot :
   - tous les bâtiments, chemins, points du plan et lieux de rangement ;
   - toutes les zones et planches, sauf ce que retient la règle 1.

   Il ne touche ni au point de départ du plan (l'origine), ni aux saisons, séries, récoltes, itinéraires ou au catalogue.
4. **Confirmation** (`confirmation-retrait`, `role="dialog"`) : elle donne les comptes de ce qui sera retiré (« 23 bâtiments, 41 zones, 237 planches, 3 chemins seront retirés ») et la liste de ce qui est gardé, avec la raison (« Gardé : Manon 1 (2 séries) »). Il y a deux boutons, « Retirer » et « Garder tout ». Rien n'est écrit avant « Retirer ».
5. **Écriture et annulation** : un seul lot. Si le lot dépasse `ECRITURES_MAX_PAR_LOT` (500), il est refusé avant d'écrire, avec un message (« Trop d'éléments pour un seul retrait : retirez d'abord quelques serres une par une »). Après « Retirer », « Annuler l'enregistrement » rétablit tout ce qui a été retiré (`supprime_le` remis à null), comme pour T89. Si l'état a changé entre-temps, l'annulation est refusée proprement, comme aujourd'hui.
6. **Isolement entre fermes** : ne sont retirés que des éléments de la ferme ouverte. La porte et le serveur vérifient la ferme de chaque ligne, comme aujourd'hui.

## Critères d'acceptation

- [ ] Cœur : le calcul pur de ce qui est retiré et gardé est testé, avec des exemples chiffrés : une serre avec 2 zones, dont l'une porte une planche occupée par une série ; une ferme complète ; un plan vide.
- [ ] Écran : les deux gestes (visibles seulement pour le gérant en mode édition), les comptes et la liste des éléments gardés dans la confirmation, « Garder tout » qui n'écrit rien, « Retirer » qui écrit un seul lot, et « Annuler l'enregistrement » qui rétablit tout.
- [ ] L'historique de culture est intact : séries, occupations, plantations, assolements et récoltes sont comparés avant, après « Retirer », puis après « Annuler ».
- [ ] Le refus au-delà de 500 écritures est testé.
- [ ] Le serveur accepte le lot de retrait (test d'intégration de la synchro), et refuse un retrait d'éléments d'une autre ferme.
- [ ] `pnpm verif` passe en entier. Le poids de l'éditeur reste sous le plafond de T13r.

## Hors périmètre

- Supprimer la ferme ou le compte.
- Retirer des séries, récoltes ou saisons.
- Retirer une zone ou une planche retenue en forçant.
