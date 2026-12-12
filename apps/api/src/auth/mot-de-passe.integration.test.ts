/**
 * Tests d'acceptation T94 (critique : sécurité, base) — connexion par adresse et mot de passe,
 * sans mail, contre un vrai Postgres. Spécification : docs/backlog/T94-connexion-mot-de-passe.md.
 *
 * ── Exécution ───────────────────────────────────────────────────────────────────────────────
 * Comme auth.integration.test.ts : DATABASE_URL désigne un Postgres où l'on peut créer des bases ;
 * une base jetable est créée, migrée (donc : la migration de T94 doit exister), puis supprimée.
 *
 * ── Contrat fixé par ces tests (noms imposés) ───────────────────────────────────────────────
 *
 * POST /auth/mot-de-passe { email, motDePasse }
 *   200 { utilisateurId, jetonAcces, jetonRenouvellement } (rien d'autre), mêmes jetons que
 *       /auth/verifier : nouvelle famille de jetons (jeton_renouvellement.famille_id = son id).
 *   400 { erreur: 'requete_invalide' }        adresse piégée (emailPiege : virgule, chevrons, contrôle…),
 *                                             ou corps/motDePasse absent ou qui n'est pas une chaîne
 *   400 { erreur: 'email_invalide' }          adresse qui n'en est pas une
 *   400 { erreur: 'mot_de_passe_trop_court' } < 10 caractères (forme NFC), vérifié avant toute
 *   400 { erreur: 'mot_de_passe_trop_long' }  > 200                         recherche de compte,
 *                                             jamais compté comme un échec
 *   401 { erreur: 'identifiants_invalides' }  mauvais mot de passe, compte supprimé, compte sans
 *                                             mot de passe hors fenêtre, mot de passe déjà posé
 *   429 { erreur: 'trop_de_demandes' } + retry-after : limite par IP ('mot_de_passe', 60 par heure
 *       et par IP, comptée AVANT toute lecture du corps) ou par adresse (règle 4).
 *   Trois cas : compte avec mot de passe (connexion ou 401) ; adresse inconnue (compte créé avec ce
 *   mot de passe, puis connecté) ; compte existant sans mot de passe (fenêtre de la règle 5).
 *
 * auth/routes.ts exporte, en plus de l'existant :
 *   FIN_PREMIER_MOT_DE_PASSE: Date = 2027-01-31T23:59:59.000Z. Le premier mot de passe est permis
 *   tant que ctx.maintenant() <= FIN_PREMIER_MOT_DE_PASSE (borne comprise) ; à FIN + 1 ms : 401.
 *   ECHECS_MOT_DE_PASSE_PAR_JOUR = 10 (échecs par adresse sur 24 h glissantes).
 * auth/limite-ip.ts exporte MOTS_DE_PASSE_PAR_IP_PAR_HEURE = 60 ; action limitée 'mot_de_passe'
 *   (securite.ts, ACTIONS_LIMITEES_IP, contrainte CHECK de securite.demande_ip).
 *
 * STOCKAGE DE L'EMPREINTE (décision du chef) : `securite.mot_de_passe` (utilisateur_id PK → utilisateur,
 * hache, cree_le, modifie_le), jamais `utilisateur` ; pas de ligne = compte sans mot de passe ; le
 * premier mot de passe d'un compte existant ne s'écrit que s'il n'y en a pas (INSERT … ON CONFLICT
 * DO NOTHING, jamais d'écrasement). Voir packages/db/src/mot-de-passe.integration.test.ts.
 *
 * STOCKAGE DES ÉCHECS PAR ADRESSE (règle 4, choix du testeur) : table securite.echec_mot_de_passe
 * (id uuid, email text normalisé, cree_le timestamptz = ctx.maintenant()), une ligne par échec,
 * export `echecMotDePasse` de @planif/db/securite (détail : packages/db/src/mot-de-passe.integration.test.ts).
 *   - un échec = 401 identifiants_invalides (mauvais mot de passe, compte supprimé, compte sans mot
 *     de passe hors fenêtre) ; jamais une validation 400, jamais un refus 429 ;
 *   - à 10 lignes de moins de 24 h (cree_le > maintenant - 24 h) : 429 trop_de_demandes + retry-after
 *     (secondes jusqu'à ce que le plus ancien des 10 sorte de la fenêtre), MÊME avec le bon mot de
 *     passe, MÊME réponse que l'adresse existe ou non ; un refus n'enregistre rien (il ne prolonge
 *     pas le blocage) ;
 *   - un succès efface les échecs de l'adresse ; toute tentative efface aussi les échecs de plus de
 *     24 h (donnée personnelle), sans tâche planifiée ;
 *   - sérialisé par un verrou d'adresse (pg_advisory_xact_lock) : en parallèle, jamais plus de 10
 *     échecs 401.
 *
 * Invitations (règle 7, durcie par décision du chef) : POST /auth/mot-de-passe n'accepte AUCUNE
 * invitation en attente, dans aucun cas (inscription directe, premier mot de passe, compte qui avait
 * déjà un mot de passe), tant que le ticket « salariés » n'est pas fait ; l'invitation reste « invite ».
 * /auth/verifier (code par e-mail) garde l'acceptation. *
 * /auth/code sans relais (règle 6) : creerApp accepte une DependancesApp SANS `expediteur`
 * (devient facultatif) ; alors POST /auth/code répond 503 { erreur: 'courriel_indisponible' } et
 * n'écrit aucun code_connexion. Toutes les autres routes marchent sans expéditeur.
 */
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { decodeJwt } from 'jose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { creerApp, type DependancesApp } from '../app.ts';
import { creerBaseJetable, decrireAvecBase, type BaseJetable } from '../sync/test/base-jetable.ts';
import { genererCleSignature, type CleSignature, type ExpediteurCourriel, type MessageCourriel } from './index.ts';
import * as routes from './routes.ts';
import * as limiteIp from './limite-ip.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const DEBUT = new Date('2026-10-01T06:00:00Z');
const SECONDE = 1000;
const HEURE = 3600 * SECONDE;
const JOUR = 24 * HEURE;
const FIN = new Date('2027-01-31T23:59:59Z');
const MDP = 'cheval-de-labour-42';
const AUTRE_MDP = 'tracteur-rouge-1957';

interface Connexion {
  readonly utilisateurId: string;
  readonly jetonAcces: string;
  readonly jetonRenouvellement: string;
}

interface Moi {
  readonly id: string;
  readonly email: string;
  readonly fermes: readonly { readonly id: string; readonly nom: string; readonly role: string }[];
}

class FauxExpediteur implements ExpediteurCourriel {
  readonly messages: MessageCourriel[] = [];
  envoyer(message: MessageCourriel): Promise<void> {
    this.messages.push(message);
    return Promise.resolve();
  }
  dernierCode(email: string): string {
    const code = /\b(\d{6})\b/.exec(this.messages.filter((m) => m.a === email).at(-1)?.texte ?? '')?.[1];
    if (code === undefined) throw new Error(`aucun code envoyé à ${email}`);
    return code;
  }
}

interface OptionsRequete {
  readonly jeton?: string;
  readonly ip?: string;
  readonly entetes?: Readonly<Record<string, string>>;
}

const emailNeuf = (): string => `t94-${randomUUID()}@ferme.fr`;

function ipNeuve(): string {
  const o = new Uint8Array(3);
  crypto.getRandomValues(o);
  return `198.${String(18 + ((o[0] ?? 0) % 2))}.${String(o[1] ?? 0)}.${String(o[2] ?? 1)}`;
}

async function lire<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

decrireAvecBase('T94')('T94 : connexion par adresse et mot de passe (API)', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let cle: CleSignature;
  let instant = DEBUT;
  const maintenant = (): Date => instant;
  const avancer = (ms: number): void => {
    instant = new Date(instant.getTime() + ms);
  };
  const lignesJournal: string[] = [];

  beforeAll(async () => {
    base = await creerBaseJetable('t94_api');
    cle = await genererCleSignature('cle-t94');
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  beforeEach(() => {
    instant = DEBUT;
    lignesJournal.length = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Par défaut SANS expéditeur : la connexion par mot de passe n'a besoin d'aucun relais. */
  function creer(o: { readonly expediteur?: FauxExpediteur; readonly proxyDeConfiance?: boolean } = {}) {
    const deps: DependancesApp = {
      db: drizzle(base.pool),
      cles: { active: cle, precedentes: [] },
      emetteur: EMETTEUR,
      audience: AUDIENCE,
      maintenant,
      journal: (ligne: string) => {
        lignesJournal.push(ligne);
      },
      ...(o.expediteur === undefined ? {} : { expediteur: o.expediteur }),
      ...(o.proxyDeConfiance === undefined ? {} : { proxyDeConfiance: o.proxyDeConfiance }),
    };
    return { app: creerApp(deps), expediteur: o.expediteur };
  }
  type Api = ReturnType<typeof creer>;

  function requete(api: Api, methode: string, chemin: string, corps?: unknown, o: OptionsRequete = {}): Promise<Response> {
    const entetes: Record<string, string> = { ...o.entetes };
    if (corps !== undefined) entetes['content-type'] = 'application/json';
    if (o.jeton !== undefined) entetes.authorization = `Bearer ${o.jeton}`;
    const famille = o.ip?.includes(':') === true ? 'IPv6' : 'IPv4';
    const env = o.ip === undefined ? undefined : { incoming: { socket: { remoteAddress: o.ip, remotePort: 50_000, remoteFamily: famille } } };
    return Promise.resolve(
      api.app.request(chemin, { method: methode, headers: entetes, ...(corps === undefined ? {} : { body: JSON.stringify(corps) }) }, env),
    );
  }

  const mdp = (api: Api, email: string, motDePasse: unknown, o?: OptionsRequete) =>
    requete(api, 'POST', '/auth/mot-de-passe', { email, motDePasse }, o);

  async function connecte(api: Api, email: string, motDePasse = MDP): Promise<Connexion> {
    const res = await mdp(api, email, motDePasse);
    expect(res.status, `connexion de ${email}`).toBe(200);
    return lire<Connexion>(res);
  }

  async function refuse(res: Response, statut: number, erreur: string): Promise<void> {
    expect(res.status).toBe(statut);
    expect(await res.json()).toEqual({ erreur });
  }

  const identifiantsInvalides = (res: Response) => refuse(res, 401, 'identifiants_invalides');

  /** Compte « d'avant T94 » : sans mot de passe, créé par un code (ici, directement en base). */
  async function compteSansMotDePasse(email = emailNeuf()): Promise<{ id: string; email: string }> {
    const id = randomUUID();
    await base.pool.query(`INSERT INTO utilisateur (id, email, cree_le, modifie_le) VALUES ($1, $2, $3, $3)`, [id, email, DEBUT]);
    return { id, email };
  }

  async function empreinteEnBase(email: string): Promise<string | null> {
    const compte = await base.pool.query<{ id: string }>(`SELECT id FROM utilisateur WHERE email = $1`, [email]);
    if (compte.rows.length !== 1) throw new Error(`compte ${email} : ${String(compte.rows.length)} ligne(s)`);
    const { rows } = await base.pool.query<{ h: string }>(`SELECT hache AS h FROM securite.mot_de_passe WHERE utilisateur_id = $1`, [compte.rows[0]?.id]);
    return rows[0]?.h ?? null;
  }

  async function echecs(email: string): Promise<number> {
    const { rows } = await base.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM securite.echec_mot_de_passe WHERE email = $1`, [email]);
    return rows[0]?.n ?? 0;
  }

  async function comptes(email: string): Promise<number> {
    const { rows } = await base.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM utilisateur WHERE email = $1`, [email]);
    return rows[0]?.n ?? 0;
  }

  async function semerEchecs(email: string, n: number, quand = instant): Promise<void> {
    for (let i = 0; i < n; i++) {
      await base.pool.query(`INSERT INTO securite.echec_mot_de_passe (id, email, cree_le) VALUES ($1, $2, $3)`, [randomUUID(), email, quand]);
    }
  }

  async function moi(api: Api, jeton: string): Promise<Moi> {
    const res = await requete(api, 'GET', '/moi', undefined, { jeton });
    expect(res.status).toBe(200);
    return lire<Moi>(res);
  }

  // --- Constantes ------------------------------------------------------------------------------

  describe('constantes', () => {
    it('FIN_PREMIER_MOT_DE_PASSE = 2027-01-31 23:59:59 UTC', () => {
      const { FIN_PREMIER_MOT_DE_PASSE } = routes as unknown as { FIN_PREMIER_MOT_DE_PASSE?: Date };
      expect(FIN_PREMIER_MOT_DE_PASSE).toBeInstanceOf(Date);
      expect(FIN_PREMIER_MOT_DE_PASSE?.toISOString()).toBe('2027-01-31T23:59:59.000Z');
    });

    it('limites : 10 échecs par adresse et par jour, 60 essais par IP et par heure', () => {
      expect((routes as unknown as Record<string, unknown>).ECHECS_MOT_DE_PASSE_PAR_JOUR).toBe(10);
      expect((limiteIp as unknown as Record<string, unknown>).MOTS_DE_PASSE_PAR_IP_PAR_HEURE).toBe(60);
    });
  });

  // --- Règle 3 : les trois cas -----------------------------------------------------------------

  describe('règle 3 : adresse inconnue (inscription directe)', () => {
    it('crée le compte avec ce mot de passe, puis connecte : mêmes jetons que /auth/verifier', async () => {
      const api = creer();
      const email = emailNeuf();
      const res = await mdp(api, email, MDP);
      expect(res.status).toBe(200);
      const corps = await lire<Connexion>(res);
      expect(Object.keys(corps).sort()).toEqual(['jetonAcces', 'jetonRenouvellement', 'utilisateurId']);

      expect(await comptes(email)).toBe(1);
      const { rows } = await base.pool.query<{ id: string; supprime_le: Date | null }>(`SELECT id, supprime_le FROM utilisateur WHERE email = $1`, [email]);
      expect(rows[0]?.id).toBe(corps.utilisateurId);
      expect(rows[0]?.supprime_le).toBeNull();

      const claims = decodeJwt(corps.jetonAcces);
      expect(claims.sub).toBe(corps.utilisateurId);
      expect(claims.iss).toBe(EMETTEUR);
      expect(claims.aud).toBe(AUDIENCE);

      // Famille de jetons de renouvellement : le premier jeton de la famille est sa propre racine.
      const jetons = await base.pool.query<{ id: string; famille_id: string }>(`SELECT id, famille_id FROM jeton_renouvellement WHERE utilisateur_id = $1`, [corps.utilisateurId]);
      expect(jetons.rows).toHaveLength(1);
      expect(jetons.rows[0]?.famille_id).toBe(jetons.rows[0]?.id);

      expect(await moi(api, corps.jetonAcces)).toEqual({ id: corps.utilisateurId, email, fermes: [] });
      const renouvele = await requete(api, 'POST', '/auth/renouveler', { jetonRenouvellement: corps.jetonRenouvellement });
      expect(renouvele.status).toBe(200);
    });

    it('stocke une empreinte scrypt, jamais le mot de passe', async () => {
      const api = creer();
      const email = emailNeuf();
      await connecte(api, email);
      const hache = await empreinteEnBase(email);
      expect(hache).toMatch(/^scrypt\$\d+\$\d+\$\d+\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
      expect(hache).not.toContain(MDP);
    });

    it('l’adresse est normalisée (espaces, majuscules) : une seule ligne, retrouvée sous toutes ses écritures', async () => {
      const api = creer();
      const bas = emailNeuf();
      const premiere = await connecte(api, `  ${bas.toUpperCase()} `);
      expect(await comptes(bas)).toBe(1);
      const seconde = await connecte(api, bas);
      expect(seconde.utilisateurId).toBe(premiere.utilisateurId);
    });

    it('une inscription directe n’accepte et ne crée aucune appartenance de ferme (règle 7)', async () => {
      const api = creer();
      const { utilisateurId } = await connecte(api, emailNeuf());
      const { rows } = await base.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM membre WHERE utilisateur_id = $1`, [utilisateurId]);
      expect(rows[0]?.n).toBe(0);
    });

    it('fonctionne sans aucun expéditeur d’e-mail et n’envoie rien quand il y en a un', async () => {
      const expediteur = new FauxExpediteur();
      const api = creer({ expediteur });
      await connecte(api, emailNeuf());
      expect(expediteur.messages).toHaveLength(0);
    });
  });

  describe('règle 3 : compte avec mot de passe', () => {
    it('le bon mot de passe connecte le même compte, avec une nouvelle famille de jetons', async () => {
      const api = creer();
      const email = emailNeuf();
      const a = await connecte(api, email);
      const b = await connecte(api, email);
      expect(b.utilisateurId).toBe(a.utilisateurId);
      expect(b.jetonRenouvellement).not.toBe(a.jetonRenouvellement);
      const { rows } = await base.pool.query<{ n: number }>(`SELECT count(DISTINCT famille_id)::int AS n FROM jeton_renouvellement WHERE utilisateur_id = $1`, [a.utilisateurId]);
      expect(rows[0]?.n).toBe(2);
      expect(await comptes(email)).toBe(1);
    });

    it('un mauvais mot de passe : 401 identifiants_invalides, aucun jeton, empreinte inchangée', async () => {
      const api = creer();
      const email = emailNeuf();
      const { utilisateurId } = await connecte(api, email);
      const avant = await empreinteEnBase(email);
      for (const faux of [AUTRE_MDP, MDP.toUpperCase(), `${MDP} `, `${MDP}x`, MDP.slice(0, -1) + '3']) {
        await identifiantsInvalides(await mdp(api, email, faux));
      }
      const { rows } = await base.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM jeton_renouvellement WHERE utilisateur_id = $1`, [utilisateurId]);
      expect(rows[0]?.n).toBe(1);
      expect(await empreinteEnBase(email)).toBe(avant);
    });

    it('le mot de passe se compare en forme NFC (« é » composé ou décomposé)', async () => {
      const api = creer();
      const email = emailNeuf();
      await connecte(api, email, 'récolte-du-matin');
      expect((await mdp(api, email, 'récolte-du-matin'.normalize('NFD'))).status).toBe(200);
    });

    it('un compte supprimé : 401 identifiants_invalides, même avec le bon mot de passe, et il reste supprimé', async () => {
      const api = creer();
      const email = emailNeuf();
      const { utilisateurId } = await connecte(api, email);
      await base.pool.query(`UPDATE utilisateur SET supprime_le = $2 WHERE id = $1`, [utilisateurId, DEBUT]);
      await identifiantsInvalides(await mdp(api, email, MDP));
      const { rows } = await base.pool.query<{ supprime_le: Date | null }>(`SELECT supprime_le FROM utilisateur WHERE id = $1`, [utilisateurId]);
      expect(rows[0]?.supprime_le).not.toBeNull();
      expect(await comptes(email)).toBe(1);
    });

    it('un compte supprimé sans mot de passe n’est pas non plus repris par la fenêtre de la règle 5', async () => {
      const api = creer();
      const { id, email } = await compteSansMotDePasse();
      await base.pool.query(`UPDATE utilisateur SET supprime_le = $2 WHERE id = $1`, [id, DEBUT]);
      await identifiantsInvalides(await mdp(api, email, MDP));
      expect(await empreinteEnBase(email)).toBeNull();
    });
  });

  describe('règle 3 : adresse et corps invalides (400, comme /auth/verifier)', () => {
    it('adresse piégée : 400 requete_invalide, aucun compte, aucun échec', async () => {
      const api = creer();
      for (const piege of ['a@ferme.fr,pirate@ferme.fr', 'Nom <a@ferme.fr>', 'a@ferme.fr\nbcc:b@ferme.fr', 'a@ferme.fr;b@ferme.fr', 'a@ferme.fr.']) {
        await refuse(await mdp(api, piege, MDP), 400, 'requete_invalide');
      }
      const { rows } = await base.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM utilisateur WHERE email LIKE '%pirate%' OR email LIKE 'nom%' OR email LIKE 'a@ferme.fr%'`);
      expect(rows[0]?.n).toBe(0);
    });

    it('ce qui n’est pas une adresse : 400 email_invalide', async () => {
      const api = creer();
      for (const mauvais of ['', 'pas-une-adresse', 'a@b', '@ferme.fr']) {
        await refuse(await mdp(api, mauvais, MDP), 400, 'email_invalide');
      }
    });

    it('corps sans adresse, mot de passe absent ou qui n’est pas une chaîne : 400, jamais 500', async () => {
      const api = creer();
      const email = emailNeuf();
      const cas: unknown[] = [{}, { email }, { motDePasse: MDP }, { email, motDePasse: 12_345_678_901 }, { email, motDePasse: null }, { email, motDePasse: [MDP] }, { email, motDePasse: { a: MDP } }, { email: 42, motDePasse: MDP }];
      for (const corps of cas) {
        const res = await requete(api, 'POST', '/auth/mot-de-passe', corps);
        expect(res.status, JSON.stringify(corps)).toBe(400);
      }
      const brut = await api.app.request('/auth/mot-de-passe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{pas du json' });
      expect(brut.status).toBe(400);
      expect(await comptes(email)).toBe(0);
    });
  });

  // --- Règle 2 ---------------------------------------------------------------------------------

  describe('règle 2 : longueur du mot de passe (forme NFC)', () => {
    it('9 caractères : 400 mot_de_passe_trop_court, aucun compte créé', async () => {
      const api = creer();
      const email = emailNeuf();
      await refuse(await mdp(api, email, 'a'.repeat(9)), 400, 'mot_de_passe_trop_court');
      await refuse(await mdp(api, email, ''), 400, 'mot_de_passe_trop_court');
      expect(await comptes(email)).toBe(0);
    });

    it('10 et 200 caractères sont acceptés, 201 refusé en 400 mot_de_passe_trop_long', async () => {
      const api = creer();
      expect((await mdp(api, emailNeuf(), 'a'.repeat(10))).status).toBe(200);
      expect((await mdp(api, emailNeuf(), 'b'.repeat(200))).status).toBe(200);
      const email = emailNeuf();
      await refuse(await mdp(api, email, 'c'.repeat(201)), 400, 'mot_de_passe_trop_long');
      expect(await comptes(email)).toBe(0);
    });

    it('la longueur se compte après NFC : cinq « é » décomposés sont trop courts', async () => {
      const api = creer();
      await refuse(await mdp(api, emailNeuf(), 'é'.normalize('NFD').repeat(5)), 400, 'mot_de_passe_trop_court');
    });

    it('trop court sur un compte existant : 400, et ce n’est jamais compté comme un échec', async () => {
      const api = creer();
      const email = emailNeuf();
      await connecte(api, email);
      for (let i = 0; i < 15; i++) await refuse(await mdp(api, email, 'court'), 400, 'mot_de_passe_trop_court');
      expect(await echecs(email)).toBe(0);
      expect((await mdp(api, email, MDP)).status).toBe(200);
    });

    it('trop court sur un compte sans mot de passe dans la fenêtre : 400 et le compte reste sans mot de passe', async () => {
      const api = creer();
      const { email } = await compteSansMotDePasse();
      await refuse(await mdp(api, email, 'court'), 400, 'mot_de_passe_trop_court');
      expect(await empreinteEnBase(email)).toBeNull();
    });
  });

  // --- Règle 5 : premier mot de passe d'un compte existant -------------------------------------

  describe('règle 5 : premier mot de passe d’un compte existant', () => {
    it('dans la fenêtre : le compte choisit son mot de passe et garde tout (même id, fermes, jetons)', async () => {
      const expediteur = new FauxExpediteur();
      const api = creer({ expediteur });
      const email = emailNeuf();
      // Compte d'avant T94 : créé par code, avec une ferme.
      expect((await requete(api, 'POST', '/auth/code', { email })).status).toBe(202);
      const parCode = await lire<Connexion>(await requete(api, 'POST', '/auth/verifier', { email, code: expediteur.dernierCode(email) }));
      const creation = await requete(api, 'POST', '/fermes', { nom: 'Jardins de Garonne' }, { jeton: parCode.jetonAcces });
      expect(creation.status).toBe(201);
      const ferme = await lire<{ id: string }>(creation);
      expect(await empreinteEnBase(email)).toBeNull();

      const res = await mdp(api, email, MDP);
      expect(res.status).toBe(200);
      const choisi = await lire<Connexion>(res);
      expect(choisi.utilisateurId).toBe(parCode.utilisateurId);
      expect(await comptes(email)).toBe(1);
      expect(await empreinteEnBase(email)).toMatch(/^scrypt\$/);
      const vu = await moi(api, choisi.jetonAcces);
      expect(vu.fermes).toEqual([{ id: ferme.id, nom: 'Jardins de Garonne', role: 'gerant' }]);
      // L'ancienne session par code reste valable : « garde tout ».
      expect((await requete(api, 'POST', '/auth/renouveler', { jetonRenouvellement: parCode.jetonRenouvellement })).status).toBe(200);
    });

    it('une fois le mot de passe posé, la route ne le change plus : 401, et l’original marche toujours', async () => {
      const api = creer();
      const { email } = await compteSansMotDePasse();
      expect((await mdp(api, email, MDP)).status).toBe(200);
      const pose = await empreinteEnBase(email);
      await identifiantsInvalides(await mdp(api, email, AUTRE_MDP));
      expect(await empreinteEnBase(email)).toBe(pose);
      expect((await mdp(api, email, MDP)).status).toBe(200);
    });

    it('la veille de la fin : accepté', async () => {
      const api = creer();
      const { email } = await compteSansMotDePasse();
      instant = new Date(FIN.getTime() - SECONDE);
      expect((await mdp(api, email, MDP)).status).toBe(200);
      expect(await empreinteEnBase(email)).not.toBeNull();
    });

    it('pile à la borne (2027-01-31 23:59:59 UTC) : accepté, borne comprise', async () => {
      const api = creer();
      const { email } = await compteSansMotDePasse();
      instant = FIN;
      expect((await mdp(api, email, MDP)).status).toBe(200);
      expect(await empreinteEnBase(email)).not.toBeNull();
    });

    it('une milliseconde après la borne : 401 identifiants_invalides, le compte reste sans mot de passe', async () => {
      const api = creer();
      const { email } = await compteSansMotDePasse();
      instant = new Date(FIN.getTime() + 1);
      await identifiantsInvalides(await mdp(api, email, MDP));
      expect(await empreinteEnBase(email)).toBeNull();
    });

    it('bien après la borne : 401 aussi, et c’est la réponse d’un mauvais mot de passe (rien ne les distingue)', async () => {
      const api = creer();
      const sans = await compteSansMotDePasse();
      const avec = emailNeuf();
      await connecte(api, avec);
      instant = new Date(FIN.getTime() + 30 * JOUR);
      const a = await mdp(api, sans.email, MDP);
      const b = await mdp(api, avec, AUTRE_MDP);
      expect(a.status).toBe(401);
      expect(b.status).toBe(401);
      expect(await a.text()).toBe(await b.text());
    });

    it('après la borne, rien d’autre ne change : un compte avec mot de passe se connecte, une adresse inconnue s’inscrit', async () => {
      const api = creer();
      const email = emailNeuf();
      await connecte(api, email);
      instant = new Date(FIN.getTime() + 30 * JOUR);
      expect((await mdp(api, email, MDP)).status).toBe(200);
      expect((await mdp(api, emailNeuf(), MDP)).status).toBe(200);
    });
  });

  // --- Règle 4 : force brute par adresse -------------------------------------------------------

  describe('règle 4 : 10 échecs en 24 h bloquent l’adresse 24 h', () => {
    async function compteAvecMotDePasse(api: Api): Promise<string> {
      const email = emailNeuf();
      await connecte(api, email);
      return email;
    }

    async function echouer(api: Api, email: string, n: number): Promise<void> {
      for (let i = 0; i < n; i++) await identifiantsInvalides(await mdp(api, email, `${AUTRE_MDP}-${String(i)}`));
    }

    it('10 échecs (401), puis la 11e tentative, même avec le bon mot de passe : 429 trop_de_demandes + retry-after', async () => {
      const api = creer();
      const email = await compteAvecMotDePasse(api);
      await echouer(api, email, 10);
      expect(await echecs(email)).toBe(10);
      const res = await mdp(api, email, MDP);
      await refuse(res, 429, 'trop_de_demandes');
      expect(res.headers.get('retry-after')).toBe(String(JOUR / SECONDE));
      expect(await echecs(email), 'un refus n’enregistre rien').toBe(10);
    });

    it('9 échecs ne bloquent pas : le bon mot de passe passe', async () => {
      const api = creer();
      const email = await compteAvecMotDePasse(api);
      await echouer(api, email, 9);
      expect((await mdp(api, email, MDP)).status).toBe(200);
    });

    it('un succès remet le compteur à zéro : 9 échecs, un succès, puis 9 échecs encore sans blocage', async () => {
      const api = creer();
      const email = await compteAvecMotDePasse(api);
      await echouer(api, email, 9);
      expect((await mdp(api, email, MDP)).status).toBe(200);
      expect(await echecs(email)).toBe(0);
      await echouer(api, email, 9);
      expect((await mdp(api, email, MDP)).status).toBe(200);
    });

    it('le blocage dure 24 h : encore refusé 1 s avant, accepté 1 s après, sans être prolongé par les refus', async () => {
      const api = creer();
      const email = await compteAvecMotDePasse(api);
      await echouer(api, email, 10);
      avancer(JOUR - SECONDE);
      for (let i = 0; i < 3; i++) await refuse(await mdp(api, email, MDP), 429, 'trop_de_demandes');
      avancer(2 * SECONDE);
      expect((await mdp(api, email, MDP)).status).toBe(200);
    });

    it('fenêtre glissante : 5 échecs, 12 h, 5 échecs : bloqué ; les 5 premiers sortis de la fenêtre, il se rouvre', async () => {
      const api = creer();
      const email = await compteAvecMotDePasse(api);
      await echouer(api, email, 5);
      avancer(12 * HEURE);
      await echouer(api, email, 5);
      const res = await mdp(api, email, MDP);
      await refuse(res, 429, 'trop_de_demandes');
      expect(res.headers.get('retry-after')).toBe(String((12 * HEURE) / SECONDE));
      avancer(12 * HEURE + SECONDE);
      expect((await mdp(api, email, MDP)).status).toBe(200);
    });

    it('le compteur est par adresse (écritures « A@x.fr » et « a@x.fr » confondues) et ne touche pas les autres adresses', async () => {
      const api = creer();
      const a = await compteAvecMotDePasse(api);
      const b = await compteAvecMotDePasse(api);
      for (let i = 0; i < 10; i++) await identifiantsInvalides(await mdp(api, i % 2 === 0 ? a.toUpperCase() : ` ${a} `, `${AUTRE_MDP}-${String(i)}`));
      await refuse(await mdp(api, a, MDP), 429, 'trop_de_demandes');
      expect((await mdp(api, b, MDP)).status).toBe(200);
    });

    it('l’échec d’un compte supprimé, d’un compte sans mot de passe hors fenêtre et d’un mauvais mot de passe comptent pareil', async () => {
      const api = creer();
      const supprime = await compteAvecMotDePasse(api);
      await base.pool.query(`UPDATE utilisateur SET supprime_le = $2 WHERE email = $1`, [supprime, DEBUT]);
      const sans = (await compteSansMotDePasse()).email;
      const avec = await compteAvecMotDePasse(api);
      instant = new Date(FIN.getTime() + JOUR);
      const reponses: { status: number; corps: string; retry: string | null }[] = [];
      for (const email of [supprime, sans, avec]) {
        for (let i = 0; i < 10; i++) await identifiantsInvalides(await mdp(api, email, `${AUTRE_MDP}-${String(i)}`));
        const res = await mdp(api, email, MDP);
        reponses.push({ status: res.status, corps: await res.text(), retry: res.headers.get('retry-after') });
      }
      for (const r of reponses) expect(r.status).toBe(429);
      expect(new Set(reponses.map((r) => r.corps)).size).toBe(1);
      expect(new Set(reponses.map((r) => r.retry)).size).toBe(1);
      expect(reponses[0]?.corps).toBe(JSON.stringify({ erreur: 'trop_de_demandes' }));
    });

    it('réponse identique que le compte existe ou non : 10 échecs semés sur une adresse inconnue donnent le même 429, sans créer de compte', async () => {
      const api = creer();
      const inconnue = emailNeuf();
      const existante = await compteAvecMotDePasse(api);
      await semerEchecs(inconnue, 10);
      await semerEchecs(existante, 10);
      const a = await mdp(api, inconnue, MDP);
      const b = await mdp(api, existante, MDP);
      await refuse(a, 429, 'trop_de_demandes');
      await refuse(b, 429, 'trop_de_demandes');
      expect(a.headers.get('retry-after')).toBe(b.headers.get('retry-after'));
      expect(await comptes(inconnue), 'aucune inscription pendant le blocage').toBe(0);
    });

    it('les échecs de plus de 24 h sont effacés à chaque tentative (donnée personnelle)', async () => {
      const api = creer();
      const vieux = emailNeuf();
      await semerEchecs(vieux, 3, new Date(DEBUT.getTime() - 3 * JOUR));
      await semerEchecs(vieux, 2, new Date(DEBUT.getTime() - 2 * HEURE));
      await mdp(api, emailNeuf(), MDP);
      expect(await echecs(vieux)).toBe(2);
    });

    it('en parallèle : 15 mauvais mots de passe simultanés donnent exactement 10 refus 401 et 5 blocages 429', async () => {
      const api = creer();
      const email = await compteAvecMotDePasse(api);
      const statuts = await Promise.all(Array.from({ length: 15 }, (_, i) => mdp(api, email, `${AUTRE_MDP}-${String(i)}`).then((r) => r.status)));
      expect(statuts.filter((s) => s === 401)).toHaveLength(10);
      expect(statuts.filter((s) => s === 429)).toHaveLength(5);
      expect(await echecs(email)).toBe(10);
      await refuse(await mdp(api, email, MDP), 429, 'trop_de_demandes');
    });

    it('en parallèle : le bon mot de passe noyé parmi 12 mauvais ne dépasse jamais 10 échecs', async () => {
      const api = creer();
      const email = await compteAvecMotDePasse(api);
      const essais = [...Array.from({ length: 12 }, (_, i) => `${AUTRE_MDP}-${String(i)}`), MDP];
      const statuts = await Promise.all(essais.map((m) => mdp(api, email, m).then((r) => r.status)));
      expect(statuts.every((s) => s === 200 || s === 401 || s === 429)).toBe(true);
      expect(await echecs(email)).toBeLessThanOrEqual(10);
    });

    it('en parallèle : 6 inscriptions simultanées de la même adresse, mots de passe différents : un seul compte, un seul gagnant', async () => {
      const api = creer();
      const email = emailNeuf();
      const essais = Array.from({ length: 6 }, (_, i) => `${MDP}-${String(i)}`);
      const res = await Promise.all(essais.map((m) => mdp(api, email, m)));
      const statuts = res.map((r) => r.status);
      expect(statuts.every((s) => s === 200 || s === 401)).toBe(true);
      expect(statuts.filter((s) => s === 200)).toHaveLength(1);
      expect(await comptes(email)).toBe(1);
      const gagnant = essais[statuts.indexOf(200)] ?? '';
      expect((await mdp(api, email, gagnant)).status).toBe(200);
    });

    it('en parallèle : 6 inscriptions simultanées du même mot de passe : un seul compte, jamais d’erreur serveur', async () => {
      const api = creer();
      const email = emailNeuf();
      const res = await Promise.all(Array.from({ length: 6 }, () => mdp(api, email, MDP)));
      for (const r of res) expect(r.status).toBe(200);
      expect(await comptes(email)).toBe(1);
      const ids = await Promise.all(res.map((r) => lire<Connexion>(r).then((c) => c.utilisateurId)));
      expect(new Set(ids).size).toBe(1);
    });
  });

  // --- Règle 4 : limite par IP -----------------------------------------------------------------

  describe('règle 4 : 60 essais par heure et par IP', () => {
    it('60 essais passent (même invalides), le 61e : 429 trop_de_demandes + retry-after, avant toute lecture du corps', async () => {
      const api = creer();
      const ip = ipNeuve();
      for (let i = 0; i < 60; i++) {
        const res = await requete(api, 'POST', '/auth/mot-de-passe', {}, { ip });
        expect(res.status, `essai ${String(i + 1)}`).toBe(400);
      }
      // Corps valide, adresse libre : refusé quand même, sans créer de compte.
      const email = emailNeuf();
      const res = await mdp(api, email, MDP, { ip });
      await refuse(res, 429, 'trop_de_demandes');
      expect(res.headers.get('retry-after')).toBe(String(HEURE / SECONDE));
      expect(await comptes(email)).toBe(0);
    });

    it('les essais réussis comptent aussi, et chaque demande est une ligne « mot_de_passe » de securite.demande_ip', async () => {
      const api = creer();
      const ip = ipNeuve();
      for (let i = 0; i < 3; i++) expect((await mdp(api, emailNeuf(), MDP, { ip })).status).toBe(200);
      const { rows } = await base.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM securite.demande_ip WHERE ip = $1 AND action = 'mot_de_passe'`, [ip]);
      expect(rows[0]?.n).toBe(3);
    });

    it('une heure plus tard (1 s), l’IP est de nouveau acceptée', async () => {
      const api = creer();
      const ip = ipNeuve();
      for (let i = 0; i < 60; i++) await requete(api, 'POST', '/auth/mot-de-passe', {}, { ip });
      await refuse(await requete(api, 'POST', '/auth/mot-de-passe', {}, { ip }), 429, 'trop_de_demandes');
      avancer(HEURE + SECONDE);
      expect((await requete(api, 'POST', '/auth/mot-de-passe', {}, { ip })).status).toBe(400);
    });

    it('une autre IP, et les autres actions de la même IP (code, vérification), ne sont pas touchées', async () => {
      const api = creer({ expediteur: new FauxExpediteur() });
      const ip = ipNeuve();
      for (let i = 0; i < 61; i++) await requete(api, 'POST', '/auth/mot-de-passe', {}, { ip });
      expect((await requete(api, 'POST', '/auth/mot-de-passe', {}, { ip: ipNeuve() })).status).toBe(400);
      expect((await requete(api, 'POST', '/auth/code', { email: emailNeuf() }, { ip })).status).toBe(202);
      expect((await requete(api, 'POST', '/auth/verifier', { email: emailNeuf(), code: '000000' }, { ip })).status).toBe(401);
    });

    it('derrière le proxy de confiance : la dernière valeur de X-Forwarded-For compte, pas la socket', async () => {
      const api = creer({ proxyDeConfiance: true });
      const socket = ipNeuve();
      const client = ipNeuve();
      for (let i = 0; i < 60; i++) {
        await requete(api, 'POST', '/auth/mot-de-passe', {}, { ip: socket, entetes: { 'x-forwarded-for': `${ipNeuve()}, ${client}` } });
      }
      await refuse(await requete(api, 'POST', '/auth/mot-de-passe', {}, { ip: socket, entetes: { 'x-forwarded-for': `${ipNeuve()}, ${client}` } }), 429, 'trop_de_demandes');
      expect((await requete(api, 'POST', '/auth/mot-de-passe', {}, { ip: socket, entetes: { 'x-forwarded-for': ipNeuve() } })).status).toBe(400);
    });
  });

  // --- Règle 7 : invitations -------------------------------------------------------------------

  describe('règle 7 : invitations', () => {
    async function inviter(api: Api, gerant: Connexion, emailInvite: string): Promise<string> {
      const creation = await requete(api, 'POST', '/fermes', { nom: 'Ferme des tests' }, { jeton: gerant.jetonAcces });
      expect(creation.status).toBe(201);
      const ferme = await lire<{ id: string }>(creation);
      const invitation = await requete(api, 'POST', `/fermes/${ferme.id}/membres`, { email: emailInvite }, { jeton: gerant.jetonAcces });
      expect(invitation.status).toBe(201);
      return ferme.id;
    }

    async function etats(email: string): Promise<string[]> {
      const { rows } = await base.pool.query<{ etat: string }>(`SELECT m.etat FROM membre m JOIN utilisateur u ON u.id = m.utilisateur_id WHERE u.email = $1`, [email]);
      return rows.map((r) => r.etat);
    }

    it('un compte qui avait déjà un mot de passe n’accepte PAS l’invitation en se connectant : elle reste « invite »', async () => {
      const api = creer();
      const gerant = await connecte(api, emailNeuf());
      const invite = emailNeuf();
      await connecte(api, invite); // inscription directe AVANT l'invitation
      const fermeId = await inviter(api, gerant, invite);
      expect(await etats(invite)).toEqual(['invite']);

      const session = await connecte(api, invite);
      expect(await etats(invite)).toEqual(['invite']);
      expect((await moi(api, session.jetonAcces)).fermes).toEqual([]);
      expect((await requete(api, 'GET', `/fermes/${fermeId}`, undefined, { jeton: session.jetonAcces })).status).toBe(404);
    });

    it('faille : invitation, un tiers pose le premier mot de passe, puis se reconnecte : l’invitation reste « invite » après la deuxième connexion', async () => {
      const api = creer();
      const gerant = await connecte(api, emailNeuf());
      const invite = emailNeuf();
      const fermeId = await inviter(api, gerant, invite);

      const premiere = await connecte(api, invite, AUTRE_MDP); // le tiers choisit le mot de passe
      expect(await etats(invite)).toEqual(['invite']);
      const seconde = await connecte(api, invite, AUTRE_MDP); // et se reconnecte
      expect(seconde.utilisateurId).toBe(premiere.utilisateurId);
      expect(await etats(invite)).toEqual(['invite']);
      expect((await moi(api, seconde.jetonAcces)).fermes).toEqual([]);
      expect((await requete(api, 'GET', `/fermes/${fermeId}`, undefined, { jeton: seconde.jetonAcces })).status).toBe(404);
      expect((await requete(api, 'GET', `/fermes/${fermeId}`, undefined, { jeton: premiere.jetonAcces })).status).toBe(404);
    });

    it('/auth/verifier (code par e-mail) garde son comportement : il accepte l’invitation en attente', async () => {
      const expediteur = new FauxExpediteur();
      const api = creer({ expediteur });
      const gerant = await connecte(api, emailNeuf());
      const invite = emailNeuf();
      const fermeId = await inviter(api, gerant, invite);
      expect((await requete(api, 'POST', '/auth/code', { email: invite })).status).toBe(202);
      const res = await requete(api, 'POST', '/auth/verifier', { email: invite, code: expediteur.dernierCode(invite) });
      expect(res.status).toBe(200);
      const session = await lire<Connexion>(res);
      expect((await moi(api, session.jetonAcces)).fermes).toEqual([{ id: fermeId, nom: 'Ferme des tests', role: 'equipier' }]);
    });

    it('un compte créé par l’invitation (sans mot de passe) qui choisit le sien dans la fenêtre : connecté, invitation NON acceptée (même règle)', async () => {
      const api = creer();
      const gerant = await connecte(api, emailNeuf());
      const invite = emailNeuf();
      const fermeId = await inviter(api, gerant, invite);
      expect(await empreinteEnBase(invite)).toBeNull();

      const session = await connecte(api, invite);
      expect((await moi(api, session.jetonAcces)).fermes).toEqual([]);
      const { rows } = await base.pool.query<{ etat: string }>(`SELECT etat FROM membre WHERE ferme_id = $1 AND utilisateur_id = $2`, [fermeId, session.utilisateurId]);
      expect(rows.map((r) => r.etat)).toEqual(['invite']);
      const fermeVue = await requete(api, 'GET', `/fermes/${fermeId}`, undefined, { jeton: session.jetonAcces });
      expect(fermeVue.status).toBe(404);
    });
  });

  // --- Règle 6 : /auth/code sans relais --------------------------------------------------------

  describe('règle 6 : l’API sans relais d’e-mail', () => {
    it('POST /auth/code sans expéditeur : 503 courriel_indisponible, aucun code écrit en base', async () => {
      const api = creer();
      const email = emailNeuf();
      await refuse(await requete(api, 'POST', '/auth/code', { email }), 503, 'courriel_indisponible');
      const { rows } = await base.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM code_connexion WHERE email = $1`, [email]);
      expect(rows[0]?.n).toBe(0);
    });

    it('avec relais, rien ne change : 202 et un message envoyé', async () => {
      const expediteur = new FauxExpediteur();
      const api = creer({ expediteur });
      const email = emailNeuf();
      expect((await requete(api, 'POST', '/auth/code', { email })).status).toBe(202);
      expect(expediteur.messages).toHaveLength(1);
    });

    it('sans relais, les autres routes marchent : santé, jetons, renouvellement, déconnexion', async () => {
      const api = creer();
      expect((await requete(api, 'GET', '/sante')).status).toBe(200);
      const session = await connecte(api, emailNeuf());
      const renouvele = await requete(api, 'POST', '/auth/renouveler', { jetonRenouvellement: session.jetonRenouvellement });
      expect(renouvele.status).toBe(200);
      const suite = await lire<{ jetonRenouvellement: string }>(renouvele);
      expect((await requete(api, 'POST', '/auth/deconnexion', { jetonRenouvellement: suite.jetonRenouvellement })).status).toBe(204);
    });
  });

  // --- Règle 1 : jamais d'empreinte ni de mot de passe ailleurs qu'en base ---------------------

  describe('règle 1 : aucune empreinte ni mot de passe dans une réponse ou un journal', () => {
    it('ni les réponses (succès, refus, blocage), ni /moi, ni le journal, ni la console ne portent le mot de passe ou l’empreinte', async () => {
      const espions = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
      const api = creer();
      const email = emailNeuf();
      const sorties: string[] = [];
      const noter = async (res: Response): Promise<Response> => {
        sorties.push(`${String(res.status)} ${[...res.headers].map(([k, v]) => `${k}: ${v}`).join('\n')}\n${await res.clone().text()}`);
        return res;
      };

      const inscrit = await lire<Connexion>(await noter(await mdp(api, email, MDP)));
      await noter(await mdp(api, email, MDP));
      await noter(await requete(api, 'GET', '/moi', undefined, { jeton: inscrit.jetonAcces }));
      for (let i = 0; i < 10; i++) await noter(await mdp(api, email, `${AUTRE_MDP}-${String(i)}`));
      await noter(await mdp(api, email, MDP));
      await noter(await mdp(api, emailNeuf(), 'court'));
      await noter(await requete(api, 'POST', '/auth/mot-de-passe', '{pas du json'));

      const hache = await empreinteEnBase(email);
      expect(hache).toMatch(/^scrypt\$/);
      const tout = [...sorties, ...lignesJournal, ...espions.flatMap((e) => e.mock.calls.map((c) => c.map(String).join(' ')))].join('\n');
      expect(tout).not.toContain(MDP);
      expect(tout).not.toContain(AUTRE_MDP);
      expect(tout).not.toContain(hache ?? 'jamais');
      expect(tout).not.toMatch(/scrypt\$/);
      expect(tout).not.toMatch(/mot_de_passe_hache|motDePasseHache|securite\.mot_de_passe/);
    });

    it('/moi ne rend que id, email et fermes', async () => {
      const api = creer();
      const session = await connecte(api, emailNeuf());
      const res = await requete(api, 'GET', '/moi', undefined, { jeton: session.jetonAcces });
      expect(Object.keys(await lire<Record<string, unknown>>(res)).sort()).toEqual(['email', 'fermes', 'id']);
    });
  });
});
