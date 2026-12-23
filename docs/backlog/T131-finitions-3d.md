# T131 — 3D : petites finitions d'usage

## Critères d'acceptation

1. Au téléphone, ouvrir « À prévoir » cadre les planches marquées dans la partie visible, au-dessus du panneau.
2. Sur ordinateur, « Vue d'ensemble » n'est plus coupé au bord de l'en-tête, de 1 024 à 1 920 px.
3. La fiche 3D d'une planche ne dit plus « Prévue » après « Fait » : elle donne l'état réel.
4. Le contrôle du poids (`apps/web/scripts/budget.ts`, `vue3d.test.ts`) compte tout ce que la 3D télécharge, même si Vite sépare three du reste (il affichait 188 Kio au lieu de 221).

Chaque point a son test. Aucun budget ni borne relevé.
