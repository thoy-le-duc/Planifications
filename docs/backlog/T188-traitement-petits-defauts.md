# T188 — Saisie d'un traitement : trois petits défauts

**Dépend de** : T185. Restes de sa contre-relecture (26 décembre). Normal.

1. « Autre jour » est écrit en 14 px (`aujourdhui.css`, `.auj-jour-choix > input`) : sous 16 px, un iPhone zoome à l'ouverture. En premier.
2. Culture en place ce jour-là, mais sans planche active : l'écran dit « pas notée », puis enregistre un traitement sur toute la culture, 0 m². Le délai bloque trop, jamais trop peu. Refuser, ou dire « noté sur toute la culture » (`SaisieTraitement.tsx`, `problemeCommun`).
3. Aucune planche cochée : l'avis « récolte déjà notée » peut citer une récolte faite sur une autre planche. Il se corrige dès qu'on coche.

## Critères d'acceptation

- [x] Un test rouge par point.
