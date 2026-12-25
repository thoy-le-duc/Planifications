# T174 — Arrachages et « Jamais plantée » : finitions — critique

**Dépend de** : T157. Restes de sa contre-relecture (25 décembre). À faire juste après T161 et T163.

1. `apps/web/src/ecrans/plan/arrachages.ts:78` : une seule série avec un arrachage noté sans planche, cochée d'avance, fait échouer tout le geste (« Rien n'a été noté : réessayez »), sans dire laquelle. L'écarter et la nommer.
2. `CulturesFinies.tsx:153` : « Annuler ce geste » perd le message « modifié entre-temps », puis le geste. Afficher le message, garder le geste.
3. Plantation notée hors ligne par un collègue, arrivée après « Jamais plantée » : la série reste abandonnée et la planche libre. Le signaler, avec « Rétablir la culture ».
4. Traitement, irrigation ou engrais notés prouvent aussi que la culture a été plantée : ne plus dire « rien ne dit qu'elle a été plantée ».
5. `finies-journal.ts:69` : « Libérer » envoie 40 séries sans compter les planches ; au-delà de 500 écritures, le serveur refuse. Compter les écritures.
6. Liste d'une zone : 455 ms sur la grande ferme (CPU ×4), 300 visés.

## Critères d'acceptation

- [ ] Un test rouge par point.
