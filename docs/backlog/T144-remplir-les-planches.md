# T144 — « J'ai 300 plants de tomates » : remplir les planches et voir ce qui reste — critique

**Demande de Théophane (24 décembre)** : placer X plants ; la planche se remplit, elle n'est pas complète, on plante autre chose derrière. Raisonner aussi par groupe de planches.

**Constat.** Plusieurs séries par planche sont déjà possibles. Absents : plants → mètres, débordement sur la planche suivante, groupe de planches. `occupation.position_m` existe mais vaut toujours `null`, et le calcul des mètres libres ignore les trous.

**Dépend de** : T142 (choix d'un groupe). **Critique** : base et synchro.

## Règles

1. **Plants → mètres**, en entiers, d'après l'itinéraire : longueur = plafond(plants ÷ rangs) × écartement. Exemple : 300 plants, 1 rang, 50 cm → 150 m ; planches de 40 m → trois pleines et 30 m sur la quatrième, 10 m libres.
2. **Groupe** : on coche des planches, ou on prend une zone, une chapelle, « les N à droite » ; elles se remplissent dans l'ordre, chacune depuis son début. L'ordre se change.
3. **Position réelle** enregistrée (`position_m`) ; les séries existantes restent rangées comme aujourd'hui. Les mètres libres, trous compris et à une date donnée, se calculent dans le cœur.
4. **À l'écran** : pour chaque planche, une bande qui montre ce qui est pris et ce qui reste (« 10 m libres du 3 mars au 12 juillet »). « Planter à la suite » part du premier mètre libre. Même chose depuis la 3D et par la voix.
5. Pas assez de place : dit clairement (« 40 plants ne rentrent pas »), jamais tronqué en silence.

## Critères d'acceptation

- [ ] Exemple de la règle 1 ; deux variétés à la suite sur une planche ; trou au milieu ; groupe insuffisant.
- [ ] La 3D dessine chaque culture à sa vraie place. Test e2e au téléphone.
