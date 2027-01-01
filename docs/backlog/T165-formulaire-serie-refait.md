# T165 — « Nouvelle série » refaite : quand, combien, où, et le résultat toujours visible

**Demande de Théophane (25 décembre).** Suite de T164, mêmes principes.

**Maquettes** : https://claude.ai/artifact/97f5q34GEgTXxZ2NkoJJiL (« Nouvelle série », téléphone et ordinateur). **Validées par Théophane le 26 décembre** ; copie dans `docs/maquettes/2026-12-25/`.

**Constat.** Le résultat du calcul est tout en bas du formulaire, et le plan disparaît pendant la saisie. Il y a trois façons de choisir une planche, l'une sous l'autre.

**Dépend de** : T163 (brouillon, même écran), T164, T172. Normal : mêmes calculs, mêmes écritures. **Périmètre** : `apps/web/src/ecrans/serie/`, `apps/web/src/ecrans/plantation/`.

## Règles

1. Trois questions dans l'ordre : **Quand ? Combien ? Où ?** La culture et l'itinéraire tiennent sur une ligne, avec « Changer ».
2. **Les trois dates se voient ensemble** (semis, plantation, récolte). On touche celle qu'on décide ; les deux autres disent « calculé ».
3. **Où** : l'appli propose d'abord les planches libres sur toute la durée, remplies dans l'ordre (T144). « Choisir d'autres planches » ouvre le choix par zone, chapelle ou nombre.
4. **Pied toujours visible** : mètres et planches, première récolte, récolte attendue (T168 ; sans T168, le nombre de plants), et le bouton. Un bouton inactif dit ce qui manque.
5. À l'ordinateur, le plan reste à côté : planches libres en vert, la série dessinée pendant la saisie. Toucher une planche l'ajoute.
6. Le dessin de la culture en tête du formulaire ; avec le clavier ouvert, il se replie.
7. Une culture pérenne passe par le même bouton ; le formulaire s'adapte.

## Critères d'acceptation

- [ ] Tests rouges d'abord. Tous les essais actuels de la série passent, adaptés seulement là où un libellé change, avec la raison dans la PR.
- [ ] e2e au téléphone : culture, date, 300 plants, planches proposées, valider, en 6 touches au plus après le choix de la culture.
- [ ] Le pied reste visible avec le clavier ouvert, à 360 × 640.
- [ ] Lecteur d'écran : les chiffres du pied sont annoncés quand ils changent.

## À reprendre de T190 (1er janvier 2027)

Du 1er au 3 janvier seulement, ou la semaine où une saison finit :

- « Planter ici » en 3D plante en S01 alors que la vue reste en S53 : dire « Planter ici dès S01 ».
- « Planter à la suite » calcule la place libre au 28 décembre et propose le 4 janvier.
- Un brouillon gardé le 31 décembre reprend S53, donc 2026 (l'écran le dit).
- À vérifier, non mesuré : « semaine N » dictée part de l'année ISO du jour, 2026 jusqu'au 3 janvier.
