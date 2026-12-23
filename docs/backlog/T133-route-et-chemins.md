# T133 — La route communale et les chemins de la ferme, pas pareil — **critique** (base, synchro)

**Pourquoi.** Théophane, le 23 décembre : « Observe les routes et les chemins. Tu fais rouler des voitures pas là où il faut. […] La route communale et les chemins qu'on utilise aussi. Pas pareil. » Aujourd'hui un chemin n'a qu'un nom, des points et une largeur : tout a la même couleur de gravier, et les véhicules errent au hasard sur n'importe quelle ligne, y compris des bandes où rien ne passe.

**Objectif.** On reconnaît sa ferme : la route est une route, les chemins sont des chemins, et ce qui roule va là où ça roule en vrai.

## Données

Colonne `chemin.nature`, facultative, migration 0058 additive : `route`, `chemin`, `piste`. Absente ou nulle : `chemin`. Toute autre valeur est refusée, au téléphone et au serveur. Export JSON et CSV compris. Un téléphone resté sur l'ancienne version ne l'efface pas en renommant ou déplaçant un chemin.

- `route` : voie publique, goudronnée.
- `chemin` : chemin de la ferme, empierré, on y roule.
- `piste` : passage à pied ou au tracteur de temps en temps ; aucun véhicule du décor n'y va.

## Critères d'acceptation

1. **Éditeur** : le tracé d'un chemin propose les trois natures en mots simples (« Route goudronnée », « Chemin de la ferme », « Passage »), modifiables ensuite, annulables. L'import d'un plan préparé accepte `nature`.
2. **Plan** : route gris foncé avec un axe clair en pointillés, chemin couleur gravier, piste en trait fin vert-brun. Lisibles sans légende.
3. **3D** : route en enrobé gris, axe blanc en pointillés, bas-côtés d'herbe ; chemin en gravier clair ; piste en deux traces de roues dans l'herbe. Jonctions propres : la route passe par-dessus, pas de scintillement.
4. **Voitures** : elles traversent la route d'un bout à l'autre, chacune à sa droite, et apparaissent et disparaissent aux bouts, sans demi-tour au milieu. Quelques-unes tournent vers le bâtiment « magasin » par les chemins raccordés, s'y arrêtent et repartent. Aucune ne va ailleurs sur la ferme.
5. **Tracteurs** : sur les chemins seulement, par le plus court trajet entre deux bâtiments ou serres ; jamais sur une piste ; sur la route seulement pour passer d'un chemin à un autre.
6. **À l'intérieur d'une serre** : un chemin qui suit une allée de la serre (grille de T127) reste praticable de bout en bout, sous le toit. Un chemin qui traverse des planches ne l'est pas.
7. Un bout de chemin à moins de 3 m d'un autre chemin, ou de la route, y est raccordé. Un chemin raccordé à rien ne porte aucun véhicule.
8. **Sans nature renseignée** (fermes d'avant) : tout est `chemin`, donc aucune voiture sur la ferme sauf vers le magasin ; aucun écran ne casse. La démo reçoit une vraie route.
9. Véhicules à leur taille réelle (fin de l'agrandissement × 1,4), couleurs de vrais engins : plus de violet.
10. Mêmes trajets à chaque ouverture (graine par ferme). Bornes de fluidité et budgets inchangés ; le morceau 3D est à 221,0 Kio pour 221 : charger à part ou alléger.

## Exemple chiffré (ferme fictive)

Route de (−100, 200) à (−150, −200), largeur 6 m. Chemin de (−127, 0) à (150, −130), 5 m, raccordé à la route (écart 2 m). Serre de 300 × 125 m à allée intérieure de 4,80 m ; chemin de 4,70 m dans cette allée, raccordé au précédent. Piste de 4 m le long de la serre. Magasin à 15 m du chemin. Attendu : une voiture ne sort de la route que vers le magasin ; un tracteur passe dans l'allée ; en 10 minutes simulées, échantillonnées chaque seconde, aucun véhicule sur la piste, une planche ou un bâtiment, ni hors d'une route ou d'un chemin.

## Hors périmètre

Voie ferrée et canal (décor, ticket à part). Circulation d'après les vrais travaux du jour.
