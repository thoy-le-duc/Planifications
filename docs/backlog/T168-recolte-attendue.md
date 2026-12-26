# T168 — Récolte attendue, et récolté sur prévu

**Demande de Théophane (25 décembre).** Savoir combien une série doit donner pendant qu'on la prévoit, puis comparer avec ce qui est récolté.

**Constat.** Les 47 itinéraires de la bibliothèque ont un `rendementAttendu`, mais aucun écran ne l'affiche ni ne permet de le régler.

**Dépend de** : T162 (le calcul de l'attendu, dans le cœur, écrit une seule fois), T163. Normal. **Périmètre** : `packages/core/src/planification/`, écrans série, itinéraires, Planches et Ferme.

## Règles

1. **Attendu** = rendement × mètres, ou × plants, d'après l'instantané de la série. Exemples : 3 kg/m sur 50 m → 150 kg ; 3 kg/plant pour 60 plants → 180 kg. Affiché arrondi, avec « environ ».
2. Rendement inconnu : « rendement à renseigner », jamais zéro ni une valeur inventée.
3. Le rendement se règle dans l'itinéraire (par mètre ou par plant, kg, botte, pièce, barquette). Les séries existantes gardent le leur, sauf demande.
4. Les valeurs de la bibliothèque sont des ordres de grandeur : l'écran le dit, avec « à ajuster chez toi ».
5. **Récolté sur prévu** : dans la fiche d'une série, et une liste par culture pour la saison (« Tomates : 580 kg sur 450 »). Récoltes en vigueur seulement ; unités différentes jamais additionnées.
6. Écart en fin de culture : une proposition, « Garder 3,9 kg/m pour l'an prochain ? ». Rien ne change sans l'accord.

## Critères d'acceptation

- [x] Tests rouges d'abord : exemples chiffrés ; plants et mètres ; unité mêlée ; récolte annulée ; rendement absent ; pérenne par campagne.
- [x] L'attendu change pendant la saisie de la série, hors ligne.
- [x] Export : attendu et récolté par série.

## Choix faits

- Plants d'une série en planches : ceux dits à la plantation, sinon ceux de la densité sur ses mètres (la question de T162 en profite).
- Liste de la saison (écran Ferme) : récoltes datées dans la saison ; prévu des séries dont la récolte commence dans la saison, et des pérennes en place (rendement par plant et par an).
- Pérenne sans paramètres de pérenne : le rendement par plant de son itinéraire vaut par an.
- Fin de culture : fin de récolte prévue passée ou série terminée ; proposition si l'écart se voit à deux chiffres. D'un itinéraire de la bibliothèque, une copie « (ma ferme) », qui passe devant à la saisie.
- Export : `recolte-par-serie.csv`.
- Après relecture : « Jamais plantée » hors du prévu ; mètres comptés à un même moment (sinon « à renseigner ») ; rien à garder après plusieurs unités ; « Annuler » au bandeau ; pérenne d'une saison à cheval : une seule année attendue, l'autre dite à part.
