/**
 * T125 — ordre unique des verrous (verrous.ts) : pris dans le désordre, il lève ; mélangées, les
 * opérations sur une même ferme et deux comptes ne s'interbloquent pas ; un compte bloqué ne retient
 * pas les envois des autres téléphones de la ferme.
 */
import { randomUUID } from 'node:crypto';
import { membre, utilisateur } from '@planif/db';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { creerApp } from './app.ts';
import { genererCleSignature } from './auth/index.ts';
import type { LienCree } from './auth/test/contrat-lien.ts';
import { ajouterMembre, creerBaseJetable, decrireAvecBase, type BaseJetable } from './sync/test/base-jetable.ts';
import { transactionVerrouillee } from './verrous.ts';

const MDP = 'cheval-de-labour-42';
interface Compte {
  readonly utilisateurId: string;
  readonly email: string;
  jetonAcces: string;
  jetonRenouvellement: string;
  motDePasse: string;
}

decrireAvecBase('T125')('T125 : ordre des verrous', { timeout: 120_000 }, () => {
  let base: BaseJetable;
  let pool: pg.Pool;
  let app: ReturnType<typeof creerApp>;
  const journal: string[] = [];

  beforeAll(async () => {
    base = await creerBaseJetable('t125_verrous');
    // Plus de connexions que le banc ordinaire : l'attente doit venir des verrous, pas du pool.
    pool = new pg.Pool({ connectionString: base.url, max: 20 });
    app = creerApp({
      db: drizzle(pool),
      cles: { active: await genererCleSignature('cle-t125-verrous'), precedentes: [] },
      emetteur: 'https://api.planif.test',
      audience: 'powersync-planif',
      envoisMaxParMinute: 10_000,
      journal: (l) => journal.push(l),
    });
  }, 120_000);

  afterAll(async () => {
    await pool.end();
    await base.supprimer();
  });

  const appeler = (methode: string, chemin: string, jeton?: string, corps?: unknown): Promise<Response> =>
    Promise.resolve(
      app.request(chemin, {
        method: methode,
        headers: { 'content-type': 'application/json', ...(jeton === undefined ? {} : { authorization: `Bearer ${jeton}` }) },
        ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
      }),
    );
  async function compte(): Promise<Compte> {
    const email = `t125-${randomUUID()}@ferme.fr`;
    const s = (await (await appeler('POST', '/auth/mot-de-passe', undefined, { email, motDePasse: MDP })).json()) as Compte;
    return { ...s, email, motDePasse: MDP };
  }
  async function ferme(par: Compte): Promise<string> {
    return ((await (await appeler('POST', '/fermes', par.jetonAcces, { nom: 'Ferme' })).json()) as { id: string }).id;
  }
  const idMembre = async (fermeId: string, c: Compte): Promise<string> =>
    (await pool.query<{ id: string }>(`SELECT id FROM membre WHERE ferme_id = $1 AND utilisateur_id = $2`, [fermeId, c.utilisateurId])).rows[0]?.id ?? '';
  const zone = (fermeId: string) => ({ op: 'PUT', table: 'zone', id: randomUUID(), donnees: { ferme_id: fermeId, nom: `Z ${randomUUID()}`, zone_parente_id: null, type_abri: 'tunnel', surface_m2: 240 } });
  const observation = (fermeId: string, c: Compte) => ({
    op: 'PUT',
    table: 'evenement',
    id: randomUUID(),
    donnees: { ferme_id: fermeId, type: 'observation', date: '2026-10-01', horodatage: '2026-10-01T06:00:00.000Z', auteur_id: c.utilisateurId, source: 'tap', note: null, serie_id: null, emplacement_ids: '[]', photos: '[]', detail: '{"nature":"autre"}' },
  });
  const envoyer = (c: Compte, ...ecritures: unknown[]) => appeler('POST', '/sync/upload', c.jetonAcces, { ecritures });

  it('un verrou pris dans le désordre lève, et rien n’est écrit', async () => {
    const c = await compte();
    const essai = transactionVerrouillee(drizzle(pool), async (tx, verrous) => {
      await tx.update(utilisateur).set({ nom: 'jamais' }).where(eq(utilisateur.email, c.email));
      await verrous.adhesions(eq(membre.role, 'gerant'), 'share');
      await verrous.fermes([randomUUID()]);
    });
    await expect(essai).rejects.toThrow('verrous dans le désordre');
    expect((await pool.query(`SELECT nom FROM utilisateur WHERE email = $1`, [c.email])).rows).toEqual([{ nom: null }]);
  });

  it('courses : envois, liens, retrait, rôle, mot de passe, renouvellement, sur une ferme et deux comptes', async () => {
    const [a, b] = [await compte(), await compte()];
    const f = await ferme(a);
    await ajouterMembre(base.pool, b.utilisateurId, f, { role: 'gerant' });
    const [ma, mb] = [await idMembre(f, a), await idMembre(f, b)];
    const avant = (await pool.query<{ n: string }>(`SELECT deadlocks AS n FROM pg_stat_database WHERE datname = current_database()`)).rows[0]?.n;
    const statuts = new Map<string, number>();

    for (let tour = 0; tour < 12; tour++) {
      // Chaque tour repart de deux gérants actifs, avec un lien pour chacun créé par l'autre.
      await pool.query(`UPDATE membre SET role = 'gerant', supprime_le = NULL WHERE id = ANY($1)`, [[ma, mb]]);
      for (const c of [a, b]) {
        const s = (await (await appeler('POST', '/auth/mot-de-passe', undefined, { email: c.email, motDePasse: c.motDePasse })).json()) as Compte;
        c.jetonAcces = s.jetonAcces;
        c.jetonRenouvellement = s.jetonRenouvellement;
      }
      const lien = async (par: Compte, pour: Compte): Promise<string> =>
        ((await (await appeler('POST', `/fermes/${f}/liens`, par.jetonAcces, { email: pour.email, role: 'gerant' })).json()) as LienCree).jeton;
      const [pourB, pourA] = [await lien(a, b), await lien(b, a)];
      const gestes: [string, () => Promise<Response>][] = [
        ['envoi zone a', () => envoyer(a, zone(f), zone(f))],
        ['envoi zone b', () => envoyer(b, zone(f))],
        ['envoi événement a', () => envoyer(a, observation(f, a))],
        ['envoi événement b', () => envoyer(b, observation(f, b), observation(f, b))],
        ['lien pour a', () => appeler('POST', '/liens/accepter', undefined, { jeton: pourA, motDePasse: a.motDePasse })],
        ['lien pour b', () => appeler('POST', '/liens/accepter', undefined, { jeton: pourB, motDePasse: b.motDePasse })],
        ['nouveau lien', () => appeler('POST', `/fermes/${f}/liens`, b.jetonAcces, { email: a.email, role: 'equipier' })],
        ['ancienne invitation', () => appeler('POST', `/fermes/${f}/membres`, a.jetonAcces, { email: b.email })],
        tour % 2 === 0
          ? ['retrait de b', () => appeler('DELETE', `/fermes/${f}/membres/${mb}`, a.jetonAcces)]
          : ['rôle de b', () => appeler('PATCH', `/fermes/${f}/membres/${mb}`, a.jetonAcces, { role: 'equipier' })],
        ['départ de b', () => appeler('DELETE', `/fermes/${f}/membres/${mb}`, b.jetonAcces)],
        ['départ de a', () => appeler('DELETE', `/fermes/${f}/membres/${ma}?successeur=${mb}`, a.jetonAcces)],
        ['mot de passe a', () => appeler('POST', '/auth/changer-mot-de-passe', a.jetonAcces, { motDePasseActuel: a.motDePasse, nouveauMotDePasse: a.motDePasse })],
        ['renouveler a', () => appeler('POST', '/auth/renouveler', undefined, { jetonRenouvellement: a.jetonRenouvellement })],
        ['renouveler b', () => appeler('POST', '/auth/renouveler', undefined, { jetonRenouvellement: b.jetonRenouvellement })],
        ['déconnexion b', () => appeler('POST', '/auth/deconnexion', undefined, { jetonRenouvellement: b.jetonRenouvellement })],
      ];
      // Ordre de départ différent à chaque tour.
      const tournes = [...gestes.slice(tour % gestes.length), ...gestes.slice(0, tour % gestes.length)];
      await Promise.all(
        tournes.map(async ([nom, geste]) => {
          const { status } = await geste();
          expect(status, nom).toBeLessThan(500);
          statuts.set(`${nom} ${String(status)}`, (statuts.get(`${nom} ${String(status)}`) ?? 0) + 1);
        }),
      );
      const { rows } = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM membre WHERE ferme_id = $1 AND role = 'gerant' AND etat = 'accepte' AND supprime_le IS NULL`, [f]);
      expect(rows[0]?.n, 'il reste toujours un gérant').toBeGreaterThanOrEqual(1);
    }
    // Le compteur de Postgres suit avec un léger retard.
    await new Promise((fin) => setTimeout(fin, 1_500));
    const apres = (await pool.query<{ n: string }>(`SELECT deadlocks AS n FROM pg_stat_database WHERE datname = current_database()`)).rows[0]?.n;
    expect(apres, `interblocages ; ${JSON.stringify([...statuts])}`).toBe(avant);
    expect(journal.filter((l) => l.startsWith('[erreur]'))).toEqual([]);
  });

  it('compte bloqué : son envoi ne retient pas ceux des autres téléphones de la ferme plus d’une fraction de seconde', async () => {
    const [a, b] = [await compte(), await compte()];
    const f = await ferme(a);
    await ajouterMembre(base.pool, b.utilisateurId, f);
    const bloqueur = await pool.connect();
    const durees: number[] = [];
    let bloque: Promise<Response>;
    try {
      await bloqueur.query('BEGIN');
      await bloqueur.query(`SELECT 1 FROM utilisateur WHERE id = $1 FOR UPDATE`, [b.utilisateurId]);
      bloque = envoyer(b, zone(f));
      await new Promise((fin) => setTimeout(fin, 100));
      for (let i = 0; i < 10; i++) {
        const debut = performance.now();
        expect(await (await envoyer(a, zone(f))).json()).toEqual({ refus: [] });
        durees.push(performance.now() - debut);
      }
    } finally {
      await bloqueur.query('ROLLBACK');
      bloqueur.release();
    }
    console.log(`envois d'un autre téléphone pendant qu'un compte est bloqué : ${durees.map((d) => d.toFixed(0)).join(', ')} ms`);
    // Le premier attend au plus ATTENTE_SOUS_FERME_MS ; ensuite l'envoi bloqué attend sans tenir la ferme.
    expect(Math.max(...durees)).toBeLessThan(1_000);
    expect(await (await bloque).json(), 'l’envoi bloqué aboutit ensuite').toEqual({ refus: [] });
  });
});
