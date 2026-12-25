/**
 * T144 — la « grande ferme » du remplissage : la ferme du plan, plus une zone « Grand champ » de 240
 * planches de 40 m, chacune avec dix séries passées ou en cours (2 400 occupations). Sert à mesurer
 * l'aperçu du remplissage (e2e/remplir.e2e.ts, `?jeu=serie&grande=1`).
 */
import type { BaseLocale } from '@planif/sync';
import { CREE_LE, ESPECE, FERME, ITINERAIRE, PARAMETRES, SAISON } from './ferme-serie.ts';

const id = (n: number) => `0192f0c1-1414-7000-8000-${n.toString(16).padStart(12, '0')}`;
export const GRAND_CHAMP = id(1);

export async function ajouterGrandChamp(base: Pick<BaseLocale, 'writeTransaction'>): Promise<void> {
  const horo = { cree_le: CREE_LE, modifie_le: CREE_LE, supprime_le: null };
  await base.writeTransaction(async (tx) => {
    const ajouter = async (table: string, l: Readonly<Record<string, string | number | null>>) => {
      const ligne = { ...l, ...horo };
      const colonnes = Object.keys(ligne);
      await tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, Object.values(ligne));
    };
    await ajouter('zone', { id: GRAND_CHAMP, ferme_id: FERME, nom: 'Grand champ', zone_parente_id: null, type_abri: 'plein_champ', surface_m2: 12_000 });
    for (let p = 0; p < 240; p += 1) {
      const planche = id(0x1000 + p);
      await ajouter('emplacement', { id: planche, ferme_id: FERME, zone_id: GRAND_CHAMP, code: `G-P${String(p + 1).padStart(3, '0')}`, sorte: 'planche', longueur_m: 40, largeur_m: 0.8, nombre_places: null, actif_du: '2020-01-01', actif_au: null, remplace: '[]' });
      for (let k = 0; k < 10; k += 1) {
        const serie = id(0x10_000 + p * 10 + k);
        const annee = String(2019 + k);
        const [du, au] = [`${annee}-04-01`, `${annee}-09-01`];
        await ajouter('serie', { id: serie, ferme_id: FERME, saison_id: SAISON.s2027, espece_id: ESPECE.batavia, variete_id: null, itineraire_id: ITINERAIRE.bataviaEte, parametres: JSON.stringify(PARAMETRES.bataviaEte), ancre_type: 'plantation', ancre_date: du, prevu_semis_pepiniere: null, prevu_mise_en_place: du, prevu_debut_recolte: au, prevu_fin_recolte: au, longueur_m: 10, nombre_plants: null, statut: 'prevue', rotation_acceptee: null });
        await ajouter('occupation', { id: id(0x20_000 + p * 10 + k), ferme_id: FERME, emplacement_id: planche, serie_id: serie, plantation_id: null, evenement_id: null, longueur_m: 10, nombre_places: null, position_m: k % 2 === 0 ? 0 : null, prevu_du: du, prevu_au: au, reel_du: null, reel_au: null });
      }
    }
  });
}
