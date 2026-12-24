/**
 * T142 — règles d'une plantation pérenne et de ses occupations écrites par un téléphone. Pures, comme
 * celles d'une série (./serie.ts) : le serveur les rejoue sur la ligne complète, à chaque PUT et à
 * chaque PATCH ; le téléphone s'en sert avant d'écrire. Restent à l'appelant : la ferme du jeton,
 * l'appartenance des références à la ferme, et la cohérence en fin de lot.
 */
import { estDateValide, type DateCalendaire } from '../dates/index.ts';
import type { Id, Occupation, Plantation } from '../domaine/index.ts';
import { DATE_SANS_FIN } from '../planification/occupations.ts';
import { ANNEE_PLANTATION_MIN } from '../plantation/index.ts';
import { absent, colonnesConnues, DATE_MAX, echec, erreur, id, idOuNul, lu, sansException, supprimeLe, valeurParmi, type Lu, type Objet, type ResultatLigne } from './lignes.ts';
import { COLONNES_OCCUPATION, placeOccupee, PLAFONDS_SERIE, taille } from './serie.ts';

const COLONNES_PLANTATION = new Set(['id', 'ferme_id', 'espece_id', 'variete_id', 'date_plantation', 'precision_date', 'nombre_plants', 'date_arrachage', 'cree_le', 'modifie_le', 'supprime_le']);
const PRECISIONS = ['jour', 'annee'] as const;

/** Une plantation peut être bien plus ancienne que l'appli : depuis 1900. */
function date(v: unknown, champ: string, libelle: string): Lu<DateCalendaire> {
  if (absent(v)) return echec(erreur('champ_manquant', champ, `${libelle} manquante`));
  if (typeof v !== 'string' || !estDateValide(v)) return echec(erreur('champ_invalide', champ, `${libelle} invalide (AAAA-MM-JJ)`));
  if (Number(v.slice(0, 4)) < ANNEE_PLANTATION_MIN || v > DATE_MAX) return echec(erreur('hors_bornes', champ, `${libelle} hors de ${String(ANNEE_PLANTATION_MIN)} … ${DATE_MAX}`));
  return lu(v);
}
const dateOuNul = (v: unknown, champ: string, libelle: string): Lu<DateCalendaire | null> => (absent(v) ? lu(null) : date(v, champ, libelle));

function lirePlantation(l: Objet): Lu<Plantation> {
  const inconnue = colonnesConnues(l, COLONNES_PLANTATION);
  if (inconnue !== null) return echec(inconnue);
  const identifiant = id(l.id, 'id', 'identifiant de la plantation');
  if (!identifiant.ok) return identifiant;
  const ferme = id(l.ferme_id, 'ferme_id', 'ferme');
  if (!ferme.ok) return ferme;
  const espece = id(l.espece_id, 'espece_id', 'espèce');
  if (!espece.ok) return espece;
  const variete = idOuNul(l.variete_id, 'variete_id', 'variété');
  if (!variete.ok) return variete;
  const plantee = date(l.date_plantation, 'date_plantation', 'date de plantation');
  if (!plantee.ok) return plantee;
  // Absente : un téléphone ou une ligne d'avant T142, au jour près.
  const precision = absent(l.precision_date) ? lu('jour' as const) : valeurParmi(l.precision_date, PRECISIONS, 'precision_date', 'précision de la date');
  if (!precision.ok) return precision;
  if (precision.valeur === 'annee' && !plantee.valeur.endsWith('-01-01')) return echec(erreur('incoherent', 'precision_date', 'année seule : la date se range au 1er janvier'));
  const plants = absent(l.nombre_plants) ? lu(null) : taille(l.nombre_plants, 'nombre_plants', { libelle: 'nombre de plants', plafond: PLAFONDS_SERIE.nombrePlants, entier: true });
  if (!plants.ok) return plants;
  const arrachage = dateOuNul(l.date_arrachage, 'date_arrachage', "date d'arrachage");
  if (!arrachage.ok) return arrachage;
  if (arrachage.valeur !== null && arrachage.valeur < plantee.valeur) return echec(erreur('incoherent', 'date_arrachage', 'arrachage avant la plantation'));
  const suppression = supprimeLe(l.supprime_le);
  if (!suppression.ok) return suppression;
  return lu({
    id: identifiant.valeur as Id<'Plantation'>,
    fermeId: ferme.valeur as Id<'Ferme'>,
    supprimeLe: suppression.valeur,
    especeId: espece.valeur as Id<'Espece'>,
    varieteId: variete.valeur as Id<'Variete'> | null,
    datePlantation: plantee.valeur,
    precisionDate: precision.valeur,
    nombrePlants: plants.valeur,
    dateArrachage: arrachage.valeur,
  });
}

/** Valide une ligne `plantation` (format PowerSync, avec son `id`), ou rend la première règle violée. */
export function validerPlantation(entree: unknown): ResultatLigne<Plantation> {
  return sansException(entree, lirePlantation);
}

function lireOccupationDePlantation(l: Objet, plantation: Plantation, dates: boolean): Lu<Occupation> {
  const inconnue = colonnesConnues(l, COLONNES_OCCUPATION);
  if (inconnue !== null) return echec(inconnue);
  const identifiant = id(l.id, 'id', "identifiant de l'occupation");
  if (!identifiant.ok) return identifiant;
  const ferme = id(l.ferme_id, 'ferme_id', 'ferme');
  if (!ferme.ok) return ferme;
  const emplacement = id(l.emplacement_id, 'emplacement_id', 'emplacement');
  if (!emplacement.ok) return emplacement;
  const plantationId = id(l.plantation_id, 'plantation_id', 'plantation');
  if (!plantationId.ok) return plantationId;
  if (!absent(l.serie_id)) return echec(erreur('incoherent', 'serie_id', 'une occupation de plantation ne désigne pas de série'));
  if (!absent(l.evenement_id)) return echec(erreur('incoherent', 'evenement_id', 'une occupation de plantation ne désigne pas de couverture'));
  if (plantationId.valeur !== plantation.id) return echec(erreur('incoherent', 'plantation_id', "pas la plantation de l'occupation"));
  if (ferme.valeur !== plantation.fermeId) return echec(erreur('incoherent', 'ferme_id', "l'occupation n'est pas de la ferme de sa plantation"));
  const place = placeOccupee(l);
  if (!place.ok) return place;

  const prevuDu = date(l.prevu_du, 'prevu_du', 'début prévu');
  if (!prevuDu.ok) return prevuDu;
  if (l.prevu_au !== DATE_SANS_FIN) return echec(erreur('incoherent', 'prevu_au', `fin prévue : une plantation est sans fin (${DATE_SANS_FIN} attendu), l'arrachage est la fin réelle`));
  const reelDu = dateOuNul(l.reel_du, 'reel_du', 'début réel');
  if (!reelDu.ok) return reelDu;
  const reelAu = dateOuNul(l.reel_au, 'reel_au', 'fin réelle');
  if (!reelAu.ok) return reelAu;
  if (reelAu.valeur !== null && (reelDu.valeur === null || reelAu.valeur < reelDu.valeur)) return echec(erreur('incoherent', 'reel_au', 'fin réelle sans début réel, ou avant lui'));
  if (dates) {
    if (prevuDu.valeur !== plantation.datePlantation) return echec(erreur('incoherent', 'prevu_du', `début prévu : la date de la plantation (${plantation.datePlantation}) attendue`));
    if (reelDu.valeur !== null && reelDu.valeur !== plantation.datePlantation) return echec(erreur('incoherent', 'reel_du', `début réel : la date de la plantation (${plantation.datePlantation}) attendue`));
    // Une planche peut être arrachée avant les autres ; plantation arrachée, plus aucune ne reste en place.
    if (plantation.dateArrachage !== null && (reelAu.valeur === null || reelAu.valeur > plantation.dateArrachage)) return echec(erreur('incoherent', 'reel_au', `plantation arrachée : fin réelle au plus tard le ${plantation.dateArrachage} attendue`));
  }
  const suppression = supprimeLe(l.supprime_le);
  if (!suppression.ok) return suppression;
  return lu({
    id: identifiant.valeur as Id<'Occupation'>,
    fermeId: ferme.valeur as Id<'Ferme'>,
    supprimeLe: suppression.valeur,
    emplacementId: emplacement.valeur as Id<'Emplacement'>,
    occupant: { sorte: 'plantation', plantationId: plantation.id },
    ...place.valeur,
    prevuDu: prevuDu.valeur,
    prevuAu: DATE_SANS_FIN,
    reel: reelDu.valeur === null ? null : { du: reelDu.valeur, au: reelAu.valeur },
  });
}

/**
 * Valide une ligne `occupation` de `plantation`. `datesDeLaPlantation: false` : écriture par écriture,
 * avant la vérification de fin de lot (comme pour une série, T10e).
 */
export function validerOccupationDePlantation(entree: unknown, plantation: Plantation, options: { readonly datesDeLaPlantation?: boolean } = {}): ResultatLigne<Occupation> {
  return sansException(entree, (l) => lireOccupationDePlantation(l, plantation, options.datesDeLaPlantation !== false));
}
