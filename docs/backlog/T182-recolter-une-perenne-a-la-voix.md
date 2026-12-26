# T182 — Dicter la récolte des asperges, des fraises et des kiwis

**Constat (26 décembre, T178).** À la voix, une récolte ne s'écrit que sur une série ou une campagne. L'appli ne crée pas de campagne : « J'ai récolté 30 kg d'asperges » reste donc bloqué, alors que le pavé l'accepte depuis T161.

**Dépend de** : T178, T162. **Critique** : écrit une récolte (stock, délai avant récolte). **Périmètre** : `apps/web/src/ecrans/dicter/`, `packages/core/src/dictee/`.

## Règles

1. Une pérenne en place ce jour se récolte à la voix comme au pavé : même écriture, avec ses planches, même stock, même « Annuler ».
2. Le délai avant récolte se vérifie planche par planche, sur toutes les campagnes de la plantation. Aucune récolte sans son alerte.
3. Sans lieu dit : une seule plantation de cette culture, elle est prise et montrée ; plusieurs, l'appli demande lesquelles. Rien n'est deviné.
4. Les règles de la dictée ne changent pas : une valeur n'est gardée que si la phrase la dit, chaque mot est expliqué ou bloque, rien sans validation.
5. La question sur une quantité étonnante (T162) s'applique aussi.
6. Une récolte et un arrachage dans la même phrase : même contrôle que dans Planches (T178).

## Critères d'acceptation

- [x] Tests rouges d'abord : asperges, fraises hors-sol, kiwis ; une et plusieurs plantations ; sous délai ; arrachée ; ambigu.
- [x] Le banc de phrases reste vert, et gagne des phrases de récolte de pérennes.
- [x] Le même résultat qu'au pavé, à l'octet près, dans le journal et le stock.

## Décisions (2026-12-26)

- Les pérennes en place viennent de `lirePerennes`, celle du pavé, lue pour le jour de chaque récolte, puis relue à « Valider ». Même culture, mêmes planches, même campagne s'il y en a une.
- Plusieurs cultures possibles, séries comprises : « Culture récoltée » reste vide jusqu'au choix.
- « Les 3 rangs de droite » se comptent parmi les rangs qui portent cette culture ce jour-là.
- Une planche, un côté, une culture, une quantité ou une unité que la phrase ne dit pas n'est pas gardée, et bloque. Une zone ajoutée par l'assistant s'oublie : la récolte se cherche comme si aucun lieu n'était dit.
- Une quantité dite pour deux récoltes (« 30 kilos d'asperges et de kiwis ») n'est donnée à aucune.
- « Récoltée quand même » vaut pour l'alerte affichée. Une autre culture, un autre jour ou un traitement de plus la redemandent, pour les séries aussi.
- Un rang arraché la veille dans la même phrase : la récolte se note sur ceux qui restent, et la fiche le dit. Nommé pour la récolte, il bloque.
- Le même trou pour les séries n'est pas corrigé ici : T183.
- Relecture critique : une réponse fausse ne choisit plus les règles qui la jugent. Dès qu'une pérenne est rendue, ou dite dans la phrase, toutes les récoltes de la phrase sont relues, séries comprises.
- Le banc `phrases-recoltes.test.ts` rejoue 173 phrases (dont 114 qui mêlent une récolte et un geste de serre) avec environ 17 600 réponses fausses de l'assistant, pour chacun de deux noms de la zone des asperges.
  **Ce que « zéro » couvre** : les phrases du banc où une pérenne est dite et récoltée. Une réponse où une récolte est changée (culture, lieu, rang, côté, quantité, unité, jour, culture et lieu ensemble), oubliée, inventée ou rendue comme un arrachage ou un désherbage n'écrit rien, ou exactement la phrase : ni récolte fausse, ni arrachage.
  Récolte et geste de serre dans la même phrase : aucun échange de jours, séries comprises.
  **Ce qu'il ne couvre pas** : les récoltes de séries seules (80 erreurs muettes), les arrachages mal rendus depuis une phrase d'arrachage (103, mais jamais une récolte), un arrachage changé dans une phrase qui récolte aussi, les gestes voisins changés sans la récolte, et les phrases que le banc n'a pas. Suite : T183.
- « Vendu » et « jeté » ne sont pas des récoltes : ils bloquent. « Coupé », « sorti », « rentré », « ramené » en sont une quand la phrase a une quantité récoltée, avant ou après, sans autre geste entre les deux.
- « Lundi ou lundi prochain » : deux jours dits, l'appli demande lequel.
