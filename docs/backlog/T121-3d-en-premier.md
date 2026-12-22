# T121 — La 3D en premier : l'onglet Planches s'ouvre dessus, sans attendre

## Objectif

Théophane, 2026-12-22 : « il faudra qu'on la mette un peu plus en avant ». Aujourd'hui, il faut ouvrir Planches puis « Voir en 3D ».

## Dépend de

T119, T120.

## Périmètre

- `apps/web/src/ecrans/plan/`, `apps/web/src/ecrans/plan3d/`.
- `apps/web/e2e/`, `docs/suivi/`, `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **Planches s'ouvre sur la 3D** quand la ferme a un plan placé et que l'appareil le permet. Le tableau reste à un tap, et le dernier choix est retenu sur l'appareil.
2. **Principe n° 1 respecté** : l'écran s'affiche en moins de 300 ms. La 3D met environ 2 s à être prête sur un téléphone moyen (mesure de T111, CPU ralenti ×4). On montre donc tout de suite la dernière image de la ferme, gardée sur l'appareil, puis la vraie 3D prend sa place sans saut de caméra. Première ouverture, sans image : le tableau, puis la 3D.
3. L'image gardée est propre à la ferme et au compte ; elle s'efface à la déconnexion.
4. Le démarrage de l'appli et l'onglet Aujourd'hui ne chargent rien de la 3D.
5. Sans WebGL, ou si la 3D échoue : le tableau, comme aujourd'hui.

## Critères d'acceptation

- [ ] Tests rouges d'abord : choix retenu, image d'une autre ferme jamais montrée, déconnexion.
- [ ] Test e2e, CPU ralenti ×4 : première image en moins de 300 ms ; aucun budget relevé en silence.
- [ ] Capture dans `docs/suivi/`, `pnpm verif` passe en entier.
