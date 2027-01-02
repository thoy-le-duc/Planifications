/**
 * Stock de produits de traitement écrit par le téléphone (T195) : `mouvement_produit_phyto`, en AJOUT
 * SEUL, par tout membre actif. Contrat : en-tête de stock-produits.integration.test.ts.
 *
 * Les règles d'une ligne sont celles du cœur (`validerMouvementProduitPhyto`) ; ce fichier ajoute ce qui
 * demande la base : le renvoi identique, le produit de la ferme, le mouvement annulé. Aucun reste n'est
 * calculé ni borné ici : deux téléphones hors ligne peuvent écrire chacun le sien, rien ne se perd.
 *
 * `cree_le` est l'instant du TÉLÉPHONE, écrit tel quel (les autres tables reçoivent celui du serveur) :
 * l'ordre du calcul en dépend, le même sur tous les téléphones. Seule borne : 7 jours d'avance sur le
 * serveur au plus. De même, la date ne dépasse pas le jour du serveur + 1, comme un traitement (T80) :
 * un comptage daté de l'an prochain masquerait tous les traitements d'ici là.
 *
 * Pas de ligne dans `modification` : le journal des mouvements est lui-même son historique.
 *
 * Tout se fait dans la transaction du lot (upload.ts), sous le verrou de la ferme.
 */
import { ajouterJours, analyserDate, validerMouvementProduitPhyto, type MouvementPhytoEcrit } from '@planif/core';
import { mouvementProduitPhyto } from '@planif/db';
import { sql } from 'drizzle-orm';
import type { Contexte } from '../dependances.ts';
import { ID_GLISSE, refusDuCoeur } from './messages.ts';
import type { Refus } from './motifs.ts';
import type { TransactionDb } from './references.ts';
import type { PutRecu } from './stock.ts';

export const TABLE_STOCK_PRODUITS = 'mouvement_produit_phyto';

/** Avance permise de l'horloge d'un téléphone sur celle du serveur. */
export const AVANCE_MAX_JOURS = 7;
/** Jours de marge après le jour du serveur, pour la date (fuseau, saisie après minuit). */
const MARGE_DATE_JOURS = 1;

const invalide = (precision: string, fermeId: string, detail?: string): Refus => ({ motif: 'ecriture_invalide', precision, fermeId, ...(detail === undefined ? {} : { detail }) });

/** Le mouvement `m.id` existe-t-il déjà avec exactement ces valeurs, instant compris ? null s'il n'existe pas. */
async function identique(tx: TransactionDb, m: MouvementPhytoEcrit): Promise<boolean | null> {
  const r = await tx.execute<{ identique: boolean }>(
    sql`SELECT (ferme_id = ${m.fermeId}::uuid
               AND produit_phyto_id = ${m.produitPhytoId}::uuid
               AND date = ${m.date}::date
               AND quantite = ${String(m.quantite)}::numeric
               AND unite = ${m.unite}
               AND motif = ${m.motif}
               AND mouvement_annule_id IS NOT DISTINCT FROM ${m.mouvementAnnuleId}::uuid
               AND numero_lot IS NOT DISTINCT FROM ${m.numeroLot}::text
               AND note IS NOT DISTINCT FROM ${m.note}::text
               AND cree_le = ${m.creeLe}::timestamptz) AS identique
        FROM mouvement_produit_phyto WHERE id = ${m.id}::uuid`,
  );
  return r.rows[0]?.identique ?? null;
}

/** Date ou heure nettement dans le futur : l'horloge du téléphone est fausse. */
export function refusFutur(m: Pick<MouvementPhytoEcrit, 'date' | 'creeLe' | 'fermeId'>, ctx: Pick<Contexte, 'jourServeur' | 'maintenant'>): Refus | null {
  const jour = analyserDate(ctx.jourServeur());
  if (!jour.ok) throw new Error(`jour du serveur illisible : ${ctx.jourServeur()}`);
  const limite = ajouterJours(jour.date, MARGE_DATE_JOURS);
  if (m.date > limite) return invalide('mouvement de stock daté dans le futur : corrigez la date', m.fermeId, `mouvement daté après le ${limite}`);
  const avance = Date.parse(m.creeLe) - ctx.maintenant().getTime();
  if (avance <= AVANCE_MAX_JOURS * 86_400_000) return null;
  return invalide('l’heure de ce téléphone est très en avance : réglez-la, puis refaites la saisie', m.fermeId, `cree_le en avance de plus de ${String(AVANCE_MAX_JOURS)} jours`);
}

/** Produit de la ferme (archivé compris, jamais de la bibliothèque) ; mouvement annulé de la même ferme et du même produit. */
async function verifierReferences(tx: TransactionDb, m: MouvementPhytoEcrit): Promise<Refus | null> {
  // Ferme dans la requête : une ligne d'une autre ferme n'est ni lue ni verrouillée, et répond comme une inexistante.
  const produit = await tx.execute(sql`SELECT 1 FROM produit_phyto WHERE id = ${m.produitPhytoId}::uuid AND ferme_id = ${m.fermeId}::uuid FOR SHARE`);
  if (produit.rows.length === 0) return invalide('produit de traitement introuvable', m.fermeId);
  if (m.mouvementAnnuleId === null) return null;
  const cible = await tx.execute<{ motif: string }>(
    sql`SELECT motif FROM mouvement_produit_phyto
        WHERE id = ${m.mouvementAnnuleId}::uuid AND ferme_id = ${m.fermeId}::uuid AND produit_phyto_id = ${m.produitPhytoId}::uuid`,
  );
  const motif = cible.rows[0]?.motif;
  if (motif === undefined) return invalide('le mouvement à annuler est introuvable', m.fermeId);
  return motif === 'annulation' ? invalide('une annulation ne s’annule pas : refaites la saisie', m.fermeId) : null;
}

/** PUT sur `mouvement_produit_phyto` : null si acceptée. Renvoi identique accepté sans rien écrire ; même id, autres valeurs : 'ajout_seul'. */
export async function ecrireMouvementProduit(tx: TransactionDb, ctx: Contexte, e: PutRecu, fermeDonnee: string | null): Promise<Refus | null> {
  if (Object.hasOwn(e.donnees, 'id')) return refusDuCoeur(ID_GLISSE, fermeDonnee);
  const lecture = validerMouvementProduitPhyto({ ...e.donnees, id: e.id });
  if (!lecture.ok) return refusDuCoeur(lecture.erreur, fermeDonnee);
  const m = lecture.valeur;
  const dejaEcrit = (pareil: boolean): Refus | null => (pareil ? null : { motif: 'ajout_seul', fermeId: m.fermeId });

  const existant = await identique(tx, m);
  if (existant !== null) return dejaEcrit(existant);
  const refus = refusFutur(m, ctx) ?? (await verifierReferences(tx, m));
  if (refus !== null) return refus;

  const ecrit = await tx
    .insert(mouvementProduitPhyto)
    .values({ ...m, creeLe: sql`${m.creeLe}::timestamptz` })
    .onConflictDoNothing({ target: mouvementProduitPhyto.id })
    .returning({ id: mouvementProduitPhyto.id });
  // Écrit entre-temps par un envoi concurrent : même règle que le renvoi.
  return ecrit.length > 0 ? null : dejaEcrit((await identique(tx, m)) === true);
}
