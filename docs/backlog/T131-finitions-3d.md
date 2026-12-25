# T131 — 3D : petites finitions d'usage

**Fait le 25 décembre (PR #377)** : points 1, 2 et 5. Point 4 : déjà couvert depuis T133 (three compté même séparé, 223,0 Kio pour 227). Le scintillement de la voirie (point 5) est à confirmer à l'œil sur un vrai téléphone. **Restent** : le point 3, après T157 (mêmes fichiers) ; les points 6, 7 et 8, qui écrivent dans le plan enregistré, donc **critiques**.

## Critères d'acceptation

1. Au téléphone, ouvrir « À prévoir » cadre les planches marquées dans la partie visible, au-dessus du panneau.
2. Sur ordinateur, « Vue d'ensemble » n'est plus coupé au bord de l'en-tête, de 1 024 à 1 920 px.
3. La fiche 3D d'une planche ne dit plus « Prévue » après « Fait » : elle donne l'état réel.
4. Le contrôle du poids (`apps/web/scripts/budget.ts`, `vue3d.test.ts`) compte tout ce que la 3D télécharge, même si Vite sépare three du reste (il affichait 188 Kio au lieu de 221).
5. Circulation (relecture de T133) : la voiture du magasin ne disparaît plus quand la route finit au pied du magasin (`circulation.ts:766`, prendre l'autre bout) ; pas de scintillement de la voirie en vue rasante.
6. Import : deux chemins sans nom, au même tracé mais de nature différente, ne se confondent plus en silence.
7. « Annuler » un regroupement de serres va aussi vite que « Regrouper » (2 s au lieu de 5) ; un échec garde les serres cochées et le nom.
8. Regrouper des serres dont une seule a un historique d'état d'abri : sa zone devient celle de la serre regroupée, au lieu d'un refus (fait à la main par l'atelier le 23 décembre).

Chaque point a son test. Aucun budget ni borne relevé.
