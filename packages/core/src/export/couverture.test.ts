/** Tests d'acceptation T128 — la couverture des bâtiments dans l'export complet (JSON et CSV). */
import { beforeAll, describe, expect, it } from 'vitest';
import { chargerExport, type LigneLocale, type ModuleExport } from './test/contrat.ts';
import { lireCsv, objetsCsv } from './test/csv.ts';

let m: ModuleExport;
beforeAll(async () => {
  m = await chargerExport();
});

const uuid = (n: number): string => `0192f0c1-7a6e-7cc3-a880-${n.toString(16).padStart(12, '0')}`;
const FERME = uuid(1);
const horo = { cree_le: '2026-12-23T08:00:00.000Z', modifie_le: '2026-12-23T08:00:00.000Z', supprime_le: null };
const batiment = (n: number, fermeId: string, type: string, couverture: string | null) => ({
  id: uuid(n), ferme_id: fermeId, nom: `B${String(n)}`, type, longueur_m: 40, largeur_m: 8, hauteur_m: 4, centre_x_m: 0, centre_y_m: 0, orientation_deg: 0, couverture, ...horo,
});

describe('T128 : la couverture dans l’export', () => {
  it('batiment.csv et ferme.json la portent (nulle comprise), LISEZMOI la nomme ; rien de la ferme voisine', () => {
    const fichiers = m.construireExport({
      fermeId: FERME,
      genereLe: horo.cree_le,
      tables: {
        ferme: [{ id: FERME, nom: 'Ferme fictive', fuseau_horaire: 'Europe/Paris', position: null, origine_plan: null, unites: '{"longueur":"m","masse":"kg"}', ...horo }],
        batiment: [batiment(2, FERME, 'serre_chapelle', 'verre_solaire'), batiment(3, FERME, 'hangar', 'solaire'), batiment(4, FERME, 'hangar', null), batiment(5, uuid(99), 'serre_tunnel', 'verre')] as LigneLocale[],
      },
    });
    const contenu = (f: string): string => fichiers.find((x) => x.chemin === f)?.contenu ?? '';
    const json = JSON.parse(contenu('ferme.json')) as { tables: { batiment: Record<string, unknown>[] } };
    expect(json.tables.batiment.map((b) => b.couverture)).toEqual(['verre_solaire', 'solaire', null]);
    expect(objetsCsv(lireCsv(contenu('batiment.csv'))).map((b) => b.couverture)).toEqual(['verre_solaire', 'solaire', '']);
    expect(contenu('LISEZMOI.txt')).toContain('couverture');
  });
});
