# Backlog

Un fichier par ticket. La boucle prend **le premier ticket « à faire » dont chaque dépendance est « fait » ou « en revue » avec une CI verte**, dans l'ordre du tableau (procédure complète dans `docs/boucle.md`). Un ticket « à préciser » attend une réponse de Théophane : ne pas le prendre, voir `docs/questions.md`.

Statuts : `à faire` → `en revue` (PR ouverte) → `fait` (fusionné dans `main`) ; `à préciser`.

## Phase 1 — Noyau

Critère de sortie : Théophane utilise l'appli chaque jour sur sa ferme pendant un mois complet.

| Ticket | Sujet | Dépend de | Statut |
| --- | --- | --- | --- |
| [T01](T01-types-et-dates.md) | Types du domaine et dates calendaires | — | fait |
| [T02](T02-dates-serie.md) | Dates d'une série, planification à rebours et décalage | T01 | fait |
| [T03](T03-occupations-conflits.md) | Occupations et conflits de place | T02 | fait |
| [T04](T04-rotation.md) | Alertes de rotation | T03 | fait |
| [T04b](T04b-rotation-hors-sol.md) | Pas d'alerte de rotation sur le hors-sol (Q17) | T04 | fait |
| [T05](T05-besoins-semences.md) | Besoins en semences et en plants | T01 | fait |
| [T06](T06-semainier.md) | Semainier | T02 | fait |
| [T06b](T06b-retards-semainier.md) | Semainier : une seule ligne en retard par série | T06 | fait |
| [T07](T07-mesure-sqlite.md) | Mesure : SQLite PowerSync sur téléphone simulé | — | fait |
| [T08](T08-schema-postgres.md) | Schéma PostgreSQL et migrations | T01 | fait |
| [T09](T09-comptes-jetons.md) | Comptes, fermes et jetons | T08 | fait |
| [T09b](T09b-durcissement-connexion.md) | Connexion : durcissement avant la mise en production | T09 | fait |
| [T09c](T09c-envoi-brevo.md) | Envoi des codes de connexion par Brevo (Q14) | T09b | fait |
| [T10](T10-synchro.md) | Synchro de bout en bout | T07, T08, T09 | fait |
| [T10b](T10b-regles-saisies-coeur.md) | Règles des saisies dans le cœur | T10 | fait |
| [T10c](T10c-stock-synchro.md) | Synchro : le serveur accepte les saisies de stock des téléphones | T10, T10b | fait |
| [T10d](T10d-stock-suites.md) | Stock synchronisé : suites des relectures | T10c | fait |
| [T10f](T10f-synchro-debit.md) | Synchro : débit, délais et envois trop lourds | T10d | fait |
| [T10i](T10i-refus-affiches.md) | Les refus de synchro s'affichent sur le téléphone | T10, T10f | fait |
| [T10j](T10j-refus-suites.md) | Refus : messages sans jargon | T10i | fait |
| [T10k](T10k-refus-saisie.md) | Refus : la saisie refusée reconnaissable | T10j | fait |
| [T10l](T10l-refus-archives.md) | Refus : archiver un refus vu | T10i | fait |
| [T10n](T10n-refus-desarchiver.md) | Refus : annuler un archivage | T10l | fait |
| [T10o](T10o-refus-archives-e2e.md) | Refus : archivage vérifié entre deux téléphones | T10l | fait |
| [T10m](T10m-journal-serveur.md) | Journal du serveur : la même règle partout | T10j | fait |
| [T10p](T10p-journal-flux.md) | Journal du serveur : erreurs d’envoi en flux | T10m | fait |
| [T10q](T10q-flux-suites.md) | Réponses en flux : HTTP/1.0 et erreur au premier octet | T10p | fait |
| [T10r](T10r-flux-delai.md) | Réponses en flux : délai jusqu’au premier morceau | T10q | fait |
| [T10s](T10s-parcellaire-serveur.md) | Serveur : accepter le parcellaire et le catalogue de la ferme | T10r | fait |
| [T10t](T10t-structure-suites.md) | Parcellaire et catalogue : suites de la relecture | T10s | fait |
| [T10u](T10u-refus-ferme-quittee.md) | Refus d'une ferme quittée effacés du téléphone | T10k | fait |
| [T10v](T10v-resume-refus-hors-ferme.md) | Refus : pas de nom de culture d'une autre ferme dans le résumé | T10u, T10k | fait |
| [T10g](T10g-recoltes-annulees.md) | Récoltes annulées et plafonds définitifs (Q20, Q13) | T10d | fait |
| [T10h](T10h-en-vigueur-suites.md) | « En vigueur » : performance de la vue et alignement du téléphone | T10g | fait |
| [T10e](T10e-series-synchro.md) | Synchro : le serveur accepte les séries des téléphones | T10, T10b, T10c | fait |
| [T16](T16-design.md) | Identité visuelle : système de design et habillage | T09b | fait |
| [T16b](T16b-brancher-export.md) | Brancher l'export dans l'onglet Ferme | T11 | fait |
| [T18](T18-mode-sombre.md) | Mode sombre | T16 | fait |
| [T11](T11-vue-2d.md) | Vue 2D planches × semaines (et base locale ouverte dans l'appli) | T03, T10, T16 | fait |
| [T12](T12-plan-de-culture.md) | Plan de culture : créer et modifier une série | T04, T05, T10e, T11 | fait |
| [T12b](T12b-serie-suites.md) | Formulaire de série : sélecteur de semaine maison et suites de relecture | T12 | fait |
| [T22](T22-travaux-itineraire.md) | Itinéraires : les travaux prévus (cœur) | T02, T06, T13 | fait |
| [T22b](T22b-fait-en-retard.md) | « Fait » sur un travail répété en retard (Q24) | T22 | fait |
| [T23](T23-itineraires-synchro.md) | Synchro : le serveur accepte les itinéraires et les types d'intervention | T10e, T22 | fait |
| [T24](T24-ecran-itineraires.md) | Écran : mes itinéraires et mes types d'intervention | T22, T23 | fait |
| [T24b](T24b-annuler-serie-supprimee.md) | « Annuler » des itinéraires : série supprimée ailleurs | T24 | fait |
| [T24c](T24c-annuler-types-suites.md) | « Annuler » des itinéraires : types d'intervention et course lecture/écriture | T24b | fait |
| [T24d](T24d-annuler-bloque-message.md) | « Annuler » bloqué en silence : prévenir le maraîcher | T24c | fait |
| [T13](T13-saisie-terrain.md) | Saisie terrain hors ligne : réalisé et récolte | T06, T10, T10c, T11, T16 | fait |
| [T13b](T13b-aujourdhui-grande-ferme.md) | Aujourd'hui : rapide sur une grande ferme | T13 | fait |
| [T13c](T13c-aujourdhui-suites.md) | Aujourd'hui : suites de la relecture (relecture incrémentale, lancement, masque, focus) | T13b | fait |
| [T13e](T13e-fait-double.md) | « Fait » en double sur une relecture tardive | T13c | fait |
| [T13f](T13f-fait-double-suites.md) | « Fait » en double : changement d'onglet et relecture partielle | T13e | fait |
| [T13h](T13h-fait-unique-en-base.md) | « Fait » unique vérifié au moment d'écrire | T13f | fait |
| [T13i](T13i-fait-unique-partage.md) | « Fait » unique : partagé avec la voix et l'agent | T13h | fait |
| [T13j](T13j-fait-unique-chemins.md) | « Fait » unique : tous les chemins d'écriture | T13i | fait |
| [T13o](T13o-fait-unique-ps-crud.md) | « Fait » unique : contrôle d'après le journal d'envoi | T13j | fait |
| [T13d](T13d-aujourdhui-froid.md) | Aujourd'hui : ouverture à froid sous 1 s sur une grande ferme (instantané de la journée) | T13b, T13c | fait |
| [T13g](T13g-aujourdhui-avant-base.md) | Aujourd'hui : instantané avant la base, « Fait » en file au lancement | T13d | fait |
| [T13k](T13k-fait-avant-base.md) | Aujourd'hui : « Fait » accepté avant la base | T13g | fait |
| [T13l](T13l-gestes-pendant-file.md) | Aujourd'hui : « Annuler » et gestes pendant la file des « Fait » | T13g | fait |
| [T13m](T13m-chaine-unique.md) | Une seule règle « chaîne d'une saisie » | T13l, T13j | fait |
| [T13n](T13n-horodatages.md) | Horodatages comparés comme des dates | T13l | fait |
| [T14](T14-import-csv.md) | Import de n'importe quel tableur : moteur (cœur) | T10 | fait |
| [T14b](T14b-import-ecrans.md) | Import : le parcours à l'écran | T14, T16, T10s | fait |
| [T14e](T14e-import-series.md) | Import : suites (variétés, saisons, grandes fermes) | T14b | fait |
| [T14c](T14c-import-suites.md) | Import : suites de la relecture | T14 | fait |
| [T14d](T14d-import-annee-suivante.md) | Import : saison à cheval sur deux années (Q18) | T14 | fait |
| [T15](T15-export.md) | Export complet JSON + CSV | T10 | fait |
| [T15b](T15b-export-leger.md) | Export : archive compressée, légère en mémoire et sans formules | T15 | fait |
| [T15c](T15c-export-rapide.md) | Export : sous 10 secondes sur un téléphone moyen | T16b | fait |
| [T15d](T15d-export-tache-longue.md) | Export : jamais de tâche longue sur le fil principal | T15c | fait |
| [T15e](T15e-export-arriere-plan.md) | Export : continue en arrière-plan quand on change d'onglet | T15c | fait |
| [T25](T25-demo-en-ligne.md) | Démo en ligne (Vercel) | — | fait |
| [T25b](T25b-demo-finitions.md) | Démo : pas de déconnexion ni d’état de synchro | T25 | fait |
| [T26](T26-e2e-synchro-robuste.md) | Synchro de bout en bout : un banc qui ne tombe plus tout seul | — | fait |

T07 n'a pas de dépendance et porte le plus gros risque technique (le budget de 300 ms avec la base) : la boucle peut le prendre dès le début, en parallèle du moteur.

## Format d'un ticket

- **Objectif** : ce que Théophane gagne, en une ou deux phrases.
- **Dépend de** et **Périmètre** : les fichiers que le ticket a le droit de toucher. Sortir du périmètre se justifie dans la PR.
- **Règles métier** : les calculs exacts, avec des exemples chiffrés. Ce sont les tests d'acceptation.
- **Critères d'acceptation** : cases à cocher vérifiables, toutes couvertes par un test automatique.
- **Hors périmètre** : ce qu'il ne faut pas faire dans ce ticket.

## Règles communes à tous les tickets

- `pnpm verif` passe en entier (typage, lint, tests, build, budgets).
- Dates calendaires en chaînes `AAAA-MM-JJ` et calculs en jours entiers : jamais d'objet `Date` avec fuseau local dans `packages/core`.
- Quantités calculées en nombres entiers quand un arrondi est en jeu ; pas de flottant avant l'arrondi final.
- Textes de l'interface en français ; noms de code en français comme dans le modèle (`serie`, `emplacement`, `occupation`).
- Fin de ticket : trois lignes dans `docs/journal.md` et le statut mis à jour dans ce tableau.
| [T19](T19-tests-de-temps.md) | Tests de temps robustes sous charge | — | fait |
| [T20](T20-main-verte.md) | Main verte : service worker après le premier affichage, mesures e2e stables | T11 | fait |
| [T11c](T11c-diagnostic-hors-prod.md) | Pages de test hors du site en production | T11, T10c | fait |
| [T11d](T11d-defilement-plan-fiable.md) | Mesure du défilement du plan : fiable sans relever la limite | T11, T20 | fait |
| [T11b](T11b-plan-suites.md) | Planches : suites de la relecture | T11 | fait |
| [T11f](T11f-suites-t11b.md) | Suites de la relecture T11b (garde-fou partout, zones supprimées, écritures en cours) | T11b | fait |
| [T13t](T13t-premiere-relecture.md) | Aujourd'hui : la première relecture après « Fait » est lente (relevé par T11f) | T11f | fait |
| [T13u](T13u-premier-fait-a-froid.md) | Aujourd'hui : le tout premier « Fait » d'un lancement à froid (relevé par T13t) | T13t | fait |
| [T11e](T11e-plan-performances.md) | Planches : maquette, marges de temps (découpage de T11b) | T11b | fait |
| [T11g](T11g-plan-avant-base.md) | Planches : plan affiché avant la base, premier tap dans la première seconde (sorti de T11e, Q19 sans priorité) | T11e | fait |
| [T13v](T13v-suites-t13u.md) | Suites de T13u : préchargement du plan pressable de bout en bout, tests probants | T13u | fait |
| [T11h](T11h-suites-t11g.md) | Suites de T11g : instantané de Planches vraiment en lecture seule | T11g | fait |
| [T27](T27-vue-3d-prototype.md) | Vue 3D : prototype mesurable (planches et cultures, curseur de semaine) | T11 | fait |
| [T27b](T27b-vue-3d-filtres.md) | Vue 3D : filtres et couleurs lisibles (Q30) | T27 | fait |
| [T28a](T28a-placement-modele.md) | Placement réel : modèle, calcul et base, zones en formes libres (Q30, Q31) | — | fait |
| [T29](T29-vol-camera.md) | Vue 3D : la caméra vole vers une serre ou une zone (Q30) | T27b | fait |
| [T29b](T29b-fluidite-vols.md) | Vue 3D : fluidité des vols robuste | T29, T28c | fait |
| [T29c](T29c-cout-du-vol.md) | Vue 3D : coût propre au vol de caméra | T29b | fait (constat) |
| [T28s](T28s-placement-serveur.md) | Placement réel : le serveur accepte, la porte écrit | T28a | fait |
| [T28c](T28c-jumeau-3d.md) | Jumeau 3D : la ferme à sa vraie place, serres en tunnels | T27b, T28a | fait |
| [T28b](T28b-editeur-placement.md) | Éditeur de placement sur photo aérienne IGN : bâtiments et planches (ordinateur) | T28s | fait |
| [T28d](T28d-contours-zones.md) | Éditeur de placement : contours de zones en formes libres (Q31) | T28b | fait |
| [T28e](T28e-editeur-suites.md) | Éditeur de placement : suites de relecture (clavier, zoom, messages, tuiles) | T28b, T28d | fait |
| [T31](T31-tests-temps-fiables.md) | Tests de temps fiables sous charge (helper commun, médiane de ≥ 5, CPU) | — | fait |
| [T28f](T28f-trouver-editeur.md) | Plan de la ferme : trouver et ouvrir l'éditeur depuis la 3D, démo comprise (Q32) | T28b, T28e | fait |
| [T32a](T32a-croissance-profils.md) | Croissance des cultures : profils et calcul (moteur) (Q32) | T02, T03 | fait |
| [T32b](T32b-plants-stylises-3d.md) | Jumeau 3D : plants stylisés qui grandissent (Q32) | T32a, T28c, T29b | fait |
| [T32c](T32c-reglage-profils.md) | Profils de croissance : réglage par la ferme (écran) (Q32) | T32a, T32b | fait |
| [T32g](T32g-personnaliser-espece.md) | « Personnaliser » une espèce de la bibliothèque pour régler sa croissance (Q39) | T32c | fait |
| [T33](T33-verrou-e2e.md) | Un seul jeu e2e à la fois sur la machine (verrou flock) | — | fait |
| [T14f](T14f-import-codes-par-zone.md) | Import : codes de planche comparés par zone | T10t | fait |
| [T28g](T28g-focus-editeur.md) | Éditeur : rendre le focus à la fermeture (relecture T28f) | T28f | fait |
| [T28h](T28h-adresse-recul-sites.md) | Éditeur de placement : chercher une adresse, voir large, plusieurs sites (Q35) | T28b, T28e, T28g | fait |
| [T28j](T28j-parcours-guide-placement.md) | Placement : un parcours guidé en étapes (Q36) | T28h | fait |
| [T34](T34-duree-vol-fiable.md) | Durée des vols de caméra mesurée de façon fiable (marge déduite du plancher) | T29b, T33 | fait |
| [T33b](T33b-verrou-reentrant.md) | Verrou e2e réentrant (un appel imbriqué ne s'attend plus lui-même) | T33 | fait |
| [T32d](T32d-plants-plus-fins.md) | Jumeau 3D : jeunes plants visibles, plants découpés (Q34) | T32b | fait |
| [T36](T36-allegement-vue-3d.md) | Alléger la vue 3D : ne plus charger tout le cœur (relecture T35a) | T32d, T35a | fait |
| [T32e](T32e-recolte-visible.md) | Jumeau 3D : la récolte se voit (fruits, à récolter, fin de récolte) (Q34) | T32d, T36 | fait |
| [T32f](T32f-recolte-suites.md) | Récolte visible : récoltes courtes, pérennes d'hiver, balise en fin de récolte (relecture T32e, Q38) | T32e | fait |
| [T32h](T32h-especes-sans-itineraire.md) | Toutes les espèces de la ferme dans l'écran Itinéraires (Q40) | T32c | fait |
| [T32i](T32i-perennes-repousse.md) | Pérennes : repousse en douceur avant la récolte (Q41) | T32f | fait |
| [T32j](T32j-perennes-tournant-annee.md) | Pérennes : repousse continue au tournant de l'année (relecture T32i) | T32i | fait |
| [T35a](T35a-schema-rangs.md) | Itinéraire : rangs alignés ou en quinconce, et leur schéma (Q34) | — | fait |
| [T35b](T35b-quinconce-3d.md) | Jumeau 3D : plants posés selon la disposition des rangs (Q34) | T35a, T32d | fait |
| [T14g](T14g-sous-zones-homonymes.md) | Import : sous-zones homonymes sous deux zones différentes (relecture T14f) | T14f | fait |
| [T28i](T28i-demo-placement.md) | Démo : essayer le placement d'une serre sur une vraie photo (Q36) | T28h | fait |
| [T28k](T28k-placement-au-doigt.md) | Placement au doigt sur le téléphone (Q36) | T28j | fait |
| [T37](T37-travaux-du-jour-3d.md) | 3D au téléphone : les travaux du jour, pour les ouvriers (Q36) | T29, T22, T13 | fait |
| [T37b](T37b-3d-telephone-suites.md) | 3D au téléphone : fluidité de près, filtres, suites de T37 | T37 | fait |
| [T37c](T37c-suites-t37b.md) | Suites de la relecture T37b (numéros dépliés, accessibilité, poteaux) | T37b | fait |
| [T38a](T38a-api-sur-vercel.md) | Mise en ligne gratuite : l'API sur Vercel (Q37) | T09c, T10 | fait |
| [T38b](T38b-guide-mise-en-ligne.md) | Guide de mise en ligne pas à pas, pour Théophane (Q37) | T38a | fait |
| [T13q](T13q-horodatages-suites.md) | Horodatages : les derniers endroits qui comparent du texte (relecture T13n) | T13n | fait |
| [T13s](T13s-horodatages-modifications.md) | Horodatages : la table des modifications aussi (relecture T13q) | T13q | fait |
| [T13r](T13r-morceau-identifiants.md) | L'éditeur de placement ne charge plus la règle « déjà fait » (relecture T13n) | T13n | fait |


## Phase 1 — Mise en ligne, usage réel, jumeau, phyto et fertilisation (octobre 2026)

Ce tableau est la **source de vérité** des statuts (à tenir à jour à chaque fin de session, voir `docs/demarrage.md`). Ordre de priorité des tickets à faire : **chantier « plan simple et rationnel »** (demande de Théophane du 28 octobre, Q55) : T87 à T92 faits le 30 octobre (chantier terminé). Q49, Q50.1, Q52, Q53 et Q55 (valeurs par défaut des planches, cadenas) restent ouvertes ; Q54 est remplacée par Q55.

| Ticket | Sujet | Dépend de | Statut |
| --- | --- | --- | --- |
| [T39](T39-creer-sa-ferme.md) | Créer sa ferme depuis l'appli (premier compte) | T09, T11 | fait |
| [T39b](T39b-creer-ferme-suites.md) | Suites de T39 : jamais deux fermes, jamais d'attente muette | T39 | fait |
| [T40](T40-installer-appli.md) | Installer l'appli sur le téléphone (web app) | T16, T20 | fait |
| [T40b](T40b-installer-suites.md) | Suites de T40 : le bouton d'installation revient après un refus | T40 | fait |
| [T41](T41-bibliotheque-depart.md) | Bibliothèque commune de départ : familles, espèces, itinéraires | T24, T32g | fait |
| [T41b](T41b-bibliotheque-suites.md) | Suites de T41 : migration de la bibliothèque figée, mise à jour par nouvelle migration | T41 | fait |
| [T42](T42-bibliotheque-travaux.md) | Bibliothèque : travaux prévus et écartements partout | T41, T41b, T22, T23 | fait |
| [T42b](T42b-travaux-suites.md) | Suites de T42 : ordre et cohérence agronomique des travaux de la bibliothèque | T42 | fait |
| [T43](T43-ecart-entre-rangs.md) | Écart entre rangs : une vraie donnée de l'itinéraire, visible partout | T42, T41b, T35a | fait |
| [T44](T44-migrations-auto.md) | Migrations de la base de production lancées automatiquement après chaque fusion | T38a, T38b, T41b | fait |
| [T45](T45-ci-parallele.md) | CI en parallèle : de ~35 min à ~12 min | T20, T31 | fait |
| [T46](T46-rangs-3d.md) | Matérialiser l'écart entre rangs dans la vue 3D | T43, T35b, T37b | fait |
| [T47](T47-export-tache-longue.md) | Export en arrière-plan : tâche longue intermittente (249 ms) en CI | T15d, T15e, T31 | fait |
| [T48](T48-libelle-un-rang.md) | Écart entre rangs : libellés plus clairs au champ | T43 | fait |
| [T49](T49-demarrer-sa-ferme.md) | Démarrer sa ferme sans import : saisons, zones et planches à la main, parcours guidé | T11, T12, T14, T28, T39 | fait |
| [T50](T50-planches-defilement-tel.md) | Planches : impossible de descendre sur le téléphone (bug bloquant) | T11, T11b, T11e, T49 | fait |
| [T51](T51-hors-sol-pains.md) | Hors-sol : gouttières en pains, trous par pain selon la variété | T49, T05, T12, T43 | fait |
| [T52](T52-registre-phyto.md) | Traitements phyto : saisie au champ, délai avant récolte, registre | T08, T10, T15 | fait |
| [T53](T53-base-e-phy.md) | Produits phyto : chercher dans la base publique e-phy | T52 | fait |
| [T54](T54-cahier-fertilisation.md) | Cahier de fertilisation : composition des engrais et bilan par planche | T22, T10, T15 | fait |
| [T55](T55-3d-traitements.md) | Jumeau 3D : traitements et délai avant récolte visibles | T52, T37 | fait |
| [T56](T56-fertirrigation.md) | Fertirrigation : recettes et apports par vanne, hors-sol et pleine terre | T57, T54 | fait |
| [T57](T57-vannes-irrigation.md) | Vannes d'irrigation : secteurs, planches arrosées, vannes dans la 3D | T49, T28, T37 | fait |
| [T58](T58-etat-serres.md) | État des serres : ouvrants, chauffage, bâches, dans la 3D | T28c, T49 | fait |
| [T59](T59-deroule-saison-3d.md) | Jumeau 3D : dérouler la saison | T32, T27 | fait |
| [T60](T60-consignes-par-ouvrier.md) | Consignes par ouvrier : chacun ses travaux du jour | T09, T37 | fait |
| [T61](T61-chemins-outils.md) | Jumeau 3D : chemins, bâtiments et rangement des outils | T28, T60, T22 | fait |
| [T62](T62-tests-temps-instables.md) | Tests de temps instables : défilement de Planches, Aujourd'hui grande ferme | T31, T19 | fait |
| [T63](T63-export-leger-main-verte.md) | Main verte : le registre phyto de l'export rend la main au fil | T15b, T52 | fait |
| [T64](T64-fait-perdu-avant-base.md) | Un « Fait » tapé avant que la base soit prête ne doit jamais se perdre | T13k, T13u, T62 | fait |
| [T65](T65-bandeau-demarrer-repliable.md) | Bandeau « Démarrer votre ferme » : repliable partout, ne cache jamais l'écran | T49, T50 | fait |
| [T66](T66-alleger-demarrage.md) | Alléger le démarrage : revenir sous 71,2 Kio avec de la marge | T54 | fait |
| [T67](T67-regles-powersync-auto.md) | Déployer les règles de synchro PowerSync automatiquement | T44, T45 | fait |
| [T68](T68-main-verte-3d.md) | Main verte : la vue 3D de la grande ferme au repos après T55 | T55 | fait |
| [T69](T69-dar-par-planche.md) | Délai avant récolte : bloquer les planches traitées, pas toute la culture | T52, T55 | fait |
| [T70](T70-lire-journee-main-verte.md) | Main verte : `lireJournee` sur la grande ferme après T69 | T69 | fait |
| [T71](T71-alleger-vue-3d.md) | Alléger la vue 3D : retrouver une marge durable | T66, T55, T57 | fait |
| [T72](T72-densite-engrais-liquides.md) | Densité des engrais liquides (kg/L) | T54, T56 | fait |
| [T73](T73-powersync-org-projet.md) | Donner l'organisation et le projet PowerSync à la CLI | T67 | fait |
| [T74](T74-powersync-diagnostic.md) | Lier l'instance PowerSync par cli.yaml, et diagnostiquer le jeton | T67, T73 | fait |
| [T75](T75-ephy-cultures-2026.md) | e-phy : correspondance espèce → culture sur les noms de 2026 | T53 | fait |
| [T76](T76-ephy-dar-culture-traitee.md) | E-Phy : proposer le délai avant récolte selon la culture traitée, pas toutes les cultures de la ferme | T52, T53, T75 | fait |
| [T77](T77-3d-prete-avec-plants.md) | Jumeau 3D : ne se dire « prête » qu'une fois les plants posés | T71 | fait |
| [T78](T78-traitement-plusieurs-cultures.md) | Traitement : un même produit sur plusieurs cultures en une saisie | T52, T76 | fait |
| [T79](T79-ephy-saisie-suites.md) | Saisie d'un traitement : suites de la relecture de T76 | T76 | fait |
| [T80](T80-traitement-date-future-serveur.md) | Serveur : refuser un traitement daté dans le futur (relecture T79) | T79 | fait |
| [T81](T81-placer-serre-depuis-zone.md) | Placer une serre depuis sa zone, en un geste | T28b, T28d, T28h, T61 | fait |
| [T82](T82-equipements-abri-ecran.md) | Modifier les équipements d'une serre (écran, relecture T58) | T58 | fait |
| [T83](T83-tunnel-par-defaut.md) | Tunnel posé aux mesures de Théophane : 40 m × 9,60 m (Q50) | T81 | fait |
| [T84](T84-ephy-recherche-culture-cible.md) | E-Phy : chercher un produit par culture, ravageur ou maladie (Q48) | T53, T75, T76 | fait |
| [T85](T85-parcelle-depuis-planches.md) | Placement : dessiner une parcelle d’un tap à partir de ses planches | T28d, T81 | fait |
| [T86](T86-sous-zones-dans-serre.md) | Placement : une serre à plusieurs tunnels, ses zones dessinées dedans (Q54) | T85 | fait |
| [T87](T87-plan-verrouille.md) | Plan verrouillé : « Modifier le plan » pour bouger quelque chose (Q55) | — | fait |
| [T88](T88-serre-en-grille-modele.md) | Serre découpée en zones : chapelles × tronçons, modèle et base (Q55) — **critique** | T86 | fait |
| [T89](T89-ajouter-serre.md) | « Ajouter une serre ou un tunnel » : une fiche, un tap, zones et planches en place (Q55) — **critique** | T87, T88 | fait |
| [T90](T90-dupliquer.md) | Dupliquer une serre ou une parcelle, avec zones et planches (Q55) | T89 | fait |
| [T91](T91-3d-fidele-au-plan.md) | La 3D montre exactement le plan, rien d'inventé (Q55) | T88 | fait |
| [T92](T92-nettoyage-anciens-chemins.md) | Plan : retirer les anciens chemins en double (Q55) | T89, T90, T91 | fait |
| [T93](T93-heure-24-sqlite.md) | Main verte : « 24 h » lu comme SQLite 3.54 (horodatages) — **critique** | T13n, T13q | fait |
| [T93b](T93b-an-9999-fuseau.md) | Horodatages : « 9999-12-31 24 h » avec fuseau positif, comme SQLite (relecture T93) — **critique** | T93 | fait |
| [T94](T94-connexion-mot-de-passe.md) | Connexion par adresse et mot de passe, sans mail (décision du 2026-12-12) — **critique** | T09c | fait |
| [T95](T95-importer-un-plan.md) | Importer un plan préparé (fichier JSON) dans l'éditeur de placement — **critique** | T89, T90 | fait |
| [T96](T96-caler-import.md) | Importer un plan calé sur un bâtiment déjà placé (sans recréer l'existant) — **critique** | T95 | fait |
| [T97](T97-retirer-plan.md) | Retirer un bâtiment, vider le plan (confirmé, annulable, cultures gardées) — **critique** | T96 | fait |
| [T98](T98-e2e-stables.md) | Tests e2e stables sous charge : vue-3d-deroule et import | T19 | fait |
| [T99](T99-calage-deux-points.md) | Importer un plan : calage en deux taps sur la photo — **critique** | T96 | fait |
| [T100](T100-soleil-jour-nuit.md) | Jumeau 2.0 : le vrai soleil, le jour et la nuit (« Maintenant » et curseur d'heure) | T28c, T59 | fait |
| [T104](T104-agent-lit-la-ferme.md) | « Jarvis » : l'agent lit la ferme (serveur MCP, lecture seule) — **critique** | T09, T94, T10 | fait |
| [T108](T108-chapelles-fideles.md) | 3D : les chapelles d'une serre sont celles du plan, serre-module reconnaissable | T88, T91 | fait |
| [T110](T110-refaire-planches-zone.md) | Refaire les planches d'une zone ou d'une serre | T89, T97, T108 | à préciser (Q62) |
| [T112](T112-serre-module.md) | Serre-module : un seul bâtiment pour plusieurs cultures (grande serre, serre à légumes) | T88, T108, T96 | fait |
| [T112b](T112b-module-enregistre.md) | Serre-module : écran « Regrouper en un module » et enregistrement (base, synchro) — **critique** | T112 | fait |
| [T112c](T112c-module-suites.md) | Serre-module : suites des relectures de T112b (grille réduite, rétablissement, historique d'abri) — **critique** | T112b | fait |
| [T115](T115-main-verte-3d.md) | Main verte : tests de fluidité de la 3D stables en CI (bug) | T113, T114 | fait |
| [T116](T116-e2e-semaine-date.md) | Tests e2e « changer de semaine » : ne plus dépendre de la date du jour (bug) | — | fait |
| [T101](T101-rendu-belle.md) | Jumeau 2.0 : rendu « jeu vidéo propre », qualités « Champ » et « Belle » (sans photo au sol) | T100, T108 | fait (accord de Théophane le 2026-12-18) |
| [T113](T113-3d-plein-ecran.md) | 3D plein écran : la ferme occupe l'écran, commandes dans une barre fine, vue cadrée, étiquettes lisibles | T101 | fait |
| [T114](T114-3d-pastilles-panneau.md) | 3D : pastilles de travaux sans chevauchement, panneau « Travaux du jour » replié | T113 | fait |
| [T102](T102-serres-plants-credibles.md) | Jumeau 2.0 : des serres et des plants crédibles | T101, T91, T35b, T46 | fait (accord de Théophane le 2026-12-20 : « C'est mieux ») |
| [T103](T103-ferme-vivante.md) | Jumeau 2.0 : la ferme vit, de jour comme de nuit (équipements, arrosage, DAR) | T100, T102, T57, T58, T56 | fait |
| [T117](T117-3d-epuree.md) | 3D épurée : la ferme d'abord, les informations à la demande (demande du 21 décembre) | T113, T114, T103 | fait |
| [T118](T118-ferme-animee.md) | Jumeau 3D : la ferme s'anime (tracteurs, voitures, éclairages de nuit) | T117, T100, T61 | fait |
| [T105](T105-jarvis-dictee.md) | « Jarvis » : dicter au champ, valider en un tap — **critique** | T104, T107, T107b, T12, T13 | fait |
| [T107](T107-agent-role-lecture-seule.md) | L'agent : rôle Postgres en lecture seule, suites de la relecture T104 — **critique** | T104 | fait |
| [T107b](T107b-agent-durcissement.md) | L'agent : durcir le rôle agent_lecture (verrous consultatifs, TEMP, transactions) — **critique** | T107 | à faire |
| [T106](T106-irrigation-en-direct.md) | Irrigation en direct : l'application d'irrigation envoie, Planifications reçoit — **critique** | T57, T103, T09, T94 | à faire |
| [T111](T111-arbres-haies-bassins.md) | Arbres, haies, bassins et cours : plan, import et 3D — **critique** | T95, T61, T101 | fait |
| [T111b](T111b-retirer-arbres-groupe.md) | Plan : retirer des arbres par groupe, vider un grand plan (suite de T111) — **critique** | T111, T97 | à faire |
| [T119](T119-3d-toucher-planche.md) | 3D : toucher une planche, voir ce qui y pousse, planter ici | T117, T12, T05 | fait |
| [T120](T120-3d-voyager-dans-le-temps.md) | 3D : aller en avril prochain, voir ce qui est à prévoir (semences, plants) | T119 | fait |
| [T121](T121-3d-en-premier.md) | La 3D en premier : l'onglet Planches s'ouvre dessus, sans attendre | T119, T120 | à faire |
| [T122](T122-3d-dans-la-ferme.md) | 3D : être dans la ferme, plus fluide et plus belle | T119 | fait |
| [T122a](T122a-cultures-naturelles.md) | 3D : des cultures qui ressemblent à des cultures, de loin comme de près | T119 | fait |
| [T122b](T122b-lumiere-iphone.md) | 3D : belle lumière, bel environnement, qualité juste sur iPhone 15 | T119 | fait |
| [T122c](T122c-camera-allee.md) | 3D : descendre dans la ferme, à hauteur d'homme | T119, T122a, T122b | fait |
| [T124](T124-salaries-lien.md) | Un salarié rejoint la ferme par un lien, mot de passe remis à zéro par le propriétaire — **critique** | T94 | fait |
| [T123](T123-sauvegardes-nuit.md) | Sauvegarde chiffrée chaque nuit, hors de Neon, restauration vérifiée — **critique** | T44 | fait |
| [T123b](T123b-sauvegardes-pertes-partielles.md) | Sauvegardes : repérer une perte partielle, guide plus sûr (suites de T123) — **critique** | T123 | fait |
| [T124b](T124b-reconnexion-sure.md) | Se reconnecter sans risque sur un téléphone partagé (suites de T124) — **critique** | T124 | fait |
| [T125](T125-retirer-membre.md) | Retirer un membre, changer son rôle, changer son mot de passe — **critique** | T124 | fait |
| [T126](T126-vol-camera-stable.md) | « Vue d'ensemble » part tout de suite (main verte) | T113 | fait |
| [T129](T129-semainier-rapide.md) | Les travaux de la semaine se calculent deux fois plus vite (`main` verte) | T22 | fait |
| [T130](T130-belle-de-pres.md) | 3D : belle de près (tomates, arceaux, haies, engins, pelouse) | T122c | fait |
| [T131](T131-finitions-3d.md) | 3D : petites finitions d'usage | T120, T122c | à faire (suite : points 3, 6, 7, 8 ; les autres faits, PR #377) |
| [T127](T127-serre-en-un-seul-batiment.md) | Une grande serre est un seul bâtiment : forme en L, allées intérieures — **critique** | T112b, T112c, T88 | fait |
| [T128](T128-serres-verre-solaire.md) | 3D : des serres en verre et panneaux solaires, comme les vraies — **critique** | T122a, T122b, T127 | fait |
| [T133](T133-route-et-chemins.md) | La route communale et les chemins de la ferme, pas pareil ; chacun roule au bon endroit — **critique** | T127, T132 | fait |
| [T132](T132-deroule-fluide.md) | Le déroulé de la saison reste fluide avec les vraies cultures (`main` verte) | T122a | fait |
| [T134](T134-vol-marge.md) | Le vol de la caméra tient sa durée | T113, T126 | fait |
| [T135](T135-ouverture-sans-accroc.md) | La 3D s'ouvre sans accroc : décor posé au calme, une pièce à la fois | T133 | fait |
| [T136](T136-changer-qualite.md) | Changer de qualité en pleine 3D ne délave plus l'image | T122b | fait |
| [T137](T137-image-dessinee-deux-fois.md) | 3D : images trop chères, image dessinée deux fois, rarement (1re partie fusionnée, PR #359) | T135, T136 | à faire (suite) |
| [T142](T142-plantations-perennes.md) | Plantations pérennes à l'écran et à la voix (« les 13 rangs à droite en X, le reste en Y ») — **critique** | T105, T119 | fait |
| [T146](T146-fraises-hors-sol-vivantes.md) | Fraises : hors-sol visible, stades, la récolte se voit | T130 | fait |
| [T154](T154-corriger-arracher-perenne.md) | Pérennes : corriger l'année, arracher tout ou partie — **critique** | T142 | fait |
| [T152](T152-planche-en-gouttiere.md) | Déclarer des fraises hors-sol sans rien perdre (planche → gouttière) — **critique** | T146 | fait |
| [T155](T155-perennes-cas-rares.md) | Pérennes : cas rares après un arrachage — **critique** | T154 | à faire |
| [T143](T143-demander-a-la-voix.md) | Demander à la voix (« combien de mètres libres en E1 ? »), boîte à outils commune à MCP — **critique** | T105, T142, T154 | fait |
| [T143c](T143c-questions-cas-rares.md) | Questions à la voix : cas rares — **critique** | T143 | à faire |
| [T143b](T143b-saisir-a-la-voix.md) | Dicter un traitement — **critique** | T143, T144 | fait |
| [T143f](T143f-traitement-dicte-finitions.md) | Dicter un traitement : finitions — **critique** | T143b | à faire |
| [T143d](T143d-saisies-terrain-voix.md) | Dicter irrigation, engrais, serre, observation, travail — **critique** | T143b | fait |
| [T143e](T143e-propositions-mcp.md) | Un assistant prépare, l'appli valide (MCP) — **critique** | T143d, T107b | à faire |
| [T156](T156-hors-sol-finitions.md) | Hors-sol : finitions de la conversion — **critique** | T152 | à faire |
| [T144](T144-remplir-les-planches.md) | « J'ai 300 plants » : remplir un groupe de planches, voir ce qui reste — **critique** | T142 | fait |
| [T157](T157-place-reelle.md) | La place suit la vraie vie : planté plus tôt, arraché plus tôt — **critique** | T143, T144 | fait |
| [T157b](T157b-rattrapage-dates-reelles.md) | Dates réelles : rattraper l'historique — **critique** | T157 | à préciser (accord et sauvegarde de Théophane) |
| [T160](T160-feuille-reste-ouverte.md) | Planches : la fiche ouverte ne se referme plus toute seule | T11h | fait |
| [T145](T145-suggerer-pour-le-reste.md) | « Il reste 25 m » : que mettre dedans ? | T144 | à faire |
| [T147](T147-hangars-sechoirs.md) | Hangars et séchoirs qui ressemblent aux vrais — **critique** | T128 | à préciser (photos, Q68) |
| [T148](T148-travailler-dans-la-3d.md) | Travailler dans la 3D : fait, récolte, traitement | T119, T131 | fait |
| [T149](T149-commence-fini.md) | « Je commence », « J'ai fini » : le temps par travail — **critique** | T148 | à faire |
| [T150](T150-ou-est-l-equipe.md) | Où est l'équipe, sur la 3D — **critique** | T149 | à faire |
| [T151](T151-objectifs-de-production.md) | « Je veux produire ça » : l'appli propose le plan de culture — **critique** | T142, T144, T145, T166, T168, T169 | à faire (à découper) |
| [T153](T153-ci-sans-hasard.md) | Une CI qui ne rougit que pour de vraies raisons (documentation seule, témoin de machine) | rien | fait (règle 3 : attend l'accord de Théophane) |
| [T141](T141-changement-semaine.md) | 3D : changer de semaine sans à-coup, même au changement de saison (rouge isolé en CI) | T130, T137 | à faire (suite : cause du rouge en CI inconnue ; herbe corrigée, PR #376) |
| [T138](T138-bassin-sec.md) | 3D et plan : un bassin sec est un creux de terre (suite de T130) — **critique** | T111, T130 | à faire |
| [T139](T139-import-tache-longue.md) | Import d'une ferme complète sans à-coup (rouge isolé en CI) | rien | fait |
| [T159](T159-import-valeurs-rapides.md) | Import : cent cultures inconnues, la liste entière plus vite (suite de T139) | T139 | à faire (suite : un essai non fusionné, voir le ticket) |
| [T161](T161-recolter-toute-culture-en-place.md) | Récolter : toute culture en place se choisit, la fin suit le retard | T157 | fait |
| [T162](T162-quantite-etonnante.md) | Récolte : une question quand la quantité étonne | T161 | fait |
| [T163](T163-brouillon-de-serie.md) | Ne plus perdre une série commencée | T157 | fait |
| [T174](T174-arrachages-finitions.md) | Arrachages et « Jamais plantée » : finitions — **critique** | T157 | fait |
| [T175](T175-premiere-proposition-voix.md) | La première phrase dictée répond plus vite | T143d, T157 | à faire |
| [T176](T176-traiter-toute-culture-en-place.md) | Traiter : toute culture en place se choisit, même après sa fin prévue | T161 | fait |
| [T178](T178-recoltes-de-perennes-sans-campagne.md) | Récoltes de pérennes sans campagne : serveur, historique, 3D — **critique** | T161 | fait |
| [T179](T179-arrachage-sans-planche.md) | Corriger depuis Planches un arrachage noté sans planche ; plantation arrivée après « Rétablir » — **critique** | T174 | à faire |
| [T181](T181-recolte-sans-culture.md) | Une récolte ne reste jamais sans culture, ni sans issue (ancien téléphone, après 7 jours, essai) — **critique** | T178 | à faire |
| [T182](T182-recolter-une-perenne-a-la-voix.md) | Dicter la récolte des asperges, des fraises et des kiwis — **critique** | T178, T162 | fait |
| [T183](T183-lieu-et-culture-non-dits.md) | Dicter un arrachage : seulement ce que la phrase dit, toute la plantation annoncée — **critique** | T182 | fait |
| [T164](T164-principes-design-planches.md) | Principes de design, et l'écran Planches refait | T157, T172 | fait |
| [T165](T165-formulaire-serie-refait.md) | « Nouvelle série » refaite : quand, combien, où, résultat toujours visible | T163, T164, T172 | à faire |
| [T164b](T164b-planches-recherche-ordinateur.md) | Planches : chercher, et mise en page de l'ordinateur | T164 | à faire |
| [T183b](T183b-series-planter-semer.md) | Dicter la récolte d'une série : la ligne suit la phrase, l'écart avec l'assistant est annoncé — **critique** | T183 | fait |
| [T183c](T183c-planter-semer-serre.md) | Dicter : planter et semer, seulement ce que la phrase dit — **critique** | T183b | fait |
| [T183d](T183d-dictee-restes.md) | Dicter : prénoms, nombres ambigus, mots de récolte, gestes de serre — **critique** | T183c | à faire |
| [T166](T166-series-echelonnees.md) | Semis échelonnés : « 4 fois, tous les 15 jours » | T157, T163 | à faire |
| [T167](T167-decaler-avant-apres.md) | Décaler une série en voyant l'avant et l'après, et la culture suivante | T157, T163 | à faire |
| [T168](T168-recolte-attendue.md) | Récolte attendue, et récolté sur prévu | T162, T163 | fait |
| [T169](T169-trois-niveaux-alerte.md) | Trois niveaux d'alerte : impossible, risqué, bon à savoir | T157, T162 | à faire |
| [T170](T170-semaines-a-venir.md) | Les semaines à venir, et leurs heures | durées : Q69 | à faire |
| [T171](T171-copier-une-saison.md) | Copier une saison, conflits et rotation annoncés — **critique** | T157, T167, T169 | à faire |
| [T172](T172-dessins-des-cultures.md) | Un dessin par culture | — | fait (règles 1, 2, 5, 7 ; règles 3 et 4 : T172b ; règle 6 après T161) |
| [T172b](T172b-dessin-par-variete.md) | Le dessin de ta variété, et de tes propres espèces — **critique** | T172 | à faire |
| [T172c](T172c-recolter-en-images.md) | Récolter en images | T161, T172, T176, T182 | à faire |
| [T173](T173-photos.md) | Tes photos : une par variété, puis observations et suivi — **critique** | T143d, T172 | à préciser (Q70, à découper) |
| [T109](T109-kiwis-rangs-poteaux.md) | Serre à kiwis : rangs au milieu et sur les poteaux | T108, T89 | à préciser (Q62) |
| [T177](T177-tests-3d-au-hasard.md) | Deux tests de la 3D rouges au hasard, et le script de fusion | — | fait |
| [T180](T180-filtres-3d-a-coup.md) | Filtres de la 3D : une image trop longue de temps en temps | — | fait |
| [T184](T184-e2e-mauvais-serveur.md) | Les e2e ne doivent jamais tester l'appli d'un autre dossier | — | fait |
| [T185](T185-traiter-au-bon-jour.md) | Traiter : la liste suit la date choisie et se cherche — **critique** | T176 | fait |
| [T187](T187-delai-apres-coup-a-la-voix.md) | À la voix : la récolte déjà notée pendant le délai d'un traitement dicté — **critique** | T185, T183b | à faire |
| [T189](T189-suites-planches.md) | Planches : mètres libres sans promesse fausse, et petites suites | T164 | à faire |
| [T188](T188-traitement-petits-defauts.md) | Saisie d'un traitement : trois petits défauts | T185 | fait |
| [T190](T190-essais-2027.md) | Le 4 janvier 2027, ni l'appli ni les essais ne cassent — **urgent** | T180 (PR #406) | fait |
| [T191](T191-essais-instables.md) | Les essais de vitesse qui rougissent au hasard | — | à faire |
| [T192](T192-csv-surface-journaux-ci.md) | Registre : surface inconnue vide dans le CSV ; les journaux de la CI se lisent de nouveau | T188 | fait |
| [T193](T193-dicter-la-journee.md) | Dicter la journée de l'équipe — **critique** | T183c, T60 | à faire |
| [T194](T194-paniers-3d.md) | Dans la 3D, des paniers et des outils disent quoi faire | T148 | à faire |
| [T195](T195-stock-produits.md) | Le stock de produits de traitement — **critique** | T196 | à faire |
| [T196](T196-dose-et-bouillie.md) | Calculer la quantité de produit et la bouillie | T188 | fait |
| [T197](T197-tests-unitaires-repartis.md) | Les tests unitaires tiennent dans leur temps en CI | — | fait |
| [T198](T198-nombres-avec-point.md) | Traitement : « 1.200 » n'est plus lu 1,2 | — | fait |
| [T199](T199-nombres-partout.md) | Une seule façon de lire un nombre, dans toute l'appli | T198 | à faire |
| [T186](T186-export-tache-longue.md) | L'export fige l'écran un instant de temps en temps | T168 | en cours |

**Proposé le 2027-01-01, à confirmer par Théophane** : T183c, puis T196, T195, T148, T194, T193. T196 et T148 n'ont pas de fichier commun et peuvent aller en parallèle.

**Ordre du 2026-12-25 (accord de Théophane)** : **T161, T163, puis T162 passent en tête**, dès que T157 est fusionné (fichiers communs). T161 et T163 peuvent aller en parallèle ; T162 suit T161 (même écran) ; T174 (finitions de T157) juste après. T172 (les dessins) dès qu'une place est libre : aucun fichier commun. Puis T164 et T165 dès que Théophane a validé les maquettes (l'un après l'autre, avant les autres tickets du formulaire, pour ne pas le refaire deux fois), T168, T166, T167, T169, T170, et T171. T145 et T151 viennent après T166 et T168, dont ils se servent. L'ordre du 24 décembre reprend pour le reste ; la voix et les tickets en cours ne s'arrêtent pas.

**Ordre du 2026-12-24 (demande de Théophane)** : la voix d'abord, puis le remplissage des planches, les fraises, les bâtiments, les salariés dans la 3D, l'irrigation. Donc **T142 et T146 en parallèle** (fichiers disjoints), T154, T152, T143 (avec T153 en parallèle), T144, puis T157 et T143b en parallèle (T157 d'abord sur les fichiers communs), T145, T147 dès les photos reçues, T131 puis T148, T149, T150, T106. **But final** : T151, partir des objectifs de production ; T144 et T145 en sont les fondations. T141 et T139 (vitesse) passent dès qu'une place est libre à côté d'un ticket sans fichier commun. T121 ensuite.

**Ordre du 2026-12-22 (la 3D devient l'outil de travail)** : Théophane veut planifier dans la 3D plutôt que dans un tableau. T119, T122, T120, T121 dans cet ordre, l'un après l'autre (mêmes fichiers), et T123 (sauvegardes) en parallèle. Théophane a demandé de commencer le 22 décembre au soir, sans attendre la fin de la pause. Son téléphone est un iPhone 15 : la 3D y vise la qualité « Belle », puis la dictée (T107b, T105), dont le résultat se verra dans la 3D. T111b et tout nouveau décor passent après.

**Ordre du 2026-12-21** : T117 d'abord (« plein d'informations à l'écran qui empêchent de naviguer », Théophane), puis T111.

**Ordre du 2026-12-18 (méthode allégée)** : d'abord ce que Théophane répond à Q63 (ce qui l'empêche d'utiliser l'appli chaque jour). Sinon : **T113 (3D plein écran, demandé le 18 décembre : « la 3D est dégueulasse »)**, **T114** (pastilles, panneau replié), puis **T112b** (le regroupement des serres à l'écran, fait le 19 décembre), T102, T103, T112c. T107b attend que l'agent soit branché (T105). Chaque ticket doit changer quelque chose de visible dans l'appli.

**Chantier « jumeau 2.0 » et « Jarvis »** (demande de Théophane du 2026-12-17 : un clone numérique beau, qui suit le jour et la nuit, et intelligent) : T100 et T104 d'abord, en parallèle (fichiers disjoints) ; puis T101, T102, T103 dans l'ordre. **T108 d'abord** (bogue vu par Théophane le 17 décembre : chapelles inventées), puis T101, T102, T103. T107 en parallèle (fichiers disjoints), puis T105 (DeepSeek, voix du téléphone). T106 après T103 (l'application d'irrigation envoie, rien n'est stocké côté Planifications pour la piloter).

Vue 3D et jumeau numérique (Q30, priorité de la semaine du 2026-10-07) : T27b et T28a d'abord, en parallèle (fichiers disjoints) ; puis T29 et T28s ; puis T28c et T28b ; puis T28d.

Suite du jumeau (Q32, 2026-10-08) : T28f et T32a en parallèle (fichiers disjoints), puis T32b. T32c ensuite (stockage validé : champ `profil_croissance` sur l'espèce).
