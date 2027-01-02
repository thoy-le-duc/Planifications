/**
 * T195, relecture — le résumé d'un mouvement de produit refusé : le téléphone n'a plus que l'id de la ligne (PowerSync
 * l'a retirée), lui seul permet de dire « Achat de … ». Le nom du produit se lit dans la ferme de l'écriture, et
 * seulement si l'auteur en est membre : jamais celui d'une autre ferme.
 */
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RESUME_VIDE, resumerSaisies } from './resume.ts';
import { creerBaseJetable, creerFerme, decrireAvecBase, type BaseJetable } from './test/base-jetable.ts';

const TABLE = 'mouvement_produit_phyto';

decrireAvecBase('T195')('T195 : résumé d’un mouvement de produit refusé', { timeout: 30_000 }, () => {
  let base: BaseJetable;
  let db: NodePgDatabase;
  let ferme: string;
  let voisine: string;
  let produit: string;
  let produitVoisin: string;

  async function creerProduitPhyto(fermeId: string, nom: string): Promise<string> {
    const id = randomUUID();
    await base.pool.query(
      `INSERT INTO produit_phyto (id, ferme_id, nom_commercial, numero_amm, substance_active, delai_avant_recolte_jours, utilisable_en_bio) VALUES ($1, $2, $3, '', '', 3, true)`,
      [id, fermeId, nom],
    );
    return id;
  }
  const donnees = (autres: Record<string, unknown> = {}) => ({ ferme_id: ferme, produit_phyto_id: produit, date: '2027-03-10', quantite: 5, unite: 'L', motif: 'achat', numero_lot: 'SECRET', note: 'SECRET', ...autres });
  const resumer = async (d: Record<string, unknown>, fermes = [ferme]) => (await resumerSaisies(db, [{ table: TABLE, donnees: d }], new Set(fermes)))[0];

  beforeAll(async () => {
    base = await creerBaseJetable('t195_resume');
    db = drizzle(base.pool);
    ferme = await creerFerme(base.pool, 'Jardins de Garonne');
    voisine = await creerFerme(base.pool, 'Ferme voisine');
    produit = await creerProduitPhyto(ferme, 'Bouillie bordelaise');
    produitVoisin = await creerProduitPhyto(voisine, 'Produit du voisin');
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  it.each([['achat', 5], ['inventaire', 0], ['perte', -0.5], ['annulation', 0]])('%s : motif, produit, jour, quantité, unité ; rien d’autre', async (motif, quantite) => {
    expect(await resumer(donnees({ motif, quantite }))).toEqual({ saisieType: motif, saisieCulture: 'Bouillie bordelaise', saisieDate: '2027-03-10', saisieQuantite: quantite, saisieUnite: 'L' });
  });

  it('produit d’une autre ferme, ferme dont l’auteur n’est pas membre, ferme retirée des données : pas de nom', async () => {
    expect((await resumer(donnees({ produit_phyto_id: produitVoisin })))?.saisieCulture).toBeNull();
    expect((await resumer(donnees({ ferme_id: voisine, produit_phyto_id: produitVoisin })))?.saisieCulture).toBeNull();
    expect((await resumer(donnees({ produit_phyto_id: produitVoisin }), [ferme, voisine]))?.saisieCulture).toBeNull();
    expect((await resumer(donnees({ ferme_id: undefined })))?.saisieCulture).toBeNull();
  });

  it('valeurs illisibles : des vides, jamais une erreur', async () => {
    expect(await resumer(donnees({ motif: 'vol', produit_phyto_id: 'x', date: '2027-02-31', quantite: '5', unite: 'hL' }))).toEqual(RESUME_VIDE);
  });

  it('dans un paquet mêlé à d’autres tables : chacun le sien', async () => {
    const r = await resumerSaisies(db, [{ table: 'mouvement_stock', donnees: donnees() }, { table: TABLE, donnees: donnees() }, { table: TABLE, donnees: null }], new Set([ferme]));
    expect(r.map((x) => x.saisieCulture)).toEqual([null, 'Bouillie bordelaise', null]);
  });
});
