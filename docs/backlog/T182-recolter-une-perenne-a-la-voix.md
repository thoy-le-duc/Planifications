# T182 — Dicter la récolte des asperges, des fraises et des kiwis

**Constat (26 décembre, T178).** À la voix, une récolte ne s'écrit que sur une série ou une campagne. L'appli ne crée pas de campagne : « J'ai récolté 30 kg d'asperges » reste donc bloqué, alors que le pavé l'accepte depuis T161.

**Dépend de** : T178, T162. **Critique** : écrit une récolte (stock, délai avant récolte). **Périmètre** : `apps/web/src/ecrans/dicter/`, `packages/core/src/outils/`.

## Règles

1. Une pérenne en place ce jour se récolte à la voix comme au pavé : même écriture, avec ses planches, même stock, même « Annuler ».
2. Le délai avant récolte se vérifie planche par planche, sur toutes les campagnes de la plantation. Aucune récolte sans son alerte.
3. Sans lieu dit : une seule plantation de cette culture, elle est prise et montrée ; plusieurs, l'appli demande lesquelles. Rien n'est deviné.
4. Les règles de la dictée ne changent pas : une valeur n'est gardée que si la phrase la dit, chaque mot est expliqué ou bloque, rien sans validation.
5. La question sur une quantité étonnante (T162) s'applique aussi.
6. Une récolte et un arrachage dans la même phrase : même contrôle que dans Planches (T178).

## Critères d'acceptation

- [ ] Tests rouges d'abord : asperges, fraises hors-sol, kiwis ; une et plusieurs plantations ; sous délai ; arrachée ; ambigu.
- [ ] Le banc de phrases reste vert, et gagne des phrases de récolte de pérennes.
- [ ] Le même résultat qu'au pavé, à l'octet près, dans le journal et le stock.
