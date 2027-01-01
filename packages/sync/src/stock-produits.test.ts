/**
 * Tests d'acceptation T195, téléphone (docs/backlog/T195-stock-produits.md) : la table
 * `mouvement_produit_phyto` du schéma local, deux téléphones hors ligne, l'export complet.
 * Les mouvements et les traitements ne sont que des ajouts : après la synchro, chaque téléphone a
 * l'union des lignes et calcule le même stock, sans compteur à réconcilier.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as coeur from '@planif/core';
import type { Id } from '@planif/core';
import type { ModuleStockPhyto, MouvementPhytoLu, TraitementStock } from '../../core/src/phyto/test/contrat-stock.ts';
import { creerPorte } from './porte.ts';
import { SCHEMA_LOCAL, TABLES_LOCALES } from './schema.ts';
import { creerBaseMemoire, type BaseMemoire } from './test/base-memoire.ts';
import { exigerExporterFerme } from './test/contrat-export.ts';
import { lireZip, texteZip } from './test/zip.ts';

const id = (n: number) => `0192f0c1-1951-7000-8000-${n.toString(16).padStart(12, '0')}`;
const FERME = id(1);
const AUTRE_FERME = id(2);
const UTILISATEUR = id(3);
const BOUILLIE = id(4);

const tables = TABLES_LOCALES as Readonly<Record<string, Readonly<Record<string, string>>>>;

function exigerTable(): void {
  if (tables.mouvement_produit_phyto === undefined) throw new Error('TABLES_LOCALES ne contient pas encore mouvement_produit_phyto (T195)');
}

async function ecrireMouvement(base: BaseMemoire, mouvementId: string, motif: string, quantite: number, creeLe: string, cible: string | null = null, fermeId = FERME, lot: string | null = null): Promise<void> {
  await base.execute(
    `INSERT INTO mouvement_produit_phyto (id, ferme_id, produit_phyto_id, date, quantite, unite, motif, mouvement_annule_id, numero_lot, note, cree_le) VALUES (?, ?, ?, ?, ?, 'L', ?, ?, ?, NULL, ?)`,
    [mouvementId, fermeId, BOUILLIE, creeLe.slice(0, 10), quantite, motif, cible, lot, creeLe],
  );
}
const acheter = (base: BaseMemoire, mouvementId: string, quantite: number, fermeId = FERME, lot: string | null = null) =>
  ecrireMouvement(base, mouvementId, 'achat', quantite, '2027-03-01T08:00:00.000Z', null, fermeId, lot);

async function traiter(base: BaseMemoire, evenementId: string): Promise<void> {
  await base.execute(
    `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, emplacement_ids, photos, detail, cree_le)
     VALUES (?, ?, 'traitement', '2027-03-10', '2027-03-10T07:00:00.000Z', ?, 'tap', '[]', '[]', ?, '2027-03-10T07:00:00.000Z')`,
    [evenementId, FERME, UTILISATEUR, JSON.stringify({ produitPhytoId: BOUILLIE, dose: { valeur: 16, unite: 'L/ha' }, surfaceTraiteeM2: 300, cible: 'mildiou', operateur: '', recolteAutoriseeLe: '2027-03-13' })],
  );
}

/** Le reste calculé depuis les lignes de la base du téléphone. */
function reste(base: BaseMemoire): number | undefined {
  const m = coeur as unknown as Partial<ModuleStockPhyto>;
  if (m.calculerStockPhyto === undefined) throw new Error('@planif/core n’exporte pas encore calculerStockPhyto (T195)');
  const mouvements = base
    .lireDirect<{ id: string; produit_phyto_id: string; date: string; quantite: number; unite: 'L'; motif: MouvementPhytoLu['motif']; cree_le: string; mouvement_annule_id: string | null }>('SELECT * FROM mouvement_produit_phyto WHERE ferme_id = ?', [FERME])
    .map((l): MouvementPhytoLu => ({ id: l.id, produitPhytoId: l.produit_phyto_id, date: l.date, quantite: l.quantite, unite: l.unite, motif: l.motif, creeLe: l.cree_le, mouvementAnnuleId: l.mouvement_annule_id }));
  const traitements = base
    .lireDirect<{ id: string; horodatage: string; date: string; detail: string }>("SELECT * FROM evenement WHERE ferme_id = ? AND type = 'traitement'", [FERME])
    .map((l): TraitementStock => {
      const d = JSON.parse(l.detail) as { produitPhytoId: string; dose: { valeur: number; unite: string }; surfaceTraiteeM2: number };
      return { id: l.id, horodatage: l.horodatage, date: l.date, remplaceSorte: null, remplaceEvenementId: null, produitPhytoId: d.produitPhytoId, dose: d.dose, surfaceTraiteeM2: d.surfaceTraiteeM2 };
    });
  return m.calculerStockPhyto({ mouvements, traitements }).find((s) => s.produitPhytoId === BOUILLIE)?.reste;
}

let a: BaseMemoire;
let b: BaseMemoire;

beforeEach(() => {
  a = creerBaseMemoire(SCHEMA_LOCAL);
  b = creerBaseMemoire(SCHEMA_LOCAL);
});
afterEach(() => {
  a.fermer();
  b.fermer();
});

describe('T195 : sur le téléphone', () => {
  it('le schéma local a la table et ses colonnes (quantité en réel)', () => {
    exigerTable();
    expect(Object.keys(tables.mouvement_produit_phyto ?? {}).sort()).toEqual(['cree_le', 'date', 'ferme_id', 'motif', 'mouvement_annule_id', 'note', 'numero_lot', 'produit_phyto_id', 'quantite', 'unite']);
    expect(tables.mouvement_produit_phyto?.quantite).toBe('reel');
  });

  it('deux téléphones hors ligne achètent et traitent : après la synchro, le même reste sur les deux', async () => {
    exigerTable();
    await acheter(a, id(10), 5);
    await traiter(a, id(11));
    await acheter(b, id(20), 2);
    await traiter(b, id(21));
    expect(reste(a)).toBe(4_520_000);
    expect(reste(b)).toBe(1_520_000);
    // La synchro : chacun reçoit les lignes de l'autre (dans un autre ordre d'arrivée).
    await traiter(a, id(21));
    await acheter(a, id(20), 2);
    await acheter(b, id(10), 5);
    await traiter(b, id(11));
    expect(reste(a)).toBe(6_040_000);
    expect(reste(b)).toBe(6_040_000);
  });

  it.each([
    ['A puis B', false],
    ['B puis A', true],
  ])('deux inventaires hors ligne (%s) : le plus récent compte, jamais la somme', async (_ordre, inverse) => {
    exigerTable();
    type Compte = [string, string, number, string];
    const a1: Compte = [id(40), 'inventaire', 3, '2027-03-15T08:00:00.000Z'];
    const b1: Compte = [id(41), 'inventaire', 2, '2027-03-15T09:00:00.000Z'];
    for (const [telephone, sien, autre] of [[a, a1, b1], [b, b1, a1]] as const) {
      await acheter(telephone, id(10), 5);
      for (const m of inverse ? [autre, sien] : [sien, autre]) await ecrireMouvement(telephone, ...m);
    }
    expect(reste(a)).toBe(2_000_000);
    expect(reste(b)).toBe(2_000_000);
    // Le dernier annulé sur un téléphone, deux fois (les deux l'annulent hors ligne) : repart du précédent.
    for (const telephone of [a, b]) {
      await ecrireMouvement(telephone, id(42), 'annulation', 0, '2027-03-16T08:00:00.000Z', b1[0]);
      await ecrireMouvement(telephone, id(43), 'annulation', 0, '2027-03-16T09:00:00.000Z', b1[0]);
    }
    expect(reste(a)).toBe(3_000_000);
    expect(reste(b)).toBe(3_000_000);
  });

  it('export complet : les mouvements de la ferme, jamais ceux d’une autre', async () => {
    exigerTable();
    const h = '2027-01-01T08:00:00.000Z';
    for (const [f, nom] of [[FERME, 'Jardins'], [AUTRE_FERME, 'Voisine']] as const) {
      await a.execute("INSERT INTO ferme (id, nom, fuseau_horaire, cree_le, modifie_le) VALUES (?, ?, 'Europe/Paris', ?, ?)", [f, nom, h, h]);
    }
    await acheter(a, id(30), 5, FERME, 'LOT-DE-LA-FERME');
    await acheter(a, id(31), 7, AUTRE_FERME, 'LOT-DU-VOISIN');
    const porte = creerPorte(a, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
    const exporterFerme = await exigerExporterFerme();
    const archive = await exporterFerme(porte, { fermeId: FERME, genereLe: h, jour: '2027-01-01' });
    const entrees = lireZip(archive.octets);
    const csv = texteZip(entrees, 'mouvement_produit_phyto.csv');
    expect(csv).toContain('LOT-DE-LA-FERME');
    expect(csv).toContain(id(30));
    for (const e of entrees) expect(texteZip(entrees, e.chemin), e.chemin).not.toContain('LOT-DU-VOISIN');
    expect(archive.lignes.mouvement_produit_phyto).toBe(1);
    const json = JSON.parse(texteZip(entrees, 'ferme.json')) as { tables: Record<string, unknown[]> };
    expect(json.tables.mouvement_produit_phyto).toHaveLength(1);
  });
});
