/**
 * Tests d'acceptation T142 — la route de dictée lit de la base ce qu'il faut pour « les 13 à droite,
 * le reste » : rangs (sorte 'rang'), positions sur le plan, espèces pérennes, rangs déjà plantés.
 * Faux DeepSeek local. Contrat : packages/core/src/dictee/plantation.test.ts. Exécution : DATABASE_URL.
 */
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from '../sync/test/base-jetable.ts';
import { creerFauxDeepSeek, type FauxDeepSeek } from './test/faux-deepseek.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-12-24T08:00:00Z');
const PHRASE = 'Pour le champ d’asperges, les 13 rangs à droite ont été plantés en 2019, les rangs restants en 2022';

interface Recue {
  readonly emplacementIds: readonly string[];
  readonly date: string;
  readonly problemes: readonly string[];
  readonly plantation?: { readonly precisionDate: string; readonly zoneId: string };
}

decrireAvecBase('T142')('T142 : dictée d’une plantation', () => {
  let base: BaseJetable;
  let faux: FauxDeepSeek;
  let cles: TrousseauCles;
  let moi = '';
  let ferme = '';
  const zone = randomUUID();
  const rangs = Array.from({ length: 20 }, () => randomUUID());
  const voisins: string[] = [];

  beforeAll(async () => {
    faux = await creerFauxDeepSeek();
    base = await creerBaseJetable('t142_dictee');
    cles = { active: await genererCleSignature('cle-t142d'), precedentes: [] };
    ferme = await creerFerme(base.pool);
    const autre = await creerFerme(base.pool, 'Ferme voisine');
    moi = (await creerUtilisateur(base.pool)).id;
    await ajouterMembre(base.pool, moi, ferme, { role: 'gerant' });
    const q = (sql: string, p: unknown[]) => base.pool.query(sql, p);
    // Champ de 30 m (est-ouest) sur 40 m (nord-sud) : le repère de la zone est celui de la ferme.
    const contour = JSON.stringify([{ x: 85, y: 80 }, { x: 115, y: 80 }, { x: 115, y: 120 }, { x: 85, y: 120 }]);
    const creerZone = (id: string, f: string) => q(`INSERT INTO zone (id, ferme_id, nom, type_abri, contour) VALUES ($1, $2, 'Asperges', 'plein_champ', $3::jsonb)`, [id, f, contour]);
    const creerRang = (id: string, f: string, z: string, i: number) =>
      q(
        `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du, placement_x_m, placement_y_m, orientation_deg) VALUES ($1, $2, $3, $4, 'rang', 30, '2010-01-01', $5, 0, 0)`,
        [id, f, z, `R${String(i + 1)}`, -14.25 + 1.5 * i],
      );
    await creerZone(zone, ferme);
    for (const [i, id] of rangs.entries()) await creerRang(id, ferme, zone, i);
    const zoneVoisine = randomUUID();
    await creerZone(zoneVoisine, autre);
    for (let i = 0; i < 20; i++) {
      voisins.push(randomUUID());
      await creerRang(voisins[i] ?? '', autre, zoneVoisine, i);
    }
    const famille = randomUUID();
    await q(`INSERT INTO famille (id, ferme_id, nom, delai_retour_minimal_ans, delai_retour_conseille_ans) VALUES ($1, NULL, 'Asparagacées', 4, 6)`, [famille]);
    const asperge = randomUUID();
    await q(`INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte) VALUES ($1, $2, $3, 'Asperge', 'legume', true, 'kg')`, [asperge, ferme, famille]);
    // R2 porte déjà une plantation en place : hors du « reste ».
    const deja = randomUUID();
    await q(`INSERT INTO plantation (id, ferme_id, espece_id, date_plantation, nombre_plants) VALUES ($1, $2, $3, '2015-03-01', 100)`, [deja, ferme, asperge]);
    await q(`INSERT INTO occupation (id, ferme_id, emplacement_id, plantation_id, longueur_m, prevu_du, prevu_au, reel_du) VALUES ($1, $2, $3, $4, 30, '2015-03-01', '9999-12-31', '2015-03-01')`, [
      randomUUID(),
      ferme,
      rangs[1],
      deja,
    ]);
  }, 120_000);

  afterAll(async () => {
    await faux.fermer();
    await base.supprimer();
  });

  it('l’exemple de la règle 3 : 8 à 20 en 2019, 1 à 7 (sauf le rang déjà planté) en 2022, sans rien écrire', async () => {
    faux.repondre({
      contenu: {
        actions: [
          { type: 'planter', espece: 'asperge', zone: 'Asperges', cote: 'droite', nombre: 13, annee: 2019, temps: 'passe' },
          { type: 'planter', espece: 'asperge', zone: 'Asperges', reste: true, annee: 2022, temps: 'passe' },
        ],
      },
    });
    const app = creerApp({ db: drizzle(base.pool), cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant: () => MAINTENANT, journal: () => undefined, assistant: { cle: 'factice', urlBase: faux.url, delaiMs: 2000 } });
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, moi, MAINTENANT);
    const res = await app.request(`/fermes/${ferme}/dictee`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` },
      body: JSON.stringify({ texte: PHRASE, aujourdhui: '2026-12-24' }),
    });
    const brut = await res.text();
    expect(res.status, brut).toBe(200);
    const [a, b] = (JSON.parse(brut) as { actions: Recue[] }).actions;
    expect([a?.emplacementIds, a?.date, a?.problemes]).toEqual([rangs.slice(7), '2019-01-01', []]);
    expect([b?.emplacementIds, b?.date, b?.problemes]).toEqual([[rangs[0], ...rangs.slice(2, 7)], '2022-01-01', []]);
    expect(a?.plantation).toMatchObject({ precisionDate: 'annee', zoneId: zone });
    for (const id of voisins) expect(brut).not.toContain(id);

    const consigne = (JSON.parse(faux.requetes[0]?.brut ?? '{}') as { messages: { content: string }[] }).messages[0]?.content ?? '';
    for (const cle of ['annee', 'cote', 'nombre', 'reste']) expect(consigne, cle).toContain(cle);
    expect((await base.pool.query('SELECT count(*)::int AS n FROM plantation')).rows[0]).toEqual({ n: 1 });
  });
});
