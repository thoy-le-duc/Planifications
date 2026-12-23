/**
 * T105 — la ferme du plan (T12, ../../serie/test/ferme-serie.ts) complétée pour dicter :
 * « Serre à légumes E » → zone E1 de 4 planches P1…P4, Tomate (un rang par planche ; Cœur de
 * pigeon, Capriccio), Radis (semis direct, 4 rangs).
 */
import type { BaseMemoire } from '../../../../../../packages/sync/src/test/base-memoire.ts';
import { CREE_LE, FAMILLE, FERME } from '../../serie/test/ferme-serie.ts';

const id = (n: number) => `0192f0c1-0105-7000-8000-${n.toString(16).padStart(12, '0')}`;

export const D = {
  serreE: id(1),
  e1: id(2),
  planches: [id(3), id(4), id(5), id(6)] as const,
  tomate: id(7),
  coeur: id(8),
  capriccio: id(9),
  radis: id(10),
  itTomate: id(11),
  itRadis: id(12),
} as const;

const COMMUN = {
  periodeUsage: null,
  typeAbri: 'serre',
  dureeAvantRecolteJours: 60,
  fenetreRecolteJours: 60,
  margeSecurite: 10,
  rendementAttendu: null,
  perenne: null,
};

export async function ajouterFermeDictee(base: BaseMemoire): Promise<void> {
  const horo = { cree_le: CREE_LE, modifie_le: CREE_LE, supprime_le: null };
  await base.writeTransaction(async (tx) => {
    const ajouter = async (table: string, l: Readonly<Record<string, string | number | null>>) => {
      const ligne = { ...l, ...horo };
      const colonnes = Object.keys(ligne);
      await tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, Object.values(ligne));
    };
    await ajouter('zone', { id: D.serreE, ferme_id: FERME, nom: 'Serre à légumes E', zone_parente_id: null, type_abri: 'serre', surface_m2: 400 });
    await ajouter('zone', { id: D.e1, ferme_id: FERME, nom: 'E1', zone_parente_id: D.serreE, type_abri: 'serre', surface_m2: 100 });
    for (const [i, planche] of D.planches.entries()) {
      await ajouter('emplacement', { id: planche, ferme_id: FERME, zone_id: D.e1, code: `P${String(i + 1)}`, sorte: 'planche', longueur_m: 30, largeur_m: 0.8, nombre_places: null, actif_du: '2020-01-01', actif_au: null, remplace: '[]' });
    }
    for (const [espece, nom, unite] of [[D.tomate, 'Tomate', 'kg'], [D.radis, 'Radis', 'botte']] as const) {
      await ajouter('espece', { id: espece, ferme_id: FERME, famille_id: FAMILLE.valerianacees, nom, categorie: 'legume', perenne: 0, unite_recolte: unite, delai_retour_minimal_ans: null, delai_retour_conseille_ans: null });
    }
    for (const [variete, nom] of [[D.coeur, 'Cœur de pigeon'], [D.capriccio, 'Capriccio']] as const) {
      await ajouter('variete', { id: variete, ferme_id: FERME, espece_id: D.tomate, nom, fournisseur: null, poids_mille_graines_g: null, taux_germination: null });
    }
    const itineraires = [
      [D.itTomate, D.tomate, 'plant_achete', { mode: 'plant_achete', ...COMMUN, densite: { facon: 'ecartement', rangsParPlanche: 1, ecartementSurRangCm: 50 } }],
      [D.itRadis, D.radis, 'semis_direct', { mode: 'semis_direct', ...COMMUN, densite: { facon: 'metre_lineaire', rangsParPlanche: 4, grainesParMetre: 40 }, grainesParPoquet: null }],
    ] as const;
    for (const [it, espece, mode, p] of itineraires) {
      await ajouter('itineraire', { id: it, ferme_id: FERME, espece_id: espece, variete_id: null, nom: mode, mode, parametres: JSON.stringify(p) });
    }
  });
}
