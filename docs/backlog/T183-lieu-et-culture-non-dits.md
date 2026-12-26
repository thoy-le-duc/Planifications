# T183 — Une récolte de série ne garde que ce que la phrase dit

**Constat (26 décembre, en faisant T182).** Pour une série, le lieu et la culture rendus par l'assistant ne sont pas relus dans la phrase. Vérifié sur la ferme d'essai (tomates en E1, planches 1 et 2), en un tap, sans avertissement :

| Phrase | L'assistant rend | L'appli écrit |
| --- | --- | --- |
| « récolté 3 kilos de tomates » | tomates, E1, planche 2 | 3 kg de tomates sur P2 |
| « récolté 3 kilos en E1 » | tomates, E1 | 3 kg de tomates sur P1 et P2 |
| « récolté 3 kilos de tomates en E1 planche 1 » | tomates, E1, **planche 2** | 3 kg de tomates sur P2 |
| « récolté 3 kilos de **radis** en E1 » | **tomates**, E1 | 3 kg de tomates sur P1 et P2 |

La planche décide du délai avant récolte : une récolte notée sur la mauvaise planche peut taire l'alerte.

**Dépend de** : T182. **Critique** : écrit une récolte (stock, délai avant récolte). **Périmètre** : `apps/web/src/ecrans/dicter/`, `packages/core/src/dictee/`.

## Règles

1. La récolte d'une série suit les règles de T182 (`recolte.ts`) : culture, variété, quantité, unité, zone et planches ne sont gardées que si la phrase les dit ; chaque mot est expliqué ou bloque.
2. Un lieu pas dit se demande. À trancher : une seule série de cette culture en place, la prendre et la montrer, comme une pérenne ?
3. Une phrase juste reste en un tap : la table `phrases-ordinaires.test.ts` ne perd aucune phrase.
4. Regarder aussi planter, semer et arracher : l'assistant peut-il y ajouter une planche ou une culture ?

## Critères d'acceptation

- [ ] Tests rouges d'abord : les quatre lignes du tableau.
- [ ] Le banc de phrases reste vert en entier ; les phrases ordinaires de série restent en un tap.
- [ ] Aucune récolte écrite sans l'alerte de sa vraie planche.
