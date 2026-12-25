/**
 * Tests d'acceptation T143b (coupe C) — MCP : un outil d'écriture ne crée qu'une PROPOSITION, dans la
 * ferme du jeton, jamais la donnée. Contrat : packages/core/src/outils/test/contrat-saisies.ts.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { NOMS_ECRITURES } from '../../../packages/core/src/outils/test/contrat-saisies.ts';
import { emettreJetonAcces, genererCleSignature, type TrousseauCles } from '../../api/src/auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from '../../api/src/sync/test/base-jetable.ts';
import { creerServeur } from './serveur.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-09-30T08:00:00Z');

decrireAvecBase('T143b')('T143b : écrire par MCP', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;
  let ferme = '';
  let voisine = '';
  let gerant = '';
  let equipier = '';

  beforeAll(async () => {
    base = await creerBaseJetable('t143b_mcp');
    cles = { active: await genererCleSignature('cle-t143b'), precedentes: [] };
    ferme = await creerFerme(base.pool, 'Ferme A');
    voisine = await creerFerme(base.pool, 'Ferme B');
    gerant = (await creerUtilisateur(base.pool)).id;
    equipier = (await creerUtilisateur(base.pool)).id;
    await ajouterMembre(base.pool, gerant, ferme, { role: 'gerant' });
    await ajouterMembre(base.pool, equipier, ferme, { role: 'equipier' });
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  beforeEach(async () => {
    await base.pool.query('DELETE FROM proposition');
    await base.pool.query('UPDATE membre SET supprime_le = NULL');
  });

  async function session(utilisateur: string, o: { fermeId?: string; propositions?: boolean } = {}) {
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, utilisateur, MAINTENANT);
    const deps = { pool: base.pool, ...(o.propositions === false ? {} : { poolPropositions: base.pool }), cles, emetteur: EMETTEUR, audience: AUDIENCE, jeton, fermeId: o.fermeId ?? ferme, maintenant: () => MAINTENANT };
    const [c, s] = InMemoryTransport.createLinkedPair();
    await creerServeur(deps).connect(s);
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(c);
    return client;
  }
  const appeler = async (client: Client, name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content?: { text?: string }[] };
    return { erreur: r.isError === true, texte: (r.content ?? []).map((c) => c.text ?? '').join(' ') };
  };
  const lignes = async () => (await base.pool.query<Record<string, unknown>>('SELECT * FROM proposition')).rows;
  const donnees = async () => (await base.pool.query<{ n: string }>('SELECT (SELECT count(*) FROM evenement) + (SELECT count(*) FROM serie) + (SELECT count(*) FROM mouvement_stock) AS n')).rows[0]?.n;

  it('six outils d’écriture annoncés comme tels, sans paramètre de ferme ; absents sans accès aux propositions', async () => {
    const { tools } = await (await session(gerant)).listTools();
    for (const nom of NOMS_ECRITURES) {
      const t = tools.find((x) => x.name === nom);
      expect(t?.annotations?.readOnlyHint, nom).toBe(false);
      expect(Object.keys(t?.inputSchema.properties ?? {}).filter((p) => /ferme|_id$|Id$/.test(p)), nom).toEqual([]);
    }
    const sans = await (await session(gerant, { propositions: false })).listTools();
    expect(sans.tools.map((t) => t.name).filter((n) => n.startsWith('noter_'))).toEqual([]);
  });

  it.each(['gerant', 'equipier'])('%s : une proposition en attente, aucune donnée', async (role) => {
    const qui = role === 'gerant' ? gerant : equipier;
    const avant = await donnees();
    const r = await appeler(await session(qui), 'noter_irrigation', { vanne: '12', duree: '20', ferme: voisine, fermeId: voisine });
    expect(r.erreur, r.texte).toBe(false);
    expect(r.texte).toMatch(/valid/i);
    const l = await lignes();
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ ferme_id: ferme, auteur_id: qui, source: 'agent', statut: 'en_attente', decide_le: null, changements: [{ type: 'irriguer', vanne: '12', duree: 20 }] });
    expect(await donnees()).toEqual(avant);
  });

  it('ferme d’un autre : refus, rien', async () => {
    const r = await appeler(await session(gerant, { fermeId: voisine }), 'noter_irrigation', { vanne: '12' });
    expect([r.erreur, r.texte]).toEqual([true, 'Ferme introuvable.']);
    expect(await lignes()).toEqual([]);
  });

  it('membre retiré pendant la session : refus, rien', async () => {
    const client = await session(equipier);
    await base.pool.query('UPDATE membre SET supprime_le = now() WHERE utilisateur_id = $1', [equipier]);
    const r = await appeler(client, 'noter_irrigation', { vanne: '12' });
    expect([r.erreur, r.texte]).toEqual([true, 'Ferme introuvable.']);
    expect(await lignes()).toEqual([]);
  });
});
