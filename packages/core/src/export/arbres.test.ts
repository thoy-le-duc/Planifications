/**
 * Tests d'acceptation T111 — export complet (CLAUDE.md, principe 5) : `arbre.csv` et `surface_plan.csv` (et ferme.json).
 *   arbre         id, ferme_id (texte), x_m, y_m, rayon_m, hauteur_m (reel), sorte, groupe (texte), horodatages
 *   surface_plan  id, ferme_id, genre, nom (texte), contour (json), horodatages
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { chargerExport, type LigneLocale, type ModuleExport } from './test/contrat.ts';
import { lireCsv, objetsCsv } from './test/csv.ts';

let m: ModuleExport;
beforeAll(async () => {
  m = await chargerExport();
});

const uuid = (n: number): string => `0192f0c1-1110-7cc3-a280-${n.toString(16).padStart(12, '0')}`;
const FERME = uuid(1);
const AUTRE = uuid(99);
const horo = { cree_le: '2026-12-22T08:00:00.000Z', modifie_le: '2026-12-22T08:00:00.000Z', supprime_le: null };
const CONTOUR = [{ x: 0, y: 0 }, { x: 10.5, y: 0 }, { x: 10.5, y: 4 }];

function tables(): Record<string, LigneLocale[]> {
  const arbre = (n: number, f: string, groupe: string | null): LigneLocale => ({ id: uuid(n), ferme_id: f, x_m: 12.5, y_m: -40, rayon_m: 3.25, hauteur_m: 9, sorte: 'noyer', groupe, ...horo });
  return {
    ferme: [{ id: FERME, nom: 'Ferme d’essai', fuseau_horaire: 'Europe/Paris', position: null, origine_plan: null, unites: null, ...horo }],
    arbre: [arbre(2, FERME, 'Rangée A'), arbre(3, FERME, null), arbre(4, AUTRE, 'Voisins')],
    surface_plan: [
      { id: uuid(5), ferme_id: FERME, genre: 'bassin', nom: 'Bassin A', contour: JSON.stringify(CONTOUR), ...horo },
      { id: uuid(6), ferme_id: AUTRE, genre: 'cour', nom: 'Cour voisine', contour: JSON.stringify(CONTOUR), ...horo },
    ],
  };
}
const fichiers = (t = tables()) => m.construireExport({ fermeId: FERME, genereLe: horo.cree_le, tables: t });
const contenu = (f: ReturnType<typeof fichiers>, chemin: string): string => {
  const x = f.find((y) => y.chemin === chemin);
  if (x === undefined) throw new Error(`fichier absent de l'archive : ${chemin}`);
  return x.contenu;
};
const types = (t: string) => Object.fromEntries(Object.entries(m.TABLES_EXPORTEES[t]?.colonnes ?? {}).map(([c, x]) => [c, x.type]));
const HORO = { cree_le: 'instant', modifie_le: 'instant', supprime_le: 'instant' };

describe('T111 : export des arbres et des surfaces', () => {
  it('colonnes et types', () => {
    expect(types('arbre')).toEqual({ id: 'texte', ferme_id: 'texte', x_m: 'reel', y_m: 'reel', rayon_m: 'reel', hauteur_m: 'reel', sorte: 'texte', groupe: 'texte', ...HORO });
    expect(types('surface_plan')).toEqual({ id: 'texte', ferme_id: 'texte', genre: 'texte', nom: 'texte', contour: 'json', ...HORO });
    expect(m.TABLES_EXPORTEES.arbre?.colonnes.rayon_m?.description).toMatch(/mètres/i);
    expect(m.TABLES_EXPORTEES.surface_plan?.colonnes.contour?.description).toMatch(/mètres/i);
  });

  it('arbre.csv et surface_plan.csv : la ferme seule, rien de la voisine', () => {
    const f = fichiers();
    const arbres = objetsCsv(lireCsv(contenu(f, 'arbre.csv')));
    expect(arbres.map((l) => [l.sorte, l.groupe, l.rayon_m, l.x_m])).toEqual([['noyer', 'Rangée A', '3,25', '12,5'], ['noyer', '', '3,25', '12,5']]);
    const surfaces = objetsCsv(lireCsv(contenu(f, 'surface_plan.csv')));
    expect(surfaces.map((l) => l.nom)).toEqual(['Bassin A']);
    expect(JSON.parse(surfaces[0]?.contour ?? 'null')).toEqual(CONTOUR);
  });

  it('ferme.json : valeurs typées, contour décodé, aucune ligne d’une autre ferme', () => {
    const j = JSON.parse(contenu(fichiers(), 'ferme.json')) as { tables: Record<string, Record<string, unknown>[] | undefined> };
    expect(j.tables.arbre).toHaveLength(2);
    expect(j.tables.arbre?.[0]).toMatchObject({ rayon_m: 3.25, groupe: 'Rangée A' });
    expect(j.tables.surface_plan).toHaveLength(1);
    expect(j.tables.surface_plan?.[0]).toMatchObject({ genre: 'bassin', contour: CONTOUR });
  });

  it('une base d’avant la mise à jour (ni arbre ni surface) : deux fichiers réduits à l’en-tête', () => {
    const f = fichiers({ ferme: tables().ferme ?? [] });
    for (const t of ['arbre', 'surface_plan']) expect(lireCsv(contenu(f, `${t}.csv`)).lignes, t).toHaveLength(0);
  });
});
