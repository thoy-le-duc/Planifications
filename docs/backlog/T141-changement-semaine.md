# T141 — 3D : changer de semaine sans à-coup, même au changement de saison

**Constat (24 décembre).**
- `vue-3d-filtres.e2e.ts:155` a rougi sur `main` 95af9566 (run 51582437218) : cinq changements de semaine à 14, 8, 117, 67 et 157 ms, pour 150 au plus. Un profil montant semblable, sans rouge, avait été vu le même matin (17, 21, 35, 64, 98). D'habitude, la médiane est de 9 à 18 ms. **Cause non établie**, échec non reproduit hors de la CI.
- Écarté pour cet essai : l'herbe repeinte (S52 et S53 sont toutes deux en hiver).
- **Surcoût réel de T130**, trouvé en cherchant : aux changements de saison, processeur ralenti ×4, 70 à 100 ms contre 30 à 55 avant (un seul passage). Herbe et plants pas encore séparés ; `repeindreHerbe` seul coûte 7,5 ms en médiane, 16 au pire.

**Dépend de** : T130, T137. La branche `ticket/T141-changement-semaine`, sans commit, sert d'essai du 24 décembre : la reprendre.

## Critères d'acceptation

1. L'essai écrit, quand il échoue, les tâches longues et le temps de chaque image, sans toucher aux bornes.
2. Aux changements de saison, le temps d'une semaine revient à celui d'avant T130 (l'herbe peut suivre un instant après les plants, sans clignoter). Test rouge d'abord.
3. Si le profil montant revient en CI, sa cause est nommée et corrigée dans l'appli. Aucune borne relevée, aucun essai retiré, aucune reprise.
