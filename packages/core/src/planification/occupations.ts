/**
 * Occupations d'un emplacement (T03) : ce qui occupe une planche, un rang ou une gouttière, et
 * quand. Fonctions pures ; l'identifiant et `supprimeLe` sont ajoutés par l'appelant.
 *
 * Convention des intervalles : [du, au[, `au` étant le jour où l'emplacement se libère.
 * Arracher et replanter le même jour ne fait donc pas de recouvrement.
 */
import { ajouterJours, ecartEnJours, estDateValide } from '../dates/index.ts';
import type { DateCalendaire } from '../dates/index.ts';
import { verifierExhaustif } from '../domaine/index.ts';
import type {
  Emplacement,
  Evenement,
  IntervalleDates,
  Metres,
  Occupation,
  OccupantEmplacement,
  PlaceOccupee,
  Plantation,
  Serie,
} from '../domaine/index.ts';
import { appliquerRealises } from './dates-serie.ts';
import type { RealisesSerie } from './dates-serie.ts';

/** Ce que le moteur calcule : une occupation sans identifiant ni suppression douce. */
export type NouvelleOccupation = Omit<Occupation, 'id' | 'supprimeLe'>;

/** Fin prévue d'une plantation pérenne pas encore arrachée : « sans fin ». */
export const DATE_SANS_FIN: DateCalendaire = '9999-12-31' as DateCalendaire;

/** Période effective d'une occupation ; `au: null` = sans fin. */
export interface PeriodeOccupation {
  readonly du: DateCalendaire;
  readonly au: DateCalendaire | null;
}

/** Ce qu'il faut d'une occupation pour connaître sa période ; `occupant` : le retard ne se reporte que sur une série. */
export type OccupationDatee = Pick<Occupation, 'prevuDu' | 'prevuAu' | 'reel'> & Partial<Pick<Occupation, 'occupant'>>;

/** Longueur minimale d'une place : un centimètre, la résolution du moteur. */
const LONGUEUR_MIN_M = 0.01;

/** Mètres ramenés en centimètres entiers : toutes les comparaisons de longueur se font ainsi. */
export function centimetres(metres: Metres): number {
  return Math.round(metres * 100);
}

/** Place prise sur l'emplacement : mètres (planche, rang) ou places entières (gouttière). */
function placeSur(emplacement: Emplacement, longueur: number, position: Metres | null): PlaceOccupee {
  if (!Number.isFinite(longueur)) {
    throw new RangeError(`la place occupée doit être un nombre fini : ${String(longueur)}`);
  }
  if (position !== null && (!Number.isFinite(position) || position < 0)) {
    throw new RangeError(`la position doit être un nombre positif ou nul : ${String(position)}`);
  }
  switch (emplacement.sorte) {
    case 'planche':
    case 'rang':
      if (longueur < LONGUEUR_MIN_M) {
        throw new RangeError(`la longueur doit valoir au moins un centimètre : ${String(longueur)} m`);
      }
      if (position !== null && centimetres(position) + centimetres(longueur) > centimetres(emplacement.longueurM)) {
        throw new RangeError(
          `le tronçon ${String(position)}–${String(position + longueur)} m dépasse l'emplacement de ${String(emplacement.longueurM)} m`,
        );
      }
      return { unite: 'longueur', longueurM: longueur };
    case 'gouttiere':
      if (!Number.isSafeInteger(longueur) || longueur <= 0) {
        throw new RangeError(`une gouttière se remplit par places entières : ${String(longueur)}`);
      }
      if (position !== null) {
        throw new RangeError('une gouttière ne prend pas de position');
      }
      return { unite: 'places', nombrePlaces: longueur };
    default:
      return verifierExhaustif(emplacement);
  }
}

/** Assemble une occupation après validation de la place. */
function occupation(
  fermeId: Occupation['fermeId'],
  occupant: OccupantEmplacement,
  emplacement: Emplacement,
  longueur: number,
  position: Metres | null,
  dates: { readonly prevuDu: DateCalendaire; readonly prevuAu: DateCalendaire; readonly reel: IntervalleDates | null },
): NouvelleOccupation {
  const place = placeSur(emplacement, longueur, position);
  return { fermeId, emplacementId: emplacement.id, occupant, place, positionM: position, ...dates };
}

/**
 * Occupation d'une série : de la mise en place à la fin de récolte, recalées sur le réel (T02).
 * La pépinière n'occupe pas l'emplacement.
 */
export function occupationDeSerie(
  serie: Serie,
  emplacement: Emplacement,
  longueur: number,
  position: Metres | null = null,
  realises: RealisesSerie = {},
): NouvelleOccupation {
  const dates = appliquerRealises(serie.datesPrevues, realises);
  const debutReel = realises.miseEnPlace;
  const finReelle = realises.finRecolte;
  if (debutReel !== undefined && finReelle !== undefined && ecartEnJours(debutReel, finReelle) < 0) {
    throw new RangeError(`fin réelle (${finReelle}) avant la mise en place réelle (${debutReel})`);
  }
  return occupation(serie.fermeId, { sorte: 'serie', serieId: serie.id }, emplacement, longueur, position, {
    prevuDu: dates.miseEnPlace,
    prevuAu: dates.finRecolte,
    reel: debutReel === undefined ? null : { du: debutReel, au: finReelle ?? null },
  });
}

/** Occupation d'une plantation pérenne : de la plantation à l'arrachage, sans fin avant. */
export function occupationDePlantation(
  plantation: Plantation,
  emplacement: Emplacement,
  longueur: number,
  position: Metres | null = null,
): NouvelleOccupation {
  const occupant: OccupantEmplacement = { sorte: 'plantation', plantationId: plantation.id };
  return occupation(plantation.fermeId, occupant, emplacement, longueur, position, {
    prevuDu: plantation.datePlantation,
    prevuAu: plantation.dateArrachage ?? DATE_SANS_FIN,
    reel: null,
  });
}

/** Occupation d'une couverture longue (bâche, occultation, solarisation) : de la pose à la dépose. */
export function occupationDeCouverture(
  evenement: Evenement,
  emplacement: Emplacement,
  longueur: number,
  position: Metres | null = null,
): NouvelleOccupation {
  if (evenement.type !== 'intervention' || evenement.detail.categorie !== 'couverture') {
    throw new RangeError('seule une intervention de couverture occupe un emplacement');
  }
  const duree = evenement.detail.dureeOccupationJours;
  if (duree === null || duree <= 0) {
    throw new RangeError(`couverture sans durée d'occupation positive, elle n'occupe pas l'emplacement : ${String(duree)}`);
  }
  const occupant: OccupantEmplacement = { sorte: 'couverture', evenementId: evenement.id };
  return occupation(evenement.fermeId, occupant, emplacement, longueur, position, {
    prevuDu: evenement.date,
    prevuAu: ajouterJours(evenement.date, duree),
    reel: null,
  });
}

/**
 * T142 : premier jour où la place est prise à coup sûr. Année seule : le 31 décembre, ou le jour de la saisie
 * dans la même année (T154 : elle était alors en terre), ou l'arrachage s'il vient avant ; un conflit n'est
 * annoncé que s'il existe quel que soit le jour de la plantation.
 */
export function debutCertain(occupation: OccupationDatee & Pick<Occupation, 'anneeSeule' | 'saisieLe'>): DateCalendaire {
  const { du, au } = periodeOccupation(occupation);
  if (occupation.anneeSeule !== true) return du;
  const fin = `${du.slice(0, 4)}-12-31` as DateCalendaire;
  const { saisieLe } = occupation;
  const dernier = saisieLe !== undefined && saisieLe >= du && saisieLe < fin ? saisieLe : fin;
  return au !== null && au < dernier ? au : dernier;
}

/**
 * Période effective : le réel prime sur le prévu ; DATE_SANS_FIN devient `au: null`. T157 : une série plantée plus
 * tard que prévu, pas encore arrachée, finit plus tard d'autant ; plantée plus tôt, sa fin prévue reste (jamais
 * annoncée libre plus tôt que ce que le plan disait). Même règle en SQL juste dessous.
 */
export function periodeOccupation({ occupant, prevuDu, prevuAu, reel }: OccupationDatee): PeriodeOccupation {
  const du = reel?.du ?? prevuDu;
  const au = reel?.au ?? (occupant?.sorte === 'serie' && du > prevuDu && prevuAu !== DATE_SANS_FIN && estDateValide(du) && estDateValide(prevuDu) && estDateValide(prevuAu) ? ajouterJours(prevuAu, ecartEnJours(prevuDu, du)) : prevuAu);
  return { du, au: au === DATE_SANS_FIN ? null : au };
}

/**
 * T157 — la fin d'une occupation, en SQL : la règle de `periodeOccupation`, UNE fois par base, pour toutes les
 * requêtes qui demandent si une culture est encore en place. Arrachée : ce jour-là. Série plantée plus tard que
 * prévu : sa fin recule d'autant. Sinon la fin prévue (DATE_SANS_FIN : sans fin). Les deux expressions sont
 * comparées à `periodeOccupation` par des tests (packages/sync/src/fin-occupation.test.ts, apps/api/src/sync/fin-occupation.integration.test.ts).
 *
 * `o` : alias de la table `occupation` dans la requête ; jamais une valeur reçue.
 */
export const finOccupationSqlite = (o: string): string =>
  `COALESCE(${o}.reel_au, CASE WHEN ${o}.serie_id IS NOT NULL AND ${o}.reel_du > ${o}.prevu_du AND ${o}.prevu_au < '9999' THEN date(${o}.prevu_au, '+' || CAST(julianday(${o}.reel_du) - julianday(${o}.prevu_du) AS INTEGER) || ' days') END, ${o}.prevu_au)`;

/** La même en Postgres (colonnes `date`). */
export const finOccupationPostgres = (o: string): string =>
  `COALESCE(${o}.reel_au, CASE WHEN ${o}.serie_id IS NOT NULL AND ${o}.reel_du > ${o}.prevu_du AND ${o}.prevu_au < DATE '9999-01-01' THEN ${o}.prevu_au + (${o}.reel_du - ${o}.prevu_du) END, ${o}.prevu_au)`;
