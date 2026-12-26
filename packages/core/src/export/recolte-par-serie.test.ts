/** T168 — l'export gagne `recolte-par-serie.csv` : attendu et récolté de chaque série, une ligne par unité. */
import { beforeAll, describe, expect, it } from 'vitest';
import { chargerExport, type LigneLocale, type ModuleExport } from './test/contrat.ts';
import { lireCsv, objetsCsv } from './test/csv.ts';

let m: ModuleExport;
beforeAll(async () => {
  m = await chargerExport();
});

const uuid = (n: number): string => `0192f0c1-1680-7000-8000-${n.toString(16).padStart(12, '0')}`;
const [FERME, VOISINE, ESPECE, A, B, C] = [uuid(1), uuid(2), uuid(3), uuid(0x10), uuid(0x11), uuid(0x12)];
const LE = '2027-06-01T08:00:00.000Z';

const serie = (id: string, rendement: unknown, ferme = FERME): LigneLocale => ({
  id,
  ferme_id: ferme,
  espece_id: ESPECE,
  variete_id: null,
  parametres: JSON.stringify({ rendementAttendu: rendement }),
  prevu_debut_recolte: '2027-07-01',
  longueur_m: 30,
  nombre_plants: null,
  supprime_le: null,
});
const recolte = (n: number, serieId: string, quantite: number, unite = 'kg', autres: Record<string, string> = {}): LigneLocale => ({
  id: uuid(0x100 + n),
  ferme_id: FERME,
  type: 'recolte',
  date: '2027-07-02',
  horodatage: `2027-07-02T08:0${String(n)}:00.000Z`,
  serie_id: serieId,
  remplace_sorte: null,
  remplace_evenement_id: null,
  detail: JSON.stringify({ quantite, unite }),
  ...autres,
});

const lignes = () => {
  const fichiers = m.construireExport({
    fermeId: FERME,
    genereLe: LE,
    tables: {
      ferme: [{ id: FERME, nom: 'Jardins' }],
      espece: [{ id: ESPECE, ferme_id: null, nom: 'Tomate' }],
      serie: [serie(A, { par: 'metre', quantite: 3, unite: 'kg' }), serie(B, null), serie(C, null), serie(uuid(0x13), null, VOISINE)],
      occupation: [{ id: uuid(0x20), ferme_id: FERME, serie_id: A, longueur_m: 30, supprime_le: null }],
      evenement: [
        recolte(1, A, 80),
        recolte(2, A, 20),
        recolte(3, A, 900),
        recolte(4, A, 900, 'kg', { remplace_sorte: 'annulation', remplace_evenement_id: uuid(0x103) }),
        recolte(5, A, 12, 'botte'),
        recolte(6, B, 4.5),
      ],
    },
  });
  const f = fichiers.find((x) => x.chemin === 'recolte-par-serie.csv');
  if (f === undefined) throw new Error('recolte-par-serie.csv absent');
  return objetsCsv(lireCsv(f.contenu));
};

describe('T168 : recolte-par-serie.csv', () => {
  it('attendu et récolté par série et par unité ; annulée écartée ; autre ferme absente', () => {
    const l = lignes().map((x) => [x.serie_id, x.culture, x.unite, x.attendu, x.recolte]);
    expect(l).toEqual([
      [A, 'Tomate', 'kg', '90', '100'],
      [A, 'Tomate', 'botte', '', '12'],
      [B, 'Tomate', 'kg', '', '4,5'],
      [C, 'Tomate', '', '', ''],
    ]);
  });
});

describe('T168 : série « Jamais plantée »', () => {
  it('attendu vide, ses récoltes notées restent', () => {
    const fichiers = m.construireExport({
      fermeId: FERME,
      genereLe: LE,
      tables: {
        ferme: [{ id: FERME, nom: 'Jardins' }],
        espece: [{ id: ESPECE, ferme_id: null, nom: 'Tomate' }],
        serie: [{ ...serie(A, { par: 'metre', quantite: 3, unite: 'kg' }), statut: 'abandonnee' }],
        evenement: [recolte(1, A, 7)],
      },
    });
    const f = fichiers.find((x) => x.chemin === 'recolte-par-serie.csv');
    expect(objetsCsv(lireCsv(f?.contenu ?? '')).map((x) => [x.unite, x.attendu, x.recolte])).toEqual([['kg', '', '7']]);
  });
});
