# Plan préparé : le format du fichier (version 1)

Un plan préparé est un fichier JSON qui décrit d'un coup les bâtiments, les zones et les planches d'une ferme, depuis T111 ses arbres, ses bassins et ses cours, et depuis T133 ses routes et ses chemins. On l'importe dans l'éditeur de placement : **Ajouter → Importer un plan**, aperçu, orientation, **Poser au centre de la vue**, puis **Enregistrer**. Rien n'est écrit avant « Enregistrer », et l'annulation de l'éditeur défait tout l'import. Tickets : [T95](backlog/T95-importer-un-plan.md), [T96](backlog/T96-caler-import.md) (plan calé sur un bâtiment déjà placé).

Le fichier se lit sur l'appareil : il n'est ni envoyé ni gardé en dehors du brouillon de l'éditeur.

## Repère

- Mètres, `x` vers l'**est**, `y` vers le **sud**, origine libre (par exemple le coin nord-ouest d'une photo).
- Orientations (`orientationDeg`) en degrés, à compter du **nord**, dans le **sens horaire**, de 0 à 360.
- Arbres : `x` et `y` donnent le pied du tronc.
- Bâtiments et planches : `x` et `y` donnent leur **centre** ; `longueurM` suit l'orientation, `largeurM` lui est perpendiculaire.

À la pose, trois façons de placer le plan :

- **En deux points sur la photo** (proposé en premier ; choisi par défaut quand le fichier a une clé `reperes`) : « Poser » ferme la fiche, puis un bandeau demande de toucher sur la photo le premier repère, puis le second. Le plan se pose de lui-même : il est déplacé, tourné et mis à l'échelle pour que les deux repères tombent sur les deux points touchés. Longueurs, largeurs et largeur d'allée des grilles sont multipliées par l'échelle. Les arbres et les contours des surfaces suivent aussi l'échelle ; la couronne et la hauteur des arbres restent celles du fichier. Les points des chemins (T133) suivent l'échelle, leur largeur reste celle du fichier. Si l'échelle sort de ×0,8 à ×1,25, ou si un bâtiment mis à l'échelle dépasse les limites de l'appli (500 m de long, 200 m de large), rien n'est posé et l'on recommence ; hors de ×0,98 à ×1,02, l'éditeur dit « Plan mis à l'échelle ×k », sans bloquer. « Abandonner » ne pose rien. Pendant ces deux touchers, comme pendant le tracé d'un chemin, « Ajouter » attend ; et « Poser » ne démarre pas tant qu'un chemin est en cours de tracé. Sans clé `reperes`, les repères sont les deux bouts du grand axe du plus grand bâtiment : « bout ouest de … » et « bout est de … », ou « bout nord de … » et « bout sud de … » quand ce bâtiment est plutôt nord-sud ; l'option n'est alors proposée que si ce bâtiment fait 10 m de long au moins et si aucun bâtiment du plan ne sert déjà de calage.
- **Calé sur un bâtiment déjà placé** (par défaut, quand un bâtiment du plan est déjà dans la ferme sous le même nom) : le plan tourne de « cap dans la ferme − cap dans le plan » autour de ce bâtiment, qui va à sa place dans la ferme. Tout le reste tombe à sa place. Un bâtiment étant le même retourné, « Retourner de 180° » ajoute un demi-tour autour du même point.
- **Au centre de la vue** : le centre du rectangle englobant le plan va au centre de la vue, et le plan tourne de l'orientation choisie (0 à 359°, sens horaire) autour de ce centre.

**Si la ferme a déjà des arbres** (T111), et qu'un bâtiment du plan y est reconnu, le calage sur ce bâtiment est choisi par défaut, même quand le fichier a une clé `reperes` : un arbre ne se reconnaît qu'à sa place, et deux touchers décalés de 50 cm les doubleraient tous. Si l'on choisit quand même « 2 points sur la photo » ou « Centre de la vue », la fiche avertit que les arbres déjà là peuvent être créés en double, sans bloquer. Calé sur un bâtiment, elle avertit aussi dès qu'il reste des arbres à créer, et dit combien n'ont pas été reconnus : c'est normal s'ils sont nouveaux.

Dans tous les cas, le plan se pose en entier, puis on retire ce qui est déjà dans la ferme (voir plus bas).

## Exemple (fictif)

```json
{
  "format": "planifications/plan",
  "version": 1,
  "nom": "Plan de démonstration",
  "batiments": [
    { "ref": "b1", "nom": "Serre A", "type": "serre_chapelle", "x": 60, "y": 30, "longueurM": 120, "largeurM": 57.6,
      "hauteurM": 6, "orientationDeg": 90, "zone": "z1",
      "grille": { "nb_chapelles": 6, "nb_troncons": 3, "largeur_allee_m": 4.7 }, "couverture": "verre_solaire" }
  ],
  "zones": [
    { "ref": "z1", "nom": "Serre A", "typeAbri": "serre", "contour": [[0,0],[120,0],[120,57.6],[0,57.6]] },
    { "ref": "z2", "nom": "A1", "parent": "z1", "contour": [[0,0],[38,0],[38,9.6],[0,9.6]] },
    { "ref": "z3", "nom": "Parcelle du bas", "typeAbri": "plein_champ", "contour": [[0,70],[50,70],[50,90],[0,90]] }
  ],
  "planches": [
    { "zone": "z2", "code": "A1-1", "x": 19, "y": 1.8, "longueurM": 37, "largeurM": 1.2, "orientationDeg": 90 },
    { "zone": "z3", "code": "PB-1", "x": 25, "y": 75, "longueurM": 45, "largeurM": 1.2, "orientationDeg": 90 }
  ],
  "arbres": [
    { "x": 130, "y": 10, "rayonM": 4, "hauteurM": 9, "sorte": "noyer", "groupe": "Noyers" },
    { "x": 130, "y": 20, "rayonM": 1.2, "hauteurM": 2, "sorte": "arbuste" }
  ],
  "surfaces": [
    { "genre": "bassin", "nom": "Bassin du bas", "contour": [[60,70],[80,70],[80,85],[60,85]] }
  ],
  "chemins": [
    { "nom": "Route communale", "nature": "route", "largeurM": 6, "points": [[-20,-60],[-30,120]] },
    { "nom": "Vers la serre", "largeurM": 4, "points": [[-24,64],[50,64]] },
    { "nature": "piste", "largeurM": 3, "points": [[50,64],[130,64],[130,30]] }
  ]
}
```

## Champs

Racine : `format` (toujours `"planifications/plan"`), `version` (toujours `1`), `nom`, `batiments`, `zones`, `planches` (trois listes, éventuellement vides), et les clés facultatives `reperes`, `arbres`, `surfaces` et `chemins`. Les clés inconnues sont ignorées.

`reperes` (facultatif) : exactement deux points `{ "nom": texte, "x": nombre, "y": nombre }`, dans le repère du plan, à 10 m l'un de l'autre au moins (coordonnées de −5 000 à 5 000 m, nom comme les autres textes). Par exemple deux coins de serre bien visibles sur la photo : `"reperes": [{ "nom": "coin nord-ouest de la serre", "x": 0, "y": 0 }, { "nom": "coin nord-est de la serre", "x": 120, "y": 0 }]`. Ils ne comptent pas parmi les 500 éléments.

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
| | `couverture` | non | serre (`serre_tunnel`, `serre_chapelle`) : `bache`, `verre`, `verre_solaire` (un pan de panneaux solaires, un pan de verre) ; autre bâtiment : `tuile`, `tole_rouge`, `tole_grise`, `solaire` ; absente ou `null` : non précisée, l'aspect habituel. Une valeur inconnue, ou qui ne va pas avec le type, fait refuser le fichier |
| Zone | `ref` | oui | texte unique parmi les zones |
| | `nom` | oui | texte, différent des zones déjà présentes dans la ferme (casse et espaces autour ignorés) |
| | `typeAbri` | non | `plein_champ`, `tunnel`, `serre`, `hors_sol` |
| | `parent` | non | `ref` de la zone parente, sans boucle |
| | `contour` | oui | 3 à 200 points `[x, y]`, sans répéter le premier à la fin, sans croisement |
| | `chapelles` | non | texte `"N"` ou `"N-M"` (chapelles comptées de 1, N ≤ M), par exemple `"4-7"` ; seulement sur une sous-zone d'une serre qui a une `grille` (son `parent` est la zone abritée par la serre), M au plus `nb_chapelles` |
| | `troncon` | non | entier de 1 à `nb_troncons` de la grille de la serre ; mêmes conditions que `chapelles` (sous-zone d'une serre qui a une `grille`) |
| Planche | `zone` | oui | `ref` de sa zone |
| | `code` | oui | texte unique dans sa zone (casse et espaces autour ignorés) |
| | `x`, `y` | oui | −5 000 à 5 000 m |
| | `longueurM`, `largeurM` | oui | 0,1 à 2 000 m (largeur de 1 000 m au plus pour l'appli) |
| | `orientationDeg` | oui | 0 à 360 |
| Arbre (`arbres`) | `x`, `y` | oui | −5 000 à 5 000 m |
| | `rayonM` | oui | rayon de la couronne, 0,3 à 15 m |
| | `hauteurM` | oui | 0,5 à 40 m |
| | `sorte` | oui | `feuillu`, `conifere`, `fruitier`, `noyer`, `arbuste` |
| | `groupe` | non | texte (« Haie à l'ouest de la route ») |
| Surface (`surfaces`) | `genre` | oui | `bassin`, `cour` |
| | `nom` | oui | texte, différent des autres surfaces du même genre dans le fichier |
| | `contour` | oui | comme celui d'une zone : 3 à 200 points `[x, y]`, sans croisement |
| Chemin (`chemins`) | `nom` | non | texte |
| | `nature` | non | `route` (voie publique goudronnée), `chemin` (chemin de la ferme, empierré, on y roule), `piste` (passage à pied ou au tracteur de temps en temps) ; absente ou `null` : `chemin` |
| | `largeurM` | oui | plus de 0, 20 m au plus |
| | `points` | oui | 2 à 200 points `[x, y]` dans l'ordre du tracé, sans deux points consécutifs confondus ; la ligne peut se croiser |

**Une grande serre découpée (T127)** : la `grille` d'un plan préparé reste simple (tronçons et allées égaux). Pour une serre aux tronçons inégaux, aux allées différentes ou à laquelle il manque des chapelles, donner un bâtiment par morceau (même orientation, même largeur de chapelle, au millimètre), puis « Ajouter », « Regrouper en un module » : l'appli en fait un seul bâtiment, et les zones et les planches gardent leur place.

`arbres` et `surfaces` sont deux listes facultatives (T111). Une surface n'est pas une zone de culture : elle n'a ni planche, ni série. Un fichier sans ces clés se lit comme avant.

`chemins` est une liste facultative (T133), de 200 éléments au plus, comptée à part des 500 éléments. Pour que les véhicules de la 3D passent d'une ligne à l'autre, le bout d'un chemin tombe à moins de 3 m du bord de l'autre : inutile de le faire coïncider au centimètre. Un chemin qui suit l'allée d'une serre se trace d'un bout à l'autre de cette allée.

Un texte (`nom`, `ref`, `code`, `groupe`) fait de 1 à 80 caractères, sans caractère de contrôle (ni retour à la ligne, ni tabulation) ni caractère invisible, de format ou de mise en page (catégories Unicode Cf, Zl et Zp : U+200B à U+200F, U+202A à U+202E, U+2066 à U+2069, U+FEFF, trait d'union conditionnel, U+2028, U+2029…). Les espaces insécables sont permises. Il est toujours affiché comme du texte, jamais interprété.

Deux zones du plan ne portent pas le même nom, deux bâtiments non plus (un bâtiment et la zone qu'il abrite, si). Les noms se comparent comme dans l'appli : formes Unicode de compatibilité ramenées (« Ｓ » est « S »), espaces internes ramenées à une seule, sans casse, ni accents, ni espaces autour.

## Ce que l'appli en fait

- **Zone abritée et cases de serre.** Une zone abritée par un bâtiment prend la forme du bâtiment. Ses sous-zones, sous une serre, en sont les cases (ou les bandes). Le `contour` du fichier est alors ignoré, mais il reste obligatoire. Les autres zones gardent leur contour.
- **Type d'abri absent.** Il est repris de la serre qui abrite la zone, ou de la zone parente. Sinon, la zone est de plein champ.
- **Planches.** Elles sont placées dans le repère de leur zone, comme celles d'une serre créée par sa fiche : le repère du bâtiment pour une case de serre, celui du contour pour une parcelle, celui de la zone racine pour une sous-zone sans contour. Une planche dont la zone n'a ni contour ni bâtiment (ni zone racine qui en ait) est créée sans placement : on la place ensuite dans l'éditeur.
- **Grille.** Elle est écrite sur le bâtiment comme pour une serre créée par sa fiche, l'allée arrondie au millimètre.
- **Chapelles (T112).** Une serre-module (plusieurs cultures sous une même structure) se décrit comme un seul bâtiment avec sa grille ; chaque culture est une sous-zone de sa zone abritée qui déclare ses chapelles : `"chapelles": "1-2"` pour les pivoines, `"3"` pour la chapelle en attente, `"4-7"` pour Asperges 1. Dans un module à plusieurs tronçons (la serre à légumes : F, M, E), `"troncon": 2` dit le tronçon de la zone, compté de 1 comme les chapelles. Deux zones peuvent couvrir les mêmes chapelles (sur des tronçons différents). Les deux clés sont lues et vérifiées dès l'aperçu (texte « N » ou « N-M », entier pour le tronçon, serre à grille, dans la grille) ; depuis T112b, la pose les écrit avec la zone (`chapelle_debut`, `chapelle_fin`, `troncon`) : le plan se réimporte directement en module, chaque zone sur ses chapelles et son tronçon. Une sous-zone qui ne les donne pas prend une case libre, dans l'ordre des noms.
- **Surface des zones.** Une zone abritée prend l'aire du bâtiment, une case ou une bande de serre son aire dans la serre, une parcelle l'aire de son contour.

## Ce qui est déjà dans la ferme

Un bâtiment ou une zone du plan qui porte le nom d'un bâtiment ou d'une zone de la ferme (genre pour genre, noms comparés comme plus haut) est **déjà dans la ferme**. Un bâtiment du plan qui abrite une zone déjà dans la ferme l'est aussi. L'aperçu les liste (« 4 éléments déjà dans la ferme ») et les dessine estompés. Ils ne sont ni recréés, ni modifiés, ni déplacés, et leur contenu non plus : sous-zones à tous les niveaux, zone abritée et ses sous-zones, planches de ces zones. Le compte de l'aperçu ne compte que ce qui sera créé.

**Arbres et surfaces (T111).** Une surface de même genre et de même nom est déjà dans la ferme. Un arbre l'est aussi quand un arbre de même sorte se trouve à moins de 50 cm de la place où le plan le pose. Calé sur un bâtiment, le plan reconnaît aussi les arbres posés à l'échelle de ce bâtiment : si sa longueur et sa largeur ont le même rapport entre la ferme et le plan (de ×0,8 à ×1,25), c'est que le plan avait été posé en deux points, et l'appli cherche les arbres à cette échelle autour de lui. Cette échelle ne sert qu'à reconnaître : ce qui est créé garde les mesures du fichier. Réimporter le même plan, calé sur un bâtiment créé par le premier import et dont la taille n'a pas changé, ou posé de la même façon, ne crée donc aucun doublon, et un arbre retiré entre-temps est recréé. Posé ailleurs (autre orientation, autre centre), le plan recrée ses arbres.

**Chemins (T133).** Un chemin de même nom (ou sans nom des deux côtés) et dont chaque point tombe à moins de 50 cm de ceux d'un chemin de la ferme, dans un sens ou dans l'autre, est déjà là : il n'est ni recréé, ni modifié, même si sa nature ou sa largeur a changé depuis. Un tracé différent, ou un nom changé, crée un nouveau chemin. Donné deux fois dans le même fichier, un chemin n'est créé qu'une fois : le premier.

Un bâtiment dont la zone abritée est écartée, pour n'importe quelle raison (zone déjà dans la ferme, ou sous-zone d'une zone déjà dans la ferme), est écarté avec elle.

Les bâtiments du plan qui sont dans la ferme sous leur nom servent de calage (« Caler sur »). Un nom porté par plusieurs bâtiments de la ferme n'est jamais proposé : on ne saurait sur lequel caler, l'aperçu le dit (« 2 bâtiments s'appellent Tunnel dans la ferme : renommez-en un pour caler dessus »). S'il ne reste aucun calage, le plan se pose au centre de la vue.

Si la longueur et la largeur du bâtiment de calage sont inversées entre le plan et la ferme (à 10 % près), le calage ajoute un quart de tour (90°) et le dit. Sinon, si sa taille diffère de plus de 10 % sur la longueur ou la largeur, l'aperçu affiche les deux tailles, sans bloquer.

## Refus

Rien n'est importé tant qu'il reste une erreur. Les erreurs sont listées en une fois, chacune avec son chemin (`zones[3].contour : 2 points, il en faut 3 au moins`) : les 30 premières, puis « et N autres erreurs ».

- Un fichier de plus de 1 Mo est refusé sans être lu.
- Un plan de plus de 500 éléments (bâtiments + zones + planches) est refusé avant d'en lire un seul : coupez-le en deux fichiers. Les arbres et les surfaces ont leur propre limite : 1 000 en tout par fichier ; les chemins aussi : 200.
- Une ferme a 2 000 arbres au plus, ceux déjà présents compris. Au-delà, « Poser » reste désactivé.
- En deux points, dans une ferme qui a déjà des arbres, on ne sait qu'après les deux touchers lesquels sont déjà là : la fiche avertit d'abord, puis les limites de 500 écritures et de 2 000 arbres sont vérifiées, et rien n'est posé si elles sont dépassées. Au-delà de 500 écritures, le message dit d'enregistrer d'abord s'il y a des changements au brouillon, sinon de couper le fichier ou de le caler sur un bâtiment.
- Un plan vide (ni bâtiment, ni zone, ni planche, ni arbre, ni surface, ni chemin) est refusé.
- À la pose, l'enregistrement compte une écriture par élément (arbres, surfaces et chemins compris) et une par contour de zone. Au-delà de 500 avec ce qui est déjà au brouillon, « Poser » reste désactivé et le compte s'affiche.
- Un plan dont tout est déjà dans la ferme ne pose rien : il n'y a rien à créer.
- Ce que le fichier permet mais que l'appli refuserait est dit dès l'aperçu, avec le nom de l'élément et la limite : bâtiment de plus de 500 m de long ou 200 m de large, hauteur de moins de 1 mm, grille impossible, planche de plus de 1 000 m de large, contour qui se recoupe ou sans surface.
- Si un élément posé se trouvait à plus de 5 000 m de l'origine du plan de la ferme, ou une planche à plus de 5 000 m du centre de sa zone, « Poser » reste désactivé : déplacez la vue vers la ferme, ou vérifiez les coordonnées.

Une planche hors de la case, de la bande, du bâtiment ou du contour de sa zone ne bloque pas l'import : un avertissement donne leur nombre, à vérifier après la pose.

## Hors de cette version

Les cours d'eau et les voies ferrées ne sont pas lus. Une haie se décrit arbre par arbre, avec un `groupe`. Il n'y a pas non plus d'export au même format, ni de fusion d'un élément du plan avec un élément de la ferme de nom différent, ni de déplacement de l'ensemble importé d'un seul geste après la pose.
