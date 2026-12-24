/**
 * Tests d'acceptation T128 — la couverture d'un bâtiment dans POST /sync/upload, contre un vrai Postgres.
 * Contrat : packages/core/src/placement/couverture.test.ts. Le téléphone envoie `couverture` en texte (ou null), ou ne l'envoie pas
 * (appli d'avant) : elle n'est alors ni exigée ni effacée.
 */
import { creerGenerateurId } from '@planif/core';
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type ExpediteurCourriel, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from './test/base-jetable.ts';
import { defautsDeForme, jargon } from './test/jargon.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-12-23T06:00:00Z');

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

decrireAvecBase('T128')('T128 : la couverture d’un bâtiment dans POST /sync/upload', { timeout: 30_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;
  let app: ReturnType<typeof creerApp>;
  let gerant: { id: string; jeton: string };
  let equipier: { id: string; jeton: string };
  let ferme: string;
  let fermeVoisine: string;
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

  async function ligne(table: 'batiment', id: string): Promise<Ligne | null> {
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

  const put = (type: string, donnees: Record<string, unknown> = {}): EcritureEnvoyee => {
    const id = nouvelId();
    return { op: 'PUT', table: 'batiment', id, donnees: { ferme_id: ferme, nom: id, type, longueur_m: 40, largeur_m: 8, hauteur_m: 4, centre_x_m: 0, centre_y_m: 0, orientation_deg: 0, zone_id: null, ...donnees } };
  };
  const patch = (id: string, donnees: Record<string, unknown>): EcritureEnvoyee => ({ op: 'PATCH', table: 'batiment', id, donnees });
  const couverture = async (id: string): Promise<unknown> => (await ligne('batiment', id))?.couverture;

  /** Lot refusé en entier, `ecriture_invalide`, ligne inchangée, message en français. */
  async function refuse(e: EcritureEnvoyee, jeton: string = gerant.jeton): Promise<void> {
    const avant = await ligne('batiment', e.id);
    const reponse = await envoyer([e], jeton);
    expect(reponse.refus.map((r) => [r.id, r.motif])).toEqual([[e.id, 'ecriture_invalide']]);
    expect(await ligne('batiment', e.id)).toEqual(avant);
    await dernierMessage(e.id);
  }

  let hangarVoisin: string;
  beforeAll(async () => {
    base = await creerBaseJetable('t128_couverture');
    cles = { active: await genererCleSignature('cle-t128'), precedentes: [] };
    app = creerApp({ db: drizzle(base.pool), expediteur: expediteurMuet, cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant, envoisMaxParMinute: 1_000_000 });
    ferme = await creerFerme(base.pool, 'Jardins fictifs');
    fermeVoisine = await creerFerme(base.pool, 'Ferme voisine');
    const g = await creerUtilisateur(base.pool);
    const e = await creerUtilisateur(base.pool);
    await ajouterMembre(base.pool, g.id, ferme, { role: 'gerant' });
    await ajouterMembre(base.pool, e.id, ferme, { role: 'equipier' });
    await ajouterMembre(base.pool, (await creerUtilisateur(base.pool)).id, fermeVoisine, { role: 'gerant' });
    gerant = { id: g.id, jeton: await jetonPour(g.id) };
    equipier = { id: e.id, jeton: await jetonPour(e.id) };
    for (const f of [ferme, fermeVoisine]) await base.pool.query(`UPDATE ferme SET origine_plan = '{"latitude":44,"longitude":1.5}' WHERE id = $1`, [f]);
    hangarVoisin = randomUUID();
    await base.pool.query(
      `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg) VALUES ($1, $2, 'Hangar voisin', 'hangar', 20, 10, 5, 0, 0, 0)`,
      [hangarVoisin, fermeVoisine],
    );
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  it.each<[string, string]>([['serre_chapelle', 'bache'], ['serre_chapelle', 'verre_solaire'], ['serre_tunnel', 'verre'], ['hangar', 'solaire'], ['magasin', 'tuile'], ['autre', 'tole_rouge'], ['local', 'tole_grise']])('%s créé en %s', async (type, v) => {
    const e = put(type, { couverture: v });
    await accepte([e]);
    expect(await couverture(e.id)).toBe(v);
  });

  it('créé par un téléphone d’avant (sans couverture) : nulle ; nulle acceptée aussi', async () => {
    const a = put('hangar');
    const b = put('serre_chapelle', { couverture: null });
    await accepte([a, b]);
    expect([await couverture(a.id), await couverture(b.id)]).toEqual([null, null]);
  });

  it('un téléphone d’avant qui renomme, déplace, retire et rétablit le bâtiment ne l’efface pas', async () => {
    const e = put('serre_chapelle', { couverture: 'verre_solaire' });
    await accepte([e]);
    await accepte([patch(e.id, { nom: 'Grande' })]);
    await accepte([patch(e.id, { centre_x_m: 12, orientation_deg: 30 })]);
    await accepte([patch(e.id, { supprime_le: '2026-12-23T06:00:00.000Z' })]);
    await accepte([patch(e.id, { supprime_le: null })]);
    expect(await couverture(e.id)).toBe('verre_solaire');
  });

  it('changement puis annulation (retour à nul)', async () => {
    const e = put('hangar');
    await accepte([e]);
    await accepte([patch(e.id, { couverture: 'solaire' })]);
    expect(await couverture(e.id)).toBe('solaire');
    await accepte([patch(e.id, { couverture: null })]);
    expect(await couverture(e.id)).toBeNull();
  });

  it.each<[string, string, unknown]>([
    ['inconnue', 'serre_chapelle', 'ardoise'], ['vide', 'hangar', ''], ['un nombre', 'serre_chapelle', 1], ['un booléen', 'hangar', true],
    ['de hangar sur une serre', 'serre_chapelle', 'tuile'], ['de serre sur un hangar', 'hangar', 'verre'],
  ])('valeur forgée refusée (%s), à la création comme à la modification', async (_nom, type, v) => {
    await refuse(put(type, { couverture: v }));
    const bonne = type === 'hangar' ? 'tuile' : 'verre';
    const e = put(type, { couverture: bonne });
    await accepte([e]);
    await refuse(patch(e.id, { couverture: v }));
    expect(await couverture(e.id)).toBe(bonne);
  });

  it('changer le type ne laisse pas une couverture qui ne va plus avec', async () => {
    const e = put('serre_chapelle', { couverture: 'verre' });
    await accepte([e]);
    await refuse(patch(e.id, { type: 'hangar' }));
  });

  it('isolement : le bâtiment d’une autre ferme reste sans couverture ; un équipier ne la change pas', async () => {
    const reponse = await envoyer([patch(hangarVoisin, { couverture: 'solaire' })], gerant.jeton);
    expect(reponse.refus.map((r) => r.id)).toEqual([hangarVoisin]);
    expect(await couverture(hangarVoisin)).toBeNull();
    const e = put('hangar', { couverture: 'tuile' });
    await accepte([e]);
    expect((await envoyer([patch(e.id, { couverture: 'solaire' })], equipier.jeton)).refus).toHaveLength(1);
    expect(await couverture(e.id)).toBe('tuile');
  });
});
