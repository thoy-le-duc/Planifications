# T114 — 3D : pastilles de travaux sans chevauchement, panneau replié

## Objectif

Après T113 (captures `docs/suivi/t113-apres.png`), il reste deux choses qui enlaidissent la 3D au téléphone : les pastilles orange numérotées des travaux chevauchent les noms des serres (« Tunnel 2 » posé sur « 2 » et « 9 »), et le panneau « Travaux du jour » ouvert par défaut prend environ 20 % de l'écran.

## Dépend de

T113.

## Périmètre

`apps/web/src/ecrans/plan3d/` (Pastilles.tsx, PanneauTravaux.tsx, Etiquettes3d.tsx, Abris3d.tsx, CSS), e2e de la 3D si besoin, `docs/suivi/` (captures).

## Règles

1. Les pastilles de travaux et les noms de bâtiments ne se chevauchent jamais : le nom passe au-dessus du toit, les pastilles d'un même bâtiment se regroupent en une seule (« 3 travaux ») quand elles se toucheraient.
2. Au téléphone, « Travaux du jour » s'ouvre replié : une ligne fine « 9 travaux aujourd'hui ⌃ » au-dessus de la barre ; un tap le déplie. Les e2e qui exigent le panneau ouvert le déplient d'abord, sans rien vérifier de moins ; cibles de 48 px gardées.
3. Pastilles.tsx : largeurs mesurées une fois et mises en cache (pas de lecture de offsetWidth à chaque image), pour la grande ferme (28 bâtiments).

## Critères d'acceptation

- [ ] Tests rouges d'abord (aucun chevauchement pastille/nom sur la ferme de démo ; panneau replié par défaut au téléphone).
- [ ] Captures avant/après dans `docs/suivi/`.
- [ ] `pnpm verif` passe en entier.
