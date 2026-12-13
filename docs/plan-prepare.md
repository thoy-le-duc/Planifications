# Plan préparé : le format du fichier (version 1)

Un plan préparé est un fichier JSON qui décrit d'un coup les bâtiments, les zones et les planches d'une ferme. On l'importe dans l'éditeur de placement : **Ajouter → Importer un plan**, aperçu, orientation, **Poser au centre de la vue**, puis **Enregistrer**. Rien n'est écrit avant « Enregistrer », et l'annulation de l'éditeur défait tout l'import. Ticket : [T95](backlog/T95-importer-un-plan.md).

Le fichier se lit sur l'appareil : il n'est ni envoyé ni gardé en dehors du brouillon de l'éditeur.

## Repère

- Mètres, `x` vers l'**est**, `y` vers le **sud**, origine libre (par exemple le coin nord-ouest d'une photo).
- Orientations (`orientationDeg`) en degrés, à compter du **nord**, dans le **sens horaire**, de 0 à 360.
- Bâtiments et planches : `x` et `y` donnent leur **centre** ; `longueurM` suit l'orientation, `largeurM` lui est perpendiculaire.

À la pose, le centre du rectangle englobant le plan va au centre de la vue, et le plan tourne de l'orientation choisie (0 à 359°, sens horaire) autour de ce centre.

## Exemple (fictif)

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
    { "ref": "z2", "nom": "A1", "parent": "z1", "contour": [[0,0],[38,0],[38,9.6],[0,9.6]] },
    { "ref": "z3", "nom": "Parcelle du bas", "typeAbri": "plein_champ", "contour": [[0,70],[50,70],[50,90],[0,90]] }
  ],
  "planches": [
    { "zone": "z2", "code": "A1-1", "x": 19, "y": 1.8, "longueurM": 37, "largeurM": 1.2, "orientationDeg": 90 },
    { "zone": "z3", "code": "PB-1", "x": 25, "y": 75, "longueurM": 45, "largeurM": 1.2, "orientationDeg": 90 }
  ]
}
```

## Champs

Racine : `format` (toujours `"planifications/plan"`), `version` (toujours `1`), `nom`, `batiments`, `zones`, `planches` (trois listes, éventuellement vides). Les clés inconnues sont ignorées.

| Élément | Champ | Obligatoire | Valeurs |
| --- | --- | --- | --- |
| Bâtiment | `ref` | oui | texte unique parmi les bâtiments |
| | `nom` | oui | texte |
| | `type` | oui | `serre_tunnel`, `serre_chapelle`, `hangar`, `local`, `chambre_froide`, `magasin`, `autre` |
| | `x`, `y` | oui | −5 000 à 5 000 m |
| | `longueurM`, `largeurM` | oui | 0,1 à 2 000 m (l'appli limite ensuite un bâtiment à 500 × 200 m) |
| | `hauteurM` | oui | 0 à 30 m (plus de 0 pour l'appli) |
| | `orientationDeg` | oui | 0 à 360 |
| | `zone` | non | `ref` de la zone abritée ; une zone n'a qu'un bâtiment |
| | `grille` | non | `{ nb_chapelles: 1 à 100, nb_troncons: 1 à 50, largeur_allee_m: 0 à 500 }`, entiers pour les deux premiers |
| Zone | `ref` | oui | texte unique parmi les zones |
| | `nom` | oui | texte, différent des zones déjà présentes dans la ferme (casse et espaces autour ignorés) |
| | `typeAbri` | non | `plein_champ`, `tunnel`, `serre`, `hors_sol` |
| | `parent` | non | `ref` de la zone parente, sans boucle |
| | `contour` | oui | 3 à 200 points `[x, y]`, sans répéter le premier à la fin, sans croisement |
| Planche | `zone` | oui | `ref` de sa zone |
| | `code` | oui | texte unique dans sa zone (casse et espaces autour ignorés) |
| | `x`, `y` | oui | −5 000 à 5 000 m |
| | `longueurM`, `largeurM` | oui | 0,1 à 2 000 m (largeur de 1 000 m au plus pour l'appli) |
| | `orientationDeg` | oui | 0 à 360 |

Un texte (`nom`, `ref`, `code`) fait de 1 à 80 caractères, sans caractère de contrôle (ni retour à la ligne, ni tabulation) ni caractère invisible, de format ou de mise en page (catégories Unicode Cf, Zl et Zp : U+200B à U+200F, U+202A à U+202E, U+2066 à U+2069, U+FEFF, trait d'union conditionnel, U+2028, U+2029…). Les espaces insécables sont permises. Il est toujours affiché comme du texte, jamais interprété.

Deux zones du plan ne portent pas le même nom, deux bâtiments non plus (un bâtiment et la zone qu'il abrite, si). Les noms se comparent comme dans l'appli : formes Unicode de compatibilité ramenées (« Ｓ » est « S »), espaces internes ramenées à une seule, sans casse, ni accents, ni espaces autour.

## Ce que l'appli en fait

- **Zone abritée et cases de serre.** Une zone abritée par un bâtiment prend la forme du bâtiment. Ses sous-zones, sous une serre, en sont les cases (ou les bandes). Le `contour` du fichier est alors ignoré, mais il reste obligatoire. Les autres zones gardent leur contour.
- **Type d'abri absent.** Il est repris de la serre qui abrite la zone, ou de la zone parente. Sinon, la zone est de plein champ.
- **Planches.** Elles sont placées dans le repère de leur zone, comme celles d'une serre créée par sa fiche : le repère du bâtiment pour une case de serre, celui du contour pour une parcelle, celui de la zone racine pour une sous-zone sans contour. Une planche dont la zone n'a ni contour ni bâtiment (ni zone racine qui en ait) est créée sans placement : on la place ensuite dans l'éditeur.
- **Grille.** Elle est écrite sur le bâtiment comme pour une serre créée par sa fiche, l'allée arrondie au millimètre.
- **Surface des zones.** Une zone abritée prend l'aire du bâtiment, une case ou une bande de serre son aire dans la serre, une parcelle l'aire de son contour.

## Refus

Rien n'est importé tant qu'il reste une erreur. Les erreurs sont listées en une fois, chacune avec son chemin (`zones[3].contour : 2 points, il en faut 3 au moins`) : les 30 premières, puis « et N autres erreurs ».

- Un fichier de plus de 1 Mo est refusé sans être lu.
- Un plan de plus de 500 éléments (bâtiments + zones + planches) est refusé avant d'en lire un seul : coupez-le en deux fichiers.
- Un plan vide (ni bâtiment, ni zone, ni planche) est refusé.
- À la pose, l'enregistrement compte une écriture par élément et une par contour de zone. Au-delà de 500 avec ce qui est déjà au brouillon, « Poser » reste désactivé et le compte s'affiche.
- Un nom de zone déjà pris dans la ferme est refusé, avec la liste des noms en conflit : rien n'est renommé en silence.
- Ce que le fichier permet mais que l'appli refuserait est dit dès l'aperçu, avec le nom de l'élément et la limite : bâtiment de plus de 500 m de long ou 200 m de large, hauteur de moins de 1 mm, grille impossible, planche de plus de 1 000 m de large, contour qui se recoupe ou sans surface.
- Si un élément posé se trouvait à plus de 5 000 m de l'origine du plan de la ferme, ou une planche à plus de 5 000 m du centre de sa zone, « Poser » reste désactivé : déplacez la vue vers la ferme, ou vérifiez les coordonnées.

Une planche hors de la case, de la bande, du bâtiment ou du contour de sa zone ne bloque pas l'import : un avertissement donne leur nombre, à vérifier après la pose.

## Hors de cette version

Arbres, haies, chemins, bassins et cours d'eau ne sont pas lus. Pour l'instant, une clé `arbres` ou `bassins` est ignorée comme toute clé inconnue. Il n'y a pas non plus d'export au même format.
