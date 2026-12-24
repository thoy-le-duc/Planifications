/**
 * T143 — « je peux récolter ? » : jamais « oui ». La règle du délai avant récolte est celle du registre
 * phyto (`interdictionRecolte`, T52/T69), appelée ici sans la réécrire ; ce fichier n'ajoute que le doute :
 * un délai inconnu ou illisible, ou un téléphone pas à jour. Pur.
 */
import { ajouterJours, estDateValide, type DateCalendaire } from '../dates/index.ts';
import { DAR_MAX_JOURS, enVigueurDesTraitements, interdictionRecolte, type InterdictionRecolte } from '../phyto/index.ts';

/** Un traitement tel que la base le donne : le produit et la date de récolte peuvent manquer. */
export interface TraitementNote {
  readonly id: string;
  readonly date: string;
  readonly horodatage: string;
  readonly emplacementIds: readonly string[];
  readonly remplaceSorte: 'correction' | 'annulation' | null;
  readonly remplaceEvenementId: string | null;
  readonly produitPhytoId: string | null;
  readonly recolteAutoriseeLe: string | null;
  /** Série ou campagne ; null sans culture. */
  readonly cultureId: string | null;
}

export type VerdictRecolte = 'interdite' | 'doute' | 'aucun_delai_note';

export interface RecolteDemandee {
  readonly traitements: readonly TraitementNote[];
  readonly emplacementIds: readonly string[];
  /** Séries et campagnes qu'on veut récolter. */
  readonly cultureIds: readonly string[];
  readonly date: string;
  /** Faux : un traitement noté sur un autre téléphone peut manquer ici. */
  readonly donneesAJour: boolean;
}

export interface ReponseRecolte {
  readonly verdict: VerdictRecolte;
  /** 'interdite' : premier jour permis partout. */
  readonly recolteAutoriseeLe: string | null;
  /** Les emplacements interdits. */
  readonly emplacementIds: readonly string[];
  readonly interdiction: InterdictionRecolte | null;
  /** Le traitement au délai inconnu le plus récent qui touche la demande. */
  readonly douteux: TraitementNote | null;
}

const delaiConnu = (t: TraitementNote): t is TraitementNote & { readonly recolteAutoriseeLe: string } => estDateValide(t.date) && t.recolteAutoriseeLe !== null && estDateValide(t.recolteAutoriseeLe) && t.recolteAutoriseeLe >= t.date;

/** Un délai inconnu touche-t-il la demande ? Un traitement sans planche ni culture peut concerner n'importe laquelle. */
function peutToucher(t: TraitementNote, d: RecolteDemandee): boolean {
  const minuscules = (ids: readonly string[]) => new Set(ids.map((x) => x.toLowerCase()));
  const cultures = minuscules(d.cultureIds);
  const deLaCulture = t.cultureId !== null && cultures.has(t.cultureId.toLowerCase());
  if (t.emplacementIds.length === 0) return t.cultureId === null || deLaCulture;
  if (d.emplacementIds.length === 0) return deLaCulture;
  const vises = minuscules(d.emplacementIds);
  return t.emplacementIds.some((e) => vises.has(e.toLowerCase()));
}

export function recoltePossible(d: RecolteDemandee): ReponseRecolte {
  // Les corrections et annulations d'abord : une saisie au délai illisible peut avoir été corrigée, ou en corriger une autre.
  const enVigueur = enVigueurDesTraitements(d.traitements);
  const connus = enVigueur.filter(delaiConnu).map((t) => ({ ...t, produitPhytoId: t.produitPhytoId ?? '' }));
  let interdiction: InterdictionRecolte | null = null;
  const interdits = new Set<string>();
  for (const culture of d.cultureIds.length === 0 ? [null] : d.cultureIds) {
    const i = interdictionRecolte(connus, d.emplacementIds, d.date, culture);
    if (i === null) continue;
    for (const e of i.planches ?? d.emplacementIds) interdits.add(e);
    if (interdiction === null || i.recolteAutoriseeLe > interdiction.recolteAutoriseeLe) interdiction = i;
  }
  const depuis = ajouterJours(d.date as DateCalendaire, -DAR_MAX_JOURS);
  const [douteux = null] = enVigueur
    .filter((t) => {
      if (estDateValide(t.date) && (t.date > d.date || t.date < depuis)) return false;
      // Délai connu mais ni planche ni culture : on ne sait pas ce qu'il interdit.
      if (delaiConnu(t)) return t.emplacementIds.length === 0 && t.cultureId === null && d.date < t.recolteAutoriseeLe;
      return peutToucher(t, d);
    })
    .sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : a.id < b.id ? -1 : 1));
  return {
    verdict: interdiction !== null ? 'interdite' : douteux !== null || !d.donneesAJour ? 'doute' : 'aucun_delai_note',
    recolteAutoriseeLe: interdiction?.recolteAutoriseeLe ?? null,
    emplacementIds: d.emplacementIds.filter((e) => interdits.has(e)),
    interdiction,
    douteux,
  };
}
