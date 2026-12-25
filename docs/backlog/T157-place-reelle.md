# T157 — La place suit la vraie vie : planté plus tôt, arraché plus tôt — critique

**Constat (25 décembre, T143).** Une série annuelle plantée en avance ou arrachée avant sa fin prévue garde ses dates prévues dans Planches et en 3D. De la place libre reste cachée.

**Dépend de** : T143, T144. **Avant** : T145. **Critique** : base, synchro.

## Conception retenue (25 décembre, après un premier essai)

Le premier essai relisait le journal de la ferme à chaque écran : juste, mais trop lent (import, « Fait », Planches, puis la 3D à plus de 5 s). **Les dates réelles se rangent donc à l'écriture**, dans `occupation.reel_du` et `reel_au`, qui existent et descendent déjà. Les écrans ne lisent que l'occupation. Le journal reste la source.

1. **Une seule règle**, `occupationsReelles` dans le cœur, appelée à l'écriture, pour la seule série touchée.
2. `reel_au` ne porte qu'un arrachage **noté**. Le décalage d'une plantation en avance ou en retard se calcule à la lecture (`reel_du` moins `prevu_du`).
3. **Téléphone** : recalcul dans la porte d'écriture, même transaction, pour l'écran, la voix et l'import, hors ligne compris : événement noté, corrigé, annulé, et occupation ajoutée, déplacée ou supprimée.
4. **Serveur** : il fait foi. En fin de lot, il recalcule depuis tous les événements de chaque série touchée. Il ignore les `reel_*` reçus pour une série, sans refuser le lot. Un ancien téléphone, qui n'envoie que l'événement, donne le même résultat.
5. **Renvoi après une réponse perdue** : `identique()` (`apps/api/src/sync/serie.ts:223`) ne compare plus `reel_du` ni `reel_au` pour une série ; sinon le téléphone serait refusé.
6. **Doute** (récolte notée après l'arrachage, arrachage sans planche) : `reel_au` reste vide, la planche reste occupée, le détail explique en lisant cette seule série.
7. **Pérennes et couvertures** (T154) : jamais touchées. Sans événement, on ne touche à rien.
8. Planche libre **le jour même** de l'arrachage. Culture finie et suivie d'une plantation notée : partie, sans alerte. Fin prévue à venir : le conflit reste affiché.
9. Fin dépassée sans arrachage noté : réserve au moment de choisir une place, et une seule ligne en tête, « 12 cultures finies, arrachage pas noté », à valider d'un coup, annulable en entier.
10. Le geste groupé tient dans les lots de PowerSync (500 écritures).
11. Serveur déployé avant l'appli ; le nouveau serveur accepte les anciens téléphones et l'inverse.

**Historique déjà saisi** : une série prend ses dates réelles au prochain événement qui la touche. Le rattrapage de tout l'historique est un ticket à part, T157b.

## Critères d'acceptation

- [ ] Tests rouges d'abord : renvoi, deux téléphones, ordre d'arrivée, annulation, déplacement, ancien téléphone, pérenne intacte, plus de 500 écritures.
- [ ] Même chiffre dans Planches, la 3D, la voix, MCP, les conflits et « Remplir ».
- [ ] **Vitesse : aucun écran plus lent que `main` de plus de 10 %**, mesures alternées ; aucune lecture de tout le journal par un écran (vérifié par un test).
