# T184 — Les e2e ne doivent jamais tester l'appli d'un autre dossier

**Constat (26 décembre, T168).** Deux tickets se développent en parallèle sur la même machine. Playwright réutilise en silence le serveur déjà ouvert sur le port 4173 : les e2e de T168 ont testé un moment l'appli de T182. Une vérification locale peut donc être verte sans rien prouver. La CI n'est pas touchée (une machine par ticket).

**Dépend de** : rien. Normal. **Périmètre** : configurations Playwright, verrou e2e, `docs/boucle.md`.

## Règles

1. Un e2e refuse de démarrer, avec un message clair, si le serveur trouvé ne sert pas le build de son propre dossier.
2. Deux dossiers peuvent lancer leurs e2e sans se gêner : port choisi par dossier, ou libre.
3. Rien ne change dans la CI.

## Critères d'acceptation

- [ ] Un serveur d'un autre dossier sur le port : l'e2e échoue tout de suite et le dit.
- [ ] Deux dossiers à la suite, chacun teste le sien.
