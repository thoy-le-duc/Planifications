# T104 — L'agent lit la ferme (serveur MCP, lecture seule) — critique

## Objectif

Premier pas vers le « Jarvis » de Théophane (demande du 2026-12-17) : un agent peut **lire** toute la ferme (plan, planches, séries, travaux du jour, stock, traitements, vannes) par le serveur MCP, avec les droits de la personne connectée, sur sa ferme seulement. Aucune écriture dans ce ticket.

## Dépend de

T09, T94 (comptes, jetons, connexion), T10 (données serveur).

## Périmètre

- `apps/mcp/` : outils de lecture.
- `apps/api/` : uniquement ce qu'il faut pour authentifier l'agent avec le jeton existant (pas de nouveau type de jeton sans justification).
- `docs/modele-donnees.md` si une règle d'accès s'écrit, `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **Isolement** : chaque outil prend la ferme du jeton, jamais une ferme passée en paramètre. Un jeton d'une autre ferme, expiré ou révoqué → refus, sans rien révéler (même message que « introuvable »).
2. **Rôles** : un salarié lit ce que son rôle lui permet de lire dans l'appli (mêmes règles que la synchro), pas plus.
3. **Outils** (lecture seule, réponses en français, identifiants stables) : `plan_de_la_ferme` (bâtiments, zones, planches avec codes), `series` (par zone, planche, période), `travaux_du_jour` (date), `recoltes` (période), `traitements_en_cours` (DAR), `vannes` (secteurs et planches), `trouver_emplacement` (« E1 », « planche 3 du tunnel 2 » → emplacement, avec la règle des codes par zone de Q27 ; ambigu → la liste des candidats, jamais « le plus proche »).
4. **Taille** : chaque réponse est plafonnée (200 lignes au plus, avec suite paginée).
5. **Aucune écriture** : aucun outil ne modifie la base. Test qui le vérifie.

## Critères d'acceptation

- [ ] Tests rouges du testeur d'abord : isolement entre deux fermes pour chaque outil, jeton expiré, rôle salarié.
- [ ] Test : `trouver_emplacement("E1")` avec deux zones qui ont un E1 renvoie les deux candidats.
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

La dictée et l'écriture (T105), le modèle de langage lui-même.
