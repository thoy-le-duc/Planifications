/**
 * T143 — la boîte à outils commune à la voix et à MCP : un registre, une seule façon de répondre. Le
 * modèle choisit l'outil et les mots ; ce code trouve les planches, lit la ferme par un `LecteurOutils`
 * (base du téléphone ou Postgres, toujours une seule ferme) et calcule. Contrat : ./test/contrat.ts.
 */
import { ajouterJours } from '../dates/index.ts';
import { DAR_MAX_JOURS } from '../phyto/index.ts';
import { CATALOGUE, lireQuestion, type FicheOutil, type NomQuestion } from './catalogue.ts';
import { comprendre, incomprise, lirePlan, type ContexteOutil, type Demande, type PlanLu, type ReponseOutil } from './demande.ts';
import { listeTextes, texte, texteOuNul, type LecteurOutils, type LigneOutil } from './donnees.ts';
import { completerRecoltes } from './perenne-de-recolte.ts';
import { aFaire, ceQuIlYA, placeLibreDite, recolteDite, totalRecolte, type DonneesOutils } from './reponses.ts';

export { placeLibre, type PlaceLibre } from '../planification/place-libre.ts';
export { ARGUMENT_MAX, CATALOGUE, EXEMPLES_QUESTIONS, type ArgsOutil, type FicheOutil, type NomQuestion, type Question } from './catalogue.ts';
export type { ContexteOutil, ReponseOutil } from './demande.ts';
export type { FiltreOccupations, FiltrePeriode, LecteurOutils, LigneOutil, LignesPlan, LignesTaches } from './donnees.ts';
export { periodeDite, type Periode } from './periode.ts';
export { completerRecoltes, cultureDesPlanches, sansCulture, type CultureDeduite } from './perenne-de-recolte.ts';
export { recoltePossible, type ReponseRecolte, type TraitementNote, type VerdictRecolte } from './recolte-possible.ts';
export { tachesDeLaPeriode } from './taches.ts';
export type { DonneesOutils } from './reponses.ts';

export interface Outil extends FicheOutil {
  readonly nom: NomQuestion;
  /** Pure : ni réseau, ni base, ni horloge. */
  readonly executer: (demande: Demande, donnees: DonneesOutils, contexte: ContexteOutil) => ReponseOutil;
}

const CALCULS: Readonly<Record<NomQuestion, Outil['executer']>> = { place_libre: placeLibreDite, ce_qu_il_y_a: ceQuIlYA, a_faire: aFaire, total_recolte: totalRecolte, recolte_possible: recolteDite };

const estQuestion = (nom: FicheOutil['nom']): nom is NomQuestion => Object.hasOwn(CALCULS, nom);

/** Les outils de lecture, avec leur calcul. Ceux qui écrivent (T143b) n'en ont pas : ils passent par l'écran « Dicter ». */
export const OUTILS: readonly Outil[] = CATALOGUE.flatMap((f) => {
  const { nom } = f;
  return estQuestion(nom) ? [{ ...f, nom, executer: CALCULS[nom] }] : [];
});

const ids = (lignes: readonly LigneOutil[], colonne: string): readonly string[] => [...new Set(lignes.map((l) => texte(l[colonne])).filter((id) => id !== ''))];

/**
 * Séries dont le journal peut contredire le plan : celles qui ont fini avant `le` (arrachées ou non), ce qui a
 * pu leur succéder sur la même planche, et celles prévues après `du` (peut-être déjà plantées). Les autres ne
 * se relisent pas.
 */
function seriesARelire(occupations: readonly LigneOutil[], le: string, du: string): readonly LigneOutil[] {
  const finies = new Set(occupations.filter((o) => texte(o.serie_id) !== '' && (texteOuNul(o.reel_au) ?? texte(o.prevu_au)) <= le).map((o) => o.emplacement_id));
  return occupations.filter((o) => finies.has(o.emplacement_id) || texte(o.prevu_du) > du);
}

/**
 * T157 : les dates réelles sont rangées dans l'occupation, et suffisent. Le journal ne se lit que pour les séries
 * qui n'en portent pas : saisies d'avant le rangement (rattrapage : T157b), par la même règle.
 */
async function journalDe(occupations: readonly LigneOutil[], lecteur: LecteurOutils, recoltes: boolean): Promise<readonly LigneOutil[]> {
  const serieIds = ids(occupations.filter((o) => texteOuNul(o.reel_du) === null), 'serie_id');
  return serieIds.length === 0 ? [] : lecteur.realises(serieIds, recoltes);
}

/** Ce que chaque outil lit de plus que le plan. */
async function lire(outil: NomQuestion, d: Demande, plan: PlanLu, lecteur: LecteurOutils): Promise<DonneesOutils> {
  const emplacementIds = d.lieu?.emplacements.map((e) => e.id) ?? null;
  const limite = d.periode.du < d.aujourdhui ? d.periode.du : d.aujourdhui;
  // Une culture finie d'après le plan est peut-être encore en terre : on remonte aussi loin qu'un délai peut courir.
  const depuis = ajouterJours(limite, -(DAR_MAX_JOURS + 1));
  switch (outil) {
    case 'place_libre': {
      const occupations = await lecteur.occupations({ emplacementIds, du: depuis, au: null });
      return { plan, occupations, realises: await journalDe(seriesARelire(occupations, limite, d.periode.du), lecteur, false) };
    }
    case 'ce_qu_il_y_a': {
      const [lues, campagnes] = await Promise.all([lecteur.occupations({ emplacementIds, du: depuis, au: null }), d.culture === null || d.lieu !== null ? [] : lecteur.campagnes()]);
      // Pour une culture, ses planches : ce qui lui a succédé compte aussi.
      const siennes = d.culture === null ? null : new Set(lues.filter((o) => d.culture?.correspond(texte(o.espece_id), texte(o.variete_id)) === true).map((o) => o.emplacement_id));
      const occupations = siennes === null ? lues : lues.filter((o) => siennes.has(o.emplacement_id));
      return { plan, occupations, campagnes, realises: await journalDe(occupations, lecteur, true) };
    }
    case 'a_faire':
      return { plan, taches: await lecteur.taches() };
    case 'total_recolte':
      return { plan, recoltes: await completerRecoltes(await lecteur.recoltes(d.periode), lecteur) };
    case 'recolte_possible': {
      if (d.lieu === null && d.culture === null) return { plan };
      const [occupations, campagnes, traitements] = await Promise.all([lecteur.occupations({ emplacementIds, du: depuis, au: null }), lecteur.campagnes(), lecteur.traitements(ajouterJours(d.periode.du, -(DAR_MAX_JOURS + 1)))]);
      const realises = await journalDe(seriesARelire(occupations, limite, d.periode.du), lecteur, false);
      // Traitée sans planche notée, et demandée pour un lieu : est-elle ailleurs, ou nulle part ?
      const sans = d.lieu === null ? [] : traitements.filter((t) => listeTextes(t.emplacement_ids).length === 0);
      const campagnesTraitees = new Set(ids(sans, 'campagne_id'));
      const placees = sans.length === 0 ? [] : await lecteur.culturesPlacees({ serieIds: ids(sans, 'serie_id'), plantationIds: ids(campagnes.filter((c) => campagnesTraitees.has(texte(c.id))), 'plantation_id') });
      return { plan, occupations, campagnes, traitements, realises, placees };
    }
  }
}

export interface ContexteQuestion {
  readonly aujourdhui: string;
  readonly synchro: { readonly aJour: boolean; /** Instant ISO de la dernière synchro complète, ou null. */ readonly le: string | null };
  readonly ici?: string | null;
  /** Le jour de la dictée, pour une phrase gardée hors ligne. */
  readonly jourDicte?: string;
  /** La phrase entière. */
  readonly phrase?: string;
}

/** La réponse à une question, la même à la voix et par MCP. `question` est relue ici : rien d'inconnu ne passe. */
export async function repondreAvec(lecteur: LecteurOutils, question: unknown, { aujourdhui, synchro, ici = null, jourDicte, phrase }: ContexteQuestion): Promise<ReponseOutil> {
  const lue = lireQuestion(question);
  const outil = lue === null ? undefined : OUTILS.find((o) => o.nom === lue.outil);
  if (lue === null || outil === undefined) return incomprise('Je ne sais pas répondre à cette question.', aujourdhui);
  const plan = lirePlan(await lecteur.plan());
  const contexte: ContexteOutil = { aujourdhui, donneesAJour: synchro.aJour, ici, ...(jourDicte === undefined ? {} : { jourDicte }), ...(phrase === undefined ? {} : { phrase }) };
  const demande = comprendre(outil.nom, lue.args, plan, contexte);
  const reponse = 'compris' in demande ? demande : outil.executer(demande, await lire(outil.nom, demande, plan, lecteur), contexte);
  return synchro.aJour ? reponse : { ...reponse, donneesDu: synchro.le };
}
