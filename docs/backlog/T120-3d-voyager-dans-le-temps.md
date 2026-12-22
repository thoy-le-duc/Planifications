# T120 — 3D : aller en avril prochain, voir ce qui est à prévoir

## Objectif

Demande de Théophane du 2026-12-22 : « on se déplacera dans le temps sur, par exemple, avril prochain, et on verra qu'il y aura des carottes à prévoir. Hop, on clique dessus, on a notre nombre de grammes de semences ou le nombre de plants de tomates ».

## Dépend de

T119.

## Périmètre

- `apps/web/src/ecrans/plan3d/` et `apps/web/src/ecrans/plan/` (curseur, lecture du plan, panneau).
- `packages/core/src/planification/` : total des besoins d'une période, s'il manque.
- `apps/web/e2e/`, `docs/suivi/`, `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **Le temps se lit en mois** : le curseur affiche « avril 2027 · S15 » et un tap sur un mois y va directement.
2. **D'une saison à l'autre sans quitter la 3D** : passer la dernière semaine entre dans la saison suivante. S'il n'y en a pas, l'appli le dit et propose de la créer.
3. **« À prévoir »** : pour la période affichée, la liste des semis et plantations, avec culture, planches, semaine et quantité (grammes ou plants), plus le total par culture. Les quantités viennent du cœur.
4. **Lien dans les deux sens** : toucher une ligne vole vers ses planches ; dans la scène, ces planches sont marquées tant que « À prévoir » est ouvert.
5. Panneau fermé, la 3D reste épurée (T117). Lire une autre saison ne bloque pas l'image.

## Critères d'acceptation

- [ ] Tests rouges d'abord : passage du 31 décembre, année à 53 semaines, saison suivante absente.
- [ ] Test du total : deux séries de carottes la même période s'additionnent, l'arrondi reste celui de T05.
- [ ] Test e2e au téléphone (démo) : aller en avril, ouvrir « À prévoir », toucher les carottes, lire les grammes.
- [ ] Capture au téléphone dans `docs/suivi/`, `pnpm verif` passe en entier.

## Hors périmètre

La commande de semences, le stock.
