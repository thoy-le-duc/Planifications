# T138 — Un bassin sec se voit comme un creux de terre

**Pourquoi.** Suite de T130 (critère 7, relevé sur la vraie ferme le 23 décembre) : la 3D dessine de l'eau dans tous les bassins, alors qu'un bassin peut être sec. Rien dans les données ne permet de le dire, donc T130 ne pouvait pas le faire (aucune donnée dans son périmètre).

**Dépend de** : T111, T130. **Critique** : migration de la base et synchro.

## Critères d'acceptation

1. Un bassin se déclare « en eau » ou « sec » dans sa fiche de l'éditeur et dans un plan importé. Absent : « en eau », comme aujourd'hui. Migration additive seulement (modèle : `batiment.couverture`, T128).
2. En 3D, un bassin sec est un creux de terre, sans eau ni reflet ; sur le plan, il ne se confond pas avec un bassin en eau.
3. Synchronisé, exporté (JSON et CSV), annulable ; un équipier n'a pas plus de droits qu'aujourd'hui sur les surfaces.

## Hors périmètre

Le niveau d'eau, les vannes, l'irrigation.
