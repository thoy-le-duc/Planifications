/**
 * Tests d'acceptation T112b — POST /sync/upload écrit une zone d'une serre-module : sa zone parente change (même ferme seulement) et elle
 * garde ses chapelles et son tronçon (docs/backlog/T112b-module-enregistre.md, périmètre `apps/api/src/sync/`), contre un vrai Postgres
 * (même amorçage que serre-grille.integration.test.ts : DATABASE_URL, base jetable).
 *
 * ── Contrat (en plus de T28s et T88) ────────────────────────────────────────────────────────
 *
 * zone : colonnes ouvertes en plus : chapelle_debut, chapelle_fin (entiers de 1 à 100), troncon (entier de 1 à 50), facultatives et nulles par
 * défaut (un téléphone d'avant la mise à jour n'en envoie aucune). Début et fin vont ensemble, début ≤ fin. Elles tiennent dans la grille du
 * bâtiment non supprimé qui abrite la zone PARENTE de la ligne : fin ≤ nb_chapelles, tronçon ≤ nb_troncons (1 si nul) ; une zone dont la
 * parente n'est pas abritée par un bâtiment à grille n'a ni chapelles ni tronçon. Hors de cela : 'ecriture_invalide', message en français sans
 * jargon, lot refusé en entier. La zone parente d'une zone existante peut changer (PATCH), toujours dans la même ferme : une zone d'une autre
 * ferme, supprimée ou introuvable, ou la boucle, sont refusées comme à la création. Gérant seulement (Q31) ; isolement par ferme inchangé.
 * Historique : la ligne `modification` de la zone porte la parente et les trois colonnes.
 * Le regroupement d'une serre-module est UN lot (module créé, zones réparentées, anciennes serres et zones retirées) ; l'annuler est un
 * lot inverse : tous deux acceptés dans l'ordre où le téléphone les envoie.
 */
import { creerGenerateurId } from '@planif/core';
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type ExpediteurCourriel, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from './test/base-jetable.ts';
import { defautsDeForme, jargon } from './test/jargon.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-12-19T06:00:00Z');
const DEBUT_INVALIDE = 'Saisie non enregistrée, données invalides : ';

interface EcritureEnvoyee {
  readonly op: 'PUT' | 'PATCH' | 'DELETE';
  readonly table: string;
  readonly id: string;
  readonly donnees?: Record<string, unknown>;
}
interface ReponseUpload {
  readonly refus: readonly { readonly table: string; readonly id: string; readonly motif: string }[];
}
type Ligne = Record<string, unknown>;

const expediteurMuet: ExpediteurCourriel = { envoyer: () => Promise.resolve() };
let tic = MAINTENANT.getTime() - 60_000;
const nouvelId = creerGenerateurId({ horloge: () => tic++, aleatoire: (n) => crypto.getRandomValues(new Uint8Array(n)) });
let horloge = MAINTENANT.getTime();
const maintenant = (): Date => new Date(horloge++);

decrireAvecBase('T112b')('T112b : zones d’une serre-module dans POST /sync/upload', { timeout: 30_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;
  let app: ReturnType<typeof creerApp>;
  let gerant: { id: string; jeton: string };
  let equipier: { id: string; jeton: string };
  let ferme: string;
  let fermeVoisine: string;
  let zoneVoisine: string;
  let grande: string; // zone abritée par la grande serre : 13 chapelles × 1 tronçon
  let legumes: string; // zone abritée par la serre à légumes : 6 chapelles × 3 tronçons
  let tunnel: string; // zone abritée par un tunnel sans grille
  let champ: string; // zone sans bâtiment
  let compteur = 0;
  const unique = (p: string): string => `${p}-${String(++compteur)}`;

  const jetonPour = (id: string): Promise<string> => emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, id, MAINTENANT);

  async function envoyer(ecritures: readonly EcritureEnvoyee[], jeton: string): Promise<ReponseUpload> {
    const res = await app.request('/sync/upload', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` },
      body: JSON.stringify({ ecritures }),
    });
    expect(res.status).toBe(200);
    return (await res.json()) as ReponseUpload;
  }
  const accepte = async (ecritures: readonly EcritureEnvoyee[], jeton: string = gerant.jeton): Promise<void> => {
    expect(await envoyer(ecritures, jeton)).toEqual({ refus: [] });
  };

  async function ligne(table: 'zone' | 'batiment', id: string): Promise<Ligne | null> {
    const r = await base.pool.query<{ l: Ligne }>(`SELECT to_jsonb(t) AS l FROM ${table} t WHERE id = $1`, [id]);
    return r.rows[0]?.l ?? null;
  }
  async function dernierMessage(id: string): Promise<string> {
    const r = await base.pool.query<{ message: string }>(`SELECT message FROM refus_synchro WHERE ligne_id = $1 ORDER BY cree_le DESC LIMIT 1`, [id]);
    const message = r.rows[0]?.message ?? '';
    expect(message, `un refus enregistré pour ${id}`).not.toBe('');
    expect(jargon(message), `jargon dans « ${message} »`).toEqual([]);
    expect(defautsDeForme(message), `forme de « ${message} »`).toEqual([]);
    return message;
  }
  /** Refus 'ecriture_invalide' du lot en entier, message en français qui répond à `attendu`, ligne fautive inchangée. */
  async function refuse(ecritures: readonly EcritureEnvoyee[], fautive: EcritureEnvoyee, attendu: RegExp, jeton: string = gerant.jeton): Promise<void> {
    const avant = await ligne('zone', fautive.id);
    const reponse = await envoyer(ecritures, jeton);
    expect(reponse.refus.filter((r) => r.id === fautive.id).map((r) => r.motif)).toEqual(['ecriture_invalide']);
    for (const e of ecritures) expect(reponse.refus.some((r) => r.id === e.id), `${e.id} refusé aussi (tout ou rien)`).toBe(true);
    expect(await ligne('zone', fautive.id)).toEqual(avant);
    const message = await dernierMessage(fautive.id);
    expect(message.startsWith(DEBUT_INVALIDE), message).toBe(true);
    expect(message).toMatch(attendu);
  }

  const putZone = (autres: Record<string, unknown> = {}, fermeId: string = ferme): EcritureEnvoyee => ({
    op: 'PUT',
    table: 'zone',
    id: nouvelId(),
    donnees: { ferme_id: fermeId, nom: unique('Asperges'), zone_parente_id: grande, type_abri: 'serre', surface_m2: null, ...autres },
  });
  const patchZone = (id: string, donnees: Record<string, unknown>): EcritureEnvoyee => ({ op: 'PATCH', table: 'zone', id, donnees });
  const patchBatiment = (id: string, donnees: Record<string, unknown>): EcritureEnvoyee => ({ op: 'PATCH', table: 'batiment', id, donnees });

  async function zoneEn(fermeId: string, nom: string, parente: string | null = null): Promise<string> {
    const id = randomUUID();
    await base.pool.query(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri) VALUES ($1, $2, $3, $4, 'serre')`, [id, fermeId, unique(nom), parente]);
    return id;
  }
  async function batimentSur(zoneId: string, grille: readonly [number | null, number | null, number | null], longueur: number, largeur: number): Promise<string> {
    const id = randomUUID();
    await base.pool.query(
      `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, nb_chapelles, nb_troncons, largeur_allee_m)
       VALUES ($1, $2, $3, 'serre_chapelle', $4, $5, 6, 50, 30, 0, $6, $7, $8, $9)`,
      [id, ferme, unique('Serre'), longueur, largeur, zoneId, ...grille],
    );
    return id;
  }
  /**
   * T112c : deux zones d'un même module ne se chevauchent plus (constat 2b). Les tests qui posaient une zone sur des chapelles déjà
   * prises de la grande serre (ou de la serre à légumes) par un test précédent ont désormais leur propre module, de même grille.
   */
  async function moduleNeuf(grille: readonly [number, number, number | null] = [13, 1, null]): Promise<string> {
    const zone = await zoneEn(ferme, 'Module');
    await batimentSur(zone, grille, grille[1] > 1 ? 133.9 : 40, grille[1] > 1 ? 57.6 : 124.8);
    return zone;
  }

  beforeAll(async () => {
    base = await creerBaseJetable('t112b_zone_module');
    cles = { active: await genererCleSignature('cle-t112b'), precedentes: [] };
    app = creerApp({ db: drizzle(base.pool), expediteur: expediteurMuet, cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant, envoisMaxParMinute: 1_000_000 });
    ferme = await creerFerme(base.pool, 'Jardins de Garonne');
    // Le bâtiment du module est un placement : la ferme a son point de départ du plan (T28s).
    await base.pool.query(`UPDATE ferme SET origine_plan = '{"latitude":44,"longitude":1.5}' WHERE id = $1`, [ferme]);
    fermeVoisine = await creerFerme(base.pool, 'Ferme voisine');
    const g = await creerUtilisateur(base.pool);
    const e = await creerUtilisateur(base.pool);
    await ajouterMembre(base.pool, g.id, ferme, { role: 'gerant' });
    await ajouterMembre(base.pool, e.id, ferme, { role: 'equipier' });
    await ajouterMembre(base.pool, (await creerUtilisateur(base.pool)).id, fermeVoisine, { role: 'gerant' });
    gerant = { id: g.id, jeton: await jetonPour(g.id) };
    equipier = { id: e.id, jeton: await jetonPour(e.id) };
    grande = await zoneEn(ferme, 'Grande serre');
    legumes = await zoneEn(ferme, 'Serre à légumes');
    tunnel = await zoneEn(ferme, 'Tunnel Manon');
    champ = await zoneEn(ferme, 'Plein champ');
    zoneVoisine = await zoneEn(fermeVoisine, 'Zone voisine');
    await batimentSur(grande, [13, 1, null], 40, 124.8);
    await batimentSur(legumes, [6, 3, 4.7], 133.9, 57.6);
    await batimentSur(tunnel, [null, null, null], 40, 28.8);
    const voisin = await zoneEn(fermeVoisine, 'Serre voisine');
    await base.pool.query(
      `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, nb_chapelles, nb_troncons)
       VALUES ($1, $2, 'Serre voisine', 'serre_chapelle', 40, 124.8, 6, 0, 0, 0, $3, 13, 1)`,
      [randomUUID(), fermeVoisine, voisin],
    );
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  describe('le gérant écrit les chapelles d’une zone : accepté, historique', () => {
    it('PUT « Asperges 1 » sous la grande serre, chapelles 4 à 7 : les colonnes sont écrites', async () => {
      const z = putZone({ chapelle_debut: 4, chapelle_fin: 7 });
      await accepte([z]);
      expect(await ligne('zone', z.id)).toMatchObject({ ferme_id: ferme, zone_parente_id: grande, chapelle_debut: 4, chapelle_fin: 7, troncon: null });
    });

    it('serre à légumes : une zone au tronçon 3, chapelle 6', async () => {
      const z = putZone({ zone_parente_id: legumes, chapelle_debut: 6, chapelle_fin: 6, troncon: 3 });
      await accepte([z]);
      expect(await ligne('zone', z.id)).toMatchObject({ zone_parente_id: legumes, chapelle_debut: 6, chapelle_fin: 6, troncon: 3 });
    });

    it('téléphone d’avant la mise à jour (aucune des trois colonnes) : accepté, colonnes nulles', async () => {
      const z = putZone();
      await accepte([z]);
      expect(await ligne('zone', z.id)).toMatchObject({ chapelle_debut: null, chapelle_fin: null, troncon: null });
    });

    it('colonnes envoyées à null : acceptées, nulles', async () => {
      const z = putZone({ chapelle_debut: null, chapelle_fin: null, troncon: null });
      await accepte([z]);
      expect(await ligne('zone', z.id)).toMatchObject({ chapelle_debut: null, chapelle_fin: null, troncon: null });
    });

    it('bornes comprises : 1 à 13 sur 13 chapelles, tronçon 3 sur 3', async () => {
      const [m13, m6x3] = [await moduleNeuf(), await moduleNeuf([6, 3, 4.7])];
      await accepte([putZone({ zone_parente_id: m13, chapelle_debut: 1, chapelle_fin: 13 }), putZone({ zone_parente_id: m6x3, chapelle_debut: 1, chapelle_fin: 6, troncon: 3 })]);
    });

    it('PATCH d’une zone existante qui change de parente et prend ses chapelles : accepté, historique « modification » avec parente et colonnes', async () => {
      const m = await moduleNeuf();
      const z = putZone({ zone_parente_id: champ });
      await accepte([z]);
      await accepte([patchZone(z.id, { zone_parente_id: m, chapelle_debut: 4, chapelle_fin: 7, troncon: 1 })]);
      expect(await ligne('zone', z.id)).toMatchObject({ zone_parente_id: m, chapelle_debut: 4, chapelle_fin: 7, troncon: 1 });
      const r = await base.pool.query<{ operation: string; avant: Ligne | null; apres: Ligne | null }>(
        `SELECT operation, avant, apres FROM modification WHERE ligne_id = $1 ORDER BY horodatage, id`,
        [z.id],
      );
      expect(r.rows.map((x) => x.operation)).toEqual(['creation', 'modification']);
      expect(r.rows[1]?.avant).toMatchObject({ zone_parente_id: champ, chapelle_debut: null });
      expect(r.rows[1]?.apres).toMatchObject({ zone_parente_id: m, chapelle_debut: 4, chapelle_fin: 7, troncon: 1 });
    });

    it('annuler (retour à la parente d’avant, colonnes à null) : accepté', async () => {
      const z = putZone({ zone_parente_id: champ });
      await accepte([z]);
      await accepte([patchZone(z.id, { zone_parente_id: grande, chapelle_debut: 2, chapelle_fin: 3 })]);
      await accepte([patchZone(z.id, { zone_parente_id: champ, chapelle_debut: null, chapelle_fin: null, troncon: null })]);
      expect(await ligne('zone', z.id)).toMatchObject({ zone_parente_id: champ, chapelle_debut: null, chapelle_fin: null, troncon: null });
    });

    it('renvoi identique (réponse perdue) : accepté, aucun historique de plus', async () => {
      const z = putZone({ zone_parente_id: await moduleNeuf(), chapelle_debut: 4, chapelle_fin: 7 });
      await accepte([z]);
      await accepte([z]);
      const r = await base.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM modification WHERE ligne_id = $1`, [z.id]);
      expect(r.rows[0]?.n).toBe(1);
    });

    it('une colonne qui n’existe pas reste refusée (la liste blanche ne s’ouvre pas en grand)', async () => {
      const z = putZone({ chapelle_milieu: 5 });
      const reponse = await envoyer([z], gerant.jeton);
      expect(reponse.refus.map((r) => r.id)).toContain(z.id);
      expect(await ligne('zone', z.id)).toBeNull();
    });
  });

  describe('chapelles hors de la grille du parent, ou incohérentes : lot refusé en entier, message en français', () => {
    it.each<[string, Record<string, unknown>, RegExp]>([
      ['fin au-delà des 13 chapelles', { chapelle_debut: 12, chapelle_fin: 14 }, /chapelle/iu],
      ['début au-delà (14 à 14)', { chapelle_debut: 14, chapelle_fin: 14 }, /chapelle/iu],
      ['tronçon 2 sur une serre à un tronçon', { chapelle_debut: 1, chapelle_fin: 2, troncon: 2 }, /tronçon/iu],
      ['tronçon 4 sur 3 tronçons', { zone_parente_id: '@legumes', chapelle_debut: 1, chapelle_fin: 1, troncon: 4 }, /tronçon/iu],
      ['chapelle 7 sur 6', { zone_parente_id: '@legumes', chapelle_debut: 7, chapelle_fin: 7, troncon: 1 }, /chapelle/iu],
      ['fin avant début', { chapelle_debut: 7, chapelle_fin: 4 }, /chapelle/iu],
      ['début sans fin', { chapelle_debut: 4, chapelle_fin: null }, /chapelle/iu],
      ['fin sans début', { chapelle_debut: null, chapelle_fin: 4 }, /chapelle/iu],
      ['chapelle 0', { chapelle_debut: 0, chapelle_fin: 2 }, /chapelle/iu],
      ['chapelle 101', { chapelle_debut: 1, chapelle_fin: 101 }, /chapelle/iu],
      ['chapelle décimale', { chapelle_debut: 1.5, chapelle_fin: 2 }, /chapelle/iu],
      ['chapelle en texte', { chapelle_debut: 'quatre', chapelle_fin: 7 }, /chapelle/iu],
      ['tronçon 0', { zone_parente_id: '@legumes', chapelle_debut: 1, chapelle_fin: 1, troncon: 0 }, /tronçon/iu],
      ['tronçon 51', { zone_parente_id: '@legumes', chapelle_debut: 1, chapelle_fin: 1, troncon: 51 }, /tronçon/iu],
      ['parente abritée par un tunnel sans grille', { zone_parente_id: '@tunnel', chapelle_debut: 1, chapelle_fin: 2 }, /grille|chapelle|serre/iu],
      ['parente sans bâtiment (plein champ)', { zone_parente_id: '@champ', chapelle_debut: 1, chapelle_fin: 2 }, /grille|chapelle|serre/iu],
      ['zone sans parente', { zone_parente_id: null, chapelle_debut: 1, chapelle_fin: 2 }, /parente|chapelle|serre/iu],
    ])('%s', async (_cas, colonnes, message) => {
      // Les zones de la ferme n'existent qu'après beforeAll : « @legumes » se lit ici, au moment du test.
      const parentes: Readonly<Record<string, string>> = { '@legumes': legumes, '@tunnel': tunnel, '@champ': champ };
      const parente = colonnes.zone_parente_id;
      const z = putZone(typeof parente === 'string' && parente in parentes ? { ...colonnes, zone_parente_id: parentes[parente] } : colonnes);
      await refuse([z], z, message);
      expect(await ligne('zone', z.id)).toBeNull();
    });

    it('PATCH qui sort une zone de sa grille (sa parente change pour une grille plus petite) : refusé, zone inchangée', async () => {
      const z = putZone({ chapelle_debut: 10, chapelle_fin: 12 });
      await accepte([z]);
      const p = patchZone(z.id, { zone_parente_id: legumes });
      await refuse([p], p, /chapelle/iu);
      expect(await ligne('zone', z.id)).toMatchObject({ zone_parente_id: grande, chapelle_debut: 10, chapelle_fin: 12 });
    });

  });

  describe('isolement entre fermes : une zone ne passe pas sous un bâtiment d’une autre ferme', () => {
    it.each<[string, () => EcritureEnvoyee]>([
      ['PUT sous la zone de la ferme voisine', () => putZone({ zone_parente_id: zoneVoisine })],
      ['PUT sous la zone de la ferme voisine, avec ses chapelles (la serre voisine a 13 chapelles)', () => putZone({ zone_parente_id: zoneVoisine, chapelle_debut: 4, chapelle_fin: 7 })],
      ['PUT sous une zone introuvable', () => putZone({ zone_parente_id: randomUUID() })],
    ])('%s : refusé, rien du lot n’est écrit', async (_cas, fabrique) => {
      const fautive = fabrique();
      await refuse([fautive], fautive, /zone parente/iu);
      expect(await ligne('zone', fautive.id)).toBeNull();
    });

    it('PATCH d’une zone de la ferme sous la zone de la ferme voisine : refusé, zone inchangée', async () => {
      const z = putZone({ zone_parente_id: champ });
      await accepte([z]);
      const p = patchZone(z.id, { zone_parente_id: zoneVoisine, chapelle_debut: 4, chapelle_fin: 7 });
      await refuse([p], p, /zone parente/iu);
      expect(await ligne('zone', z.id)).toMatchObject({ zone_parente_id: champ, chapelle_debut: null });
    });

    it('PATCH d’une zone de la ferme voisine : refusé (ferme_interdite ou ecriture_invalide), ses chapelles et sa parente ne bougent pas', async () => {
      const avant = await ligne('zone', zoneVoisine);
      const reponse = await envoyer([patchZone(zoneVoisine, { zone_parente_id: grande, chapelle_debut: 1, chapelle_fin: 2 })], gerant.jeton);
      expect(reponse.refus.length).toBeGreaterThan(0);
      expect(await ligne('zone', zoneVoisine)).toEqual(avant);
    });

    it('PATCH vers une zone parente supprimée : refusé', async () => {
      const morte = await zoneEn(ferme, 'Zone morte');
      await base.pool.query(`UPDATE zone SET supprime_le = $2 WHERE id = $1`, [morte, MAINTENANT]);
      const z = putZone({ zone_parente_id: champ });
      await accepte([z]);
      const p = patchZone(z.id, { zone_parente_id: morte });
      await refuse([p], p, /zone parente/iu);
    });

    it('boucle : une zone ne passe pas sous sa propre sous-zone', async () => {
      const mere = putZone({ zone_parente_id: champ });
      const fille = putZone({ zone_parente_id: mere.id });
      await accepte([mere, fille]);
      const p = patchZone(mere.id, { zone_parente_id: fille.id });
      await refuse([p], p, /sous-zones/iu);
    });

    it('un équipier n’écrit pas les chapelles : refusé, zone inchangée', async () => {
      const z = putZone();
      await accepte([z]);
      const reponse = await envoyer([patchZone(z.id, { chapelle_debut: 4, chapelle_fin: 7 })], equipier.jeton);
      expect(reponse.refus.length).toBeGreaterThan(0);
      expect(await ligne('zone', z.id)).toMatchObject({ chapelle_debut: null });
    });

    // Relecture de T112b : déplacer une zone à chapelles d'un module à l'autre, c'est la placer, même sans toucher à ses chapelles.
    it('un équipier ne déplace pas une zone à chapelles sous un autre module en ne changeant que sa parente : refusé, zone inchangée', async () => {
      const autreModule = await zoneEn(ferme, 'Autre module');
      await batimentSur(autreModule, [13, 1, null], 40, 124.8);
      const depart = await moduleNeuf();
      const z = putZone({ zone_parente_id: depart, chapelle_debut: 4, chapelle_fin: 7 });
      await accepte([z]);
      const reponse = await envoyer([patchZone(z.id, { zone_parente_id: autreModule })], equipier.jeton);
      expect(reponse.refus.map((r) => r.id)).toContain(z.id);
      expect(await ligne('zone', z.id)).toMatchObject({ zone_parente_id: depart, chapelle_debut: 4, chapelle_fin: 7 });
    });

    it('un équipier ne sort pas non plus une zone de son module (parente changée, chapelles remises à nul) : refusé', async () => {
      const z = putZone({ chapelle_debut: 2, chapelle_fin: 3 });
      await accepte([z]);
      const reponse = await envoyer([patchZone(z.id, { zone_parente_id: champ, chapelle_debut: null, chapelle_fin: null })], equipier.jeton);
      expect(reponse.refus.map((r) => r.id)).toContain(z.id);
      expect(await ligne('zone', z.id)).toMatchObject({ zone_parente_id: grande, chapelle_debut: 2 });
    });
  });

  describe('retirer une zone : jamais de planche sans zone', () => {
    it('une zone qui porte une planche ne se supprime pas (même après avoir changé de parente)', async () => {
      const z = putZone({ zone_parente_id: champ });
      await accepte([z]);
      await base.pool.query(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du) VALUES ($1, $2, $3, 'A1-1', 'planche', 38, '2026-01-01')`, [randomUUID(), ferme, z.id]);
      await accepte([patchZone(z.id, { zone_parente_id: await moduleNeuf(), chapelle_debut: 4, chapelle_fin: 7 })]);
      const p = patchZone(z.id, { supprime_le: MAINTENANT.toISOString() });
      await refuse([p], p, /emplacements ou des sous-zones/iu);
    });
  });

  describe('le regroupement en un seul lot, puis son annulation (second téléphone après synchro)', () => {
    it('module créé, zones réparentées avec leurs cases, anciennes serres et zones retirées ; puis le lot inverse remet tout', async () => {
      const zoneF = putZone({ nom: unique('Serre F'), zone_parente_id: null });
      const zoneF1 = putZone({ nom: unique('F1'), zone_parente_id: zoneF.id });
      const planche = randomUUID();
      const serreF = randomUUID();
      await accepte([zoneF, zoneF1]);
      await base.pool.query(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du) VALUES ($1, $2, $3, 'F1-1', 'planche', 38, '2026-01-01')`, [planche, ferme, zoneF1.id]);
      await base.pool.query(
        `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, nb_chapelles, nb_troncons)
         VALUES ($1, $2, $3, 'serre_chapelle', 41.5, 57.6, 6, 100, 0, 0, $4, 6, 1)`,
        [serreF, ferme, unique('Serre F'), zoneF.id],
      );
      const zoneModule = putZone({ nom: unique('Module'), zone_parente_id: null });
      const batimentModule: EcritureEnvoyee = {
        op: 'PUT',
        table: 'batiment',
        id: nouvelId(),
        donnees: { ferme_id: ferme, nom: unique('Module'), type: 'serre_chapelle', longueur_m: 41.5, largeur_m: 57.6, hauteur_m: 6, centre_x_m: 100, centre_y_m: 0, orientation_deg: 0, zone_id: zoneModule.id, nb_chapelles: 6, nb_troncons: 1, largeur_allee_m: null },
      };
      const retrait = { supprime_le: MAINTENANT.toISOString() };
      await accepte([
        zoneModule,
        batimentModule,
        patchZone(zoneF1.id, { zone_parente_id: zoneModule.id, chapelle_debut: 1, chapelle_fin: 1, troncon: 1 }),
        patchBatiment(serreF, retrait),
        patchZone(zoneF.id, retrait),
      ]);
      expect(await ligne('zone', zoneF1.id)).toMatchObject({ zone_parente_id: zoneModule.id, chapelle_debut: 1, chapelle_fin: 1, troncon: 1, supprime_le: null });
      expect((await ligne('zone', zoneF.id))?.supprime_le).not.toBeNull();
      expect((await ligne('batiment', serreF))?.supprime_le).not.toBeNull();
      const p = await base.pool.query<{ zone_id: string; supprime_le: string | null }>(`SELECT zone_id, supprime_le FROM emplacement WHERE id = $1`, [planche]);
      expect(p.rows[0]).toMatchObject({ zone_id: zoneF1.id, supprime_le: null });

      await accepte([
        patchZone(zoneF.id, { supprime_le: null }),
        patchBatiment(serreF, { supprime_le: null }),
        patchZone(zoneF1.id, { zone_parente_id: zoneF.id, chapelle_debut: null, chapelle_fin: null, troncon: null }),
        patchBatiment(batimentModule.id, retrait),
        patchZone(zoneModule.id, retrait),
      ]);
      expect(await ligne('zone', zoneF1.id)).toMatchObject({ zone_parente_id: zoneF.id, chapelle_debut: null, chapelle_fin: null, troncon: null });
      expect((await ligne('zone', zoneF.id))?.supprime_le).toBeNull();
      expect((await ligne('batiment', serreF))?.supprime_le).toBeNull();
      expect((await ligne('batiment', batimentModule.id))?.supprime_le).not.toBeNull();
    });
  });
});
