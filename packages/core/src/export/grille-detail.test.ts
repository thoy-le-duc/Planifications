/**
 * Tests d'acceptation T127 — export complet et relecture de la grille détaillée.
 * Contrat : ../placement/test/contrat-serre-un-batiment.ts.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { validerPlacement } from '../placement/index.ts';
import { GRILLE_GRANDE_SERRE } from '../placement/test/contrat-serre-un-batiment.ts';
import { chargerExport, type LigneLocale, type ModuleExport } from './test/contrat.ts';
import { lireCsv, objetsCsv } from './test/csv.ts';

let m: ModuleExport;
beforeAll(async () => {
  m = await chargerExport();
});

const uuid = (n: number): string => `0192f0c1-7a6e-7cc3-a880-${n.toString(16).padStart(12, '0')}`;
const FERME = uuid(1);
const horo = { cree_le: '2026-12-23T08:00:00.000Z', modifie_le: '2026-12-23T08:00:00.000Z', supprime_le: null };
const batiment = (id: string, nom: string, fermeId: string, detail: string | null) => ({
  id, ferme_id: fermeId, nom, type: 'serre_chapelle', longueur_m: 300.8, largeur_m: 124.8, hauteur_m: 6, centre_x_m: 0, centre_y_m: 0,
  orientation_deg: 0, zone_id: null, nb_chapelles: 13, nb_troncons: 2, largeur_allee_m: 4.8, grille_detail: detail, ...horo,
});
const fichiers = () =>
  m.construireExport({
    fermeId: FERME,
    genereLe: horo.cree_le,
    tables: {
      ferme: [{ id: FERME, nom: 'Ferme de Benoît', fuseau_horaire: 'Europe/Paris', position: null, origine_plan: null, unites: '{"longueur":"m","masse":"kg"}', ...horo }],
      batiment: [
        batiment(uuid(2), 'Grande serre', FERME, JSON.stringify(GRILLE_GRANDE_SERRE)),
        batiment(uuid(3), 'Serre du voisin', uuid(99), JSON.stringify({ troncons_m: [300.8], allees_m: [], exceptions: [] })),
      ] as LigneLocale[],
    },
  });
const contenu = (chemin: string): string => fichiers().find((f) => f.chemin === chemin)?.contenu ?? '';

describe('T127 : la grille détaillée dans l’export', () => {
  it('batiment.csv et ferme.json la portent, relisible à l’identique par le cœur ; rien de la ferme voisine', () => {
    const json = JSON.parse(contenu('ferme.json')) as { tables: { batiment: Record<string, unknown>[] } };
    const [b, autre] = json.tables.batiment;
    expect(autre).toBeUndefined();
    expect(b?.grille_detail).toEqual(GRILLE_GRANDE_SERRE);
    const r = validerPlacement({ table: 'batiment', ligne: b ?? {} });
    expect(r.ok && (r.valeur as unknown as { grille_detail?: unknown }).grille_detail).toEqual(GRILLE_GRANDE_SERRE);
    const csv = objetsCsv(lireCsv(contenu('batiment.csv')));
    expect(csv).toHaveLength(1);
    expect(JSON.parse(csv[0]?.grille_detail ?? 'null')).toEqual(GRILLE_GRANDE_SERRE);
    expect(contenu('LISEZMOI.txt')).toContain('grille_detail');
  });
});
