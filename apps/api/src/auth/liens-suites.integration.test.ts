/**
 * T124, compléments au contrat (lien.integration.test.ts) : renouvellement en même temps qu'une
 * remise à zéro, second lien de remise oublié, limite de création, CORS de la révocation.
 */
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { ajouterMembre, creerBaseJetable, decrireAvecBase, type BaseJetable } from '../sync/test/base-jetable.ts';
import { genererCleSignature } from './index.ts';
import { LIENS_PAR_HEURE } from './liens.ts';
import { empreinteCode } from './secrets.ts';
import type { LienCree } from './test/contrat-lien.ts';

const MDP = 'cheval-de-labour-42';
const ORIGINE = 'https://appli.test';
interface Session {
  readonly utilisateurId: string;
  readonly jetonAcces: string;
  readonly jetonRenouvellement: string;
}

decrireAvecBase('T124')('T124 : liens d’accès, compléments', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let app: ReturnType<typeof creerApp>;

  beforeAll(async () => {
    base = await creerBaseJetable('t124_suites');
    app = creerApp({
      db: drizzle(base.pool),
      cles: { active: await genererCleSignature('cle-t124'), precedentes: [] },
      emetteur: 'https://api.planif.test',
      audience: 'powersync-planif',
      corsOrigines: [ORIGINE],
    });
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  const poster = (chemin: string, corps: unknown, jeton?: string): Promise<Response> =>
    Promise.resolve(
      app.request(chemin, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(jeton === undefined ? {} : { authorization: `Bearer ${jeton}` }) },
        body: JSON.stringify(corps),
      }),
    );
  async function session(): Promise<Session> {
    return (await (await poster('/auth/mot-de-passe', { email: `t124-${randomUUID()}@ferme.fr`, motDePasse: MDP })).json()) as Session;
  }
  async function fermeEtSalarie(): Promise<{ gerant: Session; fermeId: string; salarie: Session; remise: () => Promise<LienCree> }> {
    const [gerant, salarie] = [await session(), await session()];
    const fermeId = ((await (await poster('/fermes', { nom: 'Ferme' }, gerant.jetonAcces)).json()) as { id: string }).id;
    await ajouterMembre(base.pool, salarie.utilisateurId, fermeId);
    const { rows } = await base.pool.query<{ id: string }>(`SELECT id FROM membre WHERE ferme_id = $1 AND utilisateur_id = $2`, [fermeId, salarie.utilisateurId]);
    const chemin = `/fermes/${fermeId}/membres/${rows[0]?.id ?? ''}/lien`;
    return { gerant, fermeId, salarie, remise: async () => (await (await poster(chemin, {}, gerant.jetonAcces)).json()) as LienCree };
  }

  it('renouvellement pendant une remise à zéro : aucune ancienne session ne survit', async () => {
    for (let essai = 0; essai < 8; essai++) {
      const f = await fermeEtSalarie();
      const lien = await f.remise();
      const attente = new Promise((r) => setTimeout(r, essai * 25));
      const [acceptation, renouvellement] = await Promise.all([
        poster('/liens/accepter', { jeton: lien.jeton, motDePasse: 'nouveau-mot-de-passe' }),
        attente.then(() => poster('/auth/renouveler', { jetonRenouvellement: f.salarie.jetonRenouvellement })),
      ]);
      expect(acceptation.status).toBe(200);
      const { rows } = await base.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM jeton_renouvellement WHERE utilisateur_id = $1 AND revoque_le IS NULL`, [
        f.salarie.utilisateurId,
      ]);
      expect(rows[0]?.n, 'la seule session ouverte est celle du lien').toBe(1);
      if (renouvellement.status === 200) {
        const neuf = (await renouvellement.json()) as Session;
        expect((await poster('/auth/renouveler', { jetonRenouvellement: neuf.jetonRenouvellement })).status).toBe(401);
      }
    }
  });

  it('un second lien de remise à zéro oublié ne sert plus une fois le premier utilisé', async () => {
    const f = await fermeEtSalarie();
    const [premier, second] = [await f.remise(), await f.remise()];
    expect((await poster('/liens/accepter', { jeton: premier.jeton, motDePasse: 'nouveau-mot-de-passe' })).status).toBe(200);
    expect((await poster('/liens/accepter', { jeton: second.jeton, motDePasse: 'encore-un-autre-mot' })).status).toBe(410);
  });

  const adresseDe = async (id: string): Promise<string> =>
    (await base.pool.query<{ email: string }>(`SELECT email FROM utilisateur WHERE id = $1`, [id])).rows[0]?.email ?? '';

  it('déjà membre actif : un lien accepté ne ferme pas ses autres sessions', async () => {
    const f = await fermeEtSalarie();
    const email = await adresseDe(f.salarie.utilisateurId);
    const lien = (await (await poster(`/fermes/${f.fermeId}/liens`, { email, role: 'equipier' }, f.gerant.jetonAcces)).json()) as LienCree;
    expect((await poster('/liens/accepter', { jeton: lien.jeton, motDePasse: MDP })).status).toBe(200);
    expect((await poster('/auth/renouveler', { jetonRenouvellement: f.salarie.jetonRenouvellement })).status).toBe(200);
  });

  /**
   * Ordre des verrous : le compte d'abord. Une autre transaction tient le compte `tenu` ; `action`
   * doit attendre SANS tenir déjà d'adhésion, sinon deux demandes croisées s'interbloquent.
   */
  async function attendSansTenirAdhesion(tenu: string, adhesionsDe: string, action: () => Promise<Response>, pendant?: () => Promise<void>): Promise<Response> {
    const [bloqueur, temoin] = [await base.pool.connect(), await base.pool.connect()];
    let reponse: Promise<Response> | null = null;
    try {
      await bloqueur.query('BEGIN');
      await bloqueur.query(`SELECT 1 FROM utilisateur WHERE id = $1 FOR UPDATE`, [tenu]);
      reponse = action();
      const attend = async (): Promise<boolean> =>
        (await temoin.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)).rows.length > 0;
      for (let i = 0; i < 100 && !(await attend()); i++) await new Promise((fin) => setTimeout(fin, 50));
      expect(await attend(), 'la demande attend le compte').toBe(true);
      await expect(temoin.query(`SELECT 1 FROM membre WHERE utilisateur_id = $1 FOR UPDATE NOWAIT`, [adhesionsDe]), 'aucune adhésion tenue').resolves.toBeDefined();
      await pendant?.();
    } finally {
      await bloqueur.query('ROLLBACK');
      bloqueur.release();
      temoin.release();
      await reponse;
    }
    return reponse;
  }

  it('/auth/verifier prend le compte avant les adhésions, comme /liens/accepter', async () => {
    const f = await fermeEtSalarie();
    const invite = await session();
    await ajouterMembre(base.pool, invite.utilisateurId, f.fermeId, { etat: 'invite', invitePar: f.gerant.utilisateurId });
    const email = await adresseDe(invite.utilisateurId);
    const code = '123456';
    await base.pool.query(`INSERT INTO code_connexion (id, email, code_hache, expire_le, cree_le) VALUES ($1, $2, $3, now() + interval '5 minutes', now())`, [
      randomUUID(),
      email,
      empreinteCode(code),
    ]);
    const res = await attendSansTenirAdhesion(invite.utilisateurId, invite.utilisateurId, () => poster('/auth/verifier', { email, code }));
    expect(res.status).toBe(200);
  });

  it('/liens/accepter prend les comptes avant l’adhésion du gérant créateur', async () => {
    const f = await fermeEtSalarie();
    const lien = await f.remise();
    const res = await attendSansTenirAdhesion(f.salarie.utilisateurId, f.gerant.utilisateurId, () =>
      poster('/liens/accepter', { jeton: lien.jeton, motDePasse: 'nouveau-mot-de-passe' }),
    );
    expect(res.status).toBe(200);
  });

  it('T124b : l’ancienne invitation prend les comptes avant l’adhésion', async () => {
    const f = await fermeEtSalarie();
    // Membre retiré puis réinvité : sa ligne d'adhésion est modifiée.
    await base.pool.query(`UPDATE membre SET supprime_le = now() WHERE utilisateur_id = $1`, [f.salarie.utilisateurId]);
    const email = await adresseDe(f.salarie.utilisateurId);
    const res = await attendSansTenirAdhesion(f.gerant.utilisateurId, f.salarie.utilisateurId, () => poster(`/fermes/${f.fermeId}/membres`, { email }, f.gerant.jetonAcces));
    expect(res.status).toBe(201);
  });

  // T125 : l'ordre unique est ferme, compte, adhésions (../verrous.ts) ; le verrou de la ferme peut donc être tenu ici.
  it('T124b : un envoi de stock ou de parcellaire attend le compte sans tenir d’adhésion ni avoir rien écrit', async () => {
    for (const table of ['article_stock', 'zone'] as const) {
      const f = await fermeEtSalarie();
      const [famille, espece] = [randomUUID(), randomUUID()];
      await base.pool.query(`INSERT INTO famille (id, ferme_id, nom, delai_retour_minimal_ans, delai_retour_conseille_ans) VALUES ($1, $2, 'Astéracées', 2, 3)`, [famille, f.fermeId]);
      await base.pool.query(`INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte) VALUES ($1, $2, $3, 'Laitue', 'legume', false, 'piece')`, [espece, f.fermeId, famille]);
      const donnees =
        table === 'zone'
          ? { ferme_id: f.fermeId, nom: 'Tunnel', zone_parente_id: null, type_abri: 'tunnel', surface_m2: 240 }
          : { ferme_id: f.fermeId, espece_id: espece, variete_id: null, unite: 'piece', categorie: null };
      /** Verrou d'écriture sur la table du lot : il n'existe qu'à partir de la première ligne écrite. */
      const ecrit = async (): Promise<boolean> =>
        (await base.pool.query(`SELECT 1 FROM pg_locks WHERE database = (SELECT oid FROM pg_database WHERE datname = current_database()) AND relation = $1::regclass AND mode = 'RowExclusiveLock'`, [table])).rows.length > 0;
      let dejaEcrit: boolean | null = null;
      const ecritures = [{ op: 'PUT', table, id: randomUUID(), donnees }];
      const res = await attendSansTenirAdhesion(
        f.salarie.utilisateurId,
        f.salarie.utilisateurId,
        () => poster('/sync/upload', { ecritures }, f.salarie.jetonAcces),
        async () => {
          dejaEcrit = await ecrit();
        },
      );
      expect(dejaEcrit, `${table} : aucune ligne écrite pendant l'attente du compte`).toBe(false);
      expect(await res.json(), 'écriture acceptée').toEqual({ refus: [] });
    }
  });

  it('sans relais d’e-mail, l’ancienne invitation ne s’accepte jamais par code : aucun code n’existe', async () => {
    const f = await fermeEtSalarie();
    const email = `t124-${randomUUID()}@ferme.fr`;
    expect((await poster(`/fermes/${f.fermeId}/membres`, { email }, f.gerant.jetonAcces)).status).toBe(201);
    // Un gérant voisin a posé le mot de passe de ce compte par un lien qu'il a ouvert lui-même.
    const voisin = await fermeEtSalarie();
    const lien = (await (await poster(`/fermes/${voisin.fermeId}/liens`, { email, role: 'equipier' }, voisin.gerant.jetonAcces)).json()) as LienCree;
    const pose = (await (await poster('/liens/accepter', { jeton: lien.jeton, motDePasse: MDP })).json()) as Session;

    expect((await poster('/auth/code', { email })).status).toBe(503);
    expect((await base.pool.query(`SELECT 1 FROM code_connexion WHERE email = $1`, [email])).rows).toEqual([]);
    expect((await poster('/auth/verifier', { email, code: '123456' })).status).toBe(401);
    expect((await poster('/auth/mot-de-passe', { email, motDePasse: MDP })).status).toBe(200);
    const { rows } = await base.pool.query<{ etat: string }>(`SELECT etat FROM membre WHERE ferme_id = $1 AND utilisateur_id = $2`, [f.fermeId, pose.utilisateurId]);
    expect(rows).toEqual([{ etat: 'invite' }]);
    const lue = await app.request(`/fermes/${f.fermeId}`, { headers: { authorization: `Bearer ${pose.jetonAcces}` } });
    expect(lue.status).toBe(404);
  });

  it('au plus 50 liens par gérant et par heure', async () => {
    const f = await fermeEtSalarie();
    const creer = () => poster(`/fermes/${f.fermeId}/liens`, { email: `x-${randomUUID()}@ferme.fr`, role: 'equipier' }, f.gerant.jetonAcces);
    for (let i = 0; i < LIENS_PAR_HEURE; i++) expect((await creer()).status).toBe(201);
    const refus = await creer();
    expect(refus.status).toBe(429);
    expect(refus.headers.get('retry-after')).toMatch(/^\d+$/);
  });
});

describe('T124 : CORS', () => {
  it('l’appli sur une autre origine peut révoquer un lien (DELETE)', async () => {
    const { corsListeBlanche } = await import('../cors.ts');
    const { Hono } = await import('hono');
    const app = new Hono().use('*', corsListeBlanche([ORIGINE]));
    const res = await app.request('/fermes/x/liens/y', { method: 'OPTIONS', headers: { origin: ORIGINE, 'access-control-request-method': 'DELETE' } });
    expect(res.headers.get('access-control-allow-methods')).toContain('DELETE');
  });
});
