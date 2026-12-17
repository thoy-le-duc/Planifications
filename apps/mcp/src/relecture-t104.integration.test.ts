/**
 * T104, correctifs de relecture : zones supprimées écartées, codes comparés sans accents ni
 * casse, noms de zone trouvés par trouver_emplacement (« E1 » est une zone de 4 planches chez
 * Théophane), « planche N de E1 », et un jeton `suite` périmé qui ne mêle jamais deux recherches.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { emettreJetonAcces, genererCleSignature, type TrousseauCles } from '../../api/src/auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from '../../api/src/sync/test/base-jetable.ts';
import { creerServeur } from './serveur.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-10-10T08:00:00Z');

interface Reponse {
  readonly erreur: boolean;
  readonly texte: string;
  readonly lignes: Record<string, unknown>[];
  readonly resultat: string | undefined;
  readonly suite: string | null | undefined;
}

decrireAvecBase('T104')('T104 : correctifs de relecture de l’agent', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;

  async function ouvrir(): Promise<{ client: Client; ferme: string }> {
    const ferme = await creerFerme(base.pool, 'Ferme Êta');
    const u = await creerUtilisateur(base.pool);
    await ajouterMembre(base.pool, u.id, ferme, { role: 'gerant' });
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, u.id, MAINTENANT);
    const [cote, coteServeur] = InMemoryTransport.createLinkedPair();
    await creerServeur({ pool: base.pool, cles, emetteur: EMETTEUR, audience: AUDIENCE, jeton, fermeId: ferme, maintenant: () => MAINTENANT }).connect(coteServeur);
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(cote);
    return { client, ferme };
  }

  async function appeler(client: Client, nom: string, args: Record<string, unknown>): Promise<Reponse> {
    const r = (await client.callTool({ name: nom, arguments: args })) as {
      isError?: boolean;
      content?: { text?: string }[];
      structuredContent?: { lignes: Record<string, unknown>[]; resultat?: string; suite: string | null };
    };
    return {
      erreur: r.isError === true,
      texte: (r.content ?? []).map((c) => c.text ?? '').join('\n'),
      lignes: r.structuredContent?.lignes ?? [],
      resultat: r.structuredContent?.resultat,
      suite: r.structuredContent?.suite,
    };
  }

  async function zone(ferme: string, nom: string, supprimee = false): Promise<string> {
    const id = randomUUID();
    await base.pool.query(`INSERT INTO zone (id, ferme_id, nom, type_abri, supprime_le) VALUES ($1, $2, $3, 'tunnel', $4)`, [id, ferme, nom, supprimee ? MAINTENANT : null]);
    return id;
  }

  async function emplacement(ferme: string, zoneId: string, code: string): Promise<string> {
    const id = randomUUID();
    await base.pool.query(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du) VALUES ($1, $2, $3, $4, 'planche', 30, '2026-01-01')`, [id, ferme, zoneId, code]);
    return id;
  }

  beforeAll(async () => {
    base = await creerBaseJetable('t104r');
    cles = { active: await genererCleSignature('cle-t104r'), precedentes: [] };
  });

  afterAll(async () => {
    await base.supprimer();
  });

  it('une zone supprimée et ses emplacements n’apparaissent ni au plan ni dans les recherches', async () => {
    const { client, ferme } = await ouvrir();
    const vivante = await zone(ferme, 'Tunnel 1');
    await emplacement(ferme, vivante, 'A1');
    const morte = await zone(ferme, 'Vieux tunnel', true);
    const fantome = await emplacement(ferme, morte, 'Z9');
    const plan = await appeler(client, 'plan_de_la_ferme', {});
    expect(plan.lignes.map((l) => l.id)).not.toContain(fantome);
    expect(plan.lignes.map((l) => l.id)).not.toContain(morte);
    expect((await appeler(client, 'trouver_emplacement', { texte: 'Z9' })).resultat).toBe('aucun');
    expect((await appeler(client, 'trouver_emplacement', { texte: 'vieux tunnel' })).resultat).toBe('aucun');
    expect((await appeler(client, 'series', { zone_id: morte })).lignes).toEqual([]);
  });

  it('un code accentué ou en majuscules est trouvé sans accents ni casse (« É1 » par « e1 »)', async () => {
    const { client, ferme } = await ouvrir();
    const z = await zone(ferme, 'Serre à légumes');
    const e = await emplacement(ferme, z, 'É1');
    for (const texte of ['e1', 'É1', ' é 1 ']) {
      const r = await appeler(client, 'trouver_emplacement', { texte });
      expect(r.resultat, texte).toBe('unique');
      expect(r.lignes[0], texte).toMatchObject({ id: e, code: 'É1', zone: 'Serre à légumes' });
    }
  });

  describe('les noms de zone : « E1 » est une zone de 4 planches', () => {
    it('le nom d’une zone (sans accents ni casse) rend la zone et ses planches, sorte « zone »', async () => {
      const { client, ferme } = await ouvrir();
      const e1 = await zone(ferme, 'E1');
      const planches = [];
      for (const code of ['1', '2', '3', '4']) planches.push(await emplacement(ferme, e1, code));
      await zone(ferme, 'E2');
      const serre = await zone(ferme, 'Serre à légumes E');
      for (const texte of ['E1', ' e1 ', 'e 1']) {
        const r = await appeler(client, 'trouver_emplacement', { texte });
        expect(r.resultat, texte).toBe('unique');
        expect(r.lignes).toEqual([{ id: e1, sorte: 'zone', zone_id: e1, zone: 'E1', planches: planches.map((id, i) => ({ id, code: String(i + 1) })) }]);
      }
      const accents = await appeler(client, 'trouver_emplacement', { texte: 'serre a LEGUMES e' });
      expect(accents.resultat).toBe('unique');
      expect(accents.lignes[0]).toMatchObject({ id: serre, sorte: 'zone', planches: [] });
    });

    it('un code d’emplacement et un nom de zone identiques : les deux candidats, ambigu', async () => {
      const { client, ferme } = await ouvrir();
      const e1 = await zone(ferme, 'E1');
      await emplacement(ferme, e1, '1');
      const tunnel = await zone(ferme, 'Tunnel 2');
      const planche = await emplacement(ferme, tunnel, 'E1');
      const r = await appeler(client, 'trouver_emplacement', { texte: 'E1' });
      expect(r.resultat).toBe('ambigu');
      expect(r.lignes.map((l) => [l.sorte, l.id])).toEqual([
        ['zone', e1],
        ['planche', planche],
      ]);
    });

    it('« planche N de E1 » et « planche N du E1 » : la planche N de la zone E1, codes « N », « PN » ou préfixés', async () => {
      const { client, ferme } = await ouvrir();
      const e1 = await zone(ferme, 'E1');
      const p2 = await emplacement(ferme, e1, '2');
      const e2 = await zone(ferme, 'E2');
      await emplacement(ferme, e2, '2');
      const e3 = await zone(ferme, 'E3');
      const prefixe = await emplacement(ferme, e3, 'E3-2');
      for (const texte of ['planche 2 de E1', 'planche 2 du E1', 'rang 2 de e1']) {
        const r = await appeler(client, 'trouver_emplacement', { texte });
        expect(r.resultat, texte).toBe('unique');
        expect(r.lignes.map((l) => l.id), texte).toEqual([p2]);
      }
      expect((await appeler(client, 'trouver_emplacement', { texte: 'planche 2 de E3' })).lignes.map((l) => l.id)).toEqual([prefixe]);
      expect((await appeler(client, 'trouver_emplacement', { texte: 'planche 9 de E1' })).resultat).toBe('aucun');
      expect((await appeler(client, 'trouver_emplacement', { texte: 'planche 2' })).resultat).toBe('ambigu');
    });
  });

  it('un jeton « suite » périmé (la recherche a changé de lecture) est refusé, jamais deux recherches mêlées', async () => {
    const { client, ferme } = await ouvrir();
    // 201 zones, chacune avec une planche « Planche 1 » (code entier) et une « P1 » (lecture « planche N »).
    await base.pool.query(
      `WITH z AS (INSERT INTO zone (id, ferme_id, nom, type_abri) SELECT gen_random_uuid(), $1, 'Z' || n, 'tunnel' FROM generate_series(1, 201) n RETURNING id)
       INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du)
       SELECT gen_random_uuid(), $1, z.id, c, 'planche', 30, '2026-01-01' FROM z CROSS JOIN (VALUES ('Planche 1'), ('P1')) AS codes(c)`,
      [ferme],
    );
    const page1 = await appeler(client, 'trouver_emplacement', { texte: 'planche 1' });
    expect(page1.resultat).toBe('ambigu');
    expect(page1.lignes).toHaveLength(200);
    expect(page1.lignes.every((l) => l.code === 'Planche 1')).toBe(true);
    expect(typeof page1.suite).toBe('string');
    const page2 = await appeler(client, 'trouver_emplacement', { texte: 'planche 1', suite: page1.suite });
    expect(page2.lignes.map((l) => l.code)).toEqual(['Planche 1']);
    // Les « Planche 1 » disparaissent : la même phrase se lit désormais « planche N » (codes P1).
    await base.pool.query(`UPDATE emplacement SET supprime_le = now() WHERE ferme_id = $1 AND code = 'Planche 1'`, [ferme]);
    const perime = await appeler(client, 'trouver_emplacement', { texte: 'planche 1', suite: page1.suite });
    expect(perime.erreur).toBe(true);
    expect(perime.lignes).toEqual([]);
    expect(perime.texte).not.toContain('P1');
    // Repartir sans « suite » donne la nouvelle lecture, entière.
    const neuve = await appeler(client, 'trouver_emplacement', { texte: 'planche 1' });
    expect(neuve.lignes.every((l) => l.code === 'P1')).toBe(true);
  });
});
