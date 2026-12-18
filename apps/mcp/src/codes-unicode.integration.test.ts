/**
 * T107, règle 3 : les codes d'emplacement sont comparés comme dans le code JavaScript
 * (texte-emplacement.ts : NFD sans signes combinants, minuscules, sans espace), des deux côtés,
 * y compris œ, æ, ß : « Œ1 » = « œ1 », « ẞ6 » = « ß6 », et jamais « æ » = « ae » ni « ß » = « ss »
 * (le JavaScript ne les rapproche pas). Même règle pour tout accent que NFD décompose (Ž, ő…),
 * pour un code stocké décomposé (e + accent combinant) et pour l'espace insécable.
 *
 * Ambiguïté tranchée : « comme dans le JavaScript » = la fonction `formeCode` fait foi ; les
 * attendus ci-dessous en sont déduits (le test de cohérence les recalcule avec elle).
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { emettreJetonAcces, genererCleSignature, type TrousseauCles } from '../../api/src/auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from '../../api/src/sync/test/base-jetable.ts';
import { creerServeur } from './serveur.ts';
import { formeCode } from './texte-emplacement.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-10-10T08:00:00Z');

describe('T107 : la forme d’un code en JavaScript (référence des tests)', () => {
  it('œ, æ, ß se comparent sans casse mais ne se décomposent pas', () => {
    expect(formeCode('Œ1')).toBe(formeCode('œ1'));
    expect(formeCode('Æ2')).toBe(formeCode('æ2'));
    expect(formeCode('ẞ3')).toBe(formeCode('ß3'));
    expect(formeCode('æ4')).not.toBe(formeCode('ae4'));
    expect(formeCode('ß5')).not.toBe(formeCode('ss5'));
    expect(formeCode('Ž7')).toBe('z7');
    expect(formeCode('E\u0301 1')).toBe('e1');
    expect(formeCode('Œ\u00a01')).toBe('œ1');
  });
});

decrireAvecBase('T107')('T107 : codes avec œ, æ, ß comparés comme en JavaScript', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;

  async function ouvrir(): Promise<{ client: Client; ferme: string; zone: string }> {
    const ferme = await creerFerme(base.pool, 'Ferme Œ');
    const u = await creerUtilisateur(base.pool);
    await ajouterMembre(base.pool, u.id, ferme, { role: 'gerant' });
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, u.id, MAINTENANT);
    const [cote, coteServeur] = InMemoryTransport.createLinkedPair();
    await creerServeur({ pool: base.pool, cles, emetteur: EMETTEUR, audience: AUDIENCE, jeton, fermeId: ferme, maintenant: () => MAINTENANT }).connect(coteServeur);
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(cote);
    const zone = randomUUID();
    await base.pool.query(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, 'Serre', 'tunnel')`, [zone, ferme]);
    return { client, ferme, zone };
  }

  async function emplacement(ferme: string, zone: string, code: string): Promise<string> {
    const id = randomUUID();
    await base.pool.query(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du) VALUES ($1, $2, $3, $4, 'planche', 30, '2026-01-01')`, [id, ferme, zone, code]);
    return id;
  }

  async function chercher(client: Client, texte: string): Promise<{ resultat: string | undefined; ids: string[] }> {
    const r = (await client.callTool({ name: 'trouver_emplacement', arguments: { texte } })) as {
      structuredContent?: { lignes: { id: string }[]; resultat?: string };
    };
    return { resultat: r.structuredContent?.resultat, ids: (r.structuredContent?.lignes ?? []).map((l) => l.id) };
  }

  beforeAll(async () => {
    base = await creerBaseJetable('t107u');
    cles = { active: await genererCleSignature('cle-t107u'), precedentes: [] };
  });

  afterAll(async () => {
    await base.supprimer();
  });

  // [code en base, textes cherchés qui doivent le trouver]
  const TROUVES: [string, string[]][] = [
    ['Œ1', ['œ1', 'Œ1', 'œ 1']],
    ['œ2', ['Œ2', 'œ2']],
    ['Æ3', ['æ3', 'Æ3']],
    ['æ4', ['Æ4', 'æ4']],
    ['ß5', ['ß5', 'ẞ5']],
    ['ẞ6', ['ß6', 'ẞ6']],
    ['Œ\u00a07', ['œ7', 'Œ 7']],
    ['E\u0301E8', ['ée8', 'eE8']],
    ['Ž9', ['z9', 'ž9', 'Z9']],
    ['Ő10', ['o10', 'ő10']],
  ];

  for (const [code, textes] of TROUVES) {
    it(`le code « ${code} » est trouvé par ${textes.map((t) => `« ${t} »`).join(', ')}`, async () => {
      const { client, ferme, zone } = await ouvrir();
      const id = await emplacement(ferme, zone, code);
      for (const texte of textes) {
        const r = await chercher(client, texte);
        expect(r.resultat, texte).toBe('unique');
        expect(r.ids, texte).toEqual([id]);
      }
    });
  }

  it('comme en JavaScript, « æ » n’est pas « ae » et « ß » n’est pas « ss » : aucun rapprochement dans un sens ni dans l’autre', async () => {
    const { client, ferme, zone } = await ouvrir();
    await emplacement(ferme, zone, 'æ11');
    await emplacement(ferme, zone, 'ß12');
    await emplacement(ferme, zone, 'ae13');
    await emplacement(ferme, zone, 'ss14');
    for (const texte of ['ae11', 'ss12', 'æ13', 'ß14']) expect((await chercher(client, texte)).resultat, texte).toBe('aucun');
    for (const texte of ['æ11', 'ß12', 'ae13', 'ss14']) expect((await chercher(client, texte)).resultat, texte).toBe('unique');
  });

  it('deux codes qui ne diffèrent que par la casse ou par une ligature en capitale sont les mêmes candidats : « ambigu »', async () => {
    const { client, ferme, zone } = await ouvrir();
    const z2 = randomUUID();
    await base.pool.query(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, 'Tunnel 9', 'tunnel')`, [z2, ferme]);
    const a = await emplacement(ferme, zone, 'Œ20');
    const b = await emplacement(ferme, z2, 'œ20');
    const r = await chercher(client, 'Œ20');
    expect(r.resultat).toBe('ambigu');
    expect(r.ids.sort()).toEqual([a, b].sort());
  });

  it('la forme « planche N de la zone » compare aussi les codes préfixés de la zone avec œ, æ, ß', async () => {
    const { client, ferme } = await ouvrir();
    const z = randomUUID();
    await base.pool.query(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, 'Œuvre', 'tunnel')`, [z, ferme]);
    const p = await emplacement(ferme, z, 'ŒUVRE-3');
    for (const texte of ['planche 3 de œuvre', 'planche 3 de Œuvre', 'planche 3 du ŒUVRE']) {
      const r = await chercher(client, texte);
      expect(r.ids, texte).toEqual([p]);
    }
  });
});
