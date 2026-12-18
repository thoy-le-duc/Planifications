# T102 — Jumeau 3D : des serres et des plants crédibles (chantier « jumeau 2.0 »)

## Objectif

On reconnaît sa ferme : tunnels avec leurs arceaux et leur bâche translucide, serres chapelles avec leurs travées, pignons et portes, et des plants qui ressemblent à ce qui pousse. Fini le « dessin des années 2000 ».

## Style

« Jeu vidéo propre » (décision du 2026-12-17), dans la palette de T101. Comme T101, chaque version est montrée en capture à Théophane, et le ticket n'est fusionné qu'avec son accord.

## Dépend de

T101 (qualités « Champ » et « Belle »), T108, T91 (la 3D montre exactement le plan), T35b et T46 (rangs).

## Périmètre

- `apps/web/src/ecrans/plan3d/` : géométries des abris et des plants.
- `apps/web/e2e/`, `apps/web/budget.json` (relèvement justifié).
- `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **Tunnel** : arceaux tous les 2 m (dernier arceau au pignon), bâche translucide (on voit les cultures dedans, légèrement voilées), pignons avec porte. **Serre chapelle** : une chapelle par travée de la grille (T88), poteaux et gouttières entre chapelles. **Hangar et bâtiments** : murs et toit simples, couleur sobre.
2. **Dimensions** : celles du plan, au centimètre. Rien d'inventé (règle de T91) : un détail décoratif ne change jamais l'emprise.
3. **Plants** : une silhouette par grande famille (feuilles, fruits palissés, racines, fraisiers en gouttière), instanciée (une seule géométrie par silhouette), qui grandit selon T32 et porte ses fruits selon T32e. En « Belle », plus de détails et un léger balancement ; en « Champ », la silhouette simple.
4. **Lisibilité d'abord** : les filtres, les couleurs de familles (T27b) et les étiquettes restent lisibles à travers la bâche (bâche plus transparente quand la caméra est proche).

## Critères d'acceptation

- [ ] Tests : nombre d'arceaux d'un tunnel de 40 m (21), chapelles d'une serre 3 × 2 (6), emprise inchangée au centimètre.
- [ ] Test : les plants d'une même silhouette partagent une seule géométrie (instanciation).
- [ ] Test e2e : la grande ferme de mesure garde sa fluidité en « Champ » (CPU ×4) ; temps d'ouverture de la 3D sans régression.
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

Les états des équipements et la nuit (T103).
