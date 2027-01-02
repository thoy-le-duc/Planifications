/**
 * Liste blanche de l'export (T15) : chaque table et chaque colonne qui sort de la base locale,
 * avec son type d'export et sa description en français (LISEZMOI.txt).
 *
 * Ce sont les tables du schéma local de @planif/sync (`TABLES_LOCALES` + `id`), sans
 * `refus_synchro` : packages/sync/src/export.test.ts vérifie l'accord. Une colonne ajoutée à la
 * base n'entre dans l'export qu'en l'ajoutant ici, avec sa description.
 */

export type TypeExport = 'texte' | 'entier' | 'reel' | 'booleen' | 'date' | 'instant' | 'json';

export interface DescriptionColonne {
  readonly type: TypeExport;
  /** En français, pour LISEZMOI.txt. */
  readonly description: string;
}

export interface DescriptionTable {
  /** En français, pour LISEZMOI.txt. */
  readonly description: string;
  /** Table de la bibliothèque : les lignes à `ferme_id` nul vont dans `bibliotheque/`. */
  readonly bibliotheque: boolean;
  /** Colonnes exportées, dans l'ordre des CSV ; `id` en premier. */
  readonly colonnes: Readonly<Record<string, DescriptionColonne>>;
}

const texte = (description: string): DescriptionColonne => ({ type: 'texte', description });
const entier = (description: string): DescriptionColonne => ({ type: 'entier', description });
const reel = (description: string): DescriptionColonne => ({ type: 'reel', description });
const booleen = (description: string): DescriptionColonne => ({ type: 'booleen', description });
const date = (description: string): DescriptionColonne => ({ type: 'date', description });
const instant = (description: string): DescriptionColonne => ({ type: 'instant', description });
const json = (description: string): DescriptionColonne => ({ type: 'json', description });

/**
 * Construit dans une fonction marquée pure : tant que rien ne lit la liste, le bundler la retire
 * du JavaScript de démarrage (l'appli importe @planif/core dès l'ouverture).
 */
export const TABLES_EXPORTEES: Readonly<Record<string, DescriptionTable>> = /* @__PURE__ */ (() => {
  const ID = texte('identifiant unique de la ligne (UUID)');
  const FERME_ID = texte('identifiant de la ferme (vide dans bibliotheque/ : fiche de référence commune)');
  const CREE_LE = instant('date et heure de création de la ligne (UTC)');
  const MODIFIE_LE = instant('date et heure de la dernière modification (UTC)');
  const SUPPRIME_LE = instant('date et heure de suppression (UTC) ; vide si la ligne est active');
  const HORODATAGE = { cree_le: CREE_LE, modifie_le: MODIFIE_LE, supprime_le: SUPPRIME_LE } as const;

  function table(description: string, colonnes: Readonly<Record<string, DescriptionColonne>>, bibliotheque = false): DescriptionTable {
    return { description, bibliotheque, colonnes: { id: ID, ...colonnes } };
  }

  return {
    arbre: table('Arbres de la ferme : haies, bois, vergers et arbres isolés dessinés sur le plan.', {
      ferme_id: FERME_ID,
      x_m: reel('position en mètres vers l’est dans le repère local de la ferme (depuis ferme.origine_plan)'),
      y_m: reel('position en mètres vers le nord dans le repère local de la ferme (depuis ferme.origine_plan)'),
      rayon_m: reel('rayon de la couronne en mètres'),
      hauteur_m: reel('hauteur en mètres'),
      sorte: texte('sorte d’arbre : feuillu, conifere, fruitier, noyer ou arbuste'),
      groupe: texte('groupe de l’arbre, par exemple le nom d’une haie (facultatif)'),
      ...HORODATAGE,
    }),
    article_stock: table('Articles de stock : ce qui se compte en chambre froide ou au magasin.', {
      ferme_id: FERME_ID,
      espece_id: texte('espèce de l’article (voir espece.csv)'),
      variete_id: texte('variété de l’article, facultative (voir variete.csv)'),
      unite: texte('unité de comptage : kg, botte, pièce, barquette…'),
      categorie: texte('catégorie commerciale de l’article (facultative)'),
      ...HORODATAGE,
    }),
    assolement: table('Assolement enregistré : ce qui était prévu ou cultivé sur une zone ou un emplacement pour une saison.', {
      ferme_id: FERME_ID,
      saison_id: texte('saison concernée (voir saison.csv)'),
      zone_id: texte('zone concernée, si la cible est une zone (voir zone.csv)'),
      emplacement_id: texte('emplacement concerné, si la cible est une planche ou un rang (voir emplacement.csv)'),
      famille_id: texte('famille botanique cultivée (voir famille.csv)'),
      espece_id: texte('espèce cultivée (voir espece.csv)'),
      nature: texte('nature de l’enregistrement : prévu, passé saisi ou passé importé'),
      source_import: texte('origine de l’import pour un assolement passé importé'),
      ...HORODATAGE,
    }),
    attribution: table('Travaux du jour attribués à une personne de l’équipe (consignes par ouvrier).', {
      ferme_id: FERME_ID,
      personne_id: texte('personne à qui le travail est attribué (voir personne.csv)'),
      cle_tache: texte('travail du jour attribué : culture (série ou campagne) et étape, ou travail prévu et sa date'),
      ...HORODATAGE,
    }),
    batiment: table('Bâtiments de la ferme (serres, hangar, local, chambre froide, magasin) : rectangles placés dans le repère local de la ferme.', {
      ferme_id: FERME_ID,
      nom: texte('nom du bâtiment'),
      type: texte('type de bâtiment : serre_tunnel (tunnel), serre_chapelle, hangar, local, chambre_froide (chambre froide), magasin, autre'),
      longueur_m: reel('longueur en mètres (côté qui donne l’orientation)'),
      largeur_m: reel('largeur en mètres'),
      hauteur_m: reel('hauteur en mètres'),
      centre_x_m: reel('position du centre vers l’est, en mètres depuis l’origine du plan (ferme.origine_plan)'),
      centre_y_m: reel('position du centre vers le nord, en mètres depuis l’origine du plan (ferme.origine_plan)'),
      orientation_deg: reel('orientation de la longueur, en degrés dans le sens horaire depuis le nord (0 à 360)'),
      zone_id: texte('zone de culture abritée par le bâtiment, s’il y en a une (voir zone.csv)'),
      nb_chapelles: entier('nombre de chapelles de la serre, dans la largeur (1 à 100) ; vide : une chapelle par sous-zone'),
      nb_troncons: entier('nombre de tronçons de la serre, dans la longueur (1 à 50) ; vide : un seul tronçon'),
      largeur_allee_m: reel('largeur des allées entre deux tronçons, en mètres ; les dimensions d’une case (chapelle × tronçon) se déduisent de la longueur et de la largeur du bâtiment'),
      grille_detail: json('forme détaillée d’une serre aux tronçons inégaux ou aux chapelles absentes, en mètres : troncons_m (longueur de chaque tronçon), allees_m (largeur de chaque allée ; largeur_allee_m en est la moyenne), exceptions (chapelles absentes, de longueur 0, ou raccourcies, comptées de 1, debut_m depuis le début du tronçon) ; vide : grille simple'),
      couverture: texte('couverture : bache, verre ou verre_solaire (verre et panneaux solaires) pour une serre ; tuile, tole_rouge, tole_grise ou solaire (panneaux solaires) pour un autre bâtiment ; vide : non précisée'),
      ...HORODATAGE,
    }),
    campagne: table('Campagnes annuelles des plantations pérennes : récoltes et rendement prévus de l’année.', {
      ferme_id: FERME_ID,
      plantation_id: texte('plantation pérenne concernée (voir plantation.csv)'),
      annee: entier('année de la campagne'),
      debut_recolte_prevu: date('début de récolte prévu (AAAA-MM-JJ)'),
      fin_recolte_prevue: date('fin de récolte prévue (AAAA-MM-JJ)'),
      rendement_prevu: json('rendement prévu de l’année (quantité et unité, en JSON)'),
      ...HORODATAGE,
    }),
    chemin: table('Chemins de la ferme : lignes tracées point par point sur le plan, avec leur largeur.', {
      ferme_id: FERME_ID,
      nom: texte('nom du chemin (facultatif)'),
      points: json('tracé du chemin : liste JSON de points {x, y} en mètres dans le repère local de la ferme (x vers l’est, y vers le nord depuis ferme.origine_plan)'),
      largeur_m: reel('largeur du chemin en mètres'),
      nature: texte('nature : route (voie publique goudronnée), chemin (chemin de la ferme, on y roule) ou piste (passage à pied ou au tracteur) ; vide : chemin'),
      ...HORODATAGE,
    }),
    emplacement: table('Emplacements de culture : planches, rangs et gouttières de chaque zone.', {
      ferme_id: FERME_ID,
      zone_id: texte('zone qui contient l’emplacement (voir zone.csv)'),
      code: texte('code court unique dans la ferme, par exemple T2-P03'),
      sorte: texte('sorte d’emplacement : planche, rang ou gouttière'),
      longueur_m: reel('longueur en mètres'),
      largeur_m: reel('largeur en mètres'),
      nombre_places: entier('ancien nombre de places d’une gouttière, avant les pains (lecture seule)'),
      nombre_pains: entier('nombre de pains, sacs ou pots d’une gouttière (hors-sol) ; vide pour une planche ou un rang'),
      actif_du: date('premier jour d’utilisation (AAAA-MM-JJ)'),
      actif_au: date('dernier jour d’utilisation (AAAA-MM-JJ) ; vide si toujours en service'),
      remplace: json('identifiants des anciens emplacements que celui-ci remplace (liste JSON)'),
      placement_x_m: reel('position du centre dans le repère de sa zone, en mètres (axe de la largeur) ; vide si rangé automatiquement'),
      placement_y_m: reel('position du centre dans le repère de sa zone, en mètres (axe de la longueur) ; vide si rangé automatiquement'),
      orientation_deg: reel('orientation dans le repère de sa zone, en degrés dans le sens horaire (0 à 360) ; vide si rangé automatiquement'),
      ...HORODATAGE,
    }),
    espece: table(
      'Espèces cultivées : légumes, fruits, fleurs, aromatiques, engrais verts.',
      {
        ferme_id: FERME_ID,
        famille_id: texte('famille botanique de l’espèce (voir famille.csv)'),
        nom: texte('nom de l’espèce'),
        categorie: texte('catégorie : légume, petit fruit, fruit, fleur, aromatique, engrais vert'),
        perenne: booleen('culture pérenne : oui ou non'),
        unite_recolte: texte('unité de récolte par défaut : kg, botte, pièce, barquette'),
        delai_retour_minimal_ans: entier('délai minimal avant de revenir sur la même parcelle, en années (remplace celui de la famille)'),
        delai_retour_conseille_ans: entier('délai conseillé avant de revenir sur la même parcelle, en années (remplace celui de la famille)'),
        profil_croissance: json(
          'profil de croissance réglé par la ferme, en JSON : forme de la plante, hauteur maximale (m), durée de croissance, allure, fin de cycle, cycle annuel des pérennes ; vide : profil par défaut de l’espèce',
        ),
        ...HORODATAGE,
      },
      true,
    ),
    evenement: table('Journal de terrain : tout ce qui a été fait ou observé (réalisés, récoltes, interventions, irrigations, traitements, observations, état des serres).', {
      ferme_id: FERME_ID,
      type: texte('type d’événement : réalisé, récolte, intervention, irrigation, traitement, observation, état des serres (etat_abri : ouvrants, portes, chauffage ou voile)'),
      date: date('jour de l’événement (AAAA-MM-JJ)'),
      horodatage: instant('date et heure de la saisie (UTC)'),
      auteur_id: texte('personne qui a saisi l’événement (voir utilisateur.csv)'),
      source: texte('origine de la saisie : tap, voix, agent, photo, import'),
      serie_id: texte('série concernée (voir serie.csv)'),
      campagne_id: texte('campagne concernée (voir campagne.csv)'),
      emplacement_ids: json('emplacements concernés (liste JSON d’identifiants, voir emplacement.csv)'),
      note: texte('note libre'),
      photos: json('photos jointes (liste JSON)'),
      remplace_sorte: texte('si l’événement en corrige ou en annule un autre : correction ou annulation'),
      remplace_evenement_id: texte('événement corrigé ou annulé par celui-ci'),
      detail: json('détails propres au type (quantité récoltée, produit, dose, durée ; pour l’état des serres : zone, équipement et état, ouvert ou fermé…), en JSON'),
      cree_le: CREE_LE,
      origine_id: texte('premier événement de la chaîne de corrections (lui-même s’il ne corrige ni n’annule rien)'),
    }),
    famille: table(
      'Familles botaniques, pour les règles de rotation.',
      {
        ferme_id: FERME_ID,
        nom: texte('nom de la famille botanique'),
        delai_retour_minimal_ans: entier('délai minimal avant de revenir sur la même parcelle, en années'),
        delai_retour_conseille_ans: entier('délai conseillé avant de revenir sur la même parcelle, en années'),
        ...HORODATAGE,
      },
      true,
    ),
    ferme: table('La ferme exportée.', {
      nom: texte('nom de la ferme'),
      fuseau_horaire: texte('fuseau horaire de la ferme, par exemple Europe/Paris'),
      position: json('position géographique de la ferme (pour la météo), en JSON'),
      origine_plan: json('origine du plan de la ferme (latitude, longitude), en JSON : point (0, 0) des positions en mètres'),
      unites: json('unités préférées de la ferme, en JSON'),
      zone_vulnerable_nitrates: booleen('exploitation en zone vulnérable nitrates : oui ou non (plan prévisionnel et plafond de 170 kg N/ha d’azote organique dans le cahier de fertilisation)'),
      ...HORODATAGE,
    }),
    itineraire: table(
      'Itinéraires techniques : comment conduire une espèce ou une variété (durées, densités, rendements).',
      {
        ferme_id: FERME_ID,
        espece_id: texte('espèce concernée (voir espece.csv)'),
        variete_id: texte('variété concernée, facultative (voir variete.csv)'),
        nom: texte('nom de l’itinéraire'),
        mode: texte('mode de mise en place : semis direct, plant maison, plant acheté'),
        parametres: json('paramètres de l’itinéraire (durées, densité, pertes, rendement), en JSON'),
        ...HORODATAGE,
      },
      true,
    ),
    lieu_rangement: table('Lieux de rangement des outils : un bâtiment ou un point du plan (son nom est celui du bâtiment ou du point).', {
      ferme_id: FERME_ID,
      batiment_id: texte('bâtiment qui sert de lieu de rangement, vide si c’est un point du plan (voir batiment.csv)'),
      point_plan_id: texte('point du plan qui sert de lieu de rangement, vide si c’est un bâtiment (voir point_plan.csv)'),
      ...HORODATAGE,
    }),
    membre: table('Membres de la ferme et leur rôle.', {
      utilisateur_id: texte('personne membre (voir utilisateur.csv)'),
      ferme_id: FERME_ID,
      role: texte('rôle dans la ferme'),
      ...HORODATAGE,
      etat: texte('état de l’adhésion : invité, actif…'),
      invite_par: texte('personne qui a envoyé l’invitation (voir utilisateur.csv)'),
      invite_le: instant('date et heure de l’invitation (UTC)'),
    }),
    modification: table('Historique des modifications : qui a changé quoi, et quand.', {
      ferme_id: FERME_ID,
      nom_table: texte('table modifiée'),
      ligne_id: texte('identifiant de la ligne modifiée'),
      auteur_id: texte('auteur de la modification (voir utilisateur.csv)'),
      horodatage: instant('date et heure de la modification (UTC)'),
      operation: texte('opération : création, modification ou suppression'),
      avant: json('valeurs avant la modification, en JSON'),
      apres: json('valeurs après la modification, en JSON'),
      proposition_id: texte('proposition validée à l’origine du changement (voir proposition.csv)'),
      ...HORODATAGE,
    }),
    mouvement_produit_phyto: table('Stock de produits de traitement : achats, pertes, comptages et annulations. Le reste se calcule en retirant les traitements du registre.', {
      ferme_id: FERME_ID,
      produit_phyto_id: texte('produit concerné (voir produit_phyto.csv)'),
      date: date('jour du mouvement (AAAA-MM-JJ)'),
      quantite: reel('quantité : positive pour un achat, négative pour une perte, quantité comptée pour un inventaire, 0 pour une annulation'),
      unite: texte('unité de la quantité : L ou kg'),
      motif: texte('motif : achat, perte, inventaire (le calcul repart de la quantité comptée) ou annulation'),
      mouvement_annule_id: texte('pour une annulation, le mouvement annulé (même fichier)'),
      numero_lot: texte('numéro de lot, facultatif'),
      note: texte('note, facultative'),
      cree_le: instant('date et heure de la saisie sur le téléphone (UTC)'),
    }),
    mouvement_stock: table('Mouvements de stock : entrées et sorties de chaque article.', {
      ferme_id: FERME_ID,
      article_stock_id: texte('article concerné (voir article_stock.csv)'),
      date: date('jour du mouvement (AAAA-MM-JJ)'),
      quantite: reel('quantité, positive pour une entrée, négative pour une sortie'),
      motif: texte('motif : récolte, vente, perte, ajustement'),
      recolte_id: texte('récolte à l’origine de l’entrée (voir evenement.csv)'),
      cree_le: CREE_LE,
    }),
    occupation: table('Occupations des emplacements : quelle série ou plantation occupe quelle planche, et quand.', {
      ferme_id: FERME_ID,
      emplacement_id: texte('emplacement occupé (voir emplacement.csv)'),
      serie_id: texte('série qui occupe l’emplacement (voir serie.csv)'),
      plantation_id: texte('plantation pérenne qui occupe l’emplacement (voir plantation.csv)'),
      evenement_id: texte('événement à l’origine de l’occupation (voir evenement.csv)'),
      longueur_m: reel('longueur occupée en mètres'),
      nombre_places: entier('nombre de places occupées'),
      position_m: reel('position sur la planche en mètres depuis son début (facultative)'),
      prevu_du: date('début d’occupation prévu (AAAA-MM-JJ) ; l’année seule (AAAA) pour une plantation dont elle seule est connue'),
      prevu_au: date('fin d’occupation prévue (AAAA-MM-JJ)'),
      reel_du: date('début d’occupation réel (AAAA-MM-JJ) ; pour une série, calculé d’après les saisies, parfois estimé (la preuve est dans evenement.csv) ; l’année seule (AAAA) pour une plantation dont elle seule est connue'),
      reel_au: date('fin d’occupation réelle (AAAA-MM-JJ) ; pour une série, le jour de l’arrachage noté, calculé d’après les saisies'),
      ...HORODATAGE,
    }),
    outil: table('Outils de la ferme et leur lieu de rangement (« Grelinette — hangar, mur nord »).', {
      ferme_id: FERME_ID,
      nom: texte('nom de l’outil, tel que les travaux prévus le désignent'),
      lieu_rangement_id: texte('lieu où l’outil est rangé (voir lieu_rangement.csv)'),
      place_rangement_id: texte('place dans ce lieu, facultative (voir place_rangement.csv)'),
      ...HORODATAGE,
    }),
    personne: table('Équipe de la ferme : une personne par ligne, avec ou sans compte.', {
      ferme_id: FERME_ID,
      prenom: texte('prénom affiché'),
      membre_id: texte('compte de la personne dans la ferme, vide pour un ouvrier sans compte (voir membre.csv)'),
      ...HORODATAGE,
    }),
    place_rangement: table('Places nommées à l’intérieur d’un lieu de rangement (« mur nord », « étagère 2 »).', {
      ferme_id: FERME_ID,
      lieu_rangement_id: texte('lieu de rangement qui contient la place (voir lieu_rangement.csv)'),
      nom: texte('nom de la place'),
      ...HORODATAGE,
    }),
    plantation: table('Plantations pérennes : kiwis, asperges, pivoines, fraisiers conservés plusieurs années.', {
      ferme_id: FERME_ID,
      espece_id: texte('espèce plantée (voir espece.csv)'),
      variete_id: texte('variété plantée (voir variete.csv)'),
      date_plantation: date('jour de plantation (AAAA-MM-JJ), ou l’année (AAAA) quand elle seule est connue'),
      precision_date: texte('précision de la date de plantation : jour ou annee (l’année seule est connue) ; vide : jour'),
      nombre_plants: entier('nombre de plants (vide s’il n’est pas connu)'),
      date_arrachage: date('jour d’arrachage (AAAA-MM-JJ) ; vide tant que la plantation est en place'),
      ...HORODATAGE,
    }),
    point_plan: table('Points du plan de la ferme : points d’eau et autres repères nommés.', {
      ferme_id: FERME_ID,
      nom: texte('nom du point'),
      sorte: texte('sorte de point : point_eau (point d’eau) ou repere (autre repère nommé)'),
      x_m: reel('position vers l’est, en mètres depuis l’origine du plan de la ferme (ferme.origine_plan)'),
      y_m: reel('position vers le nord, en mètres depuis l’origine du plan de la ferme (ferme.origine_plan)'),
      ...HORODATAGE,
    }),
    produit_fertilisant: table('Produits fertilisants de la ferme (compost, fumier, engrais) et leur composition, pour le cahier de fertilisation.', {
      ferme_id: FERME_ID,
      nom: texte('nom du produit'),
      forme: texte('forme du produit : solide ou liquide'),
      unite: texte('unité dans laquelle le produit se compte : kg, t, L ou m3'),
      teneur_n: reel('teneur en azote N, en % (vide si inconnue)'),
      teneur_p2o5: reel('teneur en phosphore P2O5, en % (vide si inconnue)'),
      teneur_k2o: reel('teneur en potasse K2O, en % (vide si inconnue)'),
      organique: booleen('azote d’origine organique : oui ou non'),
      utilisable_en_bio: booleen('utilisable en agriculture biologique : oui ou non'),
      source: texte('source des teneurs (document, date, analyse)'),
      densite_kg_par_l: reel('densité d’un produit liquide, en kg par litre, de 0,5 à 2,5 (vide si non renseignée : 1 kg/L supposé pour un volume en L ou m3)'),
      ...HORODATAGE,
    }),
    produit_phyto: table(
      'Produits phytosanitaires, pour le registre des traitements.',
      {
        ferme_id: FERME_ID,
        nom_commercial: texte('nom commercial du produit'),
        numero_amm: texte('numéro d’autorisation de mise sur le marché (AMM)'),
        substance_active: texte('substance active du produit'),
        delai_avant_recolte_jours: entier('délai avant récolte, en jours'),
        utilisable_en_bio: booleen('utilisable en agriculture biologique : oui ou non'),
        dose_maximale: json('dose maximale autorisée (valeur et unité), en JSON'),
        ...HORODATAGE,
      },
      true,
    ),
    proposition: table('Propositions de l’assistant (voix, agent, photo) et la décision prise.', {
      ferme_id: FERME_ID,
      source: texte('origine de la proposition : voix, agent, photo…'),
      auteur_id: texte('personne à l’origine de la proposition (voir utilisateur.csv)'),
      statut: texte('statut : en attente, validée ou refusée'),
      decide_le: instant('date et heure de la décision (UTC)'),
      changements: json('changements proposés, en JSON'),
      ...HORODATAGE,
    }),
    recette_fertirrigation: table('Recettes de fertirrigation de la ferme (solution nutritive passée par les vannes), pour le cahier de fertilisation.', {
      ferme_id: FERME_ID,
      nom: texte('nom de la recette, par exemple Fraise floraison'),
      taux_injection: reel('taux d’injection de la solution mère dans l’eau, en % ; vide si les quantités sont par m³ d’eau'),
      engrais: json('engrais de la recette (produit, voir produit_fertilisant.csv, et quantité en kg ou L pour 1 000 L de solution mère, ou par m³ d’eau sans taux), en JSON'),
      ec_cible: reel('conductivité visée, en mS/cm (vide si non précisée)'),
      ph_cible: reel('pH visé (vide si non précisé)'),
      ...HORODATAGE,
    }),
    saison: table('Saisons de culture.', {
      ferme_id: FERME_ID,
      nom: texte('nom de la saison, par exemple 2027'),
      debut: date('premier jour de la saison (AAAA-MM-JJ)'),
      fin: date('dernier jour de la saison (AAAA-MM-JJ)'),
      ...HORODATAGE,
    }),
    secteur_emplacement: table('Emplacements arrosés par chaque secteur d’irrigation, avec leurs dates.', {
      ferme_id: FERME_ID,
      secteur_irrigation_id: texte('secteur d’irrigation (voir secteur_irrigation.csv)'),
      emplacement_id: texte('emplacement arrosé (voir emplacement.csv)'),
      du: date('premier jour du rattachement (AAAA-MM-JJ)'),
      au: date('dernier jour du rattachement (AAAA-MM-JJ) ; vide si toujours en cours'),
      ...HORODATAGE,
    }),
    secteur_irrigation: table('Secteurs d’irrigation : une ligne par vanne.', {
      ferme_id: FERME_ID,
      numero_vanne: entier('numéro de la vanne'),
      nom: texte('nom du secteur'),
      debit_litres_heure: reel('débit en litres par heure (facultatif)'),
      adresse_modbus: entier('adresse Modbus de la vanne (facultative)'),
      placement_x_m: reel('position de la vanne sur le plan, vers l’est depuis le point de départ du plan, en mètres ; vide si la vanne est en tête de sa première planche'),
      placement_y_m: reel('position de la vanne sur le plan, vers le nord depuis le point de départ du plan, en mètres ; vide si la vanne est en tête de sa première planche'),
      ...HORODATAGE,
    }),
    serie: table('Séries de culture planifiées : espèce, dates prévues, longueur ou nombre de plants.', {
      ferme_id: FERME_ID,
      saison_id: texte('saison de la mise en place (voir saison.csv)'),
      espece_id: texte('espèce cultivée (voir espece.csv)'),
      variete_id: texte('variété cultivée (voir variete.csv)'),
      itineraire_id: texte('itinéraire technique suivi (voir itineraire.csv)'),
      parametres: json('paramètres de l’itinéraire figés à la création de la série, en JSON'),
      ancre_type: texte('date de référence de la série : semis, plantation ou début de récolte'),
      ancre_date: date('date de référence de la série (AAAA-MM-JJ)'),
      prevu_semis_pepiniere: date('semis en pépinière prévu (AAAA-MM-JJ)'),
      prevu_mise_en_place: date('mise en place prévue (AAAA-MM-JJ)'),
      prevu_debut_recolte: date('début de récolte prévu (AAAA-MM-JJ)'),
      prevu_fin_recolte: date('fin de récolte prévue (AAAA-MM-JJ)'),
      longueur_m: reel('longueur totale en mètres'),
      nombre_plants: entier('nombre de plants'),
      statut: texte('statut de la série : prévue, en cours, terminée…'),
      // Texte JSON tel que le téléphone le garde (règle de type par nom de colonne de T15).
      rotation_acceptee: texte('alerte rouge de rotation acceptée, en JSON : famille en cause, délai de retour (ans), instant de la décision'),
      ...HORODATAGE,
    }),
    // Les types de la ferme seulement : la liste de départ (ferme_id nul) est celle du logiciel,
    // la même pour toutes les fermes, et les travaux exportés portent le libellé en clair.
    surface_plan: table('Bassins et cours de la ferme, dessinés sur le plan (ce ne sont pas des zones de culture).', {
      ferme_id: FERME_ID,
      genre: texte('genre de surface : bassin ou cour'),
      nom: texte('nom du bassin ou de la cour'),
      contour: json('contour : liste JSON de points {x, y} en mètres dans le repère local de la ferme (x vers l’est, y vers le nord depuis ferme.origine_plan)'),
      ...HORODATAGE,
    }),
    type_intervention: table('Types d’intervention créés par la ferme, en plus de la liste de départ du logiciel (travail du sol, couverture, fertilisation, amendement, entretien).', {
      ferme_id: FERME_ID,
      categorie: texte('catégorie : travail du sol, couverture, fertilisation, amendement, entretien'),
      libelle: texte('libellé du type, recopié dans les travaux prévus et les interventions'),
      masque: entier('1 si le type est masqué des listes de choix (il reste valable dans les travaux qui l’utilisent), 0 sinon'),
      ...HORODATAGE,
    }),
    utilisateur: table('Personnes membres de la ferme (sans adresse e-mail).', {
      nom: texte('nom de la personne'),
      ...HORODATAGE,
    }),
    variete: table(
      'Variétés de chaque espèce.',
      {
        ferme_id: FERME_ID,
        espece_id: texte('espèce de la variété (voir espece.csv)'),
        nom: texte('nom de la variété'),
        fournisseur: texte('fournisseur des semences ou des plants'),
        poids_mille_graines_g: reel('poids de mille graines, en grammes'),
        taux_germination: entier('taux de germination, en pourcentage'),
        ...HORODATAGE,
      },
      true,
    ),
    zone: table('Zones de la ferme : tunnels, serres, îlots, verger.', {
      ferme_id: FERME_ID,
      nom: texte('nom de la zone'),
      zone_parente_id: texte('zone qui contient celle-ci, facultative (voir zone.csv)'),
      type_abri: texte('type d’abri : plein champ, tunnel, serre, hors-sol'),
      surface_m2: reel('surface en mètres carrés'),
      contour: json('contour de la zone, en JSON : liste de sommets {x, y} en mètres depuis l’origine du plan (x vers l’est, y vers le nord) ; vide si la zone n’est pas placée ou si un bâtiment l’abrite'),
      equipements_abri: json(
        'équipements de l’abri dont l’état se note au journal, en JSON : liste parmi ouvrants_lateraux, ouvrants_faitage, portes, chauffage, voile ; vide : la liste par défaut du type d’abri (serre : les cinq ; tunnel et hors-sol : ouvrants latéraux, portes, voile ; plein champ : aucun)',
      ),
      chapelle_debut: entier('première chapelle de la zone dans la serre qui abrite sa zone parente (serre-module), comptée de 1 ; vide : rangée dans l’ordre des noms'),
      chapelle_fin: entier('dernière chapelle de la zone dans cette serre, de chapelle_debut à 100 ; vide avec chapelle_debut'),
      troncon: entier('tronçon de la zone dans cette serre, compté de 1 (1 à 50) ; vide : le premier, ou rangée dans l’ordre des noms'),
      ...HORODATAGE,
    }),
  };
})();

/**
 * T52 : registre-phyto.csv, le registre des traitements (une ligne par traitement en vigueur),
 * lu dans les tables par `lignesRegistrePhyto` (../phyto/index.ts). Ce n'est pas une table : il
 * n'est ni dans ferme.json ni dans `lignes`. Colonnes : COLONNES_REGISTRE_PHYTO, dans l'ordre.
 */
export const REGISTRE_PHYTO: DescriptionTable = /* @__PURE__ */ (() => ({
  description:
    'Registre phytosanitaire : un traitement par ligne, tel qu’en vigueur (sans les traitements annulés ni ceux remplacés par une correction), du plus ancien au plus récent. Calculé depuis evenement.csv et produit_phyto.csv.',
  bibliotheque: false,
  colonnes: {
    date: date('jour du traitement (AAAA-MM-JJ)'),
    produit: texte('nom commercial du produit utilisé'),
    amm: texte('numéro d’autorisation de mise sur le marché (AMM) du produit'),
    substance_active: texte('substance active du produit'),
    bio: booleen('produit utilisable en agriculture biologique : oui ou non'),
    dose: reel('dose appliquée'),
    unite_dose: texte('unité de la dose (L/ha, kg/ha, g/hl…)'),
    surface_traitee_m2: reel('surface traitée, en mètres carrés ; vide si inconnue'),
    emplacements: texte('codes des planches ou emplacements traités, séparés par des virgules'),
    culture: texte('culture traitée (espèce et variété) ; vide si le traitement ne vise pas une culture'),
    cible: texte('ravageur ou maladie visé'),
    operateur: texte('personne qui a traité ; vide si non précisée'),
    recolte_autorisee_le: date('premier jour où la récolte est permise (jour du traitement + délai avant récolte du produit, figé au traitement)'),
  },
}))();

/**
 * T54 : cahier-fertilisation.csv, le cahier des apports (une ligne par apport réalisé en vigueur),
 * lu dans les tables par `lignesCahierFertilisation` (../npk/index.ts). Ce n'est pas une
 * table : il n'est ni dans ferme.json ni dans `lignes`. Colonnes : COLONNES_CAHIER_FERTILISATION.
 */
export const CAHIER_FERTILISATION: DescriptionTable = /* @__PURE__ */ (() => ({
  description:
    'Cahier de fertilisation : un apport réalisé par ligne (fertilisation, amendement, et un par engrais de chaque fertirrigation), tel qu’en vigueur (sans les apports annulés ni ceux remplacés par une correction), du plus ancien au plus récent. Unités calculées avec les teneurs actuelles des produits (produit_fertilisant.csv) ; vides si le produit est saisi en texte libre ou sans teneur.',
  bibliotheque: false,
  colonnes: {
    date: date('jour de l’apport (AAAA-MM-JJ)'),
    saison: texte('saison de la ferme qui contient le jour, à défaut l’année'),
    emplacements: texte('codes des planches ou emplacements qui ont reçu l’apport, séparés par des virgules'),
    surface_m2: reel('surface de ces emplacements, en mètres carrés ; vide si une largeur manque'),
    culture: texte('culture concernée (espèce et variété) ; vide si l’apport ne vise pas une culture'),
    categorie: texte('fertilisation, amendement ou fertirrigation (engrais injecté par une vanne, sur les planches qu’elle arrosait ce jour-là)'),
    produit: texte('produit apporté'),
    quantite: reel('quantité apportée'),
    unite: texte('unité de la quantité (kg, t, L, m3…)'),
    organique: booleen('azote d’origine organique : oui ou non ; vide pour un produit en texte libre'),
    bio: booleen('produit utilisable en agriculture biologique : oui ou non ; vide pour un produit en texte libre'),
    n_kg: reel('azote N apporté, en kg'),
    p2o5_kg: reel('phosphore P2O5 apporté, en kg'),
    k2o_kg: reel('potasse K2O apportée, en kg'),
    n_kg_ha: reel('azote N apporté, en kg par hectare'),
    p2o5_kg_ha: reel('phosphore P2O5 apporté, en kg par hectare'),
    k2o_kg_ha: reel('potasse K2O apportée, en kg par hectare'),
  },
}))();

/**
 * T168 : recolte-par-serie.csv, l'attendu et le récolté de chaque série (./recolte-par-serie.ts).
 * Ce n'est pas une table : il n'est ni dans ferme.json ni dans `lignes`.
 */
export const RECOLTE_PAR_SERIE: DescriptionTable = /* @__PURE__ */ (() => ({
  description:
    'Récolte attendue et récoltée de chaque série : une ligne par série et par unité (les unités ne s’additionnent pas). L’attendu vient du rendement de la série × ses mètres ou ses plants : un ordre de grandeur. Calculé depuis serie.csv, occupation.csv et evenement.csv.',
  bibliotheque: false,
  colonnes: {
    serie_id: texte('série (voir serie.csv)'),
    culture: texte('culture (espèce et variété)'),
    debut_recolte_prevu: date('début de récolte prévu (AAAA-MM-JJ)'),
    unite: texte('unité : kg, botte, piece ou barquette ; vide sans rendement ni récolte'),
    attendu: reel('récolte attendue ; vide si le rendement est inconnu'),
    recolte: reel('total des récoltes en vigueur ; vide si aucune'),
  },
}))();
