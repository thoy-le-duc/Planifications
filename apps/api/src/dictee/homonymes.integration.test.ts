/**
 * T154 — deux espèces du même nom, l'« asperge » de la bibliothèque et une « Asperge » ajoutée : laquelle vient la
 * première dépend du tri de la base (la CI et un poste ne rangent pas les majuscules pareil). Arracher les
 * asperges prend celles des deux, quel que soit l'ordre. DATABASE_URL.
 */
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from '../sync/test/base-jetable.ts';
import { creerFauxDeepSeek, type FauxDeepSeek } from './test/faux-deepseek.ts';

const MAINTENANT = new Date('2026-12-24T08:00:00Z');

decrireAvecBase('T154')('T154 : dictée, deux espèces du même nom', () => {
  let base: BaseJetable;
  let faux: FauxDeepSeek;
  let cles: TrousseauCles;
  beforeAll(async () => {
    faux = await creerFauxDeepSeek();
    base = await creerBaseJetable('t154_homonymes');
    cles = { active: await genererCleSignature('cle-t154h'), precedentes: [] };
  }, 120_000);
  afterAll(async () => {
    await faux.fermer();
    await base.supprimer();
  });

  // « asperge », « Asperge » et « ASPERGES » se rangent avant ou après selon la base : l'un des cas met toujours l'autre en tête.
  it.each<[string, boolean]>([
    ['Asperge', false],
    ['ASPERGES', false],
    ['Asperge', true],
  ])('une « %s » de plus (de la ferme : %s) : les rangs plantés sous chacune sont à arracher', async (nom, deLaFerme) => {
    const q = (sql: string, p: unknown[]) => base.pool.query<{ id: string; famille_id: string }>(sql, p);
    const ferme = await creerFerme(base.pool);
    const moi = (await creerUtilisateur(base.pool)).id;
    await ajouterMembre(base.pool, moi, ferme, { role: 'gerant' });
    const [bib] = (await q(`SELECT id, famille_id FROM espece WHERE ferme_id IS NULL AND nom = 'asperge' AND supprime_le IS NULL`, [])).rows;
    if (bib === undefined) throw new Error('asperge absente de la bibliothèque');
    const autre = randomUUID();
    await q(`INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte) VALUES ($1, $2, $3, $4, 'legume', true, 'kg')`, [autre, deLaFerme ? ferme : null, bib.famille_id, nom]);
    const zone = randomUUID();
    await q(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, 'Champ', 'plein_champ')`, [zone, ferme]);
    const rangs: string[] = [];
    for (const espece of [bib.id, autre]) {
      const [rang, plantation] = [randomUUID(), randomUUID()];
      rangs.push(rang);
      await q(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du) VALUES ($1, $2, $3, $4, 'rang', 30, '2010-01-01')`, [rang, ferme, zone, `R${String(rangs.length)}`]);
      await q(`INSERT INTO plantation (id, ferme_id, espece_id, date_plantation) VALUES ($1, $2, $3, '2015-03-01')`, [plantation, ferme, espece]);
      await q(`INSERT INTO occupation (id, ferme_id, emplacement_id, plantation_id, longueur_m, prevu_du, prevu_au, reel_du) VALUES ($1, $2, $3, $4, 30, '2015-03-01', '9999-12-31', '2015-03-01')`, [randomUUID(), ferme, rang, plantation]);
    }
    faux.repondre({ contenu: { actions: [{ type: 'arracher', espece: 'asperge', temps: 'passe' }] } });
    const app = creerApp({ db: drizzle(base.pool), cles, emetteur: 'https://api.planif.test', audience: 'powersync-planif', maintenant: () => MAINTENANT, journal: () => undefined, assistant: { cle: 'factice', urlBase: faux.url, delaiMs: 2000 } });
    const jeton = await emettreJetonAcces({ cles, emetteur: 'https://api.planif.test', audience: 'powersync-planif' }, moi, MAINTENANT);
    const res = await app.request(`/fermes/${ferme}/dictee`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` }, body: JSON.stringify({ texte: 'j’ai arraché les asperges', aujourdhui: '2026-12-24', gestes: ['arracher'] }) });
    const [a] = ((await res.json()) as { actions: { emplacementIds: string[]; problemes: string[] }[] }).actions;
    await q('DELETE FROM occupation WHERE ferme_id = $1', [ferme]);
    await q('DELETE FROM plantation WHERE ferme_id = $1', [ferme]);
    await q('DELETE FROM espece WHERE id = $1', [autre]);
    expect([a?.emplacementIds, a?.problemes]).toEqual([rangs, []]);
  });
});
