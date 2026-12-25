/**
 * Tests d'acceptation T143 — les cinq questions par MCP : mêmes noms, mêmes entrées, même réponse que
 * le téléphone (`repondre`, apps/web, sur la même ferme en base locale), ferme de la session seule.
 * Contrat : packages/core/src/outils/test/contrat.ts.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { emettreJetonAcces, genererCleSignature, type TrousseauCles } from '../../api/src/auth/index.ts';
import { ajouterMembre, creerBaseJetable, decrireAvecBase, type BaseJetable } from '../../api/src/sync/test/base-jetable.ts';
import { charger } from '../../../packages/core/src/outils/test/charger.ts';
import { NOMS_QUESTIONS, type NomQuestion, type ReponseOutil } from '../../../packages/core/src/outils/test/contrat.ts';
import { AUJOURDHUI, fermeQuestions, ORDRE, Q } from '../../../packages/core/src/outils/test/ferme-questions.ts';
import { creerServeur } from './serveur.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-06-10T08:00:00Z');

const QUESTIONS: readonly (readonly [NomQuestion, Record<string, string>])[] = [
  ['place_libre', { zone: 'E1' }],
  ['place_libre', { zone: 'E1', quand: 'la semaine prochaine' }],
  ['place_libre', { zone: 'fraises hors sol' }],
  ['ce_qu_il_y_a', { zone: 'E1', planche: '3' }],
  ['ce_qu_il_y_a', { culture: 'tomates' }],
  ['a_faire', { zone: 'serre à légumes' }],
  ['total_recolte', { culture: 'fraises', quand: 'cette semaine' }],
  ['recolte_possible', { culture: 'tomates', zone: 'E1' }],
  ['recolte_possible', { culture: 'fraises' }],
  ['place_libre', { zone: 'Verger-voisin' }],
];

decrireAvecBase('T143')('T143 : les questions par MCP', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;
  const ouverts: Client[] = [];

  beforeAll(async () => {
    base = await creerBaseJetable('t143m');
    cles = { active: await genererCleSignature('cle-t143'), precedentes: [] };
    const lignes = fermeQuestions();
    for (const table of ORDRE) {
      const { rows } = await base.pool.query<{ column_name: string; data_type: string }>(`SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [table]);
      const types = new Map(rows.map((r) => [r.column_name, r.data_type]));
      for (const l of lignes[table] ?? []) {
        // Le traitement sans date de récolte n'existe que sur un téléphone (contrainte du serveur).
        if (l.type === 'traitement' && !String(l.detail).includes('recolteAutoriseeLe')) continue;
        const c = Object.keys(l).filter((x) => types.has(x) && l[x] !== null);
        const valeur = (x: string): unknown => {
          const v = l[x];
          if (types.get(x) === 'ARRAY' && typeof v === 'string') return JSON.parse(v) as unknown;
          return v;
        };
        // L'adresse, obligatoire côté serveur, n'existe pas sur le téléphone.
        if (table === 'utilisateur' && types.has('email')) {
          await base.pool.query('INSERT INTO utilisateur (id, nom, email) VALUES ($1, $2, $3)', [l.id, l.nom, 'questions@ferme.test']);
          continue;
        }
        await base.pool.query(`INSERT INTO ${table} (${c.join(', ')}) VALUES (${c.map((_, i) => `$${String(i + 1)}`).join(', ')})`, c.map(valeur));
      }
    }
    await ajouterMembre(base.pool, Q.utilisateur, Q.ferme, { role: 'gerant' });
  }, 120_000);

  afterAll(async () => {
    await Promise.all(ouverts.map((c) => c.close().catch(() => undefined)));
    await base.supprimer();
  });

  async function session(o: { fermeId?: string; maintenant?: Date } = {}): Promise<Client> {
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, Q.utilisateur, MAINTENANT);
    const [cote, coteServeur] = InMemoryTransport.createLinkedPair();
    await creerServeur({ pool: base.pool, cles, emetteur: EMETTEUR, audience: AUDIENCE, jeton, fermeId: o.fermeId ?? Q.ferme, maintenant: () => o.maintenant ?? MAINTENANT }).connect(coteServeur);
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(cote);
    ouverts.push(client);
    return client;
  }

  async function appeler(client: Client, nom: string, args: Record<string, unknown>) {
    const r = (await client.callTool({ name: nom, arguments: args })) as { isError?: boolean; content?: { text?: string }[]; structuredContent?: { reponse?: ReponseOutil } };
    return { erreur: r.isError === true, texte: (r.content ?? []).map((c) => c.text ?? '').join('\n'), reponse: r.structuredContent?.reponse, brut: JSON.stringify(r) };
  }

  it('cinq outils de plus, en lecture seule, sans paramètre de ferme ni d’identifiant', async () => {
    const { tools } = await (await session()).listTools();
    for (const nom of NOMS_QUESTIONS) {
      const t = tools.find((x) => x.name === nom);
      expect(t, nom).toBeDefined();
      expect(t?.annotations?.readOnlyHint, nom).toBe(true);
      expect(Object.keys(t?.inputSchema.properties ?? {}).filter((p) => /ferme|_id$/i.test(p)), nom).toEqual([]);
    }
  });

  it.each(QUESTIONS)('%s %o : la même réponse que la voix', async (outil, args) => {
    const r = await appeler(await session(), outil, args);
    expect(r.erreur, r.texte).toBe(false);
    const { creerBaseQuestions } = await charger<{ creerBaseQuestions: () => Promise<{ base: { fermer: () => void }; porte: unknown }> }>(
      new URL('../../web/src/ecrans/dicter/test/base-questions.ts', import.meta.url).pathname,
      'la base locale des questions',
      ['creerBaseQuestions'],
    );
    const { repondre } = await charger<{ repondre: (...a: unknown[]) => Promise<ReponseOutil> }>(new URL('../../web/src/ecrans/dicter/repondre.ts', import.meta.url).pathname, 'la réponse du téléphone', ['repondre']);
    const locale = await creerBaseQuestions();
    const attendue = await repondre(locale.porte, Q.ferme, { outil, args }, { aujourdhui: AUJOURDHUI, synchro: { aJour: true, le: null } });
    locale.base.fermer();
    expect(r.reponse).toEqual(attendue);
    expect(r.texte).toContain(attendue.phrase);
  });

  it('les chiffres : 67,5 m en E1 ; rien de la ferme voisine', async () => {
    const client = await session();
    const libre = await appeler(client, 'place_libre', { zone: 'E1' });
    expect(String(libre.reponse?.phrase).replace(/\s+/g, ' ')).toMatch(/67,5 m/);
    const fraises = await appeler(client, 'total_recolte', { culture: 'fraises' });
    for (const r of [libre, fraises]) {
      expect(r.erreur).toBe(false);
      expect(r.brut).not.toContain(Q.plancheVoisine);
      expect(r.brut).not.toMatch(/999|Verger-voisin/);
    }
  });

  it('une ferme glissée en argument est sans effet ; la ferme d’un autre ou un jeton expiré : refus', async () => {
    const r = await appeler(await session(), 'place_libre', { zone: 'E1', ferme: Q.voisine, fermeId: Q.voisine });
    expect(r.brut).not.toContain(Q.plancheVoisine);
    expect(String(r.reponse?.phrase).replace(/\s+/g, ' ')).toMatch(/67,5 m/);
    for (const client of [await session({ fermeId: Q.voisine }), await session({ maintenant: new Date('2027-01-01T00:00:00Z') })]) {
      for (const nom of NOMS_QUESTIONS) {
        const refus = await appeler(client, nom, {});
        expect([refus.erreur, refus.texte], nom).toEqual([true, 'Ferme introuvable.']);
      }
    }
  });
});
