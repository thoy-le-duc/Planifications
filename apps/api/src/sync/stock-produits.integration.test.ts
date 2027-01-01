/**
 * Tests d'acceptation T195 — POST /sync/upload accepte les mouvements de produits de traitement
 * (docs/backlog/T195-stock-produits.md, Conception), contre un vrai Postgres (DATABASE_URL, base
 * jetable `t195_stock_…`).
 *
 * ── Contrat ─────────────────────────────────────────────────────────────────────────────────
 *
 * Table ouverte : `mouvement_produit_phyto`, en AJOUT SEUL, tout membre actif, tout ou rien.
 *   PUT     ligne vérifiée par `validerMouvementProduitPhyto` (cœur). Ferme dont l'auteur n'est
 *           pas membre actif (ou ne l'est plus) → 'ferme_interdite'. Produit inexistant ou d'une
 *           autre ferme → 'ecriture_invalide' (même réponse dans les deux cas). Produit archivé
 *           accepté (saisie hors ligne d'avant l'archivage). Renvoi identique : accepté sans rien
 *           écrire. Même id, autres valeurs → 'ajout_seul'.
 *   PATCH, DELETE → 'ajout_seul'.
 */
import { creerGenerateurId } from '@planif/core';
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type ExpediteurCourriel, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from './test/base-jetable.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2027-03-10T06:00:00Z');
const TABLE = 'mouvement_produit_phyto';

interface EcritureEnvoyee {
  readonly op: 'PUT' | 'PATCH' | 'DELETE';
  readonly table: string;
  readonly id: string;
  readonly donnees?: Record<string, unknown>;
}
interface ReponseUpload {
  readonly refus: readonly { readonly table: string; readonly id: string; readonly motif: string }[];
}

const expediteurMuet: ExpediteurCourriel = { envoyer: () => Promise.resolve() };
let tic = MAINTENANT.getTime() - 60_000;
const nouvelId = creerGenerateurId({ horloge: () => tic++, aleatoire: (n) => crypto.getRandomValues(new Uint8Array(n)) });
let horloge = MAINTENANT.getTime();

decrireAvecBase('T195')('T195 : mouvements de produits écrits par les téléphones', { timeout: 30_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;
  let app: ReturnType<typeof creerApp>;
  let gerant: { id: string; jeton: string };
  let equipier: { id: string; jeton: string };
  let retire: { id: string; jeton: string };
  let voisin: { id: string; jeton: string };
  let ferme: string;
  let autreFerme: string;
  let produit: string;
  let archive: string;
  let produitVoisin: string;

  const jetonPour = (id: string) => emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, id, MAINTENANT);

  async function creerProduitPhyto(fermeId: string, nom: string, supprimeLe: string | null = null): Promise<string> {
    const id = randomUUID();
    await base.pool.query(
      `INSERT INTO produit_phyto (id, ferme_id, nom_commercial, numero_amm, substance_active, delai_avant_recolte_jours, utilisable_en_bio, supprime_le) VALUES ($1, $2, $3, '9300417', 'cuivre', 3, true, $4)`,
      [id, fermeId, nom, supprimeLe],
    );
    return id;
  }

  beforeAll(async () => {
    base = await creerBaseJetable('t195_stock');
    cles = { active: await genererCleSignature('cle-t195'), precedentes: [] };
    app = creerApp({ db: drizzle(base.pool), expediteur: expediteurMuet, cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant: () => new Date(horloge++), envoisMaxParMinute: 1_000_000 });
    ferme = await creerFerme(base.pool, 'Jardins de Garonne');
    autreFerme = await creerFerme(base.pool, 'Ferme voisine');
    const [g, e, r, v] = [await creerUtilisateur(base.pool), await creerUtilisateur(base.pool), await creerUtilisateur(base.pool), await creerUtilisateur(base.pool)];
    await ajouterMembre(base.pool, g.id, ferme, { role: 'gerant' });
    await ajouterMembre(base.pool, e.id, ferme, { role: 'equipier' });
    await ajouterMembre(base.pool, r.id, ferme, { role: 'equipier' });
    await base.pool.query(`UPDATE membre SET supprime_le = now() WHERE utilisateur_id = $1 AND ferme_id = $2`, [r.id, ferme]);
    await ajouterMembre(base.pool, v.id, autreFerme, { role: 'gerant' });
    gerant = { id: g.id, jeton: await jetonPour(g.id) };
    equipier = { id: e.id, jeton: await jetonPour(e.id) };
    retire = { id: r.id, jeton: await jetonPour(r.id) };
    voisin = { id: v.id, jeton: await jetonPour(v.id) };
    produit = await creerProduitPhyto(ferme, 'Bouillie bordelaise');
    archive = await creerProduitPhyto(ferme, 'Ancien', '2027-03-09T08:00:00.000Z');
    produitVoisin = await creerProduitPhyto(autreFerme, 'Produit du voisin');
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  async function lot(ecritures: readonly EcritureEnvoyee[], jeton: string = gerant.jeton): Promise<ReponseUpload> {
    const res = await app.request('/sync/upload', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` },
      body: JSON.stringify({ ecritures }),
    });
    expect(res.status).toBe(200);
    return (await res.json()) as ReponseUpload;
  }

  const mouvement = (autres: Record<string, unknown> = {}): Record<string, unknown> => ({
    ferme_id: ferme,
    produit_phyto_id: produit,
    date: '2027-03-10',
    quantite: 5,
    unite: 'L',
    motif: 'achat',
    numero_lot: 'A12',
    note: null,
    cree_le: '2027-03-10T05:00:00.000Z',
    ...autres,
  });
  const put = (id: string, donnees: Record<string, unknown>): EcritureEnvoyee => ({ op: 'PUT', table: TABLE, id, donnees });
  const lignes = async (ids: readonly string[]) =>
    (await base.pool.query<{ id: string; ferme_id: string; quantite: string; unite: string; motif: string; numero_lot: string | null }>(`SELECT id, ferme_id, quantite::text AS quantite, unite, motif, numero_lot FROM ${TABLE} WHERE id = ANY($1::uuid[]) ORDER BY id`, [[...ids]])).rows;
  const motifs = async (e: readonly EcritureEnvoyee[], jeton?: string) => (await lot(e, jeton)).refus.map((r) => r.motif);

  it('achat écrit avec son numéro de lot ; un équipier écrit aussi (perte, inventaire)', async () => {
    const [a, b, c] = [nouvelId(), nouvelId(), nouvelId()];
    expect(await lot([put(a, mouvement())])).toEqual({ refus: [] });
    expect(await lot([put(b, mouvement({ motif: 'perte', quantite: -0.5 })), put(c, mouvement({ motif: 'inventaire', quantite: -0.000001, numero_lot: null }))], equipier.jeton)).toEqual({ refus: [] });
    const l = await lignes([a, b, c]);
    expect(l[0]).toMatchObject({ ferme_id: ferme, quantite: '5.000000', unite: 'L', motif: 'achat', numero_lot: 'A12' });
    expect(l.map((x) => x.quantite)).toEqual(['5.000000', '-0.500000', '-0.000001']);
  });

  it('produit archivé : un mouvement saisi hors ligne avant l’archivage est accepté', async () => {
    const id = nouvelId();
    expect(await lot([put(id, mouvement({ produit_phyto_id: archive }))])).toEqual({ refus: [] });
    expect(await lignes([id])).toHaveLength(1);
  });

  it('rejeu du même lot (réponse perdue) : accepté, rien en double', async () => {
    const id = nouvelId();
    const e = put(id, mouvement());
    expect(await lot([e])).toEqual({ refus: [] });
    expect(await lot([e])).toEqual({ refus: [] });
    expect(await lignes([id])).toHaveLength(1);
  });

  it('même id avec d’autres valeurs : ajout_seul ; PATCH et DELETE : ajout_seul ; la ligne ne bouge pas', async () => {
    const id = nouvelId();
    expect(await lot([put(id, mouvement())])).toEqual({ refus: [] });
    expect(await motifs([put(id, mouvement({ quantite: 50 }))])).toEqual(['ajout_seul']);
    expect(await motifs([{ op: 'PATCH', table: TABLE, id, donnees: { quantite: 50 } }])).toEqual(['ajout_seul']);
    expect(await motifs([{ op: 'DELETE', table: TABLE, id }])).toEqual(['ajout_seul']);
    expect((await lignes([id]))[0]?.quantite).toBe('5.000000');
  });

  it('produit d’une autre ferme ou inexistant : la même réponse, rien d’écrit', async () => {
    for (const cible of [produitVoisin, nouvelId()]) {
      const id = nouvelId();
      expect((await lot([put(id, mouvement({ produit_phyto_id: cible }))])).refus).toEqual([{ table: TABLE, id, motif: 'ecriture_invalide' }]);
      expect(await lignes([id])).toEqual([]);
    }
  });

  it('ferme d’un autre : ferme_interdite, dans les deux sens ; rien chez personne', async () => {
    const a = nouvelId();
    const b = nouvelId();
    expect(await motifs([put(a, mouvement({ ferme_id: autreFerme, produit_phyto_id: produitVoisin }))])).toEqual(['ferme_interdite']);
    expect(await motifs([put(b, mouvement())], voisin.jeton)).toEqual(['ferme_interdite']);
    expect(await lignes([a, b])).toEqual([]);
  });

  it('un voisin ne lit ni ne réécrit un mouvement en reprenant son id', async () => {
    const id = nouvelId();
    expect(await lot([put(id, mouvement())])).toEqual({ refus: [] });
    const r = await motifs([put(id, mouvement({ ferme_id: autreFerme, produit_phyto_id: produitVoisin }))], voisin.jeton);
    expect(r).toHaveLength(1);
    expect(await motifs([{ op: 'DELETE', table: TABLE, id }], voisin.jeton)).toEqual(['ajout_seul']);
    expect((await lignes([id]))[0]).toMatchObject({ ferme_id: ferme, quantite: '5.000000' });
  });

  it('membre retiré : ferme_interdite, rien d’écrit', async () => {
    const id = nouvelId();
    expect(await motifs([put(id, mouvement())], retire.jeton)).toEqual(['ferme_interdite']);
    expect(await lignes([id])).toEqual([]);
  });

  it.each([
    ['quantité nulle', { quantite: 0 }],
    ['achat négatif', { quantite: -5 }],
    ['perte positive', { motif: 'perte' }],
    ['motif inconnu', { motif: 'recolte' }],
    ['unité inconnue', { unite: 'mL' }],
    ['quantité en texte', { quantite: '5' }],
    ['sept décimales', { quantite: 0.0000001 }],
    ['hors bornes', { quantite: 1_000_000 }],
    ['date impossible', { date: '2027-02-30' }],
    ['sans produit', { produit_phyto_id: null }],
    ['lot trop long', { numero_lot: 'x'.repeat(101) }],
    ['colonne inconnue', { modifie_le: '2027-03-10T05:00:00.000Z' }],
  ])('champ faux (%s) : ecriture_invalide, rien d’écrit', async (_cas, autres) => {
    const id = nouvelId();
    expect((await lot([put(id, mouvement(autres))])).refus).toEqual([{ table: TABLE, id, motif: 'ecriture_invalide' }]);
    expect(await lignes([id])).toEqual([]);
  });

  it('tout ou rien : un mouvement faux dans le lot, aucun n’est écrit', async () => {
    const bon = nouvelId();
    const faux = nouvelId();
    const r = await lot([put(bon, mouvement()), put(faux, mouvement({ produit_phyto_id: produitVoisin }))]);
    expect(r.refus.map((x) => x.id).sort()).toEqual([bon, faux].sort());
    expect(await lignes([bon, faux])).toEqual([]);
    // Témoin : seul, le bon passe.
    expect(await lot([put(bon, mouvement())])).toEqual({ refus: [] });
    expect(await lignes([bon])).toHaveLength(1);
  });
});
