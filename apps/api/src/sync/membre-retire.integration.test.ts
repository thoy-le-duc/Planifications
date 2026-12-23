/**
 * T125, règles 3 et 7 — envois d'un membre retiré ou rétrogradé : message clair, aucune écriture
 * après la réponse du retrait, même envoi en vol. Contrat : ../auth/test/contrat-membres.ts.
 */
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type TrousseauCles } from '../auth/index.ts';
import { MESSAGE_ANCIEN_MEMBRE } from '../auth/test/contrat-membres.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, peuplerFerme, type BaseJetable, type LignesDeFerme } from './test/base-jetable.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const NOM_A = 'Ferme des Peupliers';

interface Ecriture {
  readonly op: 'PUT' | 'PATCH' | 'DELETE';
  readonly table: string;
  readonly id: string;
  readonly donnees?: Record<string, unknown>;
}
interface Refus {
  readonly motif: string;
  readonly message: string;
  readonly ferme_id: string | null;
  readonly saisie_culture: string | null;
  readonly ligne_id: string;
}
interface Qui {
  readonly id: string;
  readonly jeton: string;
  membreId: string;
}

decrireAvecBase('T125')('T125 : envois d’un membre retiré', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let app: ReturnType<typeof creerApp>;
  let cles: TrousseauCles;

  beforeAll(async () => {
    base = await creerBaseJetable('t125_envois');
    cles = { active: await genererCleSignature('cle-t125-envois'), precedentes: [] };
    app = creerApp({ db: drizzle(base.pool), cles, emetteur: EMETTEUR, audience: AUDIENCE });
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  async function personne(fermeId: string | null, role: 'gerant' | 'equipier' = 'equipier'): Promise<Qui> {
    const { id } = await creerUtilisateur(base.pool);
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, id, new Date());
    const q: Qui = { id, jeton, membreId: '' };
    if (fermeId !== null) await inscrire(q, fermeId, role);
    return q;
  }
  async function inscrire(q: Qui, fermeId: string, role: 'gerant' | 'equipier'): Promise<void> {
    await ajouterMembre(base.pool, q.id, fermeId, { role });
    const { rows } = await base.pool.query<{ id: string }>(`SELECT id FROM membre WHERE ferme_id = $1 AND utilisateur_id = $2`, [fermeId, q.id]);
    q.membreId = rows[0]?.id ?? '';
  }
  /** Ferme A avec son gérant, un salarié, et une ferme B où le salarié reste. */
  async function decor(role: 'gerant' | 'equipier' = 'equipier') {
    const [a, b] = [await creerFerme(base.pool, NOM_A), await creerFerme(base.pool, 'Ferme gardée')];
    const gerant = await personne(a, 'gerant');
    const paul = await personne(null);
    await inscrire(paul, b, 'equipier');
    await inscrire(paul, a, role);
    const lignes: LignesDeFerme = await peuplerFerme(base.pool, a);
    return { a, b, gerant, paul, lignes };
  }

  const appeler = (methode: string, chemin: string, jeton: string, corps?: unknown): Promise<Response> =>
    Promise.resolve(
      app.request(chemin, {
        method: methode,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` },
        ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
      }),
    );
  async function envoyer(q: Qui, ecritures: readonly Ecriture[]): Promise<{ table: string; id: string; motif: string }[]> {
    const res = await appeler('POST', '/sync/upload', q.jeton, { ecritures });
    expect(res.status).toBe(200);
    return ((await res.json()) as { refus: { table: string; id: string; motif: string }[] }).refus;
  }
  const retirer = (fermeId: string, gerant: Qui, cible: Qui) => appeler('DELETE', `/fermes/${fermeId}/membres/${cible.membreId}`, gerant.jeton);
  const refusDe = async (q: Qui): Promise<Refus[]> =>
    (await base.pool.query<Refus>(`SELECT motif, message, ferme_id, saisie_culture, ligne_id FROM refus_synchro WHERE utilisateur_id = $1 ORDER BY cree_le`, [q.id])).rows;
  const compter = async (table: 'evenement' | 'zone' | 'personne', fermeId: string): Promise<number> =>
    (await base.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE ferme_id = $1`, [fermeId])).rows[0]?.n ?? -1;

  const observation = (fermeId: string, auteur: Qui, lignes: LignesDeFerme): Ecriture => {
    const id = randomUUID();
    return {
      op: 'PUT',
      table: 'evenement',
      id,
      donnees: { ferme_id: fermeId, type: 'observation', date: '2026-10-01', horodatage: '2026-10-01T06:00:00.000Z', auteur_id: auteur.id, source: 'tap', note: 'vu au champ', serie_id: lignes.serie, emplacement_ids: '[]', photos: '[]', detail: '{"nature":"autre"}' },
    };
  };
  const zone = (fermeId: string): Ecriture => {
    const id = randomUUID();
    return { op: 'PUT', table: 'zone', id, donnees: { ferme_id: fermeId, nom: `Zone ${id.slice(0, 6)}`, zone_parente_id: null, type_abri: 'plein_champ', surface_m2: 240 } };
  };
  const equipier = (fermeId: string): Ecriture => {
    const id = randomUUID();
    return { op: 'PUT', table: 'personne', id, donnees: { ferme_id: fermeId, prenom: 'Zoé', membre_id: null, supprime_le: null } };
  };
  async function zoneExistante(fermeId: string): Promise<string> {
    const id = randomUUID();
    await base.pool.query(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, 'Tunnel nord', 'tunnel')`, [id, fermeId]);
    return id;
  }

  describe('règle 7 : message clair, sans rien de la ferme', () => {
    it('saisies hors ligne, création et modification : « Vous ne faites plus partie de cette ferme »', async () => {
      const d = await decor();
      const planche = await zoneExistante(d.a);
      expect((await retirer(d.a, d.gerant, d.paul)).status).toBe(204);
      const file: Ecriture[] = [
        observation(d.a, d.paul, d.lignes),
        zone(d.a),
        { op: 'PATCH', table: 'zone', id: planche, donnees: { nom: 'Renommée' } },
        { op: 'PATCH', table: 'serie', id: d.lignes.serie, donnees: { supprime_le: '2026-10-02T00:00:00.000Z' } },
      ];
      for (const e of file) expect(await envoyer(d.paul, [e]), `${e.op} ${e.table}`).toEqual([{ table: e.table, id: e.id, motif: 'ferme_interdite' }]);
      const refus = await refusDe(d.paul);
      expect(refus).toHaveLength(file.length);
      for (const r of refus) {
        expect(r.message).toBe(MESSAGE_ANCIEN_MEMBRE);
        expect(r.ferme_id, 'le refus reste visible après l’effacement de la ferme').toBeNull();
        expect(r.saisie_culture).toBeNull();
        expect(JSON.stringify(r)).not.toContain('Peupliers');
      }
      expect([await compter('evenement', d.a), await compter('zone', d.a)]).toEqual([0, 2]);
      expect((await base.pool.query(`SELECT nom FROM zone WHERE id = $1`, [planche])).rows).toEqual([{ nom: 'Tunnel nord' }]);
    });

    it('la file n’est pas bloquée : ses saisies de l’autre ferme passent', async () => {
      const d = await decor();
      await retirer(d.a, d.gerant, d.paul);
      const chezB = zone(d.b);
      const chezA = observation(d.a, d.paul, d.lignes);
      expect(await envoyer(d.paul, [chezA])).toHaveLength(1);
      expect(await envoyer(d.paul, [chezB])).toEqual([]);
      expect(await compter('zone', d.b)).toBe(1);
    });

    it('attaque : qui n’a jamais été membre n’apprend pas si la ligne existe', async () => {
      const d = await decor();
      const planche = await zoneExistante(d.a);
      const intrus = await personne(await creerFerme(base.pool), 'gerant');
      const patch = (id: string): Ecriture => ({ op: 'PATCH', table: 'zone', id, donnees: { nom: 'x' } });
      const [vraie, inexistante] = [await envoyer(intrus, [patch(planche)]), await envoyer(intrus, [patch(randomUUID())])];
      expect(vraie[0]?.motif).toBe(inexistante[0]?.motif);
      const messages = (await refusDe(intrus)).map((r) => [r.message, r.ferme_id]);
      expect(messages[0]).toEqual(messages[1]);
      expect(messages[0]?.[0]).not.toBe(MESSAGE_ANCIEN_MEMBRE);
    });

    it('retiré puis réinvité avant l’envoi : ses saisies passent, avec les droits de son nouveau rôle', async () => {
      const d = await decor('gerant');
      expect((await retirer(d.a, d.gerant, d.paul)).status).toBe(204);
      await base.pool.query(`UPDATE membre SET supprime_le = NULL, role = 'equipier' WHERE id = $1`, [d.paul.membreId]);
      expect(await envoyer(d.paul, [observation(d.a, d.paul, d.lignes)])).toEqual([]);
      expect(await envoyer(d.paul, [equipier(d.a)])).toHaveLength(1);
      expect(await compter('personne', d.a)).toBe(0);
    });
  });

  describe('règle 3 : envoi en vol', () => {
    /**
     * Une autre connexion tient `verrou` ; l'envoi démarre et s'y arrête, puis le gérant agit.
     * Rien ne doit s'écrire après la réponse du gérant : ce qui est en base à cet instant est final.
     */
    async function enVol(verrou: (c: pg.Client) => Promise<unknown>, envoi: () => Promise<unknown>, geste: () => Promise<Response>, compte: () => Promise<number>) {
      const [bloqueur, temoin] = [new pg.Client({ connectionString: base.url }), new pg.Client({ connectionString: base.url })];
      await bloqueur.connect();
      await temoin.connect();
      try {
        await bloqueur.query('BEGIN');
        await verrou(bloqueur);
        const parti = envoi();
        const attentes = async (): Promise<number> =>
          (await temoin.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)).rows.length;
        for (let i = 0; i < 100 && (await attentes()) === 0; i++) await new Promise((fin) => setTimeout(fin, 50));
        expect(await attentes(), 'l’envoi est arrêté par le verrou du test').toBeGreaterThan(0);
        const reponse = geste().then(async (r) => ({ statut: r.status, ecrits: await compte() }));
        await Promise.race([reponse, new Promise((fin) => setTimeout(fin, 700))]);
        await bloqueur.query('ROLLBACK');
        const [g] = await Promise.all([reponse, parti]);
        expect(g.statut).toBeLessThan(300);
        expect(await compte(), 'rien ne s’écrit après la réponse du gérant').toBe(g.ecrits);
      } finally {
        await bloqueur.end();
        await temoin.end();
      }
    }
    const verrouDeFerme = (fermeId: string) => (c: pg.Client) => c.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`ferme:${fermeId}`]);
    const table = (nom: 'evenement' | 'zone' | 'personne') => (c: pg.Client) => c.query(`LOCK TABLE ${nom} IN EXCLUSIVE MODE`);

    it('envoi arrêté avant sa transaction (verrou de la ferme) puis retrait : refusé en entier', async () => {
      const d = await decor();
      await enVol(
        verrouDeFerme(d.a),
        () => envoyer(d.paul, [zone(d.a), zone(d.a)]),
        () => retirer(d.a, d.gerant, d.paul),
        () => compter('zone', d.a),
      );
      // 1 : la zone de départ (peuplerFerme) ; 3 : les deux envoyées en plus, jamais une seule.
      expect([1, 3]).toContain(await compter('zone', d.a));
    });

    it('envoi en cours d’écriture (droits déjà relus) : il finit avant le retrait', async () => {
      const d = await decor();
      let refus: unknown[] | null = null;
      await enVol(
        table('zone'),
        async () => (refus = await envoyer(d.paul, [zone(d.a)])),
        () => retirer(d.a, d.gerant, d.paul),
        () => compter('zone', d.a),
      );
      expect(refus).toEqual([]);
    });

    it('événement seul (sans verrou de ferme) en cours d’écriture : même règle, sans interblocage', async () => {
      const d = await decor();
      let refus: unknown[] | null = null;
      await enVol(
        table('evenement'),
        async () => (refus = await envoyer(d.paul, [observation(d.a, d.paul, d.lignes)])),
        () => retirer(d.a, d.gerant, d.paul),
        () => compter('evenement', d.a),
      );
      expect(refus).toEqual([]);
      expect(await compter('evenement', d.a)).toBe(1);
    });

    it('rétrogradation pendant un envoi réservé au gérant : rien après la réponse', async () => {
      const d = await decor('gerant');
      await enVol(
        verrouDeFerme(d.a),
        () => envoyer(d.paul, [equipier(d.a)]),
        () => appeler('PATCH', `/fermes/${d.a}/membres/${d.paul.membreId}`, d.gerant.jeton, { role: 'equipier' }),
        () => compter('personne', d.a),
      );
    });
  });
});
