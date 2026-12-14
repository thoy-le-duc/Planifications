# T95 — Importer un plan préparé — **critique** (import de fichiers)

## Objectif

Le 13 décembre 2026, Théophane a demandé à Claude de faire le plan de sa ferme à partir de photos de drone. Claude a préparé le plan avec lui (serres, zones, planches, tunnels, bâtiments), et ce plan doit maintenant entrer dans l'appli. Sans import, il faudrait tout ressaisir à la main, ce que Théophane refuse.

Ce ticket permet d'importer un **fichier de plan préparé** (JSON) dans l'éditeur de placement. On voit un aperçu, on choisit l'orientation, on pose le plan au centre de la vue, puis **un seul « Enregistrer »** écrit tout. Comme toute écriture, l'enregistrement reste annulable. Le même import servira aux futures fermes (principe 6 : une ferme opérationnelle en moins d'une heure).

## Dépend de

T88, T89 et T90 (grille de serre, création au brouillon, duplication), faits.

## Périmètre

- `packages/core/src/placement/plan-prepare.ts` (nouveau) : lecture et validation du fichier. Fonction pure, sans DOM ni réseau.
- `apps/web/src/ecrans/placement/` : bouton « Importer un plan » dans le menu « Ajouter » de l'éditeur (plan déverrouillé), fiche d'aperçu, passage au brouillon. La fiche se charge à la demande, comme `serre-fiche.tsx`.
- `apps/web/budget.json` : seulement si le poids l'exige, avec une justification dans la PR.
- Tests correspondants, `docs/plan-prepare.md` (format du fichier, avec un exemple **fictif**), `docs/backlog/README.md`, `docs/journal.md`.

Le ticket ne modifie ni la base ni le serveur. Les écritures passent par le chemin existant de l'éditeur (`porte.placer`, création au brouillon comme T89 et T90).

## Format du fichier (version 1)

Repère local en mètres : `x` vers l'est, `y` vers le sud, origine libre. Les orientations sont en degrés, à compter du nord, dans le sens horaire.

```json
{
  "format": "planifications/plan",
  "version": 1,
  "nom": "Plan de démonstration",
  "batiments": [
    { "ref": "b1", "nom": "Serre A", "type": "serre_chapelle", "x": 60, "y": 30, "longueurM": 120, "largeurM": 57.6,
      "hauteurM": 6, "orientationDeg": 90, "zone": "z1",
      "grille": { "nb_chapelles": 6, "nb_troncons": 3, "largeur_allee_m": 4.7 } }
  ],
  "zones": [
    { "ref": "z1", "nom": "Serre A", "typeAbri": "serre", "contour": [[0,0],[120,0],[120,57.6],[0,57.6]] },
    { "ref": "z2", "nom": "A1", "parent": "z1", "contour": [[0,0],[38,0],[38,9.6],[0,9.6]] }
  ],
  "planches": [
    { "zone": "z2", "code": "A1-1", "x": 19, "y": 1.8, "longueurM": 37, "largeurM": 1.2, "orientationDeg": 90 }
  ]
}
```

Pour une planche, `x` et `y` donnent son centre. Pour un bâtiment, `x` et `y` donnent aussi son centre, comme dans `Batiment.centre`. Les champs `type`, `typeAbri` et `grille` reprennent les valeurs de l'appli : `TYPES_BATIMENT` et les types d'abri existants.

## Règles métier

1. **Lecture stricte, rien d'écrit en cas d'erreur.** `lirePlanPrepare(texte)` renvoie soit le plan typé, soit **la liste de toutes les erreurs** en français, avec leur chemin (« zones[3].contour : 2 points, il en faut 3 au moins »). Sont refusés :
   - un JSON illisible, un mauvais `format` ou une mauvaise `version` ;
   - un champ manquant ou d'un mauvais type ;
   - un nombre non fini, négatif quand il ne doit pas l'être, ou hors bornes : dimensions de 0,1 à 2 000 m, coordonnées de −5 000 à 5 000 m, hauteur de 0 à 30 m, orientation de 0 à 360 ;
   - un `ref` en double, ou une référence (`zone`, `parent`) qui ne pointe sur rien ;
   - un cycle de parents ;
   - un nom vide ou de plus de 80 caractères, ou un caractère de contrôle dans un texte ;
   - un `type` ou un `typeAbri` inconnu ;
   - un contour non fermé de moins de 3 points, ou de plus de 200 points.

   Les clés inconnues sont ignorées. Tout texte du fichier est traité comme du texte, jamais comme du HTML.
2. **Taille.** Un fichier de plus de 1 Mo est refusé avant toute lecture. Un plan qui dépasse `ECRITURES_MAX_PAR_LOT` (500) écritures en tout est refusé, avec le compte affiché (« 612 éléments, 500 au plus par import : coupez le plan en deux fichiers »).
3. **Pas de doublon silencieux.** Si une zone du plan porte le nom d'une zone déjà présente dans la ferme, l'import est refusé avant le brouillon, avec la liste des noms en conflit. On ne renomme rien en silence.
4. **Aperçu et pose.** La fiche affiche le nom du plan, les comptes (bâtiments, zones, planches) et un dessin simple du plan. Elle propose un champ d'orientation (0 à 359°, 0 par défaut) et un bouton « Poser au centre de la vue ». La pose ajoute tout au brouillon : le centre du rectangle englobant le plan va au centre de la vue, et le plan tourne de l'orientation choisie autour de ce centre. Le brouillon s'affiche ensuite comme pour une serre créée par la fiche (T89). Rien n'est écrit avant « Enregistrer », et « Annuler » vide le brouillon.
5. **Écriture.** « Enregistrer » écrit tout en un seul lot, par le chemin existant (`avecCreation`). Ensuite, l'annulation existante de l'éditeur s'applique comme pour une serre créée par la fiche.
6. **Hors de l'appli, rien.** Le fichier se choisit avec `<input type="file" accept=".json,application/json">` et se lit en local. Aucun envoi réseau ni stockage du fichier en dehors du brouillon.

## Critères d'acceptation

- [ ] `lirePlanPrepare` : un test par refus de la règle 1, un plan valide complet lu exactement, et toutes les erreurs renvoyées en une fois.
- [ ] Bornes de taille de la règle 2 (1 Mo, 500 écritures), et conflit de noms de la règle 3.
- [ ] Pose de la règle 4 : centre et rotation vérifiés sur un exemple chiffré (un bâtiment de 40 × 9,6 m tourné de 90° autour du centre).
- [ ] Parcours dans l'éditeur : Ajouter → Importer un plan → aperçu → Poser → Enregistrer, puis Annuler. Les lignes écrites correspondent au fichier : bâtiments avec leur grille, zones avec leur parent, planches.
- [ ] Un nom contenant `<img src=x onerror=…>` s'affiche tel quel, comme du texte.
- [ ] Budget de démarrage inchangé : la fiche se charge à la demande.
- [ ] `docs/plan-prepare.md` décrit le format, avec un exemple fictif (aucune donnée de ferme réelle).
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

- Arbres, haies, chemins, bassins et cours d'eau : ignorés à la lecture dans cette version, avec un compte affiché (« 3 éléments ignorés : arbres, bassins »).
- Faire glisser l'ensemble importé d'un seul geste après la pose : on déplace ensuite élément par élément, avec les outils existants.
- Export d'un plan au même format.
- Le fichier de la ferme de Théophane : Claude le prépare à part, il ne va pas dans le dépôt.
