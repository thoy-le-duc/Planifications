/** T105 — les phrases de l'écran « Dicter ». */
import type { RaisonEchecDictee, TypeAction } from '@planif/core/dictee';
import type { ProblemeLigne } from './analyse.ts';
import type { ErreurMicro } from './micro.ts';

export const MESSAGES_ECHEC: Readonly<Record<RaisonEchecDictee, string>> = {
  hors_ligne: 'Pas de réseau : la phrase est gardée sur ce téléphone et partira au retour du réseau. Rien ne sera écrit sans vous.',
  non_configure: 'L’assistant n’est pas encore configuré : la clé DeepSeek manque sur le serveur (guide de mise en ligne). Votre phrase reste ici.',
  trop_de_demandes: 'Trop de demandes en une heure (30 au plus). Réessayez plus tard : votre phrase reste ici.',
  indisponible: 'L’assistant est indisponible pour le moment. Réessayez dans un instant : votre phrase reste ici.',
  trop_lent: 'L’assistant met trop de temps à répondre. Réessayez : votre phrase reste ici.',
  illisible: 'L’assistant n’a pas compris. Dites-le autrement, par exemple « planté des tomates en E1, planches 1 et 2 ».',
  non_disponible: 'La dictée n’est pas encore disponible sur le serveur. Votre phrase reste ici.',
  sans_acces: 'Votre compte n’a plus accès à cette ferme : demandez au gérant. Votre phrase reste ici.',
  texte_trop_long: 'La phrase est trop longue (1 000 caractères au plus) : dites-la en deux fois.',
  erreur: 'La demande n’a pas abouti. Votre phrase reste ici : réessayez.',
};
export const DEJA_NOTEE = 'Cette phrase a déjà été notée ou abandonnée (autre onglet, ou appli fermée juste après) : rien de plus n’est écrit.';
export const NON_GARDEE = 'Pas de réseau, et ce téléphone n’a pas pu garder la phrase : ne quittez pas cet écran, et renvoyez-la quand le réseau revient.';
export const RIEN_COMPRIS = 'Aucune action reconnue dans cette phrase. Dites le geste, la culture et la planche : « semé du radis en E1, planche 3 ». Ou posez une question : « où sont mes tomates ? ».';

export const MESSAGES_MICRO: Readonly<Record<ErreurMicro, string>> = {
  refuse: 'Le micro est refusé sur ce téléphone. Autorisez-le dans les réglages, ou touchez le champ et dictez avec le micro du clavier.',
  reseau: 'Le micro de ce téléphone a besoin du réseau. Écrivez la phrase au clavier : elle partira au retour du réseau.',
  rien: 'Rien entendu. Touchez « Parler » et réessayez, plus près du téléphone.',
  autre: 'Le micro s’est arrêté. Réessayez, ou écrivez la phrase au clavier.',
};

const cite = (mot: string | null): string => (mot === null ? '' : ` « ${mot} »`);

/** Ce qui bloque une ligne, et quoi faire. */
export function texteProbleme(p: ProblemeLigne, dit: { readonly espece: string | null; readonly variete: string | null; readonly zone: string | null; readonly quand?: string | null; readonly produit?: string | null; readonly vanne?: string | null }, type?: TypeAction): string {
  switch (p) {
    case 'espece_inconnue':
      return `Culture${cite(dit.espece)} inconnue dans votre ferme : choisissez-la.`;
    case 'variete_inconnue':
      return `Variété${cite(dit.variete)} inconnue : choisissez-la dans la liste, rien n’est créé tout seul.`;
    case 'culture_manquante':
      return 'Quelle culture ?';
    case 'zone_inconnue':
      if (type === 'abri') return `Serre${cite(dit.zone)} inconnue : choisissez-la.`;
      return `Zone${cite(dit.zone)} inconnue : choisissez la zone et les planches.`;
    case 'zone_manquante':
      if (type === 'abri') return 'Dans quelle serre ou quel tunnel ?';
      return 'Dans quelle zone ? Choisissez-la, puis les planches.';
    case 'planche_inconnue':
      return 'Une des planches dites n’existe pas ici : cochez les bonnes.';
    case 'planche_ambigue':
      return 'Quelles planches exactement ? Choisissez la zone, puis cochez-les.';
    case 'rangs_sans_planche':
      return 'Cette culture a plusieurs rangs par planche : « rang » ne dit pas quelle planche. Cochez-la.';
    case 'rangs_est_ouest':
      return 'Ces rangs courent d’est en ouest : la droite, c’est quel côté du plan ?';
    case 'planches_non_placees':
      return 'Impossible de compter à droite ou à gauche : une planche n’est pas placée sur le plan. Cochez les planches, ou placez-la d’abord.';
    case 'trop_peu_de_planches':
      return 'La zone a moins de planches que le nombre dit : cochez les bonnes.';
    case 'cote_ambigu':
      return 'Deux planches sont bout à bout à la limite du compte : cochez les bonnes.';
    case 'groupes_chevauches':
      return 'La même planche est dite dans deux groupes : cochez les bonnes.';
    case 'rien_a_arracher':
      return `Rien${dit.espece === null ? ' de tel' : ` de « ${dit.espece} »`} en place à arracher là : choisissez la culture, puis cochez les planches. Une culture annuelle ne s’arrache pas ici.`;
    case 'avant_plantation':
      return 'Ce jour est avant la plantation : quand l’avez-vous arrachée ?';
    case 'emplacement_manquant':
      return 'Sur quelle planche ?';
    case 'quantite_manquante':
      return 'Combien avez-vous récolté ?';
    case 'quantite_a_choisir':
      return 'Quelle quantité ?';
    case 'date_ambigue':
      return `Quel jour voulez-vous dire${dit.quand == null ? '' : ` par${cite(dit.quand)}`} ?`;
    case 'date_passee':
      return 'Cette date est déjà passée : choisissez la bonne.';
    case 'date_future':
      return 'Ce jour n’est pas encore venu : quand est-ce que c’était ?';
    case 'date_incomprise':
      return dit.quand == null ? 'Pour quel jour ? Choisissez-le.' : `Quel jour exactement, pour${cite(dit.quand)} ?`;
    case 'date_discordante':
      return `Le jour et la date ne vont pas ensemble${dit.quand == null ? '' : ` (« ${dit.quand} »)`} : choisissez le bon.`;
    case 'fait_a_preciser':
      return 'C’est fait ?';
    case 'pas_encore_fait':
      return 'Une récolte, un travail, un traitement, un arrosage… se note une fois fait : retirez la ligne, et dictez-la ce jour-là.';
    case 'semis_a_preciser':
      return 'Semis en place ou en pépinière ?';
    case 'deja_dit':
      return 'Le même geste est dit deux fois.';
    case 'serie_prevue':
      return 'Est-ce cette série ?';
    case 'itineraire_manquant':
      return 'Aucun itinéraire ne permet ce geste pour cette culture : ajoutez-en un dans l’onglet Ferme.';
    case 'saison_manquante':
      return 'Aucune saison de la ferme ne couvre cette date : ajoutez-la dans l’onglet Ferme.';
    case 'culture_introuvable':
      return 'Rien de tel ne pousse sur ces planches à cette date.';
    case 'culture_a_choisir':
      return 'Choisissez celle que vous avez récoltée.';
    case 'produit_manquant':
      return 'Avec quel produit ?';
    case 'produit_inconnu':
      return `Produit${cite(dit.produit ?? null)} inconnu dans vos fiches : choisissez-le dans la liste, ou ${type === 'fertiliser' ? 'gardez ce nom, sans calcul d’unités' : 'créez sa fiche'}.`;
    case 'produit_a_choisir':
      return `Produit${cite(dit.produit ?? null)} : lequel exactement ? Choisissez-le.`;
    case 'dose_manquante':
      return type === 'fertiliser' ? 'Quelle quantité ?' : 'Quelle dose ?';
    case 'repartition_a_choisir':
      return type === 'fertiliser' ? 'Au total, ou pour chacun ? Répondez plus haut.' : 'Au total, ou pour chaque culture ? Répondez plus haut.';
    case 'unite_manquante':
      if (type === 'recolter') return 'En quoi : kilos, bottes, pièces, barquettes ?';
      return type === 'fertiliser' ? 'Quelle unité (kg, t, L…) ?' : 'Quelle unité (kg/ha, L/ha, kg…) ?';
    case 'surface_manquante':
      return 'Quelle surface traitée ?';
    case 'cible_manquante':
      return 'Contre quoi (maladie ou ravageur) ?';
    case 'dar_manquant':
      return 'Délai avant récolte inconnu : indiquez-le.';
    case 'culture_a_confirmer':
      return 'Cette culture n’est pas dite dans la phrase : est-ce la bonne ?';
    case 'cultures_en_lecture':
      return 'Lecture des cultures de ce jour…';
    case 'travail_introuvable':
      return 'Ce travail n’est pas dans ceux prévus ici : choisissez-le, ou retirez la ligne.';
    case 'vanne_manquante':
      return 'Quelle vanne ?';
    case 'vanne_inconnue':
      return `Vanne${cite(dit.vanne ?? null)} : laquelle exactement ? Choisissez-la.`;
    case 'duree_manquante':
      return 'Combien de minutes ?';
    case 'recette_a_choisir':
      return 'Avec quelle recette ? Choisissez-la, ou « Sans engrais ».';
    case 'volume_manquant':
      return 'Quel volume d’eau (m³) ?';
    case 'equipement_manquant':
      return 'Quel équipement (ouvrants, portes, chauffage, voile) ?';
    case 'etat_manquant':
      return 'Ouvert ou fermé, allumé ou éteint, posé ou retiré ?';
    case 'etat_depasse':
      return 'Cet équipement a changé d’état depuis : est-ce encore vrai ?';
    case 'nature_manquante':
      return 'Ravageur, maladie, stade ou autre ? Choisissez.';
    case 'densite_manquante':
      return 'L’itinéraire ne permet pas de compter les plants : donnez ce qui manque.';
    case 'plants_illisibles':
      return 'Le nombre de plants est un nombre entier, 1 000 000 au plus : corrigez-le, ou videz le champ.';
    case 'plants_a_choisir':
      return 'Combien de plants ?';
    case 'plants_a_repartir':
      return 'Où vont ces plants ?';
    case 'plants_sans_place':
      return 'Tous les plants ne rentrent pas : ajoutez une planche avec « Corriger », ou plantez ce qui rentre.';
    case 'aucune_place':
      return 'Aucun plant ne rentre sur ces planches à ces dates : changez le jour ou les planches.';
    case 'quantite_etonnante':
      return 'Quantité à confirmer.';
    case 'recolte_interdite':
      return 'Délai avant récolte pas encore passé.';
  }
}
