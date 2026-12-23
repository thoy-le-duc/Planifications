/**
 * T125 (décision 4 du chef) — changer son propre mot de passe. Contrat : ./test/contrat-membres.ts.
 */
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { creerBaseJetable, decrireAvecBase, type BaseJetable } from '../sync/test/base-jetable.ts';
import { genererCleSignature } from './index.ts';
import { ECHECS_MOT_DE_PASSE_PAR_JOUR } from './routes.ts';
import type { LienCree } from './test/contrat-lien.ts';
import type { SessionNeuve } from './test/contrat-membres.ts';

const MDP = 'cheval-de-labour-42';
const NEUF = 'bottes-vertes-2027';
const CHEMIN = '/auth/changer-mot-de-passe';
interface Session extends SessionNeuve {
  readonly email: string;
  readonly utilisateurId: string;
}

decrireAvecBase('T125')('T125 : changer son mot de passe', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let app: ReturnType<typeof creerApp>;

  beforeAll(async () => {
    base = await creerBaseJetable('t125_mdp');
    app = creerApp({
      db: drizzle(base.pool),
      cles: { active: await genererCleSignature('cle-t125-mdp'), precedentes: [] },
      emetteur: 'https://api.planif.test',
      audience: 'powersync-planif',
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
  const connexion = (email: string, motDePasse: string) => poster('/auth/mot-de-passe', { email, motDePasse });
  const renouveler = (s: SessionNeuve) => poster('/auth/renouveler', { jetonRenouvellement: s.jetonRenouvellement });
  const changer = (s: SessionNeuve, actuel: unknown, nouveau: unknown) => poster(CHEMIN, { motDePasseActuel: actuel, nouveauMotDePasse: nouveau }, s.jetonAcces);
  async function session(email = `t125-${randomUUID()}@ferme.fr`): Promise<Session> {
    return { ...((await (await connexion(email, MDP)).json()) as Session), email };
  }
  const erreur = async (res: Response) => {
    const texte = await res.text();
    return [res.status, texte.startsWith('{') ? (JSON.parse(texte) as { erreur?: string }).erreur : texte];
  };

  it('mot de passe remplacé, autres sessions fermées, ce téléphone reçoit une session neuve', async () => {
    const ici = await session();
    const ailleurs = await session(ici.email);
    const autre = await session();
    const res = await changer(ici, MDP, NEUF);
    expect(res.status).toBe(200);
    const neuve = (await res.json()) as SessionNeuve;
    expect((await renouveler(ailleurs)).status).toBe(401);
    expect((await renouveler(ici)).status).toBe(401);
    expect((await renouveler(neuve)).status).toBe(200);
    expect((await renouveler(autre)).status, 'les comptes des autres ne bougent pas').toBe(200);
    expect((await connexion(ici.email, MDP)).status).toBe(401);
    expect((await connexion(ici.email, NEUF)).status).toBe(200);
  });

  it('mot de passe actuel faux : 403, rien ne change, aucune session fermée', async () => {
    const s = await session();
    expect(await erreur(await changer(s, 'pas-le-bon-du-tout', NEUF))).toEqual([403, 'mot_de_passe_actuel_incorrect']);
    expect((await renouveler(s)).status).toBe(200);
    expect((await connexion(s.email, MDP)).status).toBe(200);
  });

  it('sans jeton : 401 ; corps incomplet : 400 ; nouveau trop court ou trop long : 400, sans compter d’échec', async () => {
    const s = await session();
    expect((await poster(CHEMIN, { motDePasseActuel: MDP, nouveauMotDePasse: NEUF })).status).toBe(401);
    expect(await erreur(await changer(s, undefined, NEUF))).toEqual([400, 'requete_invalide']);
    for (let i = 0; i <= ECHECS_MOT_DE_PASSE_PAR_JOUR; i++) {
      expect(await erreur(await changer(s, 'faux-mot-de-passe', 'court'))).toEqual([400, 'mot_de_passe_trop_court']);
    }
    expect((await changer(s, MDP, 'x'.repeat(5_000))).status).toBe(400);
    expect((await connexion(s.email, MDP)).status).toBe(200);
  });

  it('compte sans mot de passe : 403, aucun mot de passe posé', async () => {
    const s = await session();
    await base.pool.query(`DELETE FROM securite.mot_de_passe WHERE utilisateur_id = $1`, [s.utilisateurId]);
    expect(await erreur(await changer(s, MDP, NEUF))).toEqual([403, 'mot_de_passe_actuel_incorrect']);
    expect((await base.pool.query(`SELECT 1 FROM securite.mot_de_passe WHERE utilisateur_id = $1`, [s.utilisateurId])).rows).toEqual([]);
  });

  it('mêmes limites que la connexion : après les échecs, même le bon mot de passe est bloqué, des deux côtés', async () => {
    const s = await session();
    for (let i = 0; i < ECHECS_MOT_DE_PASSE_PAR_JOUR; i++) expect((await changer(s, `essai-numero-${String(i)}`, NEUF)).status).toBe(403);
    const bloque = await changer(s, MDP, NEUF);
    expect(bloque.status).toBe(429);
    expect(bloque.headers.get('retry-after')).toMatch(/^\d+$/);
    expect((await connexion(s.email, MDP)).status).toBe(429);
  });

  it('un lien de remise à zéro en attente ne peut plus écraser le mot de passe choisi', async () => {
    const gerant = await session();
    const paul = await session();
    const fermeId = ((await (await poster('/fermes', { nom: 'Ferme' }, gerant.jetonAcces)).json()) as { id: string }).id;
    const invitation = (await (await poster(`/fermes/${fermeId}/liens`, { email: paul.email, role: 'equipier' }, gerant.jetonAcces)).json()) as LienCree;
    const ouverte = (await (await poster('/liens/accepter', { jeton: invitation.jeton, motDePasse: MDP })).json()) as Session;
    const { rows } = await base.pool.query<{ id: string }>(`SELECT id FROM membre WHERE ferme_id = $1 AND utilisateur_id = $2`, [fermeId, paul.utilisateurId]);
    const remise = (await (await poster(`/fermes/${fermeId}/membres/${rows[0]?.id ?? ''}/lien`, {}, gerant.jetonAcces)).json()) as LienCree;
    expect((await changer(ouverte, MDP, NEUF)).status).toBe(200);
    expect((await poster('/liens/accepter', { jeton: remise.jeton, motDePasse: 'pose-par-le-gerant' })).status).toBe(410);
    expect((await connexion(paul.email, NEUF)).status).toBe(200);
  });
});
