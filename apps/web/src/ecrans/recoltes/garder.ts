/**
 * T168 — en fin de culture, « Garder 3,9 kg/m pour l'an prochain ? ». Sur accord seulement : le
 * rendement s'écrit dans l'itinéraire de la série (celui de la ferme ; d'un itinéraire de la
 * bibliothèque, jamais modifié, une copie « (ma ferme) »). Les séries existantes ne changent pas.
 * Les écritures sont celles de l'écran des itinéraires, qui savent s'annuler.
 */
import { avecUnite, lireRendement, propositionRendement, type RendementAttendu } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';
import { referenceSerie } from '../aujourdhui/quantite.ts';
import { nomAdapte, objetJson, versType, type TypeLu } from '../itineraires/calculs.ts';
import { requeteTypes } from '../itineraires/donnees.ts';
import { creerItineraire, modifierItineraire, nouvelId, ramener, supprimerItineraire, type ContexteEcriture } from '../itineraires/ecritures.ts';

type Ligne = Readonly<Record<string, string | number | null>>;

export interface Proposition {
  readonly texte: string;
  readonly rendement: RendementAttendu;
  /** Itinéraire de la ferme à modifier, ou celui de la bibliothèque à copier. */
  readonly itineraire: Ligne;
}

const chaine = (v: unknown): string => (typeof v === 'string' ? v : '');

export async function lireProposition(porte: PorteDonnees, fermeId: string, serieId: string, aujourdhui: string): Promise<Proposition | null> {
  const [s] = await porte.lire<Ligne>('SELECT itineraire_id, statut, prevu_fin_recolte FROM serie WHERE id = ? AND ferme_id = ? AND supprime_le IS NULL', [serieId, fermeId]);
  // Fin de culture : la fin de récolte prévue est passée, ou la série est terminée.
  if (s === undefined || s.statut === 'abandonnee' || !(s.statut === 'terminee' || chaine(s.prevu_fin_recolte) < aujourdhui)) return null;
  const ref = await referenceSerie((sql, p) => porte.lire<Ligne>(sql, p), fermeId, serieId);
  const rendement = propositionRendement({ rendement: ref.rendement, metres: ref.metres, plants: ref.plants, recoltes: ref.recoltes });
  if (rendement === null) return null;
  const SELECT = 'SELECT id, ferme_id, espece_id, variete_id, nom, mode, parametres FROM itineraire';
  const [source] = await porte.lire<Ligne>(`${SELECT} WHERE id = ? AND (ferme_id = ? OR ferme_id IS NULL) AND supprime_le IS NULL`, [chaine(s.itineraire_id), fermeId]);
  if (source === undefined) return null;
  // Déjà copié pour la ferme (autre série) : c'est la copie qui se règle.
  const [copie] =
    source.ferme_id === null
      ? await porte.lire<Ligne>(`${SELECT} WHERE espece_id = ? AND ferme_id = ? AND nom = ? AND supprime_le IS NULL`, [chaine(source.espece_id), fermeId, nomAdapte(chaine(source.nom))])
      : [];
  const itineraire = copie ?? source;
  const deja = lireRendement(objetJson(itineraire.parametres)?.rendementAttendu);
  if (deja?.par === rendement.par && deja.unite === rendement.unite && Number(deja.quantite.toPrecision(2)) === rendement.quantite) return null;
  const par = rendement.par === 'metre' ? '/m' : ' par plant';
  return { texte: `Garder ${avecUnite(rendement.quantite, rendement.unite)}${par} pour l’an prochain ?`, rendement, itineraire };
}

export interface Garde {
  readonly texte: string;
  annuler(): Promise<string | null>;
}

export async function garderRendement(ctx: ContexteEcriture, p: Proposition, aujourdhui: string): Promise<Garde> {
  const requete = requeteTypes(ctx.fermeId);
  const types = (await ctx.porte.lire<Ligne>(requete.sql, requete.parametres ?? [])).map(versType).filter((t): t is TypeLu => t !== null);
  const it = p.itineraire;
  const parametres = JSON.stringify({ ...objetJson(it.parametres), rendementAttendu: p.rendement });
  if (it.ferme_id === null) {
    const nom = nomAdapte(chaine(it.nom));
    const id = await creerItineraire(ctx, { ...it, id: nouvelId(ctx.maintenant), nom, parametres }, types);
    return { texte: `Gardé dans « ${nom} ». Les séries déjà prévues ne changent pas.`, annuler: () => supprimerItineraire(ctx, id, types) };
  }
  const avant = await modifierItineraire(ctx, chaine(it.id), { nom: chaine(it.nom), mode: chaine(it.mode), parametres }, [], types, aujourdhui);
  return { texte: `Gardé dans « ${chaine(it.nom)} ». Les séries déjà prévues ne changent pas.`, annuler: () => ramener(ctx, avant) };
}
