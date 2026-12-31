# T187 — À la voix : la récolte déjà notée pendant le délai d'un traitement dicté

**Constat (26 décembre, T185).** « Avant-hier j'ai mis du soufre sur les tomates en E1 », dicté alors qu'une récolte de tomates est notée hier : la récolte tombe pendant le délai avant récolte, et la dictée ne le dit pas. La saisie au doigt le dit depuis T185, avant d'enregistrer et sans bloquer.

**Dépend de** : T185, T183b (mêmes fichiers). **Critique** : registre phyto. **Périmètre** : `apps/web/src/ecrans/dicter/`, et la lecture de `apps/web/src/ecrans/aujourdhui/traitement/recoltes-du-delai.ts`, sans la réécrire.

## Règles

1. La fiche d'un traitement dicté dit, avant « Valider », les récoltes en vigueur déjà notées sur ses planches (ou sa culture, sans planche) pendant son délai, compté depuis la date dite. Même règle et mêmes mots que la saisie au doigt (`lireRecoltesNotees`, `joursRecoltes`).
2. Récolte notée le même jour : « vérifiez qu'elle a eu lieu avant le traitement », comme au doigt.
3. Jamais bloquant : un tap valide. Le délai, la date ou les planches corrigés dans la fiche : l'avis suit.
4. Une récolte dictée **dans la même phrase** que le traitement (« traité lundi, récolté mercredi ») compte aussi, alors qu'elle n'est pas encore écrite.
5. Lecture bornée aux jours du délai, filtrée par ferme : jamais tout le journal. Illisible : c'est dit.
6. Culture sans planche : la dictée exige encore une surface (`surface_manquante`, `dicter/traitement.ts`), alors que la saisie au doigt ne l'exige plus depuis T188. Même règle et mêmes mots qu'au doigt.

## Critères d'acceptation

- [ ] Tests rouges d'abord : récolte avant, pendant, le jour même, le jour où elle redevient permise ; récolte annulée ou corrigée ; autre planche ; plusieurs cultures ; autre ferme.
- [ ] Test : traitement et récolte dans la même phrase.
- [ ] Une phrase sans récolte pendant le délai s'écrit toujours en un tap (`phrases-ordinaires.test.ts`).
