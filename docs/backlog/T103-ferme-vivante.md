# T103 — Jumeau 3D : la ferme vit, de jour comme de nuit (chantier « jumeau 2.0 »)

## Objectif

On voit d'un coup d'œil ce qui se passe : serre chauffée, ouvrants ouverts, voile tiré, vannes qui arrosent, planches sous délai avant récolte. La nuit, ces états s'éclairent.

## Dépend de

T100, T102, T57 (vannes), T58 et T82 (équipements des serres), T55 et T69 (délai avant récolte), T56 (fertirrigation).

## Périmètre

- `apps/web/src/ecrans/plan3d/` : rendu des états.
- `apps/web/e2e/`.
- `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **Équipements** (état saisi, T58) : ouvrants dessinés ouverts ou fermés, voile visible, chauffage en marche : lueur chaude dans la serre, plus visible la nuit.
2. **Arrosage** : une vanne est « en cours » si un apport saisi (T56) couvre l'heure affichée (T100). Ses planches montrent un scintillement d'eau discret, la vanne s'allume. Sans donnée, rien n'est inventé.
3. **Délai avant récolte** (T55, T69) : garde le marquage existant, lisible de jour comme de nuit.
4. **Accessibilité** : chaque état visible a aussi son texte dans la fiche de la serre ou de la vanne (pas seulement une couleur).
5. **Sobriété** : aucune animation quand l'état ne change pas et que la caméra est immobile (la scène ne se redessine pas sans raison).

## Critères d'acceptation

- [ ] Tests : chauffage en marche → lueur présente ; apport de 8 h à 9 h → vanne « en cours » à 8 h 30, pas à 9 h 30.
- [ ] Test e2e : une scène immobile ne redessine aucune image pendant 2 s.
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

L'irrigation en direct depuis l'application d'irrigation de Théophane (T106, à préciser).
