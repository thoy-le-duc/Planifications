# T154 — Pérennes : corriger, arracher — critique

**Constat (24 décembre, T142).** Une plantation se saisit et se supprime (erreur de saisie), mais aucun écran ne corrige son année, sa variété ou ses planches, ni ne note un arrachage. Le serveur accepte déjà la date d'arrachage.

**Dépend de** : T142. **Critique** : données de plusieurs années.

## Règles

1. Dans le détail d'une plantation (Planches et 3D) : corriger l'année ou la date, la variété, le nombre de plants. Annulable, tracé dans l'historique.
2. **Arracher** : à une date, toute la plantation ou certaines planches. Le passé reste visible ; la place se libère à cette date. Arracher une partie sépare la plantation en deux sans perdre d'historique.
3. « Supprimer » reste réservé à l'erreur de saisie, et le dit.
4. Mêmes actions à la voix : « j'ai arraché les 7 rangs de gauche d'asperges ».
5. Une plantation à venir (« je plante des asperges en mars ») se prévoit à l'écran.

6. **Restes de la relecture de T142** :
   - une année seule ne cache plus un vrai conflit dans l'année en cours : plantation « en 2026 » saisie en mars, série de juin à septembre 2026 → conflit (elle est en terre au plus tard le jour de sa saisie) ;
   - dictée : un nombre sans côté, à côté de planches déjà nommées, est ignoré au lieu de bloquer la ligne ;
   - le serveur refuse lui aussi de supprimer une plantation qui a une campagne.

## Critères d'acceptation

- [ ] Tests rouges d'abord : arrachage partiel, place libre après, rotation qui suit, annulation, ancienne date gardée dans l'historique, autre ferme refusée.
- [ ] e2e au téléphone, hors ligne, puis synchro.
