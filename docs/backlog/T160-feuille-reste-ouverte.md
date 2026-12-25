# T160 — Planches : la fiche ouverte ne se referme plus toute seule

**Constat (25 décembre, trouvé pendant T157, présent en production).** Au lancement, Planches montre l'instantané, puis le plan relu le remplace et ferme la fiche que l'on vient d'ouvrir. On croit que le tap n'a pas marché.

**Règle** (T11h, règle 2 : « se ferme ou se met à jour ») : la fiche reste ouverte et suit le plan relu ; elle se ferme seulement si la culture n'y est plus. Les boutons qui écrivent sont absents tant que seul l'instantané est là, leur place gardée. Le focus et la position de lecture restent.

- [x] Le test B2 de T11h devient deux cas : reste ouverte et à jour ; culture disparue, fermée.
