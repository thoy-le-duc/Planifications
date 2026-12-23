/**
 * T125 — retirer un membre, changer son rôle, créateur de la ferme. Contrat :
 * ./test/contrat-membres.ts. Envois et téléphone : ../sync/membre-retire*.integration.test.ts.
 */
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, decrireAvecBase, peuplerFerme, type BaseJetable } from '../sync/test/base-jetable.ts';
import { genererCleSignature } from './index.ts';
import type { LienCree } from './test/contrat-lien.ts';
import type { Membre } from './test/contrat-membres.ts';

const MDP = 'cheval-de-labour-42';
interface Session {
  readonly utilisateurId: string;
  readonly jetonAcces: string;
  readonly jetonRenouvellement: string;
  readonly email: string;
}
type Qui = Session & { readonly membreId: string };
interface Ferme {
  readonly id: string;
  /** Créateur (POST /fermes). */
  readonly createur: Qui;
}

decrireAvecBase('T125')('T125 : retirer un membre et changer son rôle', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let app: ReturnType<typeof creerApp>;

  beforeAll(async () => {
    base = await creerBaseJetable('t125_membres');
    app = creerApp({
      db: drizzle(base.pool),
      cles: { active: await genererCleSignature('cle-t125'), precedentes: [] },
      emetteur: 'https://api.planif.test',
      audience: 'powersync-planif',
    });
  }, 120_000);

  afterAll(async () => {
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
  const sql = async <T extends object>(requete: string, valeurs: readonly unknown[] = []): Promise<T[]> =>
    (await base.pool.query<T>(requete, [...valeurs])).rows;

  async function session(): Promise<Session> {
    const email = `t125-${randomUUID()}@ferme.fr`;
    const res = await appeler('POST', '/auth/mot-de-passe', undefined, { email, motDePasse: MDP });
    return { ...((await res.json()) as Session), email };
  }
  const idMembre = async (fermeId: string, utilisateurId: string): Promise<string> =>
    (await sql<{ id: string }>(`SELECT id FROM membre WHERE ferme_id = $1 AND utilisateur_id = $2`, [fermeId, utilisateurId]))[0]?.id ?? '';
  async function ferme(): Promise<Ferme> {
    const s = await session();
    const res = await appeler('POST', '/fermes', s.jetonAcces, { nom: 'Ferme des Saules' });
    const id = ((await res.json()) as { id: string }).id;
    return { id, createur: { ...s, membreId: await idMembre(id, s.utilisateurId) } };
  }
  async function membreDe(f: { readonly id: string }, role: 'gerant' | 'equipier' = 'equipier', qui?: Session): Promise<Qui> {
    const s = qui ?? (await session());
    await ajouterMembre(base.pool, s.utilisateurId, f.id, { role });
    return { ...s, membreId: await idMembre(f.id, s.utilisateurId) };
  }

  const chemin = (f: { readonly id: string }, m: string): string => `/fermes/${f.id}/membres/${m}`;
  const retirer = (f: { readonly id: string }, par: Session, m: string, successeur?: string): Promise<Response> =>
    appeler('DELETE', `${chemin(f, m)}${successeur === undefined ? '' : `?successeur=${successeur}`}`, par.jetonAcces);
  const changer = (f: { readonly id: string }, par: Session, m: string, role: unknown, successeur?: string): Promise<Response> =>
    appeler('PATCH', chemin(f, m), par.jetonAcces, { role, ...(successeur === undefined ? {} : { successeur }) });
  async function erreur(res: Response): Promise<readonly [number, string]> {
    const texte = await res.text();
    return [res.status, texte.startsWith('{') ? ((JSON.parse(texte) as { erreur?: string }).erreur ?? '') : texte];
  }
  const adhesion = async (m: string): Promise<{ role: string; retire: boolean }> =>
    (await sql<{ role: string; retire: boolean }>(`SELECT role, supprime_le IS NOT NULL AS retire FROM membre WHERE id = $1`, [m]))[0] ?? { role: '', retire: false };
  const gerantsActifs = async (fermeId: string): Promise<number> =>
    (
      await sql<{ n: number }>(
        `SELECT count(*)::int AS n FROM membre m JOIN utilisateur u ON u.id = m.utilisateur_id
         WHERE m.ferme_id = $1 AND m.role = 'gerant' AND m.etat = 'accepte' AND m.supprime_le IS NULL AND u.supprime_le IS NULL`,
        [fermeId],
      )
    )[0]?.n ?? -1;
  async function membres(f: { readonly id: string }, par: Session): Promise<Membre[]> {
    const res = await appeler('GET', `/fermes/${f.id}/membres`, par.jetonAcces);
    expect(res.status).toBe(200);
    return ((await res.json()) as { membres: Membre[] }).membres;
  }
  const createurs = async (f: { readonly id: string }, par: Session): Promise<string[]> =>
    (await membres(f, par)).filter((m) => m.createur).map((m) => m.membreId);
  async function lien(f: { readonly id: string }, par: Session, email: string, role: 'gerant' | 'equipier' = 'equipier'): Promise<LienCree> {
    const res = await appeler('POST', `/fermes/${f.id}/liens`, par.jetonAcces, { email, role });
    expect(res.status).toBe(201);
    return (await res.json()) as LienCree;
  }
  const accepter = (l: LienCree, motDePasse = MDP): Promise<Response> => appeler('POST', '/liens/accepter', undefined, { jeton: l.jeton, motDePasse });
  const enAttente = async (l: LienCree): Promise<boolean> =>
    (await sql<{ a: boolean }>(`SELECT revoque_le IS NULL AND utilise_le IS NULL AS a FROM securite.lien_acces WHERE id = $1`, [l.id]))[0]?.a === true;

  /** Ferme écrite à la main, sans créateur enregistré : adhésions aux dates données. */
  async function fermeAncienne(adhesions: readonly { role: 'gerant' | 'equipier'; creeLe: string; retiree?: boolean }[]): Promise<{ id: string; gens: Qui[] }> {
    const id = await creerFerme(base.pool, 'Ferme d’avant');
    const gens: Qui[] = [];
    for (const a of adhesions) {
      const s = await session();
      const membreId = randomUUID();
      await sql(`INSERT INTO membre (id, utilisateur_id, ferme_id, role, cree_le, modifie_le, supprime_le) VALUES ($1, $2, $3, $4, $5, $5, $6)`, [
        membreId,
        s.utilisateurId,
        id,
        a.role,
        a.creeLe,
        a.retiree === true ? '2026-06-01T00:00:00Z' : null,
      ]);
      gens.push({ ...s, membreId });
    }
    return { id, gens };
  }
  const qui = (gens: readonly Qui[], i: number): Qui => {
    const g = gens[i];
    if (g === undefined) throw new Error('membre absent');
    return g;
  };

  describe('règle 1 : le gérant seul', () => {
    it('le gérant retire un équipier (204), le passe gérant puis équipier (200)', async () => {
      const f = await ferme();
      const [paul, lea] = [await membreDe(f), await membreDe(f)];
      expect((await retirer(f, f.createur, paul.membreId)).status).toBe(204);
      expect((await adhesion(paul.membreId)).retire).toBe(true);
      const promu = await changer(f, f.createur, lea.membreId, 'gerant');
      expect(promu.status).toBe(200);
      expect(await promu.json()).toEqual({ membreId: lea.membreId, role: 'gerant' });
      expect((await adhesion(lea.membreId)).role).toBe('gerant');
      expect((await changer(f, f.createur, lea.membreId, 'equipier')).status).toBe(200);
      expect((await adhesion(lea.membreId)).role).toBe('equipier');
    });

    it('attaque : équipier, sur un collègue, le gérant ou lui-même : 403, rien ne change', async () => {
      const f = await ferme();
      const [paul, lea] = [await membreDe(f), await membreDe(f)];
      for (const cible of [lea.membreId, f.createur.membreId, paul.membreId]) {
        expect(await erreur(await retirer(f, paul, cible))).toEqual([403, 'reserve_au_gerant']);
        expect(await erreur(await changer(f, paul, cible, 'gerant'))).toEqual([403, 'reserve_au_gerant']);
      }
      expect(await adhesion(paul.membreId)).toEqual({ role: 'equipier', retire: false });
      expect(await adhesion(lea.membreId)).toEqual({ role: 'equipier', retire: false });
    });

    it('attaque : gérant d’une ferme voisine, par la ferme visée ou par la sienne : 404, rien ne change', async () => {
      const [f, voisine] = [await ferme(), await ferme()];
      const paul = await membreDe(f);
      expect(await erreur(await retirer(f, voisine.createur, paul.membreId))).toEqual([404, 'ferme_introuvable']);
      expect(await erreur(await changer(f, voisine.createur, paul.membreId, 'gerant'))).toEqual([404, 'ferme_introuvable']);
      expect(await erreur(await retirer(voisine, voisine.createur, paul.membreId))).toEqual([404, 'membre_introuvable']);
      expect(await erreur(await changer(voisine, voisine.createur, paul.membreId, 'gerant'))).toEqual([404, 'membre_introuvable']);
      expect(await adhesion(paul.membreId)).toEqual({ role: 'equipier', retire: false });
    });

    it('membre inconnu, id invalide ou seulement invité : 404 ; rôle inconnu : 400 ; sans jeton : 401', async () => {
      const f = await ferme();
      const invite = await session();
      await ajouterMembre(base.pool, invite.utilisateurId, f.id, { etat: 'invite', invitePar: f.createur.utilisateurId });
      for (const cible of [randomUUID(), 'n-importe-quoi', await idMembre(f.id, invite.utilisateurId)]) {
        expect(await erreur(await retirer(f, f.createur, cible))).toEqual([404, 'membre_introuvable']);
        expect(await erreur(await changer(f, f.createur, cible, 'gerant'))).toEqual([404, 'membre_introuvable']);
      }
      const paul = await membreDe(f);
      for (const role of ['proprietaire', '', 3, undefined]) {
        expect(await erreur(await changer(f, f.createur, paul.membreId, role))).toEqual([400, 'requete_invalide']);
      }
      expect((await appeler('DELETE', chemin(f, paul.membreId))).status).toBe(401);
      expect((await adhesion(paul.membreId)).retire).toBe(false);
    });
  });

  describe('règle 2 : toujours au moins un gérant actif', () => {
    it('le seul gérant ne se retire ni ne se rétrograde : 409 dernier_gerant ; un gérant au compte supprimé ne compte pas', async () => {
      const f = await ferme();
      const fantome = await membreDe(f, 'gerant');
      await sql(`UPDATE utilisateur SET supprime_le = now() WHERE id = $1`, [fantome.utilisateurId]);
      await membreDe(f, 'equipier');
      expect(await erreur(await retirer(f, f.createur, f.createur.membreId))).toEqual([409, 'dernier_gerant']);
      expect(await erreur(await changer(f, f.createur, f.createur.membreId, 'equipier'))).toEqual([409, 'dernier_gerant']);
      expect(await erreur(await retirer(f, f.createur, f.createur.membreId, fantome.membreId))).toEqual([409, 'dernier_gerant']);
      expect(await gerantsActifs(f.id)).toBe(1);
    });

    it('un gérant non créateur se retire ou se rétrograde s’il en reste un autre', async () => {
      const f = await ferme();
      const [b, c] = [await membreDe(f, 'gerant'), await membreDe(f, 'gerant')];
      expect((await retirer(f, b, b.membreId)).status).toBe(204);
      expect((await changer(f, c, c.membreId, 'equipier')).status).toBe(200);
      expect(await gerantsActifs(f.id)).toBe(1);
    });

    it.each(['retrait', 'retrogradation'] as const)('retraits croisés simultanés (%s), ferme sans créateur actif : une seule réussit', async (geste) => {
      for (let essai = 0; essai < 6; essai++) {
        const f = await fermeAncienne([
          { role: 'gerant', creeLe: '2025-01-01T00:00:00Z', retiree: true },
          { role: 'gerant', creeLe: '2025-02-01T00:00:00Z' },
          { role: 'gerant', creeLe: '2025-03-01T00:00:00Z' },
        ]);
        const [b, c] = [qui(f.gens, 1), qui(f.gens, 2)];
        const agir = (par: Qui, cible: Qui) => (geste === 'retrait' ? retirer(f, par, cible.membreId) : changer(f, par, cible.membreId, 'equipier'));
        const statuts = (await Promise.all([agir(b, c), agir(c, b)])).map((r) => r.status);
        expect(statuts.filter((s) => s < 300), `statuts ${statuts.join(', ')}`).toHaveLength(1);
        expect(statuts.filter((s) => [403, 404, 409].includes(s))).toHaveLength(1);
        expect(await gerantsActifs(f.id)).toBe(1);
      }
    });

    it('le créateur transmet à B pendant que B se retire : il reste un gérant, et un créateur gérant', async () => {
      for (let essai = 0; essai < 6; essai++) {
        const f = await ferme();
        const b = await membreDe(f, 'gerant');
        const [depart, retraitB] = await Promise.all([retirer(f, f.createur, f.createur.membreId, b.membreId), retirer(f, b, b.membreId)]);
        const statuts = [depart.status, retraitB.status];
        expect(statuts.filter((s) => s === 204), `statuts ${statuts.join(', ')}`).toHaveLength(1);
        expect(statuts).toContain(409);
        expect(await gerantsActifs(f.id)).toBe(1);
        const restant = depart.status === 204 ? b : f.createur;
        expect(await createurs(f, restant)).toEqual([restant.membreId]);
      }
    });
  });

  describe('créateur de la ferme (décisions 1 et 2 du chef)', () => {
    it('GET membres désigne le créateur, et lui seul', async () => {
      const f = await ferme();
      await membreDe(f, 'gerant');
      await membreDe(f, 'equipier');
      expect(await createurs(f, f.createur)).toEqual([f.createur.membreId]);
    });

    it('un autre gérant ne le retire ni ne le rétrograde : 403 createur_protege, successeur forgé compris', async () => {
      const f = await ferme();
      const b = await membreDe(f, 'gerant');
      expect(await erreur(await retirer(f, b, f.createur.membreId))).toEqual([403, 'createur_protege']);
      expect(await erreur(await changer(f, b, f.createur.membreId, 'equipier'))).toEqual([403, 'createur_protege']);
      expect(await erreur(await retirer(f, b, f.createur.membreId, b.membreId))).toEqual([403, 'createur_protege']);
      expect(await adhesion(f.createur.membreId)).toEqual({ role: 'gerant', retire: false });
      // Redonner « gérant » au créateur ne change rien.
      expect((await changer(f, b, f.createur.membreId, 'gerant')).status).toBe(200);
    });

    it('un gérant retire ou rétrograde un autre gérant non créateur ; son `successeur` ne prend pas le statut', async () => {
      const f = await ferme();
      const [b, c, d] = [await membreDe(f, 'gerant'), await membreDe(f, 'gerant'), await membreDe(f, 'gerant')];
      expect((await changer(f, b, c.membreId, 'equipier', b.membreId)).status).toBe(200);
      expect((await retirer(f, b, d.membreId, b.membreId)).status).toBe(204);
      expect((await retirer(f, b, b.membreId, b.membreId)).status).toBe(204);
      expect(await createurs(f, f.createur)).toEqual([f.createur.membreId]);
    });

    it('le créateur qui part sans désigner, ou désigne mal : 409, rien ne change', async () => {
      const [f, voisine] = [await ferme(), await ferme()];
      await membreDe(f, 'gerant');
      const paul = await membreDe(f);
      const parti = await membreDe(f, 'gerant');
      await sql(`UPDATE membre SET supprime_le = now() WHERE id = $1`, [parti.membreId]);
      expect(await erreur(await retirer(f, f.createur, f.createur.membreId))).toEqual([409, 'successeur_requis']);
      expect(await erreur(await changer(f, f.createur, f.createur.membreId, 'equipier'))).toEqual([409, 'successeur_requis']);
      for (const s of [f.createur.membreId, paul.membreId, parti.membreId, voisine.createur.membreId, randomUUID()]) {
        expect(await erreur(await retirer(f, f.createur, f.createur.membreId, s))).toEqual([409, 'successeur_invalide']);
        expect(await erreur(await changer(f, f.createur, f.createur.membreId, 'equipier', s))).toEqual([409, 'successeur_invalide']);
      }
      expect(await adhesion(f.createur.membreId)).toEqual({ role: 'gerant', retire: false });
    });

    it.each(['retrait', 'retrogradation'] as const)('le créateur part (%s) en désignant B : B est protégé à son tour', async (geste) => {
      const f = await ferme();
      const [b, c] = [await membreDe(f, 'gerant'), await membreDe(f, 'gerant')];
      const res =
        geste === 'retrait' ? await retirer(f, f.createur, f.createur.membreId, b.membreId) : await changer(f, f.createur, f.createur.membreId, 'equipier', b.membreId);
      expect(res.status).toBe(geste === 'retrait' ? 204 : 200);
      expect(await createurs(f, b)).toEqual([b.membreId]);
      expect(await erreur(await retirer(f, c, b.membreId))).toEqual([403, 'createur_protege']);
      // L'ancien créateur, revenu gérant, n'est plus protégé.
      if (geste === 'retrait') await sql(`UPDATE membre SET supprime_le = NULL WHERE id = $1`, [f.createur.membreId]);
      else expect((await changer(f, c, f.createur.membreId, 'gerant')).status).toBe(200);
      expect((await retirer(f, c, f.createur.membreId)).status).toBe(204);
    });

    it('ferme d’avant : le créateur est le plus ancien gérant ; un membre plus ancien passé gérant ne le devient pas', async () => {
      const f = await fermeAncienne([
        { role: 'equipier', creeLe: '2024-01-01T00:00:00Z' },
        { role: 'gerant', creeLe: '2025-01-01T00:00:00Z' },
        { role: 'gerant', creeLe: '2025-02-01T00:00:00Z' },
      ]);
      const [ancien, premier, second] = [qui(f.gens, 0), qui(f.gens, 1), qui(f.gens, 2)];
      expect(await createurs(f, second)).toEqual([premier.membreId]);
      expect((await changer(f, second, ancien.membreId, 'gerant')).status).toBe(200);
      expect(await createurs(f, second)).toEqual([premier.membreId]);
      expect(await erreur(await retirer(f, ancien, premier.membreId))).toEqual([403, 'createur_protege']);
    });

    it('ferme d’avant dont le plus ancien gérant est retiré : aucun créateur, personne de protégé', async () => {
      const f = await fermeAncienne([
        { role: 'gerant', creeLe: '2025-01-01T00:00:00Z', retiree: true },
        { role: 'gerant', creeLe: '2025-02-01T00:00:00Z' },
        { role: 'gerant', creeLe: '2025-03-01T00:00:00Z' },
      ]);
      const [b, c] = [qui(f.gens, 1), qui(f.gens, 2)];
      expect(await createurs(f, b)).toEqual([]);
      expect((await retirer(f, c, b.membreId)).status).toBe(204);
    });

    it('créateur revenu simple équipier : ni protégé ni désigné ; redevenu gérant, il l’est de nouveau', async () => {
      const f = await ferme();
      const b = await membreDe(f, 'gerant');
      await sql(`UPDATE membre SET role = 'equipier' WHERE id = $1`, [f.createur.membreId]);
      expect(await createurs(f, b)).toEqual([]);
      expect((await changer(f, b, f.createur.membreId, 'gerant')).status).toBe(200);
      expect(await createurs(f, b)).toEqual([f.createur.membreId]);
      expect(await erreur(await retirer(f, b, f.createur.membreId))).toEqual([403, 'createur_protege']);
      await sql(`UPDATE membre SET role = 'equipier' WHERE id = $1`, [f.createur.membreId]);
      expect((await retirer(f, b, f.createur.membreId)).status).toBe(204);
    });
  });

  describe('règles 3 et 4 : l’accès cesse tout de suite, les sessions restent', () => {
    it('jeton d’accès encore valable : retiré, plus rien de la ferme ; ses autres fermes et sa session restent', async () => {
      const [a, b] = [await ferme(), await ferme()];
      const paul = await membreDe(a, 'gerant');
      await membreDe(b, 'equipier', paul);
      expect((await appeler('GET', `/fermes/${a.id}`, paul.jetonAcces)).status).toBe(200);
      expect((await retirer(a, a.createur, paul.membreId)).status).toBe(204);
      for (const [m, c, corps] of [
        ['GET', `/fermes/${a.id}`, undefined],
        ['GET', `/fermes/${a.id}/membres`, undefined],
        ['GET', `/fermes/${a.id}/liens`, undefined],
        ['POST', `/fermes/${a.id}/liens`, { email: paul.email, role: 'gerant' }],
        ['PATCH', `/fermes/${a.id}`, { nom: 'Volée' }],
      ] as const) {
        expect(await erreur(await appeler(m, c, paul.jetonAcces, corps)), `${m} ${c}`).toEqual([404, 'ferme_introuvable']);
      }
      const moi = (await (await appeler('GET', '/moi', paul.jetonAcces)).json()) as { fermes: { id: string }[] };
      expect(moi.fermes.map((x) => x.id)).toEqual([b.id]);
      expect((await appeler('POST', '/auth/renouveler', undefined, { jetonRenouvellement: paul.jetonRenouvellement })).status).toBe(200);
    });

    it('gérant rétrogradé : ses routes de gérant répondent 403 avec le même jeton', async () => {
      const f = await ferme();
      const b = await membreDe(f, 'gerant');
      expect((await changer(f, f.createur, b.membreId, 'equipier')).status).toBe(200);
      expect(await erreur(await appeler('GET', `/fermes/${f.id}/membres`, b.jetonAcces))).toEqual([403, 'reserve_au_gerant']);
      expect(await erreur(await changer(f, b, b.membreId, 'gerant'))).toEqual([403, 'reserve_au_gerant']);
    });
  });

  describe('règle 5 : l’historique reste, à son nom', () => {
    it('événements, ligne membre, fiche d’équipe et travaux attribués sont intacts', async () => {
      const f = await ferme();
      const paul = await membreDe(f);
      const lignes = await peuplerFerme(base.pool, f.id);
      const evenement = { ferme_id: f.id, type: 'observation', date: '2026-10-01', horodatage: '2026-10-01T06:00:00.000Z', auteur_id: paul.utilisateurId, source: 'tap', note: 'mildiou', serie_id: lignes.serie, emplacement_ids: JSON.stringify([]), photos: JSON.stringify([]), detail: '{"nature":"autre"}' };
      const envoi = await appeler('POST', '/sync/upload', paul.jetonAcces, { ecritures: [{ op: 'PUT', table: 'evenement', id: randomUUID(), donnees: evenement }] });
      expect(await envoi.json()).toEqual({ refus: [] });
      const [personne, attribution] = [randomUUID(), randomUUID()];
      await sql(`INSERT INTO personne (id, ferme_id, prenom, membre_id) VALUES ($1, $2, 'Paul', $3)`, [personne, f.id, paul.membreId]);
      await sql(`INSERT INTO attribution (id, ferme_id, personne_id, cle_tache) VALUES ($1, $2, $3, 'serie:x')`, [attribution, f.id, personne]);
      const lire = async () => [
        await sql(`SELECT * FROM evenement WHERE ferme_id = $1`, [f.id]),
        await sql(`SELECT * FROM modification WHERE ferme_id = $1 ORDER BY id`, [f.id]),
        await sql(`SELECT * FROM personne WHERE ferme_id = $1`, [f.id]),
        await sql(`SELECT * FROM attribution WHERE ferme_id = $1`, [f.id]),
      ];
      const avant = await lire();
      expect((await retirer(f, f.createur, paul.membreId)).status).toBe(204);
      expect(await lire()).toEqual(avant);
      expect(await sql(`SELECT utilisateur_id, role, supprime_le IS NOT NULL AS retire FROM membre WHERE id = $1`, [paul.membreId])).toEqual([
        { utilisateur_id: paul.utilisateurId, role: 'equipier', retire: true },
      ]);
    });
  });

  describe('règle 6 : ses liens en attente sont révoqués', () => {
    it('gérant retiré : liens à son adresse et liens qu’il a créés, dans cette ferme seulement', async () => {
      const [a, voisine] = [await ferme(), await ferme()];
      const b = await membreDe(a, 'gerant');
      await membreDe(voisine, 'gerant', b);
      const pourLui = await lien(a, a.createur, b.email, 'gerant');
      const parLui = await lien(a, b, `complice-${randomUUID()}@ferme.fr`, 'gerant');
      const ailleurs = await lien(voisine, b, `ami-${randomUUID()}@ferme.fr`);
      const pourLuiAilleurs = await lien(voisine, voisine.createur, b.email);
      const tiers = await lien(a, a.createur, `tiers-${randomUUID()}@ferme.fr`);
      expect((await retirer(a, a.createur, b.membreId)).status).toBe(204);
      expect([await enAttente(pourLui), await enAttente(parLui)]).toEqual([false, false]);
      expect([await enAttente(ailleurs), await enAttente(pourLuiAilleurs), await enAttente(tiers)]).toEqual([true, true, true]);
      const liste = (await (await appeler('GET', `/fermes/${a.id}/liens`, a.createur.jetonAcces)).json()) as { liens: { id: string }[] };
      expect(liste.liens.map((l) => l.id)).toEqual([tiers.id]);
      expect((await accepter(pourLui)).status).toBe(410);
      expect((await accepter(parLui)).status).toBe(410);
    });

    it('gérant rétrogradé : ses liens ne revivent pas quand il redevient gérant ; ceux qui le visent restent', async () => {
      const f = await ferme();
      const b = await membreDe(f, 'gerant');
      const parLui = await lien(f, b, `complice-${randomUUID()}@ferme.fr`, 'gerant');
      const pourLui = await lien(f, f.createur, b.email);
      expect((await changer(f, f.createur, b.membreId, 'equipier')).status).toBe(200);
      expect([await enAttente(parLui), await enAttente(pourLui)]).toEqual([false, true]);
      expect((await changer(f, f.createur, b.membreId, 'gerant')).status).toBe(200);
      expect((await accepter(parLui)).status).toBe(410);
    });

    it('retiré pendant qu’il ouvre un lien à son nom : il reste retiré', async () => {
      for (let essai = 0; essai < 6; essai++) {
        const f = await ferme();
        const paul = await membreDe(f);
        const l = await lien(f, f.createur, paul.email, 'gerant');
        const [retrait, ouverture] = await Promise.all([retirer(f, f.createur, paul.membreId), accepter(l)]);
        expect(retrait.status).toBe(204);
        expect([200, 410]).toContain(ouverture.status);
        expect((await adhesion(paul.membreId)).retire).toBe(true);
      }
    });
  });

  describe('règles 8 et 9 : lien sans effet, répétition, retour', () => {
    it('un équipier accepte un lien « gérant » : rôle inchangé, visible, et « Passer gérant » le promeut', async () => {
      const f = await ferme();
      const paul = await membreDe(f);
      expect((await accepter(await lien(f, f.createur, paul.email, 'gerant'))).status).toBe(200);
      expect((await membres(f, f.createur)).find((m) => m.membreId === paul.membreId)?.role).toBe('equipier');
      expect((await changer(f, f.createur, paul.membreId, 'gerant')).status).toBe(200);
      expect((await adhesion(paul.membreId)).role).toBe('gerant');
    });

    it('retirer deux fois : 204, la date ne bouge pas et l’invitation envoyée entre-temps reste', async () => {
      const f = await ferme();
      const paul = await membreDe(f);
      expect((await retirer(f, f.createur, paul.membreId)).status).toBe(204);
      const date = () => sql(`SELECT supprime_le, modifie_le FROM membre WHERE id = $1`, [paul.membreId]);
      const avant = await date();
      const neuf = await lien(f, f.createur, paul.email);
      expect((await retirer(f, f.createur, paul.membreId)).status).toBe(204);
      expect(await date()).toEqual(avant);
      expect(await enAttente(neuf)).toBe(true);
      expect(await erreur(await changer(f, f.createur, paul.membreId, 'gerant'))).toEqual([404, 'membre_introuvable']);
      // Il revient par ce lien neuf, puis peut être retiré de nouveau.
      expect((await accepter(neuf)).status).toBe(200);
      expect((await adhesion(paul.membreId)).retire).toBe(false);
      expect((await retirer(f, f.createur, paul.membreId)).status).toBe(204);
      expect((await adhesion(paul.membreId)).retire).toBe(true);
    });

    it('redonner le même rôle ne révoque rien', async () => {
      const f = await ferme();
      const b = await membreDe(f, 'gerant');
      const parLui = await lien(f, b, `x-${randomUUID()}@ferme.fr`);
      expect((await changer(f, f.createur, b.membreId, 'gerant')).status).toBe(200);
      expect(await enAttente(parLui)).toBe(true);
    });
  });

  describe('verrous : le compte avant les adhésions', () => {
    it.each(['retrait', 'rôle'] as const)('%s : attend le compte visé sans tenir son adhésion', async (geste) => {
      const f = await ferme();
      const paul = await membreDe(f);
      const [bloqueur, temoin] = [await base.pool.connect(), await base.pool.connect()];
      let reponse: Promise<Response> | null = null;
      try {
        await bloqueur.query('BEGIN');
        await bloqueur.query(`SELECT 1 FROM utilisateur WHERE id = $1 FOR UPDATE`, [paul.utilisateurId]);
        reponse = geste === 'retrait' ? retirer(f, f.createur, paul.membreId) : changer(f, f.createur, paul.membreId, 'gerant');
        const attend = async (): Promise<boolean> =>
          (await temoin.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)).rows.length > 0;
        for (let i = 0; i < 60 && !(await attend()); i++) await new Promise((fin) => setTimeout(fin, 50));
        expect(await attend(), 'la demande attend le compte').toBe(true);
        await expect(temoin.query(`SELECT 1 FROM membre WHERE id = $1 FOR UPDATE NOWAIT`, [paul.membreId])).resolves.toBeDefined();
      } finally {
        await bloqueur.query('ROLLBACK');
        bloqueur.release();
        temoin.release();
        await reponse;
      }
      expect((await reponse).status).toBe(geste === 'retrait' ? 204 : 200);
    });
  });
});
