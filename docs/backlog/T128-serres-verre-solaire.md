# T128 — 3D : des serres en verre et panneaux solaires, comme les vraies — **critique** (base, synchro)

## Objectif

Sur les photos de drone du 2026-12-23, les deux grandes serres sont en verre, avec des toits en dents de scie couverts de panneaux solaires sur le pan sud, et des parois claires. La 3D les dessine en arceaux sous bâche. Les hangars ont aussi des toits solaires, et les abris des toits en tôle rouge.

## Dépend de

T122b, T122a, T122c, T127, T133.

## Règles

1. **Toiture d'une serre chapelle** : deux petits pans par chapelle de 9,60 m (26 pans pour 13 chapelles), l'un en verre, l'autre en panneaux ; parois vitrées, soubassement clair. On voit les cultures à travers.
2. **Choix par bâtiment** : colonne `batiment.couverture`, facultative, migration 0059 additive (modèle : `chemin.nature`, 0058). Serres : `bache`, `verre`, `verre_solaire`. Autres bâtiments : `tuile`, `tole_rouge`, `tole_grise`, `solaire`. Absente : l'aspect actuel. Une couverture de serre sur un hangar (ou l'inverse), ou une valeur inconnue, est refusée au téléphone et au serveur. Export compris ; un ancien téléphone ne l'efface pas en renommant ou déplaçant. Regrouper des serres (T127) garde la couverture si elle est la même partout, sinon la laisse vide. Le choix se fait dans la fiche du bâtiment, en mots simples, annulable ; le plan préparé l'accepte.
3. **Lisible d'en haut** : la toiture s'efface quand on s'approche ou qu'on choisit une planche, pour ne jamais cacher les cultures.
4. **Serre à découpe (T127)** : le toit suit les vraies parties ; il passe d'un tenant au-dessus de l'allée intérieure. Panneaux sur le pan le plus tourné vers le sud, quelle que soit l'orientation.
5. À hauteur d'homme (T122c), sous le verre, on voit le ciel entre les panneaux et les cultures dehors à travers les parois.
6. Au plus 2 appels de dessin de plus au téléphone ; fluidité mesurée sur 240 planches. Budget 3D (227 Kio) inchangé : ce qui ne sert que de près se charge à part.

## Critères d'acceptation

- [ ] Tests rouges d'abord ; captures à côté de la photo de drone (gardée hors du dépôt, qui est public).
- [ ] Accord de Théophane sur captures.
