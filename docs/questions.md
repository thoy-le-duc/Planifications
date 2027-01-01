# Questions pour Théophane

Une question à la fois. Chaque réponse est recopiée ici, puis sert au modèle de données (`docs/modele-donnees.md`).

## Modèle de données

### Q1 — Découpage de la ferme (posée le 2026-09-25)

Comment découpez-vous votre ferme, du plus grand au plus petit ? Quels niveaux employez-vous (site, îlot, parcelle, tunnel, planche, rang, gouttière…), et où se placent les 60 vannes d'irrigation par rapport à ces niveaux ?

Réponse : « oui plutôt comme ça oui ». D'accord sur des niveaux qui couvrent tunnels, planches, rangs et gouttières, avec le hors-sol et les pérennes pris en compte dès le départ. Détail à confirmer en Q1 bis.

### Q1 bis — Découpage proposé (posée le 2026-09-25)

1. **Ferme** : l'exploitation entière.
2. **Zone** : un ensemble homogène (un tunnel, une serre, un îlot de plein champ, un verger). Elle porte le type d'abri : plein champ, tunnel, serre ou hors-sol.
3. **Emplacement** : là où vit une culture, avec sa propre ligne de temps. Trois sortes :
    - planche (longueur × largeur) pour le maraîchage, par exemple les tomates ;
    - rang pour les pérennes (kiwis, asperges, pivoines), occupé plusieurs années ;
    - gouttière pour le hors-sol (fraises), avec longueur et nombre de plants.
4. **Irrigation, à part** : une vanne commande un secteur qui arrose un ou plusieurs emplacements, éventuellement dans plusieurs zones. Ce n'est pas un niveau du découpage, pour pouvoir changer le réseau sans toucher au plan de culture.

Question : qu'est-ce qui cloche dans ce découpage ?

Réponse : « ok ». Découpage ferme → zone → emplacement (planche, rang, gouttière), irrigation à part : validé.

### Q2 — Ce qu'est une série (posée le 2026-09-25)

Proposition :

1. **Série** : une culture (espèce et variété) mise en place à une date donnée, selon un itinéraire technique, sur une longueur d'emplacement. Exemple : « batavia, plantée semaine 14, 60 m sur les planches 3 et 4, récolte semaines 20 à 22 ».
    - Elle peut occuper une partie d'une planche, ou plusieurs planches.
    - Elle a des dates prévues (calculées par le moteur) et des dates réelles (saisies au champ).
    - Des semis échelonnés toutes les deux semaines font plusieurs séries.
2. **Pérennes à part** : une **plantation** (kiwis plantés en 2019 sur les rangs 1 à 6) dure des années ; chaque année, une **campagne** porte la taille, les récoltes et le rendement.

Question : est-ce comme ça que vous voyez une série ?

Réponse : « ok ». Série (culture + date + itinéraire + longueur d'emplacement, prévu et réel) et, pour les pérennes, plantation pluriannuelle + campagne annuelle : validé.

### Q3 — Ce qui se saisit au champ (posée le 2026-09-25)

Proposition. Règle commune : une saisie = quoi, où, combien, en trois taps au plus ; date, heure et auteur remplis automatiquement ; photo et note toujours facultatives.

| Saisie | Champs indispensables | Relié à |
| --- | --- | --- |
| Réalisé (semis, plantation, arrachage) | série, date réelle, longueur ou nombre de plants si différent du prévu | série |
| Récolte | série ou campagne, quantité, unité (kg, botte, pièce) | stock |
| Intervention (désherbage, paillage, taille, palissage, effeuillage, fertilisation) | type, emplacement ou série | série ou emplacement |
| Irrigation | vanne, durée | secteur d'irrigation ; saisie manuelle en attendant l'intégration fertirrigation (phase 3) |
| Traitement phyto | produit, dose, surface, cible, emplacement | registre phytosanitaire (délai avant récolte calculé) |
| Observation | emplacement ou série, type (ravageur, maladie, stade, autre), texte ou photo | série ou emplacement |

Question : est-ce la bonne liste ? Barrez ce que vous ne saisiriez jamais, ajoutez ce qui manque.

Réponse : « ok et pas oublier travail du sol, assolement, etc. ». Liste validée. Ajouts : le travail du sol (et plus largement couverture, fertilisation, amendement) comme types d'intervention ; l'assolement dans le modèle, en vue calculée et en plan prévu facultatif.

### Q4 — Validation du modèle de données v1 (posée le 2026-09-25)

Proposition complète dans [`modele-donnees.md`](modele-donnees.md).

Question : qu'est-ce qui cloche dans ce modèle ? Point le moins sûr : l'assolement prévu (par zone, par emplacement, ou pas du tout).

Réponse : « ça dépend : par zone, par chapelle, par planche. Et il faut stocker l'assolement, car par exemple on ne remet pas des choux au même endroit avant 4, 5 ou 6 ans. »

Corrections apportées au modèle :

- Une zone peut contenir des sous-zones (serre multichapelle → chapelles).
- L'assolement est une table enregistrée, jamais effacée, à n'importe quel niveau (zone, chapelle, planche), prévu ou passé ; l'historique des années antérieures à l'appli se saisit ou s'importe en une ligne.
- Délais de retour minimal et conseillé par famille, remplaçables par espèce (choux : 4 minimum, 6 conseillés) ; alerte rouge ou orange.
- Un emplacement redessiné garde le lien vers ceux qu'il remplace, pour ne pas perdre l'historique de rotation.

### Q4 bis — Validation finale du modèle (posée le 2026-09-25)

Question : avec ces corrections, le modèle est-il validé ?

Réponse : « ok ». Modèle v1 validé le 2026-09-25.

## Technique

### Q5 — Moteur de synchro (posée le 2026-09-25)

Recommandation dans [`choix-synchro.md`](choix-synchro.md) : PowerSync, auto-hébergé en UE.

Question : on part sur PowerSync ?

Réponse : « ok ». PowerSync auto-hébergé en UE, validé le 2026-09-25.

### Q6 — Données réelles des Jardins de Garonne (posée le 2026-09-25)

Pour T14 (import) et pour vérifier le moteur sur de vraies données : quels fichiers pouvez-vous fournir ? Par exemple un export Elzéard, un tableur Excel du parcellaire (zones, chapelles, planches et dimensions), la liste des cultures et itinéraires, le plan 2026 et l'assolement des années passées. Même incomplets, dans l'état.

Réponse : « il faudrait qu'on fasse quelque chose qui puisse s'adapter à toutes les fermes ». T14 réécrit en import générique : n'importe quel tableur, correspondance des colonnes et des valeurs proposée puis validée, modèle d'import réutilisable, jeu de test de six formes de fichiers. Plus de dépendance aux fichiers d'une ferme.

### Q7 — Formules de besoins en semences et en plants (posée le 2026-09-25)

Formules du ticket T05 :

- Plants en place = longueur ÷ écartement sur le rang (arrondi en dessous) × nombre de rangs.
- Semis direct : graines = plants × graines par poquet ÷ taux de germination, + marge de sécurité.
- Plant maison : mottes = plants + marge ; graines = mottes × graines par motte ÷ taux de germination.
- Plant acheté : plants à commander = plants + marge.
- Poids = graines × poids de mille graines ÷ 1 000.

Exemples : carotte en semis direct sur 30 m, 4 rangs, 3 cm, germination 80 %, marge 10 % → 4 000 plants, 5 500 graines, 6,6 g. Batavia en plant maison sur 30 m, 3 rangs, 30 cm, germination 90 %, marge 10 % → 300 plants, 330 mottes, 367 graines.

Question : ces calculs sont-ils ceux que vous faites ?

Réponse : « il y a de ça, oui ». Validé dans le principe, pas dans le détail. Pour s'adapter à toutes les fermes, T05 couvre maintenant trois façons de compter la densité (écartement, au mètre linéaire, à la volée), les mottes à plusieurs plants, la perte en pépinière et le nombre de plaques. Un cas qui n'entre dans aucune se signalera ici.

### Q8 — Budget de 300 ms avec la base locale (posée le 2026-09-25)

Mesure de T07, détail dans [`mesures/sqlite.md`](mesures/sqlite.md) : ferme simulée de 400 planches, 3 000 séries sur 5 ans et 30 000 événements, CPU ralenti ×4. On mesure le temps pour ouvrir la base puis afficher la vue 2D d'une saison.

| Variante | Base dans un worker (conditions du test) | SQLite ralenti lui aussi (plus proche d'un téléphone) |
| --- | --- | --- |
| Tables PowerSync par défaut (JSON) | 340 à 420 ms | 566 ms |
| Tables brutes (« raw tables ») | 270 à 320 ms | 426 ms |

Ces chiffres sont un minimum : ils ne comptent ni l'affichage des lignes à l'écran ni le chargement de la bibliothèque. Une fois la base ouverte, un écran courant ne paie plus que sa requête : 50 à 160 ms en tables brutes. Le budget n'est donc dépassé qu'au premier écran après un lancement à froid, mais ce cas est fréquent au champ, parce qu'Android ferme souvent l'appli en arrière-plan.

Pistes chiffrées :

1. Tables brutes : environ −90 ms sur la vue 2D. C'est la variante recommandée.
2. Ouvrir la base dès le lancement, en même temps que l'affichage de l'appli, et la garder ouverte : 300 ms tenus pour tous les écrans suivants.
3. Stockage OPFS au lieu d'IndexedDB : environ −60 ms, et un fichier SQLite plus léger (500 Kio au lieu de 760 Kio compressés). Reste à valider sur Safari iPhone.
4. Ne charger que les planches visibles à l'écran : non mesuré.

Question : tu acceptes cette règle ?

- 300 ms pour tout écran courant, base ouverte ;
- 500 ms au plus pour le premier écran avec données après un lancement à froid, avec un squelette affiché tout de suite.

Sinon, on cherche encore à gagner sur l'ouverture avant de construire la synchro (T10). La mesure sur ton propre téléphone Android trancherait. Elle demande de mettre en ligne une page de test : dis-moi si tu le veux.

Réponse (2026-09-29) : « ok ». Règle retenue : 300 ms pour tout écran courant, base ouverte ; 500 ms au plus pour le premier écran avec données après un lancement à froid, avec un squelette affiché tout de suite. Tables brutes (« raw tables ») retenues ; la base s'ouvre au lancement et reste ouverte (T10).
### Q10 — Récoltes, interventions et traitements : tables séparées ou détail de l'événement ? (posée le 2026-09-26)

Pour T08 (schéma PostgreSQL). Le modèle v1 prévoit des tables séparées **Récolte**, **Intervention** et **Traitement**. T01 (PR #1) a choisi autre chose : un seul **événement** du journal, avec un détail qui change selon le type (réalisé, récolte, intervention, irrigation, traitement, observation). Le mouvement de stock d'une récolte pointe alors vers l'événement.

| | Un événement + détail (choix de T01) | Tables séparées (modèle v1) |
| --- | --- | --- |
| Saisie au champ, synchro | une seule table en ajout seul, simple à synchroniser sans conflit | une écriture dans deux tables par saisie |
| Registre phyto, cahier de récolte | une requête filtrée par type | une table directe, plus simple à exporter |
| Contraintes côté serveur | vérifiées dans un champ JSON | colonnes typées, contrôles natifs |

Ma recommandation : **un événement + détail**, avec des vues SQL « récoltes », « interventions » et « traitements » pour les exports et le registre phyto. On garde la simplicité de la synchro hors ligne et les tableaux lisibles.

Question : on part là-dessus pour T08 ?

Réponse (2026-09-29) : « ok ». Un événement + détail, avec des vues SQL « récoltes », « interventions » et « traitements » pour les exports et le registre phyto. Le modèle v1 est à mettre à jour dans ce sens avec T08.

### Q11 — Semis non saisi avant une plantation réalisée (posée le 2026-09-25, PR #2)

Question : si la plantation est saisie mais pas le semis en pépinière, le semis compte-t-il comme fait ?

Réponse (2026-09-29) : « ok ». Oui : une étape antérieure non saisie compte comme faite dès qu'une étape postérieure est réalisée. C'est la règle déjà codée dans T06.

### Q12 — Tâches en retard dans le semainier (posée le 2026-09-25, PR #6)

Question : faut-il limiter les tâches en retard ? Proposition : une seule ligne en retard par série, celle de la plus ancienne étape non faite.

Réponse (2026-09-29) : « ok ». Une seule ligne en retard par série. Ticket T06b.

### Q9 — Méthode de connexion (posée le 2026-09-29)

Pour T09 (comptes). On se connecte une fois par téléphone, puis la session tient au moins 30 jours, même hors ligne.

| Méthode | Au champ, avec des gants | Pour un saisonnier | Inconvénient |
| --- | --- | --- | --- |
| **Code à 6 chiffres reçu par e-mail** | taper 6 chiffres, une fois par mois | marche avec n'importe quelle adresse | il faut ouvrir sa messagerie |
| Lien magique par e-mail | un tap sur le lien | pareil | le lien s'ouvre souvent dans le mauvais navigateur, et l'appli installée ne récupère pas la session |
| Clé d'accès (empreinte ou visage) | la plus rapide, aucun mot de passe | dépend du téléphone de chacun | pas tous les téléphones, et perdue si le téléphone change |
| Mot de passe | à taper, à retenir, à réinitialiser | à gérer pour chaque saisonnier | le plus pénible et le moins sûr |

Ma recommandation : **code à 6 chiffres par e-mail** pour commencer, puis **clé d'accès en option** pour ceux qui veulent (empreinte au lieu du code). Pas de mot de passe.

Question : on part là-dessus ?

Réponse (2026-09-29) : « ok ». Code à 6 chiffres par e-mail ; clé d'accès (empreinte ou visage) en option ; pas de mot de passe.

### Q13 — Plafonds des quantités par saisie (posée le 2026-09-29, T10b)

Question : jusqu'ici, n'importe quelle quantité passait (même 10³⁰⁸ kg). Valeurs provisoires, dans `PLAFONDS_PROVISOIRES` de `packages/core/src/saisies` :

| Saisie | Plafond | Raison |
| --- | --- | --- |
| Récolte | 100 000 (kg, bottes ou pièces) | Bien au-delà d'une journée sur 4 ha |
| Semis ou plantation réalisés | 10 000 000 | Carottes en semis direct sur 4 ha : environ 4 millions de graines |
| Apport (compost, fumier) | 1 000 000 kg | 40 t/ha sur 4 ha = 160 t |
| Occupation d'une planche | 1 095 jours | Une bâche reste rarement plus de 3 ans |
| Irrigation | 1 440 minutes | Une saisie couvre au plus une journée |
| Traitement : dose | 100 000 (unité libre) | Marge pour les g ou les mL |
| Traitement : surface | 100 000 m² | 2,5 fois la ferme |

Tant que Théophane n'a pas répondu, ces valeurs s'appliquent ; une saisie au-dessus est refusée avec le motif « plafond dépassé ».

Réponse (2026-09-30) : « oui, on garde ces valeurs ». Les plafonds provisoires deviennent définitifs (T10g : renommer `PLAFONDS_PROVISOIRES`).

### Q14 — Service d'envoi des e-mails de connexion (posée le 2026-09-29, T09b)

Question : l'appli envoie le code de connexion par un serveur SMTP générique (variables `SMTP_*`). Il faut choisir un fournisseur hébergé en UE (par exemple Brevo, Scaleway Transactional Email, Mailjet), signer le contrat de sous-traitance, et choisir le domaine d'envoi (enregistrements SPF, DKIM, DMARC). À faire avant la mise en service. Tant que rien n'est choisi, seul le mode console de développement fonctionne.

Réponse (2026-09-30) : **Brevo**. Théophane crée le compte et choisit le domaine d'envoi ; le branchement (SPF, DKIM, DMARC, variables `SMTP_*`) est dans T09c.

### Q15 — Limite de connexions par adresse IP au magasin (posée le 2026-09-29, T09b)

Question : une même adresse IP peut demander au plus 30 codes et en vérifier 60 par heure. Au magasin, tout le monde sort par la même IP : ces seuils suffisent-ils (combien de personnes se connectent par heure au plus) ?

Réponse (2026-09-30) : « moins de 10 personnes par heure » : on garde 30 demandes et 60 vérifications par heure et par IP.

### Q16 — Maquettes de l'identité visuelle (posée le 2026-09-29)

Question : les maquettes (https://claude.ai/artifact/CkYjAD2qX9mxw3FNLT9miP) conviennent-elles : vert forêt pour ce qui se touche, orange pour ce qui presse, typo lisible au soleil, gros boutons ? Première série de 4 écrans, puis 6 de plus à la demande de Théophane (semaine, nouvelle série, dicter, import, ferme, ordinateur).

Réponse (2026-09-29) : « Très sympa ». Style validé ; ticket T16 avant T11 et T13.

### Q17 — Délais de retour par famille botanique (posée le 2026-09-29, T14)

Question : valeurs par défaut des alertes de rotation (délai minimal / conseillé, en années), dans `FAMILLES_PAR_DEFAUT` de `packages/core/src/import`, modifiables ensuite par ferme :

| Famille | Délais | Exemples |
| --- | --- | --- |
| Alliacées | 4 / 5 | ail, oignon, poireau |
| Amaranthacées | 3 / 4 | betterave, épinard, blette |
| Apiacées | 3 / 4 | carotte, céleri, fenouil |
| Asparagacées | 8 / 10 | asperge |
| Astéracées | 2 / 3 | laitues, chicorées |
| Brassicacées | 4 / 6 | choux (règle de Q4) |
| Convolvulacées | 3 / 4 | patate douce |
| Cucurbitacées | 3 / 4 | courgette, courges, melon |
| Fabacées | 3 / 5 | pois, haricot |
| Lamiacées | 2 / 3 | basilic |
| Paeoniacées | 5 / 8 | pivoine (peu sûr) |
| Poacées | 1 / 2 | maïs doux |
| Polygonacées | 3 / 4 | rhubarbe |
| Rosacées | 4 / 5 | fraisier |
| Solanacées | 3 / 4 | tomate, aubergine, poivron |
| Valérianacées | 2 / 3 | mâche |

Les kiwis sont exclus (liane pérenne). La rotation a-t-elle un sens pour la fraise hors-sol ?

Réponse (2026-09-30) : pas d'alerte de rotation sur le hors-sol (abri `hors_sol` ou gouttière) ; les délais par famille proposés restent, modifiables par ferme. Ticket T04b.

### Q18 — Saison à cheval sur deux années (posée le 2026-09-29, T14)

Question : dans un tableur, une série semée en S40 et plantée en S2 : faut-il comprendre que la plantation est l'année suivante ? Pour l'instant, ces lignes sont signalées en erreur (`dates_incoherentes`) plutôt que devinées.

Réponse (2026-09-30) : « oui, année suivante ». Quand une date retombe avant la précédente, l'import passe à l'année suivante et le signale dans l'aperçu. Ticket T14d.

### Q19 — Premier tap juste après l'ouverture de l'appli (posée le 2026-09-30, T11)

Question : si tu ouvres l'appli et tapes tout de suite sur Planches, l'écran met 0,7 à 0,8 s à s'afficher (téléphone moyen simulé), le temps que les données du téléphone s'ouvrent. Une fois ouvertes, c'est 0,1 à 0,3 s. Est-ce acceptable pour l'instant, avec « Ouverture des données… » affiché, ou faut-il en faire une priorité (T11b) ?

Réponse (2026-09-30) : « ok pour l'instant ». La correction reste dans T11b, sans priorité.

### Q24 — « Fait » sur un travail répété en retard (posée le 2026-09-30, T22)

Question : désherbage prévu tous les 14 jours, le 17 et le 31. Tu le fais en retard le 25 et tu tapes « Fait ». Aujourd'hui, l'intervention solde l'occurrence la plus proche, donc celle du 31, qui disparaît, tandis que celle du 17 reste affichée en retard. Proposition : « Fait » sur une carte en retard solde cette occurrence et les précédentes, et laisse la suivante (le 31) à faire. D'accord ?

Réponse (2026-09-30) : « Fait » sur une carte en retard solde cette occurrence et les précédentes ; la suivante reste à faire. Ticket T22b.

### Q23 — Travail prévu jamais saisi (posée le 2026-09-30, T22)

Question : une grelinette prévue 10 jours avant la plantation n'a pas été saisie. Une fois la plantation faite, doit-elle disparaître de la liste (proposition retenue pour l'instant) ou rester en retard jusqu'à ce qu'on la coche ?

Réponse (2026-09-30) : « elle disparaît ». Comportement de T22 confirmé.

### Q22 — Itinéraires et travaux de culture (posée le 2026-09-30, demande de Théophane)

Demande : « des itinéraires de cultures, l'outil adaptable à n'importe quelle ferme ; ça marche aussi pour le travail du sol par culture, les travaux de cultures ».

Réponses (2026-09-30) :
- les travaux prévus peuvent se répéter (tous les N jours entre deux repères), dès le début ;
- un temps de travail estimé, facultatif, par tâche, pour voir la charge de la semaine ;
- modifier un itinéraire : l'appli propose de mettre à jour les séries à venir, avec confirmation ; les séries passées ne bougent jamais ;
- le travail du sol fait partie de l'itinéraire de la culture.

Tickets : T22 (cœur), T23 (serveur), T24 (écran).

### Q21 — Plafonds d'une série (posée le 2026-09-30, T10e)

Question : le serveur refusera une série trop grande. Proposition provisoire : 10 000 m de planche et 1 000 000 de plants au plus. Est-ce que ça te va, ou faut-il d'autres chiffres ? (Même esprit que Q13 pour les quantités.)

Réponse (2026-09-30) : « ok pour 10 000 m et 1 000 000 plants ».

### Q20 — Corriger une récolte déjà annulée (posée le 2026-09-30, T10c)

Question : quand une récolte a été annulée, peut-on encore la corriger, par exemple pour dire « finalement c'était 40 kg » ? Aujourd'hui c'est accepté et le stock revient à la quantité corrigée. L'autre choix est de refuser : pour rétablir, on saisit une nouvelle récolte. Même question quand deux téléphones corrigent la même récolte hors ligne : faut-il garder la correction la plus récente (heure du téléphone) ou la dernière arrivée ?

Réponses (2026-09-30) : une récolte annulée ne se corrige plus, on en saisit une nouvelle ; entre deux corrections hors ligne, on garde la plus récente selon l'heure du téléphone. Ticket T10g.

### Q48 — E-Phy : correspondances à confirmer (posée le 2026-10-21, T75)

Question : « Salade » est rattachée à Laitue (une scarole ou une mâche saisies « Salade » recevraient le DAR de la laitue : les créer comme espèces à part) ; chou de Bruxelles avec les choux pommés, chou chinois avec les choux feuillus ; pivoine sur « Cultures florales et plantes vertes » seulement (pas « Cultures ornementales ») ; potimarron en « peau non comestible » (classement e-phy par espèce de courge). D'accord ? **En attente de Théophane** (sans urgence).

Réponse (2026-10-23) : « oui, il peut y avoir des correspondances ». Correspondances validées. Demande en plus : « il faut pouvoir aussi faire une recherche par nom ; parfois on cherche un produit, on regarde par exemple tomate ; et par ravageur aussi, ou par maladie ». Ticket T84.

### Q46 — Délai avant récolte dans la 3D : toute la culture, ou les planches traitées ? (posée le 2026-10-20, relecture de T55)

Question : quand une culture est traitée sur une partie de ses planches seulement (tomates sur P1, pas sur P2), l'écran Aujourd'hui (T52) bloque la récolte de **toute la culture** jusqu'à la fin du délai, par prudence. La 3D (T55) ne pose le repère « Ne pas récolter » que sur **les planches traitées** (P1) : P2 garde sa balise « à récolter ». Les deux se contredisent. Et une culture sans planche (kiwis ou asperges saisis sans rang) n'a pas de volume dans la 3D, donc pas de repère du tout. Proposition : aligner la 3D sur Aujourd'hui, repère sur toutes les planches de la culture traitée (ticket de suite, il faut faire de la place dans le poids de la vue 3D). L'autre choix : desserrer Aujourd'hui pour ne bloquer que les planches traitées. Lequel colle à ta pratique ?

Réponse (2026-10-20) : « oui, on peut récolter les autres ». Le délai avant récolte ne bloque que les planches traitées ; la culture entière n'est bloquée que si le traitement ne désigne aucune planche (kiwis, asperges, culture sans emplacement). Ticket T69.

### Q45 — Fertilisation : plafond par planche, teneurs corrigées après analyse (posée le 2026-10-20, T54)

Questions : (1) le plafond de 170 kg N/ha sert de repère par planche, alors que la règle officielle porte sur les effluents d'élevage rapportés à la SAU de l'exploitation : ça convient comme repère ? (2) Corriger la teneur d'un produit après une analyse corrige aussi le bilan des apports passés : d'accord ?

Réponse (2026-10-20) : « ok pour les deux points ». Repère par planche gardé ; teneurs non figées dans l'apport.

### Q44 — Engrais, phyto et suite du jumeau 3D (posée le 2026-10-19)

Demande de Théophane : « avance la 3D aussi, on est en mode jumeau numérique ; penser aux engrais, phyto et traitements ». Arbitrage de Claude : le **registre phyto d'abord** (obligation légale, sert tous les jours, schéma déjà prêt), puis la base publique e-phy, puis le cahier de fertilisation ; en 3D, les traitements et le délai avant récolte visibles, pour que personne ne récolte une planche traitée. Tickets T52 à T55.

Questions :

1. Fertilisation : l'exploitation est-elle en **zone vulnérable nitrates** (plan prévisionnel et cahier obligatoires, plafond de 170 kg N/ha) ? Faut-il un plan prévisionnel, ou le cahier des apports suffit-il pour commencer ?
2. Fertirrigation des fraises hors-sol : les apports passent-ils par les vannes (solution nutritive, EC, pH) ? Si oui, c'est un autre ticket, à coupler plus tard aux 60 vannes.
3. Jumeau 3D, après T55 : qu'est-ce qui servirait le plus au quotidien ? Les **vannes d'irrigation** placées et leur état, l'**état des serres** (ouvrants, chauffage), la **timeline** de la saison en lecture rapide, ou autre chose ?

Réponses (2026-10-19) :
1. **Zone vulnérable** : « je crois pas, mais on doit pouvoir y répondre pour d'autres cas ». La zone vulnérable devient une **option de la ferme** : quand elle est cochée, le plan prévisionnel et l'alerte de plafond apparaissent (T54).
2. **Fertirrigation** : « les deux, et parfois on fait de la fertirrigation sur pleine terre aussi ». Elle passe par les vannes, en hors-sol **et** en pleine terre, à côté des apports solides. Ticket T56.
3. **Jumeau 3D** : tout est retenu : **vannes d'irrigation** (T57), **état des serres** (T58), **déroulé de la saison** (T59), **consignes par ouvrier** (T60), et en plus **les chemins et l'endroit où les outils sont rangés** (T61).

Ordre arbitré par Claude : T52, T55, T60, T57, T56, T53, T54, T58, T59, T61. On commence par ce qui sert chaque jour et évite une erreur au champ (phyto, consignes, vannes), et le spectaculaire vient ensuite.

### Q42 — Backlog vide : quelle suite ? (posée le 2026-10-14, après T11h)

Question : tous les tickets spécifiés sont faits (dernier : T11h). Sur quoi préparer les suivants : retours d'usage sur la ferme (phase 1), journal vocal (phase 2), agent et serveur MCP, ou import Elzéard / Qrop ?

Réponse (2026-10-14) : les retours d'usage. Théophane utilise l'appli sur sa ferme et chaque retour devient un ticket ; la phase 1 se termine après un mois d'usage quotidien. Préalable : la mise en ligne (`docs/mise-en-ligne.md`), guidée étape par étape par Claude, Théophane saisissant lui-même chaque secret. En attendant ses retours, la boucle surveille seulement les PR.

### Q40 — Régler une espèce qui n'a pas encore d'itinéraire (posée le 2026-10-10, T32c)

Question : une espèce de la ferme sans itinéraire n'a pas de groupe dans l'écran Itinéraires, donc pas de bouton « Croissance ». L'afficher quand même, ou créer l'itinéraire d'abord ?

Réponse (2026-10-10) : l'afficher quand même : toutes les espèces de la ferme ont leur groupe, avec « Croissance », même sans itinéraire (« Aucun itinéraire » écrit dessous). Ticket T32h.

### Q41 — Pérennes qui apparaissent d'un coup au printemps (posée le 2026-10-10, T32f)

Question : une pérenne dont la récolte commence entre fin janvier et début avril reste « au repos » (invisible) dans la 3D jusqu'à 4 semaines avant la récolte, puis apparaît d'un coup en pleine végétation. Est-ce gênant ?

Réponse (2026-10-10) : faire repousser en douceur : la plante redémarre progressivement pendant ces 4 semaines (débourrement puis végétation). Ticket T32i.

### Q39 — Régler la croissance d'une espèce de la bibliothèque, et où (posée le 2026-10-10, T32c)

Question : le profil de croissance (hauteur, durée, forme) ne se règle que sur les espèces créées par la ferme ; celles de la bibliothèque commune sont partagées entre toutes les fermes. Pour une tomate de la bibliothèque, que doit pouvoir faire le gérant ? Et où trouver ce réglage, puisqu'il n'existe pas d'écran « fiche d'espèce » ?

Réponse (2026-10-10) : copier l'espèce d'abord (bouton « Personnaliser » : une copie propre à la ferme, que l'on règle ; les cultures existantes restent liées à l'espèce d'origine) ; le réglage se trouve dans l'écran Itinéraires culturaux (« je pense que le mieux ce serait de le mettre dans itinéraire cultural »). Tickets T32c (réglage dans les itinéraires) et T32g (« Personnaliser »).

### Q38 — La balise de récolte pendant la fin de récolte (posée le 2026-10-10, T32e)

Question : dans la 3D, une planche « à récolter » porte une balise orange au-dessus d'elle. Pendant les deux dernières semaines de la récolte, le feuillage jaunit et la balise disparaît, alors qu'on peut encore y récolter. Proposition : garder une balise jusqu'à la fin de la récolte, d'une teinte plus pâle pendant ces deux dernières semaines (« dernières récoltes »). Ou préfères-tu qu'elle disparaisse, comme aujourd'hui ?

Réponse (2026-10-10) : balise pâle jusqu'au bout : la balise reste jusqu'à la fin de la récolte, plus pâle les deux dernières semaines (« dernières récoltes »), et la planche reste comptée dans « N planches à récolter ». Ticket T32f.

### Q37 — Tester avec ses vraies données : mise en ligne gratuite (posée le 2026-10-09)

Demande de Théophane : « J'aimerais tester avec les vraies données de ma ferme, avec un compte à moi. » Il a proposé une adresse et un mot de passe dans la conversation : la connexion de l'appli se fait **par code à 6 chiffres envoyé par courriel, sans mot de passe** ; aucun mot de passe ne doit circuler dans une conversation ni dans le dépôt. Rien n'est en ligne aujourd'hui (seule la démo l'est).

Réponses (2026-10-09) :
1. **Mise en ligne complète**, plutôt que la ferme gardée sur l'appareil.
2. **Gratuit pendant toute la phase de développement** ; « on verra pour du sérieux plus tard ». Vercel convient pour l'appli et l'API ; même logique pour la synchro (offre gratuite).
3. Choix du chef dans ce cadre : appli et API sur **Vercel** (fonctions en région Paris), PostgreSQL chez **Neon** (offre gratuite, région Francfort, UE), **PowerSync Cloud** (offre gratuite, région UE), courriels par **Brevo** (offre gratuite). Théophane crée les comptes et saisit lui-même les secrets ; la boucle n'y a jamais accès. Tickets T38a (API déployable sur Vercel) et T38b (guide pas à pas).

### Q36 — Placer sa serre, au doigt et dans la démo ; consignes aux ouvriers dans la 3D (posée le 2026-10-09)

Retour de Théophane : « Passer au doigt sur le téléphone, c'est possible. Même le plan 3D sur le téléphone, c'est pas mal : je veux pouvoir dire aux ouvriers vous allez faire ça, ça, ça, pour qu'ils se repèrent facilement. Je ne vois toujours pas comment placer ma serre aux bons endroits, sur fixe comme sur téléphone. »

Constat du chef : l'essai s'est fait **sur la démo en ligne**. La démo n'a pas de photo aérienne (fond neutre) et le placement y est peu engageant ; sur une vraie ferme, il faut aujourd'hui un ordinateur, poser le point de départ, puis « Nouveau bâtiment » (type, nom, dimensions) et toucher la photo : aucune étape n'est annoncée.

Réponses (2026-10-09) :
1. **Placement au doigt** sur le téléphone : oui. Ticket T28k.
2. **Parcours guidé** : les étapes (trouver la ferme, poser le point de départ, ajouter une serre, tracer une zone) annoncées et enchaînées. Ticket T28j.
3. **Démo** : on doit pouvoir y essayer le placement d'une serre sur une vraie photo. Ticket T28i.
4. **Consignes aux ouvriers** : les **travaux du jour, pour tous**, numérotés sur les planches de la 3D au téléphone ; un tap fait voler la caméra jusqu'à la planche. Ticket T37. L'attribution par ouvrier viendra plus tard si besoin.

### Q35 — Droits des profils, recul de la photo aérienne, signal de récolte, fichier réel (posée le 2026-10-09)

Réponses (2026-10-09) :
1. **Profils de croissance** : réglables par le **gérant seulement** (pas tout membre, contrairement à la décision du chef du 8 octobre). Le serveur doit refuser une modification de `profil_croissance` par un équipier. Ticket T32c ajusté.
2. **Photo aérienne** : le zoom de départ ne convient pas : « on n'arrive pas à avoir plus de recul, il peut y avoir des fermes beaucoup plus grandes que la mienne, avec parfois des sites différents ; pour positionner le lieu, ce serait pas mal de pouvoir taper l'adresse, là on est complètement paumé. » Ticket T28h : recherche d'adresse, recul bien plus large, plusieurs sites.
3. **Signal « à récolter »** : une **balise au-dessus de la planche** (panier ou pastille vive), visible même en vue d'ensemble. Ticket T32e précisé.
4. **Fichier réel pour l'import** : aucun ; « je vais construire ma ferme dans notre éditeur ; un nouveau client passera aussi par l'éditeur ». Conséquence : l'éditeur et la prise en main passent avant l'import.

### Q34 — Récolte visible, schéma des rangs, budget (posée le 2026-10-09, après les captures de T32b)

Retour de Théophane : « C'est un peu mieux. Il faudrait voir les choses quand ça a besoin de récolter : les courgettes, il y a un truc qui grossit, les fraises pareil. Il faut que visuellement ce soit impactant. Et dans la fiche culturelle, quand on fait les écartements entre plants, double rang, triple rang, quadruple rang, un petit schéma qui se met en place : en double rang, en quinconce ou non, il faut pouvoir le voir. »

Réponses (2026-10-09) :
1. **Budget** : plus de plafond en nombre de tickets ; seuil de 70 % de la jauge avant mardi (25 tickets = 34 % le vendredi 9 octobre à 12 h 40).
2. **Schéma des rangs** : un nouveau choix sur l'itinéraire, **alignés ou en quinconce** ; il ne change pas le nombre de plants, seulement leur place (schéma de la fiche et 3D). Ticket T35a, puis T35b pour la 3D.
3. **Récolte dans la 3D** : **fruits qui grossissent** et prennent leur couleur pendant la fenêtre de récolte (courgette, fraise, tomate…), **signal « à récolter »** sur la planche, visible même en vue d'ensemble, et **fin de récolte** (plants qui jaunissent ou se dégarnissent). Ticket T32e, après T32d (rendu plus fin : planche fine, jeunes plants visibles, plants découpés et tuteurs).

### Q33 — Plants en 3D : budget et hauteurs par défaut (posée le 2026-10-08, avant T32b)

Question : la vue 3D pèse 218,7 Kio pour un plafond de 220 ; les plants stylisés et le moteur de croissance ajoutent 5 à 7 Kio. Relever le plafond, charger les plants en différé, ou réduire les profils ? Et quatre valeurs par défaut de T32a à relire : asperge, tomate de serre, kiwi, fraisier hors-sol.

Réponses (2026-10-09) :
1. Plafond `jsVue3dGzKio` relevé à **228 Kio** (la 3D est chargée à l'ouverture de la vue 3D seulement ; démarrage inchangé à 71 Kio).
2. **Asperge** : turions seuls pendant la récolte, la fougère ne monte qu'**après la fin de la récolte**, jusqu'à 1,5 m, repos mi-novembre.
3. **Tomate** : hauteur maximale par défaut **3 m** (palissée haute sur ficelle), réglable par la ferme.
4. **Kiwi** : la **pergola et la structure ligneuse restent visibles l'hiver** ; le feuillage seulement en saison.
5. **Fraisier hors-sol** : dessiné sur des **gouttières surélevées** à hauteur de travail, pas au sol.

Ticket T32b (élargi au réglage des valeurs par défaut dans `packages/core/src/croissance`).

### Q32 — Jumeau 3D : trouver l'éditeur, voir les cultures grandir (posée le 2026-10-08, après l'essai de la démo)

Retour de Théophane : « La vue 3D est pas mal. Je ne vois pas comment je crée les bâtiments, comment je la place sur la carte et que j'adapte tout ça. Il faudra une version plus précise pour voir l'avancement de la culture dans le temps, visuellement, la hauteur des tomates, etc. On parle d'un jumeau numérique. »

Constat : l'éditeur de placement (T28b) n'est accessible que par l'onglet Ferme, carte « Plan de la ferme », « Placer sur la photo aérienne », sur ordinateur. Rien dans la vue 3D n'y mène, et la démo n'en montre rien.

Réponses (2026-10-08) :
1. Un bouton « Modifier le plan » dans la vue 3D ouvre l'éditeur ; une ferme sans placement voit un encart qui l'y invite.
2. Cultures montrées par des **plants stylisés** (tuteurs et feuillage pour la tomate, rosettes pour la salade, etc.) qui grandissent avec le curseur de semaine.
3. Hauteurs et profils de croissance : **valeurs par défaut pour les espèces de la bibliothèque, réglables par la ferme**.
4. Stockage du réglage (validé le 2026-10-08) : option A, un champ `profil_croissance` (jsonb, nul = défaut) sur l'espèce de la ferme.
5. Pérennes (validé le 2026-10-08) : cycle annuel simple, débourrement, pleine végétation, repos, sur les dates de campagne ; tailles et âge de la plantation plus tard.

Tickets : T28f (accès à l'éditeur), T32a (profils et calcul), T32b (plants en 3D), T32c (réglage par la ferme).

### Q31 — Placement réel : le modèle (posée le 2026-10-07, T28a)

Question : point de départ du plan, forme des zones, planches dans leur zone, lien serre ↔ zone, qui peut placer.

Réponses (2026-10-07) :
1. Point de départ du plan : champ à part (`ferme.origine_plan`), distinct de la position météo, figé après le premier placement.
2. Zones en **formes libres** (polygones) dès le départ ; les serres et bâtiments restent des rectangles.
3. Les planches se placent dans le repère de leur zone et la suivent.
4. Une serre abrite une zone au plus ; la zone abritée prend le rectangle de la serre, les zones sans serre ont leur polygone.
5. **Gérant seulement** pour tout placement (zones, planches, bâtiments, origine), contrôlé par le serveur.

Tickets : T28a, T28s, T28b, T28d, T28c.

### Q30 — Vue 3D : filtres, jumeau numérique, vol de caméra (posée le 2026-10-07, après le prototype T27)

Demande, après avoir vu le prototype T27 : juger les types de cultures d'un coup d'œil ; une ferme qui n'est pas alignée comme un tableau, avec bâtiments, serres et zones à leur vraie place et orientation, joli visuellement ; cliquer sur « serre M3 » et y aller.

Réponses (2026-10-07) :
- des filtres pour juger les types de cultures (par famille, culture, zone) ;
- un jumeau numérique : placement sur la photo aérienne IGN (orthophoto gratuite de la Géoplateforme, sans clé), à la souris, en déplaçant et en faisant pivoter ; serres rendues en tunnels stylisés (arceaux + bâche translucide, cultures visibles à travers) ;
- cliquer sur « serre M3 », dans la liste ou dans la scène : la caméra vole et se cale pile sur cette serre ;
- avancer vite, beau et efficace : priorité à la 3D cette semaine.

Tickets : T27b (filtres et couleurs), T28a (modèle du placement), T28s (serveur), T28b (éditeur sur photo aérienne), T28c (jumeau 3D), T29 (vol de caméra).

### Q29 — Vue 3D (posée le 2026-10-07)

Questions : que voir en 3D, à quoi elle sert, sur quel appareil, que faire si ça rame.

Réponses (2026-10-07) : d'abord les zones et planches en volumes simples, colorées par culture, avec un curseur de semaine ; surtout au bureau, sur ordinateur, pour préparer la saison ; au téléphone, repli automatique sur la 2D si ça rame. Ticket T27.

### Q28 — Changer d'onglet pendant un export (posée le 2026-10-07, T15c)

Question : si l'on quitte l'onglet Ferme pendant l'export de toute la ferme, l'export s'arrête aujourd'hui sans le dire. Proposition : l'export continue en arrière-plan et le téléchargement arrive quand il est prêt, avec un petit bandeau « Export en cours » sur les autres écrans. Ça te va, ou préfères-tu qu'il s'arrête avec un message ?

Réponse (2026-10-07) : l'export continue en arrière-plan ; le téléchargement arrive quand il est prêt, avec un bandeau « Export en cours » sur les autres écrans. Ticket T15e.

### Q27 — Deux planches avec le même code (posée le 2026-10-07, T10s)

Question : deux planches (emplacements) de la même ferme peuvent-elles porter le même code, par exemple deux « P3 » dans deux tunnels différents ? Aujourd'hui c'est accepté sans rien dire. Refuser rendrait un import fait hors ligne refusé en entier s'il contient un doublon ; seulement avertir laisse passer l'import avec un message. Proposition : unique par zone (deux « P3 » possibles dans deux tunnels, pas dans le même), avec un avertissement à l'import.

Réponse (2026-10-07) : code unique par zone (deux « P3 » possibles dans deux tunnels, pas dans le même) ; un doublon à l'import donne un avertissement, pas un refus. Ticket T10t.

### Q26 — Taper « Fait » avant que la base soit prête (posée le 2026-10-03, T13g)

Question : au lancement, l'écran Aujourd'hui s'affiche maintenant en ≈ 0,4 s au lieu de ≈ 0,8 s, mais en lecture seule : les boutons « Fait » ne s'activent qu'à l'ouverture de la base, vers ≈ 1 s sur un téléphone moyen (≈ 0,2 s plus tard qu'avant, car le dessin de l'écran ralentit l'ouverture). Proposition : accepter le tap sur « Fait » dès l'affichage ; la tâche disparaît tout de suite et s'écrit dès que la base est prête, avec la même vérification « déjà fait ». Ça te va, ou préfères-tu des boutons inactifs tant que la base n'est pas prête ?

Réponse (2026-10-07) : oui, « Fait » est accepté dès l'affichage ; la tâche disparaît au tap et s'écrit dès que la base est prête, avec la même vérification « déjà fait ». Ticket T13k.

### Q25 — Refus d'un ancien membre (posée le 2026-10-02, T10k)

Question : quand quelqu'un quitte une ferme (ou en est retiré), ses anciens refus de synchro restent sur son téléphone, avec le nom de la culture concernée (par exemple « Tomate Cœur de bœuf »). Ce sont des informations qu'il voyait légitimement à l'époque. Faut-il les lui laisser, ou effacer de son téléphone les refus liés à une ferme qu'il a quittée ? Proposition : les effacer, pour que rien d'une ferme ne reste chez quelqu'un qui n'en fait plus partie.

Réponse (2026-10-07) : les effacer ; rien d'une ferme ne reste chez quelqu'un qui n'en fait plus partie. Ticket T10u. Les refus de synchro restent hors de l'export complet (confirmé le 2026-10-07).

### Q47 — Usage e-phy sans délai avant récolte (posée le 2026-10-21, T53)

Question : dans e-phy, beaucoup d'usages n'ont pas de délai avant récolte en jours (case vide, ou seulement un stade BBCH, par exemple le soufre sur melon). La réglementation prévoit un délai par défaut quand la décision n'en fixe pas ; l'appli ne le devine pas : elle laisse la case « Délai avant récolte » vide et vous la remplissez. Proposition : garder ce fonctionnement (rien d'inventé), avec la mention « DAR non précisé » dans le choix de l'usage. Préfères-tu qu'on propose un délai par défaut (lequel, et sur quel texte) ?

Deux réglages GitHub pour le workflow « Catalogue e-phy » : Settings → Actions → General → « Allow GitHub Actions to create and approve pull requests » doit être coché, sinon la PR hebdomadaire ne peut pas s'ouvrir ; puis un premier lancement à la main (Actions → Catalogue e-phy → Run workflow) remplit le catalogue, vide dans le dépôt.

### Q49 — Combien de fermes au plus pour un même compte ? (posée le 2026-10-22, T61)

Question : PowerSync, le service de synchro, limite à 1 000 le nombre de « paramètres » calculés par connexion. Avec les règles actuelles (41 flux, un par table), un compte membre de **14 fermes au plus** se synchronise ; à 15, sa synchro est refusée, pour ce compte seulement. Une ferme comme la tienne en utilise une. La marge à 14 fermes est presque nulle : le prochain flux ajouté baissera le plafond à 13. Proposition : garder ce plafond pour l'instant (un maraîcher, ses associés et ses salariés ont une ou deux fermes) et, le jour où un conseiller ou une coopérative suit plus de fermes, regrouper les flux pour remonter la limite (environ 29 fermes). Préfères-tu qu'on traite ce regroupement dès maintenant ?

### À suivre

### Q50 — Serres : rappel après minuit, et largeur de tes tunnels (posée le 2026-10-22, T58 et T81)

1. **Rappel des serres ouvertes** (T58) : il s'affiche dans Aujourd'hui de 18 h à minuit. Après minuit, une serre restée ouverte n'est plus signalée. Faut-il le garder le matin, par exemple jusqu'à 10 h, sous la forme « Serre Manon 1 ouverte depuis hier 9 h » ?
2. **Largeur des tunnels** (T81, « Placer la serre ») : tes tunnels font-ils tous la même largeur et la même longueur ? Si oui, lesquelles ? Elles seront proposées par défaut (aujourd'hui, 30 m × 8 m).

Réponse au point 2 (2026-10-23) : « la taille type des tunnels, 40 mètres de long sur 9 m 60. Et j'ai des serres de plusieurs hectares divisées en zones associées chacune à une vanne d'irrigation, et chaque zone est divisée en planches. » Ticket T83 pour les tunnels ; les grandes serres, en Q54. Point 1 (rappel après minuit) : sans réponse.

### Q51 — L'usage réel a-t-il commencé, et qu'est-ce qui coince ? (posée le 2026-10-23, backlog vide)

Le backlog est vide depuis le 22 octobre au soir. Pour sortir de la phase 1, il faut que tu utilises l'appli chaque jour sur ta ferme pendant un mois (`docs/brief.md`), et depuis Q42 chacun de tes retours devient un ticket. Aucun retour n'est arrivé depuis T82.

1. Depuis quand utilises-tu l'appli chaque jour sur la ferme (appli-ferme.vercel.app) ? Ta ferme y est-elle construite (zones, planches, séries de la saison) ?
2. Quelles sont les **trois choses qui t'ont agacé ou ralenti** au champ ou au bureau ? Une phrase par chose suffit, à la voix si tu veux, même si c'est vague : la boucle en fera des tickets précis.
3. Y a-t-il un geste de tous les jours que tu fais encore ailleurs (carnet, tableur, Elzéard, tête) ? Lequel ?

Réponse (2026-10-23) : pas encore commencé. Théophane attend de pouvoir placer ses parcelles déjà dimensionnées. Voir Q54.

### Q52 — En attendant tes retours, que préparer ? (posée le 2026-10-23, backlog vide)

D'après la règle d'arrêt du brief, on ne passe pas à la phase 2 (voix et agent) tant que le critère de la phase 1 n'est pas atteint. Deux « évidences » de la phase 1 du brief ne sont pas encore faites :

- **Journal des modifications consultable** : qui a changé quoi et quand (série déplacée, récolte corrigée, planche supprimée), lisible par le gérant et annulable quand c'est possible. La base garde déjà ces changements, mais aucun écran ne les montre.
- **Sauvegardes** : la base de production est sur l'offre gratuite de Neon, dont la fenêtre de restauration est courte. Proposition : une sauvegarde automatique chaque nuit, chiffrée et gardée 30 jours hors de Neon, avec un essai de restauration vérifié en CI.

Proposition : ces deux tickets, dans cet ordre, pendant que tu fais tes premiers retours. Autres choix possibles : préparer le journal vocal (phase 2) maintenant, ou ne rien faire tant que tu n'as pas fait de retour. Qu'est-ce que tu préfères ?

### Q54 — Placer les planches déjà dimensionnées, et les grandes serres (posée le 2026-10-23, réponse à Q51)

Réponse de Théophane à Q51 : il n'a pas encore commencé l'usage quotidien : « j'attendais de pouvoir placer les parcelles déjà dimensionnées avant de vraiment commencer ». C'est donc le placement qui bloque la sortie de la phase 1.

Ce que fait l'appli aujourd'hui : une serre abrite **une seule zone**. Une zone peut avoir des sous-zones (`zone_parente_id`), mais elles ne se dessinent pas dans la serre. Les planches d'une zone qui n'ont pas de place se rangent toutes seules dans la serre, côte à côte, avec 30 cm d'écart, puis se déplacent une par une.

1. Qu'est-ce qui manque pour placer les planches déjà dimensionnées ? (a) Les vraies serres n'entrent pas dans le modèle (point 2). (b) Le rangement automatique ne suffit pas : il faut choisir la largeur du passe-pied, le sens des planches et l'ordre (P1 contre une paroi…), puis tout placer en un tap. (c) Autre chose.
2. Grandes serres de plusieurs hectares, découpées en zones (une vanne chacune), elles-mêmes découpées en planches. Proposition : la serre est un grand rectangle, chaque zone en est une **bande** et ses planches se rangent dans sa bande. Les zones traversent-elles la serre d'un bout à l'autre ? Sont-elles toutes de même taille ? Une zone correspond-elle à une ou plusieurs chapelles ? Exemple chiffré souhaité, du type « serre de 200 × 100 m, 8 zones de 25 m, 10 planches de 100 × 1,20 m par zone, 1,30 m d'entraxe ».

### Q53 — Épingler la version de Node (posée le 2026-10-23, journal du 22 octobre)

Le 22 octobre, la CI a pris toute seule une nouvelle version de Node 22, et un test de la règle « déjà fait » est devenu rouge sur `main` sans qu'aucun code ait changé. Proposition : fixer la version exacte (22.23.4) dans `.node-version`, et la monter à la main dans un ticket à part, testé avant de fusionner. D'accord ?

### Q55 — Plan de la ferme : simple et rationnel (posée le 2026-10-28, retour de Théophane)

Retour de Théophane (2026-10-28) : « c'est assez bizarre comment c'est fichu comme système, pas du tout intuitif ». Points relevés : tracer un contour à la main est bizarre ; on ne peut pas dupliquer ; la 3D des zones ne montre pas ce qu'on a fait ; rien n'est verrouillé (une serre déplacée sans le vouloir en naviguant) ; il faut passer par « Nouveau bâtiment », saisir longueur et largeur et glisser la serre par-dessus ses planches.

Précisions de Théophane : le tunnel Manon porte trois zones (Manon 1, 2, 3) ; la serre à légumes a 18 zones « en ligne de 6 ». Chapelles de 9,60 m de large, environ 40 m de long, « mais ça diffère de ferme en ferme ». Dans la grande serre : 6 chapelles ; dans la longueur, une zone de 40 m, une allée de 4,40 m, une deuxième zone, une allée de 4,40 m, une troisième zone. « Il faut qu'on arrive à faire quelque chose d'universel et simple. »

Décision : une serre est une **grille de chapelles × tronçons, avec des allées entre les tronçons**, une zone par case (Manon : 3 × 1 ; serre à légumes : 6 × 3). Chantier T87 (plan verrouillé), T88 (modèle de la grille), T89 (« Ajouter une serre ou un tunnel » en une fiche), T90 (dupliquer), T91 (3D fidèle au plan), T92 (nettoyage). Remplace Q54.

Reste à confirmer (seules les valeurs par défaut en dépendent, T89 avance sans) :
1. Dans une chapelle de 9,60 m, combien de planches, de quelle largeur, avec quel passe-pied, et de quelle longueur ? Proposé par défaut : 8 planches de 75 cm, passe-pied de 45 cm, longueur du tronçon moins 2 m, dans la longueur de la serre.
2. Un bouton « Modifier le plan » pour tout le plan suffit-il, ou faut-il en plus un cadenas par serre ?

### Q56 — 3D : une planche sans placement dans une zone placée (posée le 2026-10-30, relecture T91)

Depuis T91, la 3D ne montre que ce qui est placé, et les zones non placées sont listées dans « À placer ». Une planche qui n'a pas de placement à elle, dans une zone qui en a un, reste rangée automatiquement dans sa zone (comme depuis T28c). Proposé : on garde ce rangement automatique, plus pratique pour une parcelle dont on n'a pas encore placé chaque planche. Ou préfères-tu la cacher et la lister dans « À placer » ?

### Q57 — Plan : dupliquer une parcelle qui contient un tunnel, type d'abri d'une zone abritée (posée le 2026-10-30, relectures T90 et T92)

1. « Dupliquer » refuse aujourd'hui une zone qui contient un autre bâtiment (par exemple une parcelle avec un tunnel dedans). Faut-il copier aussi le tunnel et ses zones, ou garder ce refus ?
2. Quand on change le type d'une serre (tunnel ↔ chapelle) ou qu'on la passe en hangar, faut-il que la zone abritée suive toute seule (type d'abri mis à jour, ou zone détachée du hangar) ? Proposé : oui, dans un petit ticket.

### Q58 — Quel chantier après le plan ? (posée le 2026-10-31, backlog vide)

Le chantier « plan simple et rationnel » (T87 à T92) est terminé depuis le 30 octobre au soir et le backlog est vide : la boucle s'arrête jusqu'à ta réponse.

1. As-tu pu construire ta ferme avec « Ajouter » → « Serre ou tunnel » et « Dupliquer » ? Qu'est-ce qui coince encore ? Chaque retour devient un ticket.
2. Si rien ne coince : on prend les deux tickets proposés en Q52 (journal des modifications consultable, puis sauvegardes chaque nuit hors de Neon), et le petit ticket de Q57.2 (type d'abri qui suit la serre) ? Une réponse « oui » suffit.

### Q59 — Base de production : quota Neon dépassé (posée le 2026-11-22, migrations du 19 novembre)

Le workflow « Migrations de production » (run 77, 19 novembre, après la fusion du catalogue e-phy du 17/11) est **rouge** : la base répond « code 53000 : Your account or project has exceeded the quota. Upgrade your plan to increase limits. » Ce n'est ni une migration fautive (cette fusion n'en apportait aucune) ni le secret : la connexion arrive bien jusqu'à Neon, qui refuse. Les runs précédents (53 à 76) étaient verts. **L'appli en ligne risque de ne plus pouvoir lire ni écrire sur le serveur** tant que le quota est dépassé (les téléphones gardent leurs saisies hors ligne).

1. Dans la console Neon (projet de l'appli) : quel quota est dépassé (stockage, heures de calcul, transfert) ? Selon le cas, attendre la remise à zéro du mois, libérer de la place ou passer à l'offre payante.
2. Une fois réglé, relancer le dernier run de « Migrations de production » depuis l'onglet Actions (ou attendre la prochaine fusion) : il doit redevenir vert. La boucle ne relance jamais les migrations de production elle-même.
3. Veux-tu un ticket pour être prévenu plus tôt (alerte sur la place occupée et le temps de calcul Neon) ? « Oui » suffit.

### Q60 — Connexion par mot de passe : la suite (posée le 2026-12-13, backlog vide après T94)

T94 est en ligne : tu te connectes avec ton adresse et un mot de passe. Le backlog est vide, la boucle s'arrête jusqu'à ta réponse. Au passage, les « Migrations de production » sont de nouveau vertes depuis le 10 décembre : le quota Neon de Q59 semble réglé (dis-le si ce n'est pas toi qui l'as réglé).

1. As-tu pu te connecter et choisir ton mot de passe ? Qu'est-ce qui coince ?
2. Trois tickets possibles, tous critiques (sécurité), dans cet ordre : **a)** un salarié invité rejoint ta ferme avec un mot de passe (aujourd'hui il ne peut pas : l'invitation passait par le code par mail) ; **b)** mot de passe oublié ; **c)** un écran qui prévient quand une adresse inconnue va créer un compte neuf (faute de frappe). Sans mail, a) et b) demandent un moyen sûr de prouver qui on est. Ma proposition : **un lien d'invitation à usage unique, valable 7 jours**, que tu crées dans « Ferme » et envoies toi-même (SMS, WhatsApp) ; et pour l'oubli, **toi seul** (propriétaire) remets à zéro le mot de passe d'un salarié depuis « Ferme ». Ton propre oubli passe par moi (ticket à part si besoin). « Oui » suffit pour a), b) et c) ; dis lesquels sinon.
3. Q58.2 tient toujours (journal des modifications consultable, sauvegardes chaque nuit hors de Neon, type d'abri qui suit la serre) : à prendre après ?

### Q61 — « Jarvis » et irrigation en direct (posée le 2026-12-17, chantier « jumeau 2.0 »)

Le chantier est lancé (T100 à T104). Pour écrire T105 (dicter au champ) et T106 (irrigation en direct), il me faut :

1. **Modèle de langage** : je propose Claude (Anthropic), appelé par notre serveur, avec une clé que tu saisis toi-même dans Vercel. Coût estimé : quelques euros par mois pour un usage d'une ferme. D'accord ?
2. **Reconnaissance vocale** : celle du téléphone (gratuite, mais demande le réseau sur Android) ou un service payant plus fiable au champ ? Je propose celle du téléphone pour commencer.
3. **Rangs** : quand tu dis « en E1, rangs 1 et 2 cœur de pigeon », E1 est-elle une planche de 4 rangs (on crée une série qui occupe les rangs 1 et 2), ou chaque rang est-il déjà un emplacement à part dans ton plan ?
4. **Irrigation** : quelle application ou quel automate pilote tes 60 vannes (marque, nom) ? A-t-il une API, un export, ou un accès en ligne ? Sans ça, T106 ne peut pas avancer.

**Réponse (2026-12-17)** : 1. Pas l'API Claude : **DeepSeek**. 2. La reconnaissance vocale du téléphone pour le moment. 3. E1 est une zone de 4 planches ; tomate = un rang par planche, donc « rangs 1 et 2 » = planches 1 et 2 (écrit dans T105). 4. L'application qui pilote les 60 vannes est **la sienne**, avec un accès en ligne.

**Suite de 4 (ouverte)** : pour T106, il me faut son adresse ou son dépôt GitHub (je peux l'ajouter à la session si tu me donnes son nom), et ce qu'elle expose : l'état de chaque vanne (ouverte, fermée, depuis quand), le programme du jour, et comment on s'y connecte (clé, compte). Lecture seule de notre côté : la planification ne pilote jamais les vannes.

### Q62 — Serres : chapelles, planches, kiwis, images (posée le 2026-12-17)

1. **Serre à légumes** : combien de chapelles, de quelle largeur, et combien de planches par chapelle ? Tu dis « une chapelle, ça devrait faire 4 planches » ; le plan importé en met 8 par case (6 chapelles de 9,60 m × 3 tronçons, 144 planches). Lequel est juste ?
   **Réponse (2026-12-17)** : une chapelle = 6 planches de large ; une case = une zone (M1, E1, F1, M2…) ; 3 tronçons séparés par des allées de 4,40 m, soit une travée de poteaux ; E5 sert d'allée, 2 planches cultivées en général. Écrit dans T108 et T110. **Reste** : la largeur d'une planche et du passe-pied (9,60 m pour 6 planches).
2. **Serre à kiwis** : même question (chapelles, largeur), et la règle des rangs : un au milieu de chaque chapelle, un sur chaque ligne de poteaux intérieure, aucun sur les parois. Une option de rangement dans la fiche de la serre te va-t-elle (T109) ?
   **Constat du 2026-12-17 (fichier de plan importé)** : la serre à légumes y est faite de **3 bâtiments** F, M, E de 6 chapelles, avec une zone par chapelle (E1 à E6), **4 planches de 1,20 m** par chapelle, et 2 planches seulement en E4, M4, F4. Ce n'est donc pas « 8 planches par case » (chiffre d'une serre de test, erreur du chef). **Reste à confirmer** : 6 planches par chapelle (de quelle largeur ?) ou 4 ? Et l'allée de circulation est-elle la chapelle 4 ou la 5 ?
3. **Images des serres** (structure verte) : je ne les ai plus dans cette session. Peux-tu les renvoyer, ou dire où elles sont ?

**Décidé le même jour** : T106 : c'est l'application d'irrigation qui envoie l'état des vannes à Planifications, qui ne garde aucune clé capable de la piloter. T108 : la 3D dessine exactement le nombre de chapelles de la grille (elle en inventait une tous les 4 à 10 m).

## Questions ouvertes du brief

- Nom du produit.
- Cible de lancement : maraîchage diversifié seul, ou aussi hors-sol et serre dès le départ ?
- Fourchette de prix visée par ferme et par mois.

### Q63 — Qu'est-ce qui t'empêche d'utiliser l'appli chaque matin ? (posée le 2026-12-18)

La phase 1 se termine quand tu t'en sers chaque jour pendant un mois. Depuis le changement de méthode, la boucle a surtout produit du travail invisible (tu l'as dit le 18 décembre). Pour que les prochains tickets te servent, dis ce qui te bloque aujourd'hui : le placement des serres, le plan de culture, la saisie au champ, la vitesse, autre chose ? Même une liste en vrac suffit : la boucle en fera des tickets visibles, en tête du backlog.

### Q64 — Serre-module : retirer une serre qui a un historique d'ouvrants (posée le 2026-12-20)

Depuis T112c, une serre qui a déjà un historique « état d'abri » (ouvrants, bâche…) ne peut plus être retirée ni regroupée dans un module : sinon cet historique deviendrait invisible. Conséquence : si F, M ou E ont un historique, la serre à légumes ne se regroupe pas. Préfères-tu (a) garder ce refus, (b) autoriser le retrait en gardant l'historique consultable sur l'ancienne serre, ou (c) rattacher l'historique au module lors du regroupement ? Et (question de T112c) un équipier doit-il pouvoir déplacer une zone sans chapelles d'une serre à une autre ? Aujourd'hui le serveur l'accepte et le téléphone le réserve au gérant.

### Q65 — Arrosage en 3D : heure de début d'un apport (posée le 2026-12-21)

Depuis T103, une vanne s'allume dans la 3D pendant un apport. Comme la saisie d'un apport n'a pas d'heure de début, l'appli prend l'heure à laquelle tu l'as saisi. Si tu saisis après avoir arrosé, la vanne s'allume au mauvais moment (ou pas du tout). Veux-tu (a) garder ça, (b) un champ « commencé à » dans la saisie d'apport (prérempli avec l'heure actuelle), ou (c) attendre l'irrigation en direct (T106) ?

### Q66 — La ferme s'anime : d'où viennent les chiffres du magasin ? (posée le 2026-12-21)

Pour T118 (tracteurs et voitures dans la 3D) : (1) les voitures « selon le chiffre d'affaires et le nombre de clients » demandent ces chiffres, que l'appli n'a pas. D'où viendraient-ils : ta caisse (laquelle ?), un tableur importé, une saisie du soir ? (2) Les tracteurs : simple décor qui circule sur les chemins, ou les vrais travaux du jour (un tracteur va vers la planche à travailler) ? (3) D'accord pour que tout s'arrête après 10 s sans toucher l'écran et en qualité « Champ », pour la batterie au champ ?

Réponse (2026-12-21) : « magasin plus tard, tu mettras des aléatoires pour le moment en circulation. C'est de l'artifice pour le moment. La nuit, il faut des éclairages. » Point (3) sans réponse : la boucle garde la pause après 10 s sans geste, et l'animation reste aussi en qualité « Champ ».

### Q67 — Tes arbres, bassins et cours : le fichier de plan (posée le 2026-12-22)

L'appli sait maintenant importer les arbres, les bassins et les cours (T111). Le relevé de ta ferme (171 arbres, 3 bassins, 3 cours) a été fait dans une autre conversation : la boucle n'a pas ce fichier. Peux-tu demander là-bas un fichier au format de `docs/plan-prepare.md`, avec les clés `arbres` et `surfaces`, puis l'importer (« Ajouter → Importer un plan ») ? Garde les bâtiments dans le fichier : l'import s'en sert pour se caler, sans rien recréer.

### Q68 — Hangars, station Nero, position de l'équipe (posée le 2026-12-24)

1. **Hangars et séchoirs (T147)** : la photo où ils sont encadrés n'est pas arrivée. Peux-tu la renvoyer, en disant lequel est lequel, la hauteur, et les côtés ouverts ? Elle ne sera pas mise dans le dépôt, qui est public.
2. **Nero (T106)** : c'est la station qui pilote l'irrigation. Sa marque et son modèle, ou le lien vers la documentation de son API ? Reste vrai par défaut : la station ou ton application envoie, Planifications ne pilote aucune vanne. Ni clé ni mot de passe ici.
3. **Position de l'équipe (T150)** : d'accord pour un point en direct pendant le travail seulement, que le salarié peut couper, sans trajet gardé, et après les avoir informés ? Une appli web ne connaît la position que lorsqu'elle est ouverte.

**Réponse au point 3 (2026-12-24)** : oui ; l'équipe, c'est aussi Théophane, son frère et son père, et chacun le saura en utilisant l'application. Points 1 et 2 ouverts (il cherche la photo).

### Q69 — Combien de temps prennent tes travaux ? (posée le 2026-12-25, T170)

Pour voir les heures des semaines à venir, il faut des durées. Des ordres de grandeur suffisent, par planche de 30 m ou par 100 m : préparer une planche, poser un paillage, planter, semer, désherber ou biner, palisser et ébourgeonner, récolter une caisse, arracher. Sans réponse, l'appli montrera le nombre de travaux, jamais un total d'heures inventé.

### Q70 — Tes photos dans l'appli (posée le 2026-12-25, T173)

1. À quoi serviraient-elles d'abord : suivre une culture de semaine en semaine, noter un problème (maladie, ravageur), ou montrer un travail aux salariés ?
2. Qui les voit : toute l'équipe, ou seulement toi pour certaines ?
3. Il faudra un espace de stockage en Europe, peut-être payant selon le volume. Je chiffrerai avant de commencer ; d'accord sur le principe ?

**Réponse au point 1 (2026-12-25)** : d'abord pour distinguer les variétés d'un coup d'œil. Points 2 et 3 ouverts.

### Q71 — Registre des traitements : surface inconnue dans le fichier CSV (posée le 2026-12-31, T188)

Quand une culture n'a pas de planche, la surface traitée peut rester inconnue. L'écran le dit, mais le fichier CSV écrit « 0 », qu'un contrôleur peut lire comme un vrai zéro. Je propose une **case vide** à la place. D'accord ?

Réponse (2027-01-01) : d'accord, case vide. Fait par T192.

### Q72 — L'agent qui lit les échecs de la CI (posée le 2026-12-31)

`lecteur-ci` est le seul agent autorisé à lire les journaux de la CI, mais les outils GitHub dont il se sert n'existent plus dans les sessions de la boucle. Je propose de lui donner la commande `gh`, limitée à la lecture. Le chef d'équipe ne lirait toujours pas les journaux lui-même. D'accord ?

Réponse (2027-01-01) : d'accord, en lecture seule. Fait par T192.
