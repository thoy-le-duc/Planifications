/**
 * Test d'acceptation T157 — MCP dit la même chose que la voix : sur la ferme des questions, la tomate
 * d'E1 P1 (prévue jusqu'au 01/10) est arrachée le 08/06 ; les deux disent la planche libre. La base est telle que le
 * serveur la tient : l'événement au journal, et les dates réelles rangées sur l'occupation.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { emettreJetonAcces, genererCleSignature, type TrousseauCles } from '../../api/src/auth/index.ts';
import { ajouterMembre, creerBaseJetable, decrireAvecBase, type BaseJetable } from '../../api/src/sync/test/base-jetable.ts';
import type { ReponseOutil } from '../../../packages/core/src/outils/test/contrat.ts';
import { fermeQuestions, ORDRE, Q } from '../../../packages/core/src/outils/test/ferme-questions.ts';
import { creerServeur } from './serveur.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-06-10T08:00:00Z');

decrireAvecBase('T157')('T157 : la place réelle par MCP', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;
  let client: Client;

  beforeAll(async () => {
    base = await creerBaseJetable('t157m');
    cles = { active: await genererCleSignature('cle-t157'), precedentes: [] };
    const lignes = fermeQuestions();
    for (const table of ORDRE) {
      const { rows } = await base.pool.query<{ column_name: string; data_type: string }>(`SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [table]);
      const types = new Map(rows.map((r) => [r.column_name, r.data_type]));
      for (const l of lignes[table] ?? []) {
        if (l.type === 'traitement' && !String(l.detail).includes('recolteAutoriseeLe')) continue;
        if (table === 'utilisateur' && types.has('email')) {
          await base.pool.query('INSERT INTO utilisateur (id, nom, email) VALUES ($1, $2, $3)', [l.id, l.nom, 'place@ferme.test']);
          continue;
        }
        const c = Object.keys(l).filter((x) => types.has(x) && l[x] !== null);
        const valeurs = c.map((x) => (types.get(x) === 'ARRAY' && typeof l[x] === 'string' ? (JSON.parse(l[x]) as unknown) : l[x]));
        await base.pool.query(`INSERT INTO ${table} (${c.join(', ')}) VALUES (${c.map((_, i) => `$${String(i + 1)}`).join(', ')})`, valeurs);
      }
    }
    await ajouterMembre(base.pool, Q.utilisateur, Q.ferme, { role: 'gerant' });
    const { rows } = await base.pool.query<{ serie_id: string }>('SELECT serie_id FROM occupation WHERE emplacement_id = $1 AND supprime_le IS NULL', [Q.p1]);
    await base.pool.query(
      `INSERT INTO evenement (id, ferme_id, auteur_id, date, horodatage, type, source, serie_id, emplacement_ids, detail, photos) VALUES ($1, $2, $3, '2026-06-08', '2026-06-08T06:00:00Z', 'realise', 'tap', $4, $5, $6, '{}')`,
      ['0192f0c1-0143-7000-8000-000000001570', Q.ferme, Q.utilisateur, rows[0]?.serie_id, [Q.p1], JSON.stringify({ etape: 'arrachage', quantiteReelle: null })],
    );
    await base.pool.query(`UPDATE occupation SET reel_du = prevu_du, reel_au = '2026-06-08' WHERE emplacement_id = $1 AND supprime_le IS NULL`, [Q.p1]);
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, Q.utilisateur, MAINTENANT);
    const [cote, coteServeur] = InMemoryTransport.createLinkedPair();
    await creerServeur({ pool: base.pool, cles, emetteur: EMETTEUR, audience: AUDIENCE, jeton, fermeId: Q.ferme, maintenant: () => MAINTENANT }).connect(coteServeur);
    client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(cote);
  }, 120_000);

  afterAll(async () => {
    await client.close().catch(() => undefined);
    await base.supprimer();
  });

  it('E1 : 97,5 m libres au lieu de 67,5 ; la planche 1 en est', async () => {
    const r = (await client.callTool({ name: 'place_libre', arguments: { zone: 'E1' } })) as { structuredContent?: { reponse?: ReponseOutil } };
    expect(String(r.structuredContent?.reponse?.phrase).replace(/\s+/g, ' ')).toMatch(/97,5 m/);
    expect(r.structuredContent?.reponse?.emplacementIds).toContain(Q.p1);
  });
});
