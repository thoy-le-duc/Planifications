# T146 — Les fraises : on voit qu'elles sont hors-sol, et la récolte se voit

**Demande de Théophane (24 décembre)** : « pour les fraises hors sol, on ne voit pas qu'elles sont hors sol » ; voir le fraisier grandir, fleurir, les fruits verts, les fruits qui mûrissent ; « après une récolte », le changement doit se voir.

**Constat.** Le bac surélevé, les fleurs, les fruits verts et rouges sont déjà dessinés, mais seulement si la zone (ou sa zone parente) est `hors_sol` ou l'emplacement une `gouttiere` (`donnees-plants.ts:159-173`). Des fraises en pains sur une `planche`, dans une zone `serre` ou `tunnel`, sont dessinées au sol. Une gouttière vide aussi. Aucune récolte saisie n'est lue : tout vient des dates prévues.

**Dépend de** : T130. Normal : lecture seule, aucun schéma ne change.

## Règles

1. **Hors-sol reconnu** aussi quand l'emplacement porte des pains (`nombre_pains`), quel que soit l'abri. Une gouttière vide montre son support et ses sacs, sans plante.
2. **On le voit de loin comme de près** : support sur pieds, sacs ou bacs distincts du sol, ombre dessous.
3. **Stades** lisibles l'un après l'autre : feuilles, fleurs blanches, fruits verts, fruits rouges, selon la semaine affichée.
4. **Récolte saisie** : la date réelle remplace la date prévue du début de récolte. Juste après une récolte, les fruits mûrs ont disparu, il reste des verts et des fleurs ; ils rougissent de nouveau en quelques jours. Sans saisie, rien ne change et rien n'est inventé.
5. Si une zone de fraises n'a ni pains, ni gouttière, ni type hors-sol, la fiche de planche propose d'un tap au gérant d'ouvrir la fiche où le déclarer.

## Critères d'acceptation

- [ ] Tests rouges d'abord : pains dans un tunnel, gouttière vide, veille et lendemain de récolte, récolte annulée, plusieurs récoltes.
- [ ] Captures au téléphone de chaque stade, ferme fictive, dans `docs/suivi/`.
- [ ] Bornes d'images, de triangles et budgets inchangés.
