# T122a — 3D : des cultures qui ressemblent à des cultures, de loin comme de près

## Objectif

Première part de [T122](T122-3d-dans-la-ferme.md). De loin, une culture est aujourd'hui une barre de couleur (bleu, orange…) selon sa famille : on lit une légende, on ne voit pas un champ (`docs/suivi/T102-belle.png`). On doit reconnaître des carottes, des salades ou des tomates d'un coup d'œil.

## Dépend de

T119.

## Périmètre

- `apps/web/src/ecrans/plan3d/` : plants, silhouettes, rendu des planches, calque « Familles ». Pas la lumière, ni la qualité, ni le terrain (T122b), ni la caméra (T122c).
- `apps/web/e2e/`, `docs/suivi/`.

## Règles

1. **Plus de barres de couleur** : de loin, une planche cultivée montre un couvert végétal aux couleurs naturelles : rangs visibles, relief irrégulier, terre entre les rangs selon le stade. Planche vide : terre travaillée.
2. **Passage continu** du couvert lointain aux plants proches, sans saut visible.
3. **De près, reconnaissables sans lire** : tomate et concombre palissés avec leurs fruits, salade en rosette, carotte et son feuillage fin, radis, chou, courgette, fraisier, poireau ou oignon, asperge, pivoine, kiwi en pergola. Une espèce inconnue prend la silhouette de sa famille.
4. **Le stade se voit** : levée, croissance, récolte, fin. Les fruits mûrs prennent leur couleur.
5. **La couleur par famille reste disponible** dans « Afficher », décochée par défaut : elle teinte alors les planches comme aujourd'hui.
6. **Variation naturelle** stable (taille, teinte, orientation) : la même planche a toujours le même aspect.
7. Formes d'origine, produites par le code : aucun modèle ni image d'un tiers.

## Critères d'acceptation

- [ ] Tests rouges d'abord : silhouette de chaque culture citée, espèce inconnue, stabilité, calque « Familles ».
- [ ] Au téléphone de référence, la pire image d'un geste ne se dégrade pas de plus de 20 %.
- [ ] Captures « Belle » avant/après au format iPhone : vue d'ensemble, une serre, trois planches de près.
