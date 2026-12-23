/**
 * T124 — liens d'invitation et de remise à zéro (API). Contrat : ./test/contrat-lien.ts.
 * Chaque bloc attaque une règle du ticket. Base jetable : DATABASE_URL (comme T94).
 */
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { creerApp } from '../app.ts';
import { ajouterMembre, creerBaseJetable, decrireAvecBase, type BaseJetable, type OptionsMembre } from '../sync/test/base-jetable.ts';
import { genererCleSignature, type CleSignature } from './index.ts';
import type { LienCree, LienVu } from './test/contrat-lien.ts';

const DEBUT = new Date('2026-12-22T06:00:00.000Z');
const HEURE = 3600 * 1000;
const JOUR = 24 * HEURE;
const MDP = 'cheval-de-labour-42';
const MDP_SALARIE = 'bottes-vertes-2027';
const AUTRE_MDP = 'tracteur-rouge-1957';

interface Session {
  readonly utilisateurId: string;
  readonly jetonAcces: string;
  readonly jetonRenouvellement: string;
}
interface Ferme {
  readonly fermeId: string;
  readonly gerant: Session & { readonly email: string };
}
interface Options {
  readonly jeton?: string;
  readonly ip?: string;
}

const emailNeuf = (): string => `t124-${randomUUID()}@ferme.fr`;

decrireAvecBase('T124')('T124 : liens d’accès (API)', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let cle: CleSignature;
  let instant = DEBUT;
  const journal: string[] = [];
  let app: ReturnType<typeof creerApp>;

  beforeAll(async () => {
    base = await creerBaseJetable('t124_api');
    cle = await genererCleSignature('cle-t124');
    app = creerApp({
      db: drizzle(base.pool),
      cles: { active: cle, precedentes: [] },
      emetteur: 'https://api.planif.test',
      audience: 'powersync-planif',
      maintenant: () => instant,
      journal: (ligne: string) => {
        journal.push(ligne);
      },
    });
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  beforeEach(() => {
    instant = DEBUT;
    journal.length = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const avancer = (ms: number): void => {
    instant = new Date(instant.getTime() + ms);
  };

  function requete(methode: string, chemin: string, corps?: unknown, o: Options = {}): Promise<Response> {
    const entetes: Record<string, string> = {};
    if (corps !== undefined) entetes['content-type'] = 'application/json';
    if (o.jeton !== undefined) entetes.authorization = `Bearer ${o.jeton}`;
    const env = o.ip === undefined ? undefined : { incoming: { socket: { remoteAddress: o.ip, remotePort: 50_000, remoteFamily: 'IPv4' } } };
    return Promise.resolve(app.request(chemin, { method: methode, headers: entetes, ...(corps === undefined ? {} : { body: JSON.stringify(corps) }) }, env));
  }

  async function attendu<T>(res: Response, statut: number): Promise<T> {
    const texte = await res.text();
    expect(res.status, texte).toBe(statut);
    return (texte === '' ? null : texte.startsWith('{') ? JSON.parse(texte) : texte) as T;
  }

  async function refuse(res: Response, statut: number, erreur: string): Promise<void> {
    expect(await attendu(res, statut)).toEqual({ erreur });
  }

  const connecter = (email: string, motDePasse: string): Promise<Response> => requete('POST', '/auth/mot-de-passe', { email, motDePasse });
  const session = async (email: string, motDePasse = MDP): Promise<Session> => attendu<Session>(await connecter(email, motDePasse), 200);

  async function nouvelleFerme(nom = 'Jardins de Garonne'): Promise<Ferme> {
    const email = emailNeuf();
    const gerant = { ...(await session(email)), email };
    const res = await requete('POST', '/fermes', { nom }, { jeton: gerant.jetonAcces });
    return { fermeId: (await attendu<{ id: string }>(res, 201)).id, gerant };
  }

  /** Compte avec mot de passe, membre de la ferme (écrit en base). */
  async function membre(f: Ferme, o: OptionsMembre = {}): Promise<Session & { email: string; membreId: string }> {
    const email = emailNeuf();
    const s = await session(email, MDP_SALARIE);
    await ajouterMembre(base.pool, s.utilisateurId, f.fermeId, o);
    return { ...s, email, membreId: await membreId(f.fermeId, email) };
  }

  async function membreId(fermeId: string, email: string): Promise<string> {
    const { rows } = await base.pool.query<{ id: string }>(
      `SELECT m.id FROM membre m JOIN utilisateur u ON u.id = m.utilisateur_id WHERE m.ferme_id = $1 AND u.email = $2`,
      [fermeId, email],
    );
    return rows[0]?.id ?? '';
  }

  async function adhesions(email: string): Promise<{ ferme_id: string; role: string; etat: string; retire: boolean }[]> {
    const { rows } = await base.pool.query<{ ferme_id: string; role: string; etat: string; retire: boolean }>(
      `SELECT m.ferme_id, m.role, m.etat, m.supprime_le IS NOT NULL AS retire FROM membre m JOIN utilisateur u ON u.id = m.utilisateur_id WHERE u.email = $1 ORDER BY m.ferme_id`,
      [email],
    );
    return rows;
  }

  async function empreinte(email: string): Promise<string | null> {
    const { rows } = await base.pool.query<{ h: string }>(
      `SELECT p.hache AS h FROM securite.mot_de_passe p JOIN utilisateur u ON u.id = p.utilisateur_id WHERE u.email = $1`,
      [email],
    );
    return rows[0]?.h ?? null;
  }

  async function compter(table: 'utilisateur' | 'membre'): Promise<number> {
    const { rows } = await base.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`);
    return rows[0]?.n ?? -1;
  }

  const demanderInvitation = (f: Ferme, email: string, role: unknown = 'equipier', jeton = f.gerant.jetonAcces): Promise<Response> =>
    requete('POST', `/fermes/${f.fermeId}/liens`, { email, role }, { jeton });
  const inviter = async (f: Ferme, email: string, role = 'equipier'): Promise<LienCree> => attendu<LienCree>(await demanderInvitation(f, email, role), 201);
  const demanderRemise = (f: Ferme, id: string, jeton = f.gerant.jetonAcces): Promise<Response> =>
    requete('POST', `/fermes/${f.fermeId}/membres/${id}/lien`, undefined, { jeton });
  const remise = async (f: Ferme, id: string): Promise<LienCree> => attendu<LienCree>(await demanderRemise(f, id), 201);
  const voir = (jeton: unknown, o?: Options): Promise<Response> => requete('POST', '/liens/voir', { jeton }, o);
  const accepter = (jeton: unknown, motDePasse: unknown, extra: Record<string, unknown> = {}, o?: Options): Promise<Response> =>
    requete('POST', '/liens/accepter', { jeton, motDePasse, ...extra }, o);

  const renouveler = (s: Session): Promise<Response> => requete('POST', '/auth/renouveler', { jetonRenouvellement: s.jetonRenouvellement });
  const revoquer = (f: Ferme, lienId: string, jeton = f.gerant.jetonAcces): Promise<Response> =>
    requete('DELETE', `/fermes/${f.fermeId}/liens/${lienId}`, undefined, { jeton });

  // --- Règle 1 : un lien pour une adresse et un rôle, 7 jours, usage unique, révocable -------

  describe('règle 1 : invitation', () => {
    it('201 : jeton long, adresse normalisée, rôle demandé, expiration à 7 jours exactement, aucun compte ni membre créé', async () => {
      const f = await nouvelleFerme();
      const email = emailNeuf();
      const avant = [await compter('utilisateur'), await compter('membre')];
      const lien = await inviter(f, `  ${email.toUpperCase()} `);
      expect(Object.keys(lien).sort()).toEqual(['email', 'expireLe', 'id', 'jeton', 'role', 'sorte']);
      expect(lien).toMatchObject({ sorte: 'invitation', email, role: 'equipier', expireLe: '2026-12-29T06:00:00.000Z' });
      expect(lien.jeton).toMatch(/^[A-Za-z0-9_-]{43,}$/);
      expect([await compter('utilisateur'), await compter('membre')]).toEqual(avant);
      expect((await inviter(f, email)).jeton).not.toBe(lien.jeton);
    });

    it('le salarié voit la ferme et l’adresse, choisit son mot de passe, entre ; /auth/mot-de-passe marche ensuite', async () => {
      const f = await nouvelleFerme('Ferme des Peupliers');
      const email = emailNeuf();
      const lien = await inviter(f, email);
      expect(await attendu<LienVu>(await voir(lien.jeton), 200)).toEqual({
        sorte: 'invitation',
        nomFerme: 'Ferme des Peupliers',
        email,
        role: 'equipier',
        compteExistant: false,
        expireLe: lien.expireLe,
      });
      const s = await attendu<Session>(await accepter(lien.jeton, MDP_SALARIE), 200);
      expect(Object.keys(s).sort()).toEqual(['jetonAcces', 'jetonRenouvellement', 'utilisateurId']);
      const moi = await attendu<{ email: string; fermes: unknown }>(await requete('GET', '/moi', undefined, { jeton: s.jetonAcces }), 200);
      expect(moi.email).toBe(email);
      expect(moi.fermes).toEqual([{ id: f.fermeId, nom: 'Ferme des Peupliers', role: 'equipier' }]);
      // Un téléphone d'avant la mise à jour : connexion et renouvellement inchangés.
      expect((await session(email, MDP_SALARIE)).utilisateurId).toBe(s.utilisateurId);
      expect((await renouveler(s)).status).toBe(200);
    });

    it('rôle gérant demandé : le membre est gérant', async () => {
      const f = await nouvelleFerme();
      const email = emailNeuf();
      await attendu(await accepter((await inviter(f, email, 'gerant')).jeton, MDP_SALARIE), 200);
      expect(await adhesions(email)).toEqual([{ ferme_id: f.fermeId, role: 'gerant', etat: 'accepte', retire: false }]);
    });

    it('rôle, adresse et ferme glissés dans la requête d’acceptation : ignorés', async () => {
      const f = await nouvelleFerme();
      const b = await nouvelleFerme('Voisine');
      const email = emailNeuf();
      const autre = emailNeuf();
      const lien = await inviter(f, email);
      const s = await attendu<Session>(await accepter(lien.jeton, MDP_SALARIE, { role: 'gerant', email: autre, fermeId: b.fermeId, sorte: 'remise_a_zero' }), 200);
      expect(await adhesions(email)).toEqual([{ ferme_id: f.fermeId, role: 'equipier', etat: 'accepte', retire: false }]);
      expect(await adhesions(autre)).toEqual([]);
      await refuse(await requete('GET', `/fermes/${b.fermeId}`, undefined, { jeton: s.jetonAcces }), 404, 'ferme_introuvable');
    });

    it('rôle inconnu ou adresse invalide : 400, aucun lien', async () => {
      const f = await nouvelleFerme();
      for (const role of ['proprietaire', 'admin', '', null, ['gerant']]) {
        await refuse(await demanderInvitation(f, emailNeuf(), role), 400, 'requete_invalide');
      }
      // Rôle absent du corps : envoyé sans l'aide, dont la valeur par défaut le remplirait.
      await refuse(await requete('POST', `/fermes/${f.fermeId}/liens`, { email: emailNeuf() }, { jeton: f.gerant.jetonAcces }), 400, 'requete_invalide');
      await refuse(await demanderInvitation(f, 'pas une adresse'), 400, 'email_invalide');
      expect(await attendu(await requete('GET', `/fermes/${f.fermeId}/liens`, undefined, { jeton: f.gerant.jetonAcces }), 200)).toEqual({ liens: [] });
    });

    it('seul un gérant de LA ferme crée, liste et révoque : sans jeton 401, équipier 403, autre ferme 404', async () => {
      const a = await nouvelleFerme();
      const b = await nouvelleFerme('Voisine');
      const equipier = await membre(a);
      const lien = await inviter(a, emailNeuf());
      expect((await requete('POST', `/fermes/${a.fermeId}/liens`, { email: emailNeuf(), role: 'equipier' })).status).toBe(401);
      await refuse(await demanderInvitation(a, emailNeuf(), 'gerant', equipier.jetonAcces), 403, 'reserve_au_gerant');
      await refuse(await demanderInvitation(a, emailNeuf(), 'gerant', b.gerant.jetonAcces), 404, 'ferme_introuvable');
      for (const chemin of [`/fermes/${a.fermeId}/liens`, `/fermes/${a.fermeId}/membres`]) {
        await refuse(await requete('GET', chemin, undefined, { jeton: b.gerant.jetonAcces }), 404, 'ferme_introuvable');
        await refuse(await requete('GET', chemin, undefined, { jeton: equipier.jetonAcces }), 403, 'reserve_au_gerant');
      }
      await refuse(await revoquer(a, lien.id, equipier.jetonAcces), 403, 'reserve_au_gerant');
      await refuse(await revoquer(a, lien.id, b.gerant.jetonAcces), 404, 'ferme_introuvable');
      // Le gérant voisin vise le lien de A à travers SA ferme.
      await refuse(await revoquer(b, lien.id), 404, 'lien_introuvable');
      expect(await attendu(await requete('GET', `/fermes/${b.fermeId}/liens`, undefined, { jeton: b.gerant.jetonAcces }), 200)).toEqual({ liens: [] });
      expect((await voir(lien.jeton)).status).toBe(200);
    });

    it('la liste ne donne que les liens en attente, sans jeton ; révoquer deux fois : 204', async () => {
      const f = await nouvelleFerme();
      const lister = async () => attendu<{ liens: unknown[] }>(await requete('GET', `/fermes/${f.fermeId}/liens`, undefined, { jeton: f.gerant.jetonAcces }), 200);
      const [e1, e2, e3] = [emailNeuf(), emailNeuf(), emailNeuf()];
      const attente = await inviter(f, e1);
      const revoque = await inviter(f, e2);
      const utilise = await inviter(f, e3);
      expect((await revoquer(f, revoque.id)).status).toBe(204);
      expect((await revoquer(f, revoque.id)).status).toBe(204);
      await attendu(await accepter(utilise.jeton, MDP_SALARIE), 200);
      expect(await lister()).toEqual({ liens: [{ id: attente.id, sorte: 'invitation', email: e1, role: 'equipier', expireLe: attente.expireLe }] });
    });

    it('7 jours aux bornes : accepté 1 ms avant, refusé à l’instant exact', async () => {
      const f = await nouvelleFerme();
      const juste = await inviter(f, emailNeuf());
      const trop = await inviter(f, emailNeuf());
      avancer(7 * JOUR - 1);
      expect((await voir(juste.jeton)).status).toBe(200);
      await attendu(await accepter(juste.jeton, MDP_SALARIE), 200);
      avancer(1);
      await refuse(await voir(trop.jeton), 410, 'lien_invalide');
      await refuse(await accepter(trop.jeton, MDP_SALARIE), 410, 'lien_invalide');
    });

    it('usage unique : voir ne consomme pas, la seconde acceptation est refusée et ne change rien', async () => {
      const f = await nouvelleFerme();
      const email = emailNeuf();
      const lien = await inviter(f, email);
      await attendu(await voir(lien.jeton), 200);
      await attendu(await voir(lien.jeton), 200);
      await attendu(await accepter(lien.jeton, MDP_SALARIE), 200);
      const avant = await empreinte(email);
      await refuse(await accepter(lien.jeton, MDP_SALARIE), 410, 'lien_invalide');
      await refuse(await accepter(lien.jeton, AUTRE_MDP), 410, 'lien_invalide');
      await refuse(await voir(lien.jeton), 410, 'lien_invalide');
      expect(await empreinte(email)).toBe(avant);
    });

    it('mot de passe trop court ou trop long : 400, le lien reste utilisable', async () => {
      const f = await nouvelleFerme();
      const lien = await inviter(f, emailNeuf());
      await refuse(await accepter(lien.jeton, 'court'), 400, 'mot_de_passe_trop_court');
      await refuse(await accepter(lien.jeton, 'x'.repeat(201)), 400, 'mot_de_passe_trop_long');
      await attendu(await accepter(lien.jeton, MDP_SALARIE), 200);
    });

    it('jeton absent ou pas une chaîne : 400, jamais 500', async () => {
      for (const jeton of [undefined, null, 12, ['a'], { a: 1 }]) {
        await refuse(await voir(jeton), 400, 'requete_invalide');
        await refuse(await accepter(jeton, MDP_SALARIE), 400, 'requete_invalide');
      }
    });

    it('membre retiré APRÈS la création du lien : le lien est mort, il reste retiré', async () => {
      const f = await nouvelleFerme();
      const salarie = await membre(f);
      const lien = await inviter(f, salarie.email);
      avancer(1000);
      await base.pool.query(`UPDATE membre SET supprime_le = $2 WHERE id = $1`, [salarie.membreId, instant]);
      await refuse(await accepter(lien.jeton, MDP_SALARIE), 410, 'lien_invalide');
      expect(await adhesions(salarie.email)).toEqual([{ ferme_id: f.fermeId, role: 'equipier', etat: 'accepte', retire: true }]);
      // Retiré puis réinvité par un lien NEUF : il revient.
      avancer(1000);
      await attendu(await accepter((await inviter(f, salarie.email)).jeton, MDP_SALARIE), 200);
      expect(await adhesions(salarie.email)).toEqual([{ ferme_id: f.fermeId, role: 'equipier', etat: 'accepte', retire: false }]);
    });

    for (const [cas, sql] of [
      ['rétrogradé équipier', `UPDATE membre SET role = 'equipier' WHERE ferme_id = $1 AND utilisateur_id = $2`],
      ['retiré de la ferme', `UPDATE membre SET supprime_le = now() WHERE ferme_id = $1 AND utilisateur_id = $2`],
    ] as const) {
      it(`créateur ${cas} après la création : le lien ne vaut plus rien`, async () => {
        const f = await nouvelleFerme();
        const email = emailNeuf();
        const lien = await inviter(f, email, 'gerant');
        await base.pool.query(sql, [f.fermeId, f.gerant.utilisateurId]);
        await refuse(await voir(lien.jeton), 410, 'lien_invalide');
        await refuse(await accepter(lien.jeton, MDP_SALARIE), 410, 'lien_invalide');
        expect(await adhesions(email)).toEqual([]);
      });
    }

    it('ferme supprimée après la création : 410', async () => {
      const f = await nouvelleFerme();
      const lien = await inviter(f, emailNeuf());
      await base.pool.query(`UPDATE ferme SET supprime_le = now() WHERE id = $1`, [f.fermeId]);
      await refuse(await accepter(lien.jeton, MDP_SALARIE), 410, 'lien_invalide');
    });

    it('invité par l’ancienne route (compte vide, membre « invite ») : il choisit son mot de passe et entre', async () => {
      const f = await nouvelleFerme();
      const email = emailNeuf();
      await attendu(await requete('POST', `/fermes/${f.fermeId}/membres`, { email }, { jeton: f.gerant.jetonAcces }), 201);
      const lien = await inviter(f, email);
      expect((await attendu<LienVu>(await voir(lien.jeton), 200)).compteExistant).toBe(false);
      await attendu(await accepter(lien.jeton, MDP_SALARIE), 200);
      expect(await adhesions(email)).toEqual([{ ferme_id: f.fermeId, role: 'equipier', etat: 'accepte', retire: false }]);
    });

    it('lien équipier pour un gérant déjà actif : il reste gérant', async () => {
      const f = await nouvelleFerme();
      const lien = await inviter(f, f.gerant.email, 'equipier');
      await attendu(await accepter(lien.jeton, MDP), 200);
      expect(await adhesions(f.gerant.email)).toEqual([{ ferme_id: f.fermeId, role: 'gerant', etat: 'accepte', retire: false }]);
    });
  });

  // --- Règle 2 : empreinte seule, jeton nulle part ------------------------------------------

  describe('règle 2 et 6 : le jeton ne reste nulle part', () => {
    it('la base ne garde que l’empreinte ; ni journal, ni console, ni réponse d’erreur ne citent jeton ou mot de passe', async () => {
      const espions = (['log', 'info', 'warn', 'error', 'debug'] as const).map((n) => vi.spyOn(console, n).mockImplementation(() => undefined));
      const f = await nouvelleFerme();
      const lien = await inviter(f, emailNeuf());
      const { rows } = await base.pool.query<{ l: string }>(`SELECT row_to_json(l)::text AS l FROM securite.lien_acces l`);
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) expect(r.l).not.toContain(lien.jeton);

      const textes: string[] = [];
      for (const res of [
        await accepter(lien.jeton, 'court'),
        await accepter(lien.jeton, MDP_SALARIE),
        await accepter(lien.jeton, MDP_SALARIE),
        await voir(lien.jeton),
        await voir(`${lien.jeton}x`),
      ]) {
        if (res.status !== 200) textes.push(await res.text());
      }
      textes.push(...journal, ...espions.flatMap((e) => e.mock.calls.map((c) => c.map(String).join(' '))));
      for (const t of textes) {
        expect(t).not.toContain(lien.jeton);
        expect(t).not.toContain(MDP_SALARIE);
        expect(t).not.toContain('scrypt$');
      }
    });
  });

  // --- Règle 3 : un lien ne change jamais le mot de passe d'un compte existant --------------

  describe('règle 3 : adresse qui a déjà un compte', () => {
    it('mot de passe faux : 401, rien ne change, le lien reste ; le bon : il rejoint, mot de passe intact, ses autres sessions fermées', async () => {
      const a = await nouvelleFerme();
      const b = await nouvelleFerme('Voisine');
      const salarie = await membre(b);
      const avant = await empreinte(salarie.email);
      // Attaque : le gérant de A crée le lien et l'ouvre lui-même.
      const lien = await inviter(a, salarie.email);
      expect((await attendu<LienVu>(await voir(lien.jeton), 200)).compteExistant).toBe(true);
      await refuse(await accepter(lien.jeton, AUTRE_MDP), 401, 'identifiants_invalides');
      expect(await empreinte(salarie.email)).toBe(avant);
      expect(await adhesions(salarie.email)).toHaveLength(1);

      const s = await attendu<Session>(await accepter(lien.jeton, MDP_SALARIE), 200);
      expect(s.utilisateurId).toBe(salarie.utilisateurId);
      expect(await empreinte(salarie.email)).toBe(avant);
      expect((await adhesions(salarie.email)).map((m) => m.ferme_id).sort()).toEqual([a.fermeId, b.fermeId].sort());
      // Relecture : une session gardée par le gérant de B ne doit pas lire la ferme A.
      await refuse(await renouveler(salarie), 401, 'jeton_invalide');
      expect((await renouveler(s)).status).toBe(200);
    });

    it('compte d’une autre ferme sans mot de passe (d’avant T94) : le lien ne lui en pose jamais un', async () => {
      const a = await nouvelleFerme();
      const b = await nouvelleFerme('Voisine');
      const victime = await membre(b, { role: 'gerant' });
      await base.pool.query(`DELETE FROM securite.mot_de_passe WHERE utilisateur_id = $1`, [victime.utilisateurId]);
      const lien = await inviter(a, victime.email);
      expect((await attendu<LienVu>(await voir(lien.jeton), 200)).compteExistant).toBe(true);
      await refuse(await accepter(lien.jeton, AUTRE_MDP), 401, 'identifiants_invalides');
      expect(await empreinte(victime.email)).toBeNull();
      expect(await adhesions(victime.email)).toHaveLength(1);
    });

    it('compte supprimé : 401, aucune adhésion', async () => {
      const f = await nouvelleFerme();
      const email = emailNeuf();
      const s = await session(email, MDP_SALARIE);
      await base.pool.query(`UPDATE utilisateur SET supprime_le = now() WHERE id = $1`, [s.utilisateurId]);
      await refuse(await accepter((await inviter(f, email)).jeton, MDP_SALARIE), 401, 'identifiants_invalides');
      expect(await adhesions(email)).toEqual([]);
    });

    it('10 mots de passe faux : 429, même avec le bon, et la connexion est bloquée aussi (mêmes compteurs)', async () => {
      const f = await nouvelleFerme();
      const email = emailNeuf();
      await session(email, MDP_SALARIE);
      const lien = await inviter(f, email);
      for (let i = 0; i < 10; i++) await refuse(await accepter(lien.jeton, AUTRE_MDP), 401, 'identifiants_invalides');
      const bloque = await accepter(lien.jeton, MDP_SALARIE);
      expect(bloque.headers.get('retry-after')).toMatch(/^\d+$/);
      await refuse(bloque, 429, 'trop_de_demandes');
      await refuse(await connecter(email, MDP_SALARIE), 429, 'trop_de_demandes');
    });
  });

  // --- Règle 4 : atomicité -------------------------------------------------------------------

  describe('règle 4 : deux acceptations en même temps', () => {
    it('même lien, mots de passe différents : une seule réussit, un compte, un membre', async () => {
      const f = await nouvelleFerme();
      for (let essai = 0; essai < 3; essai++) {
        const email = emailNeuf();
        const lien = await inviter(f, email);
        const reponses = await Promise.all([accepter(lien.jeton, MDP_SALARIE), accepter(lien.jeton, AUTRE_MDP)]);
        expect(reponses.map((r) => r.status).sort()).toEqual([200, 410]);
        const gagnant = reponses[0].status === 200 ? MDP_SALARIE : AUTRE_MDP;
        await attendu(await connecter(email, gagnant), 200);
        expect(await adhesions(email)).toHaveLength(1);
      }
    });

    it('compte existant, deux fois le bon mot de passe : une seule réussit', async () => {
      const f = await nouvelleFerme();
      const email = emailNeuf();
      await session(email, MDP_SALARIE);
      const lien = await inviter(f, email);
      const reponses = await Promise.all([accepter(lien.jeton, MDP_SALARIE), accepter(lien.jeton, MDP_SALARIE)]);
      expect(reponses.map((r) => r.status).sort()).toEqual([200, 410]);
    });

    it('deux liens de deux fermes pour la même adresse neuve : le premier pose le mot de passe, l’autre ne l’écrase pas', async () => {
      const a = await nouvelleFerme();
      const b = await nouvelleFerme('Voisine');
      const email = emailNeuf();
      const [la, lb] = [await inviter(a, email), await inviter(b, email)];
      const reponses = await Promise.all([accepter(la.jeton, MDP_SALARIE), accepter(lb.jeton, AUTRE_MDP)]);
      expect(reponses.map((r) => r.status).sort()).toEqual([200, 401]);
      expect(await adhesions(email)).toHaveLength(1);
    });
  });

  // --- Règle 5 : remise à zéro ---------------------------------------------------------------

  describe('règle 5 : remise à zéro', () => {
    it('lien 24 h ; nouveau mot de passe ; toutes les anciennes sessions fermées ; rôle inchangé', async () => {
      const f = await nouvelleFerme();
      const salarie = await membre(f);
      const second = await session(salarie.email, MDP_SALARIE);
      const temoin = await membre(f);
      const lien = await remise(f, salarie.membreId);
      expect(lien).toMatchObject({ sorte: 'remise_a_zero', email: salarie.email, role: 'equipier', expireLe: '2026-12-23T06:00:00.000Z' });
      expect((await attendu<LienVu>(await voir(lien.jeton), 200)).sorte).toBe('remise_a_zero');
      // Rien ne change tant que le lien n'est pas utilisé.
      await attendu(await connecter(salarie.email, MDP_SALARIE), 200);

      const s = await attendu<Session>(await accepter(lien.jeton, AUTRE_MDP), 200);
      expect(s.utilisateurId).toBe(salarie.utilisateurId);
      await refuse(await renouveler(salarie), 401, 'jeton_invalide');
      await refuse(await renouveler(second), 401, 'jeton_invalide');
      expect((await renouveler(s)).status).toBe(200);
      expect((await renouveler(temoin)).status).toBe(200);
      await refuse(await connecter(salarie.email, MDP_SALARIE), 401, 'identifiants_invalides');
      await attendu(await connecter(salarie.email, AUTRE_MDP), 200);
      expect(await adhesions(salarie.email)).toEqual([{ ferme_id: f.fermeId, role: 'equipier', etat: 'accepte', retire: false }]);
      await refuse(await accepter(lien.jeton, MDP), 410, 'lien_invalide');
    });

    it('24 h aux bornes', async () => {
      const f = await nouvelleFerme();
      const juste = await remise(f, (await membre(f)).membreId);
      const trop = await remise(f, (await membre(f)).membreId);
      avancer(JOUR - 1);
      await attendu(await accepter(juste.jeton, AUTRE_MDP), 200);
      avancer(1);
      await refuse(await accepter(trop.jeton, AUTRE_MDP), 410, 'lien_invalide');
    });

    it('un compte bloqué par 10 échecs se reconnecte après la remise à zéro', async () => {
      const f = await nouvelleFerme();
      const salarie = await membre(f);
      for (let i = 0; i < 10; i++) await connecter(salarie.email, AUTRE_MDP);
      await attendu(await accepter((await remise(f, salarie.membreId)).jeton, 'nouveau-mot-de-passe'), 200);
      await attendu(await connecter(salarie.email, 'nouveau-mot-de-passe'), 200);
    });

    it('refusée pour soi, pour un autre gérant et pour un compte d’une autre ferme : même réponse, aucun lien', async () => {
      const a = await nouvelleFerme();
      const b = await nouvelleFerme('Voisine');
      const autreGerant = await membre(a, { role: 'gerant' });
      const partage = await membre(a);
      await ajouterMembre(base.pool, partage.utilisateurId, b.fermeId);
      for (const id of [await membreId(a.fermeId, a.gerant.email), autreGerant.membreId, partage.membreId]) {
        await refuse(await demanderRemise(a, id), 403, 'remise_a_zero_refusee');
      }
      expect(await attendu(await requete('GET', `/fermes/${a.fermeId}/liens`, undefined, { jeton: a.gerant.jetonAcces }), 200)).toEqual({ liens: [] });
    });

    it('adhésion retirée dans une autre ferme : permise', async () => {
      const a = await nouvelleFerme();
      const b = await nouvelleFerme('Voisine');
      const salarie = await membre(a);
      await ajouterMembre(base.pool, salarie.utilisateurId, b.fermeId, { retire: true });
      await remise(a, salarie.membreId);
    });

    it('membre d’une autre ferme, inconnu, retiré ou seulement invité : 404 ; équipier : 403', async () => {
      const a = await nouvelleFerme();
      const b = await nouvelleFerme('Voisine');
      const voisin = await membre(b);
      const retire = await membre(a, { retire: true });
      const invite = await membre(a, { etat: 'invite' });
      for (const id of [voisin.membreId, randomUUID(), 'pas-un-uuid', retire.membreId, invite.membreId]) {
        await refuse(await demanderRemise(a, id), 404, 'membre_introuvable');
      }
      const equipier = await membre(a);
      await refuse(await demanderRemise(a, (await membre(a)).membreId, equipier.jetonAcces), 403, 'reserve_au_gerant');
      await refuse(await demanderRemise(b, voisin.membreId, a.gerant.jetonAcces), 404, 'ferme_introuvable');
    });

    it('la liste des membres : acceptés de CETTE ferme, avec adresse, rôle et « moi », rien d’autre', async () => {
      const a = await nouvelleFerme();
      const b = await nouvelleFerme('Voisine');
      const salarie = await membre(a);
      await ajouterMembre(base.pool, salarie.utilisateurId, b.fermeId);
      await membre(a, { retire: true });
      await membre(a, { etat: 'invite' });
      const { membres } = await attendu<{ membres: { email: string }[] }>(
        await requete('GET', `/fermes/${a.fermeId}/membres`, undefined, { jeton: a.gerant.jetonAcces }),
        200,
      );
      expect([...membres].sort((x, y) => x.email.localeCompare(y.email))).toEqual(
        [
          { membreId: await membreId(a.fermeId, a.gerant.email), email: a.gerant.email, role: 'gerant', moi: true, createur: true },
          { membreId: salarie.membreId, email: salarie.email, role: 'equipier', moi: false, createur: false },
        ].sort((x, y) => x.email.localeCompare(y.email)),
      );
    });

    it('entre la création et l’usage, la cible rejoint une autre ferme, devient gérante ou est retirée : 410, mot de passe et sessions intacts', async () => {
      const a = await nouvelleFerme();
      const b = await nouvelleFerme('Voisine');
      const changements: ((s: { utilisateurId: string; membreId: string }) => Promise<unknown>)[] = [
        (s) => ajouterMembre(base.pool, s.utilisateurId, b.fermeId),
        (s) => base.pool.query(`UPDATE membre SET role = 'gerant' WHERE id = $1`, [s.membreId]),
        (s) => base.pool.query(`UPDATE membre SET supprime_le = $2 WHERE id = $1`, [s.membreId, instant]),
      ];
      for (const changer of changements) {
        const salarie = await membre(a);
        const lien = await remise(a, salarie.membreId);
        const avant = await empreinte(salarie.email);
        avancer(1000);
        await changer(salarie);
        await refuse(await accepter(lien.jeton, AUTRE_MDP), 410, 'lien_invalide');
        expect(await empreinte(salarie.email)).toBe(avant);
        expect((await renouveler(salarie)).status).toBe(200);
      }
    });

    it('gérant rétrogradé après avoir créé le lien : 410', async () => {
      const a = await nouvelleFerme();
      const salarie = await membre(a);
      const lien = await remise(a, salarie.membreId);
      await base.pool.query(`UPDATE membre SET role = 'equipier' WHERE ferme_id = $1 AND utilisateur_id = $2`, [a.fermeId, a.gerant.utilisateurId]);
      await refuse(await accepter(lien.jeton, AUTRE_MDP), 410, 'lien_invalide');
      await attendu(await connecter(salarie.email, MDP_SALARIE), 200);
    });
  });

  // --- Règle 6 : limites et réponses identiques ----------------------------------------------

  describe('règle 6 : réponses identiques et limite par IP', () => {
    it('lien faux, expiré, utilisé ou révoqué : exactement la même réponse, sur les deux routes', async () => {
      const f = await nouvelleFerme();
      const expire = await inviter(f, emailNeuf());
      avancer(7 * JOUR);
      // L'accès du gérant a expiré avec l'horloge : il se reconnecte.
      const g = { ...f, gerant: { ...(await session(f.gerant.email)), email: f.gerant.email } };
      const utilise = await inviter(g, emailNeuf());
      await attendu(await accepter(utilise.jeton, MDP_SALARIE), 200);
      const revoque = await inviter(g, emailNeuf());
      expect((await revoquer(g, revoque.id)).status).toBe(204);

      const vues: string[] = [];
      for (const jeton of ['a'.repeat(43), 'abc', '', expire.jeton, utilise.jeton, revoque.jeton]) {
        for (const res of [await voir(jeton), await accepter(jeton, MDP_SALARIE)]) {
          vues.push(JSON.stringify([res.status, [...res.headers.keys()].sort(), await res.text()]));
        }
      }
      expect(new Set(vues).size, vues.join('\n')).toBe(1);
      expect(vues[0]).toContain('410');
    });

    it('60 essais par IP et par heure, partagés avec la connexion', async () => {
      const ip = '203.0.113.77';
      for (let i = 0; i < 30; i++) expect((await voir('faux', { ip })).status).toBe(410);
      for (let i = 0; i < 30; i++) expect((await accepter('faux', MDP, {}, { ip })).status).toBe(410);
      for (const res of [await voir('faux', { ip }), await accepter('faux', MDP, {}, { ip })]) {
        expect(res.headers.get('retry-after')).toMatch(/^\d+$/);
        await refuse(res, 429, 'trop_de_demandes');
      }
      await refuse(await requete('POST', '/auth/mot-de-passe', { email: emailNeuf(), motDePasse: MDP }, { ip }), 429, 'trop_de_demandes');
    });
  });
});
