/**
 * Tests d'acceptation T143b (coupe C) — POST /sync/upload : le téléphone décide d'une proposition
 * (une fois, dans sa ferme), et ne peut ni en créer, ni la changer, ni l'effacer.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from './test/base-jetable.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-09-30T08:00:00Z');
const DECISION = { statut: 'validee', decide_le: '2026-09-30T08:00:00.000Z' };

decrireAvecBase('T143b')('T143b : décider d’une proposition', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;
  let ferme = '';
  let voisine = '';
  let moi = '';

  beforeAll(async () => {
    base = await creerBaseJetable('t143b_prop');
    cles = { active: await genererCleSignature('cle-t143b'), precedentes: [] };
    ferme = await creerFerme(base.pool, 'Ferme A');
    voisine = await creerFerme(base.pool, 'Ferme B');
    moi = (await creerUtilisateur(base.pool)).id;
    await ajouterMembre(base.pool, moi, ferme, { role: 'equipier' });
  }, 120_000);
  afterAll(async () => {
    await base.supprimer();
  });

  async function creer(f: string): Promise<string> {
    const id = randomUUID();
    await base.pool.query(`INSERT INTO proposition (id, ferme_id, source, auteur_id, statut, changements) VALUES ($1, $2, 'agent', $3, 'en_attente', '[{"type":"irriguer"}]')`, [id, f, moi]);
    return id;
  }
  async function envoyer(ecriture: Record<string, unknown>): Promise<number> {
    const app = creerApp({ db: drizzle(base.pool), cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant: () => MAINTENANT, journal: () => undefined });
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, moi, MAINTENANT);
    const res = await app.request('/sync/upload', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` }, body: JSON.stringify({ ecritures: [ecriture] }) });
    expect(res.status).toBe(200);
    return ((await res.json()) as { refus: unknown[] }).refus.length;
  }
  const lire = async (id: string) => (await base.pool.query<{ statut: string; changements: unknown; ferme_id: string }>('SELECT statut, changements, ferme_id FROM proposition WHERE id = $1', [id])).rows[0];
  const patch = (id: string, donnees: Record<string, unknown>) => envoyer({ op: 'PATCH', table: 'proposition', id, donnees });

  it('validée une fois ; la seconde décision est refusée', async () => {
    const id = await creer(ferme);
    expect(await patch(id, DECISION)).toBe(0);
    expect((await lire(id))?.statut).toBe('validee');
    expect(await patch(id, { ...DECISION, statut: 'rejetee' })).toBe(1);
    expect((await lire(id))?.statut).toBe('validee');
  });

  it('autre ferme : refusée, inchangée', async () => {
    const id = await creer(voisine);
    expect(await patch(id, DECISION)).toBe(1);
    expect((await lire(id))?.statut).toBe('en_attente');
    expect(await patch(await creer(ferme), DECISION), 'la mienne passe').toBe(0);
  });

  it.each<[string, Record<string, unknown>]>([['changements', { changements: '[]' }], ['ferme_id', { ferme_id: randomUUID() }], ['auteur_id', { auteur_id: randomUUID() }]])('« %s » ne change pas', async (_n, p) => {
    const id = await creer(ferme);
    const avant = await lire(id);
    expect(await patch(id, { ...DECISION, ...p })).toBe(1);
    expect(await lire(id)).toEqual(avant);
    expect(await patch(id, DECISION)).toBe(0);
  });

  it('le téléphone ne crée ni n’efface de proposition', async () => {
    const id = await creer(ferme);
    expect(await envoyer({ op: 'DELETE', table: 'proposition', id })).toBe(1);
    expect(await envoyer({ op: 'PUT', table: 'proposition', id: randomUUID(), donnees: { ferme_id: ferme, source: 'agent', auteur_id: moi, statut: 'en_attente', changements: '[]' } })).toBe(1);
    expect(await patch(id, DECISION)).toBe(0);
  });
});
