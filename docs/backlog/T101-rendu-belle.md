# T101 — Jumeau 3D : la vraie photo au sol, et deux niveaux de qualité (chantier « jumeau 2.0 »)

## Objectif

Le sol de la 3D est la photo aérienne IGN de la ferme, comme dans l'éditeur de placement, avec des ombres douces et des matériaux crédibles. Deux niveaux de qualité, demandés tous les deux par Théophane le 2026-12-17 : **« Champ »** (téléphone moyen, léger) et **« Belle »** (ordinateur ou bon téléphone).

## Dépend de

T100 (soleil), T28b et T28e (tuiles IGN de l'éditeur).

## Périmètre

- `apps/web/src/ecrans/plan3d/` : sol, matériaux, ombres, choix de qualité.
- `apps/web/src/ecrans/placement/tuiles.ts` : réutiliser le calcul des tuiles (pas le copier).
- `apps/web/e2e/`, `apps/web/budget.json` (relèvement justifié dans la PR).
- `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **Sol** : les tuiles d'orthophoto IGN (même service et même calage que l'éditeur, T28b) sont posées sous la ferme, sur l'emprise du plan plus 50 m. Le niveau de zoom des tuiles dépend de la qualité (« Champ » : au plus 16 tuiles ; « Belle » : au plus 64).
2. **Hors ligne ou tuiles absentes** : un sol uni vert-brun, sans message d'erreur ni attente ; les tuiles déjà vues restent en cache (service worker, plafond de 30 Mio pour ces tuiles, les plus anciennes sorties d'abord).
3. **Qualité « Belle »** : matériaux à éclairage physique (rugosité), ombres portées du soleil (T100), ombre douce au pied des bâtiments, antialiasing. **« Champ »** : matériaux simples, sans ombre portée, comme aujourd'hui mais avec le sol en photo.
4. **Choix automatique** au premier lancement : « Belle » si l'appareil le tient (mesure sur les 60 premières images : au moins 50 images par seconde), sinon « Champ ». Si « Belle » tombe sous 30 images par seconde pendant 3 s, passage à « Champ » avec un message discret. Le choix manuel dans les réglages de la 3D prime et reste mémorisé sur l'appareil.
5. **Démo** : la ferme fictive garde sa photo de démo (T28i), sans appel réseau supplémentaire non autorisé par la politique de contenu de la démo.

## Critères d'acceptation

- [ ] Test : les tuiles demandées couvrent l'emprise du plan plus 50 m, dans la limite de la qualité.
- [ ] Test e2e hors ligne : la 3D s'ouvre avec un sol uni, sans erreur.
- [ ] Test e2e : en CPU ralenti ×4, la qualité choisie automatiquement est « Champ » et la fluidité mesurée ne régresse pas.
- [ ] Le poids de la vue 3D est mesuré ; tout relèvement de `jsVue3dGzKio` est justifié dans la PR.
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

Le relief (modèle numérique de terrain), les serres détaillées (T102).
