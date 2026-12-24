/**
 * T142 — la ferme du plan (T12) complétée d'asperges, pour l'écran « Dicter » (./../plantation.test.tsx)
 * et l'amorçage e2e (`/diagnostic/amorcer.html?jeu=asperges`).
 *   « Asperges » : 20 rangs A-01 … A-20 nord-sud, d'ouest en est ;
 *   « Asperges Sud » : 4 rangs S-01 … S-04 est-ouest (S-04 au nord), sans rien de planté.
 */
import type { BaseLocale } from '@planif/sync';
import { CREE_LE, FAMILLE, FERME } from '../../serie/test/ferme-serie.ts';

const id = (n: number) => `0192f0c1-0142-7000-8000-${n.toString(16).padStart(12, '0')}`;
const num = (i: number) => String(i + 1).padStart(2, '0');

export const A = {
  zone: id(1),
  sud: id(2),
  asperge: id(3),
  rangs: Array.from({ length: 20 }, (_, i) => id(100 + i)),
  rangsSud: Array.from({ length: 4 }, (_, i) => id(200 + i)),
} as const;
export const codeRang = (i: number) => `A-${num(i)}`;
export const codeSud = (i: number) => `S-${num(i)}`;

const contour = (l: number, h: number, x: number, y: number) =>
  JSON.stringify([
    { x: x - l / 2, y: y - h / 2 },
    { x: x + l / 2, y: y - h / 2 },
    { x: x + l / 2, y: y + h / 2 },
    { x: x - l / 2, y: y + h / 2 },
  ]);

export async function ajouterAsperges(base: Pick<BaseLocale, 'writeTransaction'>): Promise<void> {
  const horo = { cree_le: CREE_LE, modifie_le: CREE_LE, supprime_le: null };
  await base.writeTransaction(async (tx) => {
    const ajouter = async (table: string, l: Readonly<Record<string, string | number | null>>) => {
      const ligne = { ...l, ...horo };
      const colonnes = Object.keys(ligne);
      await tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, Object.values(ligne));
    };
    const zone = (zid: string, nom: string, c: string) => ajouter('zone', { id: zid, ferme_id: FERME, nom, zone_parente_id: null, type_abri: 'plein_champ', surface_m2: 1200, contour: c });
    await zone(A.zone, 'Asperges', contour(30, 40, 100, 100));
    // Le plus long côté est-ouest : cap de la zone 90°, ses rangs « droits » courent est-ouest.
    await zone(A.sud, 'Asperges Sud', contour(60, 20, 100, 40));
    const rang = (eid: string, zid: string, code: string, x: number) =>
      ajouter('emplacement', { id: eid, ferme_id: FERME, zone_id: zid, code, sorte: 'rang', longueur_m: 30, largeur_m: 0.8, nombre_places: null, actif_du: '2010-01-01', actif_au: null, remplace: '[]', placement_x_m: x, placement_y_m: 0, orientation_deg: 0 });
    for (const [i, r] of A.rangs.entries()) await rang(r, A.zone, codeRang(i), -14.25 + 1.5 * i);
    // Repère de la zone tournée : x' vers le sud ; S-04 (x' le plus petit) est au nord.
    for (const [i, r] of A.rangsSud.entries()) await rang(r, A.sud, codeSud(i), 2.25 - 1.5 * i);
    await ajouter('espece', { id: A.asperge, ferme_id: FERME, famille_id: FAMILLE.valerianacees, nom: 'Asperge', categorie: 'legume', perenne: 1, unite_recolte: 'kg', delai_retour_minimal_ans: null, delai_retour_conseille_ans: null });
  });
}
