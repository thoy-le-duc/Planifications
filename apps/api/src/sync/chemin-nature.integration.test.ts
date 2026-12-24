/**
 * Tests d'acceptation T133 — la nature d'un chemin dans POST /sync/upload, contre un vrai Postgres.
 * Contrat : packages/core/src/placement/chemins-nature.test.ts. Le téléphone envoie `nature` en texte (ou null), ou ne l'envoie pas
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

decrireAvecBase('T133')('T133 : la nature d’un chemin dans POST /sync/upload', { timeout: 30_000 }, () => {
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

  async function ligne(table: 'chemin', id: string): Promise<Ligne | null> {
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

  const POINTS = JSON.stringify([{ x: -127, y: 0 }, { x: 150, y: -130 }]);
  const put = (donnees: Record<string, unknown> = {}): EcritureEnvoyee => ({
    op: 'PUT',
    table: 'chemin',
    id: nouvelId(),
    donnees: { ferme_id: ferme, nom: null, points: POINTS, largeur_m: 5, ...donnees },
  });
  const patch = (id: string, donnees: Record<string, unknown>): EcritureEnvoyee => ({ op: 'PATCH', table: 'chemin', id, donnees });
  const nature = async (id: string): Promise<unknown> => (await ligne('chemin', id))?.nature;

  async function refuse(e: EcritureEnvoyee, jeton: string = gerant.jeton): Promise<void> {
    const avant = await ligne('chemin', e.id);
    const reponse = await envoyer([e], jeton);
    expect(reponse.refus.map((r) => [r.id, r.motif])).toEqual([[e.id, 'ecriture_invalide']]);
    expect(await ligne('chemin', e.id)).toEqual(avant);
    await dernierMessage(e.id);
  }

  let cheminVoisin: string;
  beforeAll(async () => {
    base = await creerBaseJetable('t133_nature');
    cles = { active: await genererCleSignature('cle-t133'), precedentes: [] };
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
    cheminVoisin = randomUUID();
    await base.pool.query(`INSERT INTO chemin (id, ferme_id, points, largeur_m) VALUES ($1, $2, $3::jsonb, 3)`, [cheminVoisin, fermeVoisine, POINTS]);
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  it.each(['route', 'chemin', 'piste'])('créé avec la nature %s', async (n) => {
    const e = put({ nature: n });
    await accepte([e]);
    expect(await nature(e.id)).toBe(n);
  });

  it('créé par un téléphone d’avant (sans nature) : nul ; nature nulle acceptée aussi', async () => {
    const a = put();
    const b = put({ nature: null });
    await accepte([a, b]);
    expect([await nature(a.id), await nature(b.id)]).toEqual([null, null]);
  });

  it('un téléphone d’avant qui renomme, déplace, retire et rétablit le chemin ne l’efface pas', async () => {
    const e = put({ nature: 'route' });
    await accepte([e]);
    await accepte([patch(e.id, { nom: 'Communale' })]);
    await accepte([patch(e.id, { points: JSON.stringify([{ x: 0, y: 0 }, { x: 5, y: 5 }]), largeur_m: 6 })]);
    await accepte([patch(e.id, { supprime_le: '2026-12-23T06:00:00.000Z' })]);
    await accepte([patch(e.id, { supprime_le: null })]);
    expect(await nature(e.id)).toBe('route');
  });

  it('changement puis annulation (retour à nul)', async () => {
    const e = put();
    await accepte([e]);
    await accepte([patch(e.id, { nature: 'piste' })]);
    expect(await nature(e.id)).toBe('piste');
    await accepte([patch(e.id, { nature: null })]);
    expect(await nature(e.id)).toBeNull();
  });

  it.each<[string, unknown]>([['autoroute', 'autoroute'], ['vide', ''], ['majuscule', 'Route'], ['un nombre', 1], ['un booléen', true]])('valeur forgée refusée (%s), à la création comme à la modification', async (_nom, v) => {
    await refuse(put({ nature: v }));
    const e = put({ nature: 'piste' });
    await accepte([e]);
    await refuse(patch(e.id, { nature: v }));
    expect(await nature(e.id)).toBe('piste');
  });

  it('isolement : le chemin d’une autre ferme reste sans nature ; un équipier ne la change pas', async () => {
    const reponse = await envoyer([patch(cheminVoisin, { nature: 'route' })], gerant.jeton);
    expect(reponse.refus.map((r) => r.id)).toEqual([cheminVoisin]);
    expect(await nature(cheminVoisin)).toBeNull();
    const e = put({ nature: 'piste' });
    await accepte([e]);
    expect((await envoyer([patch(e.id, { nature: 'route' })], equipier.jeton)).refus).toHaveLength(1);
    expect(await nature(e.id)).toBe('piste');
  });
});
