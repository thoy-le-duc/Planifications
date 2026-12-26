# T181 — Une récolte ne reste jamais sans culture, ni sans issue — critique

**Dépend de** : T178. **Critique** : journal des récoltes, synchro avec des téléphones pas à jour.

**Constats (relecture et contre-relecture de T178, 26 décembre 2026).** T178 refuse, au téléphone et sur le serveur, de supprimer ou de redater une plantation si une récolte n'avait plus de culture. Il reste trois trous.

1. Un arrachage daté avant une récolte est refusé sur le téléphone à jour, mais accepté par le serveur quand un ancien téléphone l'envoie : refusé, tout son lot serait perdu alors qu'il est de bonne foi.
2. Une récolte affichée « Culture retirée » dans l'historique n'a ni « Annuler » ni « Changer la date ». Après 7 jours, aucune récolte ne se corrige plus nulle part.
3. Plantation et récolte d'essai, toutes deux fausses, plus de 7 jours après : la plantation ne se supprime pas à cause de la récolte, et la récolte ne s'annule plus. Il ne reste qu'« Arracher », qui laisse une culture fausse dans le passé.

## Ce qu'il faut

1. Serveur : accepter le lot comme aujourd'hui, et avertir. Dans Planches, dire « récoltée le 10/05, arrachée le 01/05 » et proposer de corriger la date de l'arrachage. La règle est celle de T178 (`recoltesDePlantation`).
2. Une récolte sans culture s'annule et se redate, même après 7 jours, depuis l'endroit où elle gêne. Aucun écran ne relit tout le journal.
3. Quand une plantation ne se supprime pas à cause de récoltes : les montrer (jour, quantité) et proposer de les annuler avec elle, en un geste confirmé et annulable. Le serveur accepte déjà ce lot (T178, jugé en fin de lot).

À garder en tête : la dictée ne sait pas récolter une pérenne sans campagne. Si elle l'apprend, la récolte et l'arrachage d'une même phrase se jugent ensemble (test de T178 dans `dicter/arrachage-suites.test.tsx`).

## Critères d'acceptation

- [ ] Tests rouges d'abord ; mêmes cas au téléphone et sur le serveur.
- [ ] Ancien téléphone : son lot passe, rien n'est perdu, l'avertissement arrive sur tous les téléphones de la ferme et disparaît une fois la date corrigée.
- [ ] Récolte « Culture retirée », récente ou de l'an dernier : annulée ou redatée, le stock suit.
- [ ] Plantation et récolte d'essai retirées ensemble ; « Annuler » rend les deux.
- [ ] Récolte annulée ou corrigée entre-temps par un collègue : dit, rien d'écrit deux fois.
- [ ] Une autre ferme ne voit ni ne change rien.
- [ ] Aucune migration sans accord ; aucun budget relevé.

**Aussi, repéré sur les captures de T178** : les messages citent le bouton « Culture pérenne », qui s'appelle « Pérenne » au téléphone. Dire le nom affiché.
