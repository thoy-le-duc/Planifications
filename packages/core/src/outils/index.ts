/**
 * T143 — la boîte à outils commune à la voix et à MCP : un registre, une seule façon de répondre. Le
 * modèle choisit l'outil et les mots ; ce code trouve les planches, lit la ferme par un `LecteurOutils`
 * (base du téléphone ou Postgres, toujours une seule ferme) et calcule. Contrat : ./test/contrat.ts.
 */
import { ajouterJours, type DateCalendaire } from '../dates/index.ts';
import { DAR_MAX_JOURS } from '../phyto/index.ts';
import { CATALOGUE, lireQuestion, type FicheOutil, type NomQuestion } from './catalogue.ts';
import { comprendre, incomprise, lirePlan, type ContexteOutil, type Demande, type PlanLu, type ReponseOutil } from './demande.ts';
import { texte, type LecteurOutils } from './donnees.ts';
import { aFaire, ceQuIlYA, placeLibreDite, recolteDite, totalRecolte, type DonneesOutils } from './reponses.ts';

export { placeLibre, type PlaceLibre } from '../planification/place-libre.ts';
export { ARGUMENT_MAX, CATALOGUE, EXEMPLES_QUESTIONS, type ArgsOutil, type FicheOutil, type NomQuestion, type Question } from './catalogue.ts';
export type { ContexteOutil, ReponseOutil } from './demande.ts';
export type { FiltreOccupations, FiltrePeriode, LecteurOutils, LigneOutil, LignesPlan, LignesTaches } from './donnees.ts';
export { periodeDite, type Periode } from './periode.ts';
export { recoltePossible, type ReponseRecolte, type TraitementNote, type VerdictRecolte } from './recolte-possible.ts';
export { tachesDeLaPeriode } from './taches.ts';
export type { DonneesOutils } from './reponses.ts';

export interface Outil extends FicheOutil {
  /** Pure : ni réseau, ni base, ni horloge. */
  readonly executer: (demande: Demande, donnees: DonneesOutils, contexte: ContexteOutil) => ReponseOutil;
}

const CALCULS: Readonly<Record<NomQuestion, Outil['executer']>> = { place_libre: placeLibreDite, ce_qu_il_y_a: ceQuIlYA, a_faire: aFaire, total_recolte: totalRecolte, recolte_possible: recolteDite };

export const OUTILS: readonly Outil[] = CATALOGUE.map((f) => ({ ...f, executer: CALCULS[f.nom] }));

/** Ce que chaque outil lit de plus que le plan. */
async function lire(outil: NomQuestion, d: Demande, plan: PlanLu, lecteur: LecteurOutils): Promise<DonneesOutils> {
  const emplacementIds = d.lieu?.emplacements.map((e) => e.id) ?? null;
  switch (outil) {
    case 'place_libre':
      return { plan, occupations: await lecteur.occupations({ emplacementIds, ...d.periode }) };
    case 'ce_qu_il_y_a': {
      const [lues, campagnes] = await Promise.all([lecteur.occupations({ emplacementIds, du: d.aujourdhui, au: null }), d.culture === null || d.lieu !== null ? [] : lecteur.campagnes()]);
      const occupations = d.culture === null ? lues : lues.filter((o) => d.culture?.correspond(texte(o.espece_id), texte(o.variete_id)) === true);
      const serieIds = [...new Set(occupations.map((o) => texte(o.serie_id)).filter((id) => id !== ''))];
      return { plan, occupations, campagnes, realises: serieIds.length === 0 ? [] : await lecteur.realises(serieIds) };
    }
    case 'a_faire':
      return { plan, taches: await lecteur.taches() };
    case 'total_recolte':
      return { plan, recoltes: await lecteur.recoltes(d.periode) };
    case 'recolte_possible': {
      if (d.lieu === null && d.culture === null) return { plan };
      const [occupations, campagnes, traitements] = await Promise.all([lecteur.occupations({ emplacementIds, ...d.periode }), lecteur.campagnes(), lecteur.traitements(ajouterJours(d.periode.du, -(DAR_MAX_JOURS + 1)))]);
      return { plan, occupations, campagnes, traitements };
    }
  }
}

export interface ContexteQuestion {
  readonly aujourdhui: string;
  readonly synchro: { readonly aJour: boolean; /** Instant ISO de la dernière synchro complète, ou null. */ readonly le: string | null };
  readonly ici?: string | null;
}

/** La réponse à une question, la même à la voix et par MCP. `question` est relue ici : rien d'inconnu ne passe. */
export async function repondreAvec(lecteur: LecteurOutils, question: unknown, { aujourdhui, synchro, ici = null }: ContexteQuestion): Promise<ReponseOutil> {
  const lue = lireQuestion(question);
  const outil = lue === null ? undefined : OUTILS.find((o) => o.nom === lue.outil);
  if (lue === null || outil === undefined) return incomprise('Je ne sais pas répondre à cette question.', aujourdhui as DateCalendaire);
  const plan = lirePlan(await lecteur.plan());
  const contexte: ContexteOutil = { aujourdhui, donneesAJour: synchro.aJour, ici };
  const demande = comprendre(outil.nom, lue.args, plan, contexte);
  const reponse = 'compris' in demande ? demande : outil.executer(demande, await lire(outil.nom, demande, plan, lecteur), contexte);
  return synchro.aJour ? reponse : { ...reponse, donneesDu: synchro.le };
}
