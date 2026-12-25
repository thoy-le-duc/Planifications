/**
 * T157 — par MCP aussi, la fin suit le retard : une batavia prévue jusqu'au 14/06, plantée 5 jours en retard, est encore
 * là le 17/06 ; à l'heure, elle n'y est plus. Mêmes réponses que la voix (apps/web/src/ecrans/plan/fin-partout.test.ts).
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { repondreAvec } from '@planif/core/outils';
import { decrireAvecBase } from '../../api/src/sync/test/base-jetable.ts';
import { creerBanc, type Banc } from '../../api/src/sync/test/banc-dates-reelles.ts';
import { lecteurPostgres } from './lecteur-outils.ts';

decrireAvecBase('T157')('T157 : fin d’une occupation par MCP', { timeout: 60_000 }, () => {
  let b: Banc;
  beforeAll(async () => {
    b = await creerBanc('t157_mcp');
  }, 120_000);
  afterAll(async () => {
    await b.base.supprimer();
  });

  it.each([
    ['5 jours en retard : encore en place', '2027-04-17', true],
    ['à l’heure : finie', '2027-04-12', false],
  ] as const)('%s', async (_nom, plantee, enPlace) => {
    const { s, occ } = await b.creerSerie();
    const [P1, P2] = b.r.planches;
    await b.accepter(b.gerant, [b.planter(s, plantee, [P1, P2])]);
    const client = await b.base.pool.connect();
    try {
      const lecteur = lecteurPostgres(client, b.r.ferme, '2027-06-17');
      const lues = await lecteur.occupations({ emplacementIds: [P1, P2], du: '2027-06-17', au: null });
      expect(lues.map((l) => l.id).includes(occ[0].id)).toBe(enPlace);
      const r = await repondreAvec(lecteur, { outil: 'place_libre', args: { zone: 'Tunnel 2' } }, { aujourdhui: '2027-06-17', synchro: { aJour: true, le: null } });
      expect(r.phrase.replace(/\s+/g, ' ')).toMatch(enPlace ? /\b60 m\b/ : /\b120 m\b/);
    } finally {
      client.release();
      await b.q('DELETE FROM occupation WHERE serie_id = $1', [s.id]);
    }
  });
});
