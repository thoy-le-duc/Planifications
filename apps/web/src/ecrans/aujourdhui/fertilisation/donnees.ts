/**
 * Saisie d'un apport (T54) : lectures (planches actives, produits fertilisants de la ferme) et
 * écriture par la porte, en ajout seul. Une saisie = UNE transaction ; la ligne est vérifiée par
 * les règles du serveur (`validerSaisie`) avant d'être écrite. Le détail vient du cœur
 * (`detailApport`) : produit de la ferme désigné par son id, ou texte libre (sans bilan).
 */
import { detailApport, validerSaisie, type DateCalendaire, type Id, type Quantite, type SourceSaisie } from '@planif/core';
import type { PorteDonnees, SaisieEvenement } from '@planif/sync';

/** Écriture refusée avant l'envoi (règle du serveur), avec un message clair. */
export class ApportRefuse extends Error {}

export interface PlancheActive {
  readonly id: string;
  readonly code: string;
}

export interface ProduitChoisissable {
  readonly id: string;
  readonly nom: string;
  readonly unite: string;
  /** T72 : pour avertir d'un liquide sans densité ou d'un solide compté en volume. */
  readonly forme: 'solide' | 'liquide';
  readonly densiteKgParL: number | null;
}

/** Paramètres : ferme, jour, jour. */
const SQL_PLANCHES = `SELECT id, code FROM emplacement WHERE ferme_id = ? AND supprime_le IS NULL AND actif_du <= ? AND (actif_au IS NULL OR actif_au > ?)`;

const SQL_PRODUITS = `SELECT id, nom, unite, forme, densite_kg_par_l FROM produit_fertilisant WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY nom, id`;

export async function lirePlanches(porte: PorteDonnees, fermeId: string, jour: string): Promise<PlancheActive[]> {
  const l = await porte.lire<{ id: string; code: string }>(SQL_PLANCHES, [fermeId, jour, jour]);
  return l.map((x) => ({ id: x.id, code: x.code })).sort((a, b) => a.code.localeCompare(b.code, 'fr', { numeric: true }) || a.id.localeCompare(b.id));
}

export async function lireProduits(porte: PorteDonnees, fermeId: string): Promise<ProduitChoisissable[]> {
  const l = await porte.lire<{ id: string; nom: string; unite: string; forme: string; densite_kg_par_l: number | null }>(SQL_PRODUITS, [fermeId]);
  return l.map((x) => ({ id: x.id, nom: x.nom, unite: x.unite, forme: x.forme === 'liquide' ? 'liquide' : 'solide', densiteKgParL: typeof x.densite_kg_par_l === 'number' ? x.densite_kg_par_l : null }));
}

export interface SaisieApport {
  readonly date: string;
  readonly emplacementIds: readonly string[];
  readonly categorie: 'fertilisation' | 'amendement';
  readonly produit: { readonly id: string | null; readonly nom: string };
  readonly quantite: Quantite;
}

/** Amendement de fond (compté en t ou m³) ou fertilisation (kg, L). */
export const categorieDe = (unite: string): 'fertilisation' | 'amendement' => (unite === 't' || unite === 'm3' ? 'amendement' : 'fertilisation');

/** L'événement d'un apport : le même au formulaire et à la voix (T143d, `source` 'voix'). */
export function saisieApport(s: SaisieApport, source: SourceSaisie = 'tap'): SaisieEvenement {
  return {
    type: 'intervention',
    date: s.date as DateCalendaire,
    source,
    culture: null,
    emplacementIds: s.emplacementIds as Id<'Emplacement'>[],
    note: null,
    photos: [],
    remplaceEvenement: null,
    detail: detailApport(s.categorie, s.produit, s.quantite),
  };
}

/** Écrit l'apport (une transaction) ; rend l'id de l'événement. */
export async function ecrireApport(porte: PorteDonnees, s: SaisieApport): Promise<string> {
  const e = porte.preparerSaisie(saisieApport(s));
  const r = validerSaisie(e.ligne);
  if (!r.ok) throw new ApportRefuse(r.erreur.message);
  await porte.ecrireEnsemble([e.ordre]);
  return e.id;
}
