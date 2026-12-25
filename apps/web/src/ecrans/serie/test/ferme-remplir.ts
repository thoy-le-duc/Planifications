/**
 * T144 — la ferme du plan (./ferme-serie.ts) arrangée pour remplir : le Tunnel 2 a quatre planches de
 * 40 m libres (T2-P01 à T2-P04), placées d'ouest en est, et les itinéraires de batavia sont à 1 rang
 * tous les 50 cm (80 plants par planche). La batavia et la fraise d'origine sont supprimées.
 */
import type { BaseLocale } from '@planif/sync';
import { CREE_LE, EMPLACEMENT, FERME, ITINERAIRE, OCCUPATION_FRAISE, OCCUPATION_LAITUE, PARAMETRES, PLANTATION_FRAISE, SERIE_LAITUE, ZONE } from './ferme-serie.ts';

export const P4 = '0192f0c1-1212-7000-8000-0000000000a4';
export const TUNNEL = [EMPLACEMENT.t2p01, EMPLACEMENT.t2p02, EMPLACEMENT.t2p03, P4] as const;
export const UN_RANG = { facon: 'ecartement', rangsParPlanche: 1, ecartementSurRangCm: 50 } as const;

type Ecrire = Pick<BaseLocale, 'writeTransaction'>;

async function executer(base: Ecrire, ordres: readonly (readonly [string, readonly (string | number | null)[]])[]): Promise<void> {
  await base.writeTransaction(async (tx) => {
    for (const [sql, p] of ordres) await tx.execute(sql, [...p]);
  });
}

async function inserer(base: Ecrire, table: string, ligne: Readonly<Record<string, string | number | null>>): Promise<void> {
  const l = { ...ligne, cree_le: CREE_LE, modifie_le: CREE_LE, supprime_le: null };
  const colonnes = Object.keys(l);
  await executer(base, [[`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, Object.values(l)]]);
}

/** Le Tunnel 2 sous sa serre (repère nord), les planches à x = 1, 3, 5, 7 m. */
export async function placerTunnel(base: Ecrire): Promise<void> {
  await inserer(base, 'batiment', { id: '0192f0c1-1212-7000-8000-0000000000b1', ferme_id: FERME, nom: 'Tunnel 2', type: 'serre_tunnel', longueur_m: 44, largeur_m: 12, hauteur_m: 3, centre_x_m: 0, centre_y_m: 0, orientation_deg: 0, zone_id: ZONE.tunnel2 });
  await executer(base, TUNNEL.map((id, i) => ['UPDATE emplacement SET placement_x_m = ?, placement_y_m = 0, orientation_deg = 0 WHERE id = ?', [1 + 2 * i, id]] as const));
}

export async function preparerRemplissage(base: Ecrire): Promise<void> {
  await inserer(base, 'emplacement', { id: P4, ferme_id: FERME, zone_id: ZONE.tunnel2, code: 'T2-P04', sorte: 'planche', longueur_m: 40, largeur_m: 0.8, nombre_places: null, actif_du: '2020-01-01', actif_au: null, remplace: '[]' });
  await executer(base, [
    ...TUNNEL.map((id) => ['UPDATE emplacement SET longueur_m = 40 WHERE id = ?', [id]] as const),
    ...(['bataviaPrintemps', 'bataviaEte'] as const).map((k) => ['UPDATE itineraire SET parametres = ? WHERE id = ?', [JSON.stringify({ ...PARAMETRES[k], densite: UN_RANG }), ITINERAIRE[k]]] as const),
    ['UPDATE serie SET supprime_le = ? WHERE id = ?', [CREE_LE, SERIE_LAITUE]],
    ['UPDATE plantation SET supprime_le = ? WHERE id = ?', [CREE_LE, PLANTATION_FRAISE]],
    ['UPDATE occupation SET supprime_le = ? WHERE id IN (?, ?)', [CREE_LE, OCCUPATION_LAITUE, OCCUPATION_FRAISE]],
  ]);
}

let n = 0;
/** Une série de batavia et ses occupations déjà là, aux dates et places données. */
export async function cultiver(base: Ecrire, saisonId: string, especeId: string, itineraireId: string, du: string, au: string, places: readonly (readonly [string, number, number | null])[]): Promise<{ serie: string; occupations: string[] }> {
  const id = () => `0192f0c1-1212-7000-8000-${(0xc000 + (n += 1)).toString(16).padStart(12, '0')}`;
  const serie = id();
  await inserer(base, 'serie', { id: serie, ferme_id: FERME, saison_id: saisonId, espece_id: especeId, variete_id: null, itineraire_id: itineraireId, parametres: JSON.stringify({ ...PARAMETRES.bataviaPrintemps, densite: UN_RANG }), ancre_type: 'plantation', ancre_date: du, prevu_semis_pepiniere: null, prevu_mise_en_place: du, prevu_debut_recolte: au, prevu_fin_recolte: au, longueur_m: places.reduce((s, p) => s + p[1], 0), nombre_plants: null, statut: 'prevue', rotation_acceptee: null });
  const occupations: string[] = [];
  for (const [emplacement, longueur, position] of places) {
    const o = id();
    occupations.push(o);
    await inserer(base, 'occupation', { id: o, ferme_id: FERME, emplacement_id: emplacement, serie_id: serie, plantation_id: null, evenement_id: null, longueur_m: longueur, nombre_places: null, position_m: position, prevu_du: du, prevu_au: au, reel_du: null, reel_au: null });
  }
  return { serie, occupations };
}
