/**
 * T107, relecture critique : la coupe à 2 000 candidats de `trouver_emplacement` est aussi dans
 * `structuredContent` (`coupe`, booléen), sur chaque page, pour que l'agent la lise sans analyser
 * le texte. Sans coupe : pas de champ `coupe` (un « coupe: false » dans le texte se lirait comme une
 * coupe).
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { emettreJetonAcces, genererCleSignature, type TrousseauCles } from '../../api/src/auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from '../../api/src/sync/test/base-jetable.ts';
import { creerServeur } from './serveur.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-10-10T08:00:00Z');

interface Structure {
  readonly lignes: unknown[];
  readonly suite: string | null;
  readonly coupe?: boolean;
}

decrireAvecBase('T107')('T107 : trouver_emplacement, coupe dans structuredContent', { timeout: 120_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;

  beforeAll(async () => {
    base = await creerBaseJetable('t107k');
    cles = { active: await genererCleSignature('cle-t107k'), precedentes: [] };
  });

  afterAll(async () => {
    await base.supprimer();
  });

  async function ouvrir(candidats: number): Promise<Client> {
    const ferme = await creerFerme(base.pool, 'Ferme Coupe');
    const u = await creerUtilisateur(base.pool);
    await ajouterMembre(base.pool, u.id, ferme, { role: 'gerant' });
    await base.pool.query(
      `WITH z AS (INSERT INTO zone (id, ferme_id, nom, type_abri) SELECT gen_random_uuid(), $1, 'Z' || x, 'tunnel' FROM generate_series(1, $2::int) x RETURNING id)
       INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du) SELECT gen_random_uuid(), $1, z.id, 'P1', 'planche', 30, '2026-01-01' FROM z`,
      [ferme, candidats],
    );
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, u.id, MAINTENANT);
    const [cote, coteServeur] = InMemoryTransport.createLinkedPair();
    await creerServeur({ pool: base.pool, cles, emetteur: EMETTEUR, audience: AUDIENCE, jeton, fermeId: ferme, maintenant: () => MAINTENANT }).connect(coteServeur);
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(cote);
    return client;
  }

  async function toutes(client: Client): Promise<Structure[]> {
    const pages: Structure[] = [];
    let suite: string | null = null;
    for (let i = 0; i < 20; i++) {
      const r = (await client.callTool({ name: 'trouver_emplacement', arguments: suite === null ? { texte: 'planche 1' } : { texte: 'planche 1', suite } })) as { structuredContent?: Structure };
      const s = r.structuredContent;
      if (s === undefined) throw new Error('structuredContent absent');
      pages.push(s);
      suite = s.suite;
      if (suite === null) break;
    }
    return pages;
  }

  it('2 001 candidats : coupe = true sur chaque page', async () => {
    const pages = await toutes(await ouvrir(2001));
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.map((p) => p.coupe)).toEqual(pages.map(() => true));
  });

  it('3 candidats : pas de champ coupe', async () => {
    const pages = await toutes(await ouvrir(3));
    expect(pages).toHaveLength(1);
    expect(pages[0]).not.toHaveProperty('coupe');
  });
});
