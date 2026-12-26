# T176 — Traiter : toute culture en place se choisit

**Dépend de** : T161. Constat fait pendant T161.

La liste des cultures à traiter (`apps/web/src/ecrans/aujourdhui/traitement/donnees.ts`) exige une fin d'occupation d'aujourd'hui ou plus tard. Une culture dont la fin est passée sans arrachage noté en sort, alors qu'elle est encore en terre et peut être traitée. À la récolte, « Autre culture » la garde (T161).

## Règles

1. La liste des traitements garde les mêmes cultures en place que « Autre culture » : fin dépassée sans arrachage noté comprise, avec la mention de sa date de fin. Arrachée, abandonnée ou supprimée : absente. En pépinière : la règle n'ajoute rien ; un plant que la liste proposait déjà (planche réservée, fin pas passée) y reste, car on traite aussi les plants avant plantation. Série arrachée le jour même : gardée ce jour-là (on a pu la traiter le matin), avec la mention « Arrachée aujourd'hui » (ou les seules planches concernées). Fin passée depuis plus de 365 jours : elle n'est plus en terre, pas proposée (au doigt comme à la voix) ; le bas de la liste dit combien et renvoie à Planches. Pérennes non concernées.
2. La règle de fin reste celle de T157, sans seconde règle.
3. La voix, à vérifier : même culture, même réponse.

## Critères d'acceptation

- [x] Tests rouges d'abord : fin prévue le 7 juin, pas d'arrachage noté, traitement le 15 juillet : la culture est proposée ; arrachée le 1er juillet : absente.
- [x] Le délai avant récolte du traitement ainsi noté bloque la récolte par « Autre culture ».
- [x] L'ouverture de la saisie d'un traitement sur la grande ferme ne ralentit pas (premières cartes plus tôt qu'avant ; les 1 860 cartes au complet, voir le journal).
