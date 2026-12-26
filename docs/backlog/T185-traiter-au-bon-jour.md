# T185 — Traiter : la liste suit la date choisie, et se cherche

**Dépend de** : T176. Restes de sa relecture (26 décembre). Critique : registre phyto.

## Règles

1. La liste des cultures à traiter au doigt suit la **date choisie** pour le traitement, pas la date du jour : une culture arrachée hier et traitée avant-hier se choisit (la voix le fait déjà). Pérennes comprises.
2. Recherche par nom ou par planche dans cette liste, comme dans « Autre culture » à la récolte (même recherche, sans accents ni casse).
3. Une série à la fin passée dont aucune planche n'est lue (sans occupation, ou planches désactivées) est dans « Autre culture » mais pas dans les traitements : la proposer.
4. Grande ferme avec des années d'arrachages jamais notés : la première ouverture de la saisie prend 3,5 à 4,6 s au processeur ralenti (500 oublis, 0,65 à 1,5 s sans eux). À réduire, sans perdre de culture.

## Critères d'acceptation

- [ ] Tests rouges d'abord, un par règle 1 à 3.
- [ ] L'ouverture de la saisie sur la grande ferme ne ralentit pas.
