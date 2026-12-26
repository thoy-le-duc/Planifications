/**
 * T168 — recolte-par-serie.csv : l'attendu (la règle de ../planification/recolte-attendue.ts) et le
 * récolté (récoltes en vigueur) de chaque série non supprimée, une ligne par unité, jamais
 * additionnées entre elles. Générateur, comme les autres fichiers calculés.
 */
import type { UniteRecolte } from '../domaine/index.ts';
import { enVigueurDesTraitements as enVigueur } from '../phyto/index.ts';
import { attenduDeSerie, metresDeSerie, occupationDeSerie, type OccupationDeSerie } from '../planification/recolte-attendue.ts';

import type { ValeurLocale as Valeur } from './index.ts';
type Ligne = Readonly<Record<string, Valeur>>;
type Tables = Readonly<Record<string, readonly Ligne[] | undefined>>;

/** Ce qui est lu de chaque table (le reste ne sert pas : moins de mémoire). */
export const COLONNES_RECOLTE: Readonly<Record<string, readonly string[]>> = {
  serie: ['id', 'ferme_id', 'espece_id', 'variete_id', 'parametres', 'prevu_debut_recolte', 'longueur_m', 'nombre_plants', 'statut', 'supprime_le'],
  occupation: ['ferme_id', 'serie_id', 'longueur_m', 'prevu_du', 'prevu_au', 'reel_du', 'reel_au', 'supprime_le'],
  evenement: ['id', 'ferme_id', 'type', 'serie_id', 'horodatage', 'remplace_sorte', 'remplace_evenement_id', 'detail'],
  espece: ['id', 'ferme_id', 'nom'],
  variete: ['id', 'ferme_id', 'nom'],
};

const PAQUET = 500;
const chaine = (v: Valeur | undefined): string => (typeof v === 'string' ? v : '');
const nombre = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const json = (v: Valeur | undefined): unknown => {
  try {
    return typeof v === 'string' ? (JSON.parse(v) as unknown) : null;
  } catch {
    return null;
  }
};
const deLaFerme = (tables: Tables, nom: string, fermeId: string): readonly Ligne[] => (tables[nom] ?? []).filter((l) => l.ferme_id === fermeId);
const UNITES: readonly UniteRecolte[] = ['kg', 'botte', 'piece', 'barquette'];

export function* lignesRecolteParSerie(tables: Tables, fermeId: string): Generator<void, Ligne[], undefined> {
  const noms = (nom: string) => new Map((tables[nom] ?? []).filter((l) => l.ferme_id === null || l.ferme_id === fermeId).map((l) => [chaine(l.id), chaine(l.nom)]));
  const especes = noms('espece');
  const varietes = noms('variete');

  const occupes = new Map<string, OccupationDeSerie[]>();
  for (const o of deLaFerme(tables, 'occupation', fermeId)) {
    if (o.supprime_le != null) continue;
    const siennes = occupes.get(chaine(o.serie_id));
    if (siennes === undefined) occupes.set(chaine(o.serie_id), [occupationDeSerie(o)]);
    else siennes.push(occupationDeSerie(o));
  }

  const recoltes = enVigueur(
    deLaFerme(tables, 'evenement', fermeId)
      .filter((e) => e.type === 'recolte')
      .map((e) => ({
        id: chaine(e.id),
        horodatage: chaine(e.horodatage),
        remplaceEvenementId: chaine(e.remplace_evenement_id) || null,
        remplaceSorte: e.remplace_sorte === 'correction' || e.remplace_sorte === 'annulation' ? e.remplace_sorte : null,
        e,
      })),
  );
  yield;
  /** Centièmes récoltés, par série puis par unité. */
  const parSerie = new Map<string, Map<string, number>>();
  for (const { e } of recoltes) {
    const d = json(e.detail) as { quantite?: unknown; unite?: unknown } | null;
    const q = nombre(d?.quantite);
    if (q === null || typeof d?.unite !== 'string') continue;
    const unites = parSerie.get(chaine(e.serie_id)) ?? new Map<string, number>();
    parSerie.set(chaine(e.serie_id), unites.set(d.unite, (unites.get(d.unite) ?? 0) + Math.round(q * 100)));
  }

  const lignes: Ligne[] = [];
  for (const [i, s] of deLaFerme(tables, 'serie', fermeId).entries()) {
    if (i % PAQUET === PAQUET - 1) yield;
    if (s.supprime_le != null) continue;
    const id = chaine(s.id);
    const prevu = attenduDeSerie({ parametres: json(s.parametres), metres: metresDeSerie(occupes.get(id) ?? [], nombre(s.longueur_m)), nombrePlants: nombre(s.nombre_plants) });
    // « Jamais plantée » : plus rien n'en est attendu ; ses récoltes notées restent.
    const attendu = s.statut === 'abandonnee' ? null : prevu.attendu;
    const recolte = parSerie.get(id);
    const commun = {
      serie_id: id,
      culture: [especes.get(chaine(s.espece_id)), varietes.get(chaine(s.variete_id))].filter(Boolean).join(' '),
      debut_recolte_prevu: chaine(s.prevu_debut_recolte) || null,
    };
    const unites = UNITES.filter((u) => u === attendu?.unite || recolte?.has(u) === true);
    if (unites.length === 0) lignes.push({ ...commun, unite: null, attendu: null, recolte: null });
    for (const unite of unites) {
      const r = recolte?.get(unite);
      lignes.push({ ...commun, unite, attendu: attendu?.unite === unite ? Math.round(attendu.quantite * 100) / 100 : null, recolte: r === undefined ? null : r / 100 });
    }
  }
  return lignes;
}
