# T143b — Tout saisir à la voix : traitement, irrigation, engrais, serre — critique

**Dépend de** : T143. **Critique** : registre phyto, écritures réelles.

## Règles

1. Nouveaux outils d'écriture, qui ne font que **préparer** : traitement, irrigation, engrais et fertirrigation, état de serre, observation, travail non prévu. Même confirmation, même annulation, mêmes écritures que les formulaires.
2. **Traitement** : produit parmi ceux de la ferme ou d'e-phy, jamais inventé ; délai avant récolte calculé par le code ; dose, surface ou motif manquant demandés, jamais devinés.
3. Un champ obligatoire absent s'affiche en évidence et se remplit d'un tap ou d'une nouvelle phrase. Rien de ce qui est dit ne disparaît sans être signalé.
4. **Par MCP** : ces outils rendent une proposition (table `proposition`), validée dans l'appli. Aucun outil n'écrit la donnée finale.

## Critères d'acceptation

- [ ] Une phrase par outil, une phrase incomplète par outil, un produit mal entendu, un traitement qui interdit une récolte prévue.
- [ ] Un test prouve qu'aucun outil d'écriture n'écrit sans « Valider ».
- [ ] e2e : dicter un traitement, le corriger, valider, le retrouver au registre, annuler.
