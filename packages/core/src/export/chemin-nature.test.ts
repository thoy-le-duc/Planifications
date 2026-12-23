/**
 * Tests d'acceptation T133 — la nature des chemins dans l'export complet (JSON et CSV).
 * Contrat : ../placement/chemins-nature.test.ts.
 */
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
const chemin = (n: number, fermeId: string, nature: string | null) => ({ id: uuid(n), ferme_id: fermeId, nom: null, points: '[{"x":0,"y":0},{"x":10,"y":0}]', largeur_m: 3, nature, ...horo });

describe('T133 : la nature des chemins dans l’export', () => {
  it('chemin.csv et ferme.json la portent (nulle comprise) ; rien de la ferme voisine', () => {
    const fichiers = m.construireExport({
      fermeId: FERME,
      genereLe: horo.cree_le,
      tables: {
        ferme: [{ id: FERME, nom: 'Ferme fictive', fuseau_horaire: 'Europe/Paris', position: null, origine_plan: null, unites: '{"longueur":"m","masse":"kg"}', ...horo }],
        chemin: [chemin(2, FERME, 'route'), chemin(3, FERME, 'piste'), chemin(4, FERME, null), chemin(5, uuid(99), 'route')] as LigneLocale[],
      },
    });
    const contenu = (f: string): string => fichiers.find((x) => x.chemin === f)?.contenu ?? '';
    const json = JSON.parse(contenu('ferme.json')) as { tables: { chemin: Record<string, unknown>[] } };
    expect(json.tables.chemin.map((c) => c.nature)).toEqual(['route', 'piste', null]);
    const csv = objetsCsv(lireCsv(contenu('chemin.csv')));
    expect(csv.map((c) => c.nature)).toEqual(['route', 'piste', '']);
  });
});
