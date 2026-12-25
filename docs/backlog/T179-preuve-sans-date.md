# T179 — Un traitement prouve la plantation, sans en donner la date — critique

**Dépend de** : T174. **Critique** : base, synchro (dates réelles des occupations).

**Constat (T174, 25 décembre).** Une série que seul un traitement, un arrosage ou un apport d'engrais prouve est « plantée » dans la liste des cultures finies (`apps/web/src/ecrans/plan/preuves.ts`). Mais sa date réelle (`occupation.reel_du`) reste vide : la règle à l'écriture (`datesARanger`, la même au téléphone et au serveur) ne compte que la mise en place, la récolte et l'arrachage. Partout ailleurs, elle passe donc pour seulement prévue. Une culture voisine peut alors être dite sa suite à tort : sa réserve « peut-être encore occupée » disparaît.

## Contrainte

**Ne jamais inventer une date de plantation d'après un traitement.** La preuve dit « plantée au plus tard ce jour-là », rien de plus. Rien ne s'affiche comme une date de plantation tant qu'aucune n'est notée.

## Critères d'acceptation

- [ ] Tests rouges d'abord.
- [ ] Une culture prouvée par un traitement, un arrosage ou un engrais rattaché n'est plus crue seulement prévue : même réponse dans Planches, la 3D, les conflits et la liste des cultures finies.
- [ ] Une seule règle de preuve, pour l'écran, la porte d'écriture du téléphone et le serveur.
- [ ] Preuve annulée, d'une autre série ou d'une autre ferme : sans effet. Travail du sol, amendement, observation : jamais une preuve.
- [ ] Noter un arrachage puis l'annuler ramène exactement l'état d'avant.
- [ ] Un téléphone pas encore mis à jour continue de fonctionner ; aucune lecture de tout le journal par un écran.
