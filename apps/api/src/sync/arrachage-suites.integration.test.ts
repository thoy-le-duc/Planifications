/**
 * Suites T154 (développeur) — le passage d'une planche d'une plantation à l'autre reste limité à la séparation
 * et à son annulation. Banc copié de ./arrachage.integration.test.ts. Exécution : DATABASE_URL.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type ExpediteurCourriel, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from './test/base-jetable.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-12-24T08:00:00Z');
const muet: ExpediteurCourriel = { envoyer: () => Promise.resolve() };

interface Ecriture {
  readonly op: 'PUT' | 'PATCH';
  readonly table: 'plantation' | 'occupation';
  readonly id: string;
  readonly donnees: Record<string, unknown>;
}

decrireAvecBase('T154')('T154 : POST /sync/upload, suites', { timeout: 30_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;
  let app: ReturnType<typeof creerApp>;
  let horloge = MAINTENANT.getTime();
  let ferme = '';
  let autre = '';
  let gerant = '';
  let equipier = '';
  const r = { espece: '', autreEspece: '', variete: '', rangs: ['', '', ''], chezElle: '' };

  const q = (sql: string, p: readonly unknown[] = []) => base.pool.query<Record<string, unknown>>(sql, [...p]);
  const etat = async () => JSON.stringify((await q(`SELECT (SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM plantation p) AS p, (SELECT jsonb_agg(to_jsonb(o) ORDER BY id) FROM occupation o) AS o, (SELECT count(*) FROM modification) AS m`)).rows[0]);

  async function envoyer(qui: string, ecritures: readonly Ecriture[]): Promise<readonly { table: string; motif: string }[]> {
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, qui, MAINTENANT);
    const res = await app.request('/sync/upload', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` }, body: JSON.stringify({ ecritures }) });
    expect(res.status).toBe(200);
    return ((await res.json()) as { refus?: { table: string; motif: string }[] }).refus ?? [];
  }

  const plantation = (d: Record<string, unknown> = {}): Ecriture => ({
    op: 'PUT',
    table: 'plantation',
    id: randomUUID(),
    donnees: { ferme_id: ferme, espece_id: r.espece, variete_id: null, date_plantation: '2019-01-01', precision_date: 'annee', nombre_plants: null, date_arrachage: null, ...d },
  });
  const occupation = (p: Ecriture, emplacement: string, d: Record<string, unknown> = {}): Ecriture => ({
    op: 'PUT',
    table: 'occupation',
    id: randomUUID(),
    donnees: { ferme_id: p.donnees.ferme_id, emplacement_id: emplacement, serie_id: null, plantation_id: p.id, evenement_id: null, longueur_m: 30, nombre_places: null, position_m: null, prevu_du: p.donnees.date_plantation, prevu_au: '9999-12-31', reel_du: p.donnees.date_plantation, reel_au: null, ...d },
  });
  const patch = (e: Ecriture, donnees: Record<string, unknown>): Ecriture => ({ op: 'PATCH', table: e.table, id: e.id, donnees });
  const supprimer = (e: Ecriture) => patch(e, { supprime_le: MAINTENANT.toISOString() });

  async function creer(d: Record<string, unknown> = {}, qui = gerant): Promise<{ p: Ecriture; occ: readonly [Ecriture, Ecriture, Ecriture] }> {
    const p = plantation(d);
    const occ = [occupation(p, r.rangs[0] ?? ''), occupation(p, r.rangs[1] ?? ''), occupation(p, r.rangs[2] ?? '')] as const;
    expect(await envoyer(qui, [p, ...occ])).toEqual([]);
    return { p, occ };
  }
  /** Arracher la planche de `o` : une copie arrachée, et l'occupation passe dessus. */
  function separer(p: Ecriture, o: Ecriture, date = '2026-12-01', d: Record<string, unknown> = {}): { p2: Ecriture; lot: readonly Ecriture[] } {
    const p2: Ecriture = { ...plantation(), donnees: { ...p.donnees, date_arrachage: date, ...d } };
    return { p2, lot: [p2, patch(o, { plantation_id: p2.id, reel_au: date })] };
  }

  beforeAll(async () => {
    base = await creerBaseJetable('t154_suites');
    cles = { active: await genererCleSignature('cle-t154'), precedentes: [] };
    app = creerApp({ db: drizzle(base.pool), expediteur: muet, cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant: () => new Date(horloge++), envoisMaxParMinute: 1_000_000 });
    ferme = await creerFerme(base.pool);
    autre = await creerFerme(base.pool, 'Ferme voisine');
    const membre = async (f: string, role: 'gerant' | 'equipier') => {
      const u = await creerUtilisateur(base.pool);
      await ajouterMembre(base.pool, u.id, f, { role });
      return u.id;
    };
    gerant = await membre(ferme, 'gerant');
    equipier = await membre(ferme, 'equipier');
    const famille = randomUUID();
    await q(`INSERT INTO famille (id, ferme_id, nom, delai_retour_minimal_ans, delai_retour_conseille_ans) VALUES ($1, NULL, 'Asparagacées', 4, 6)`, [famille]);
    const espece = async (nom: string) => {
      const id = randomUUID();
      await q(`INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte) VALUES ($1, NULL, $2, $3, 'legume', true, 'kg')`, [id, famille, nom]);
      return id;
    };
    r.espece = await espece('Asperge');
    r.autreEspece = await espece('Rhubarbe');
    r.variete = randomUUID();
    await q(`INSERT INTO variete (id, ferme_id, espece_id, nom) VALUES ($1, $2, $3, 'Argenteuil')`, [r.variete, ferme, r.espece]);
    const emplacement = async (f: string, code: string) => {
      const zone = randomUUID();
      const id = randomUUID();
      await q(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, $3, 'plein_champ')`, [zone, f, `Asperges ${code}`]);
      await q(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du) VALUES ($1, $2, $3, $4, 'rang', 30, '2010-01-01')`, [id, f, zone, code]);
      return id;
    };
    r.rangs = [await emplacement(ferme, 'R1'), await emplacement(ferme, 'R2'), await emplacement(ferme, 'R3')];
    r.chezElle = await emplacement(autre, 'R1');
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  it('une planche en terre ne passe pas sur une autre plantation en terre, ni une arrachée sur une autre arrachée', async () => {
    const { p, occ } = await creer();
    const voisine = await creer();
    const { p2, lot } = separer(p, occ[0]);
    expect(await envoyer(gerant, lot)).toEqual([]);
    const s2 = separer(voisine.p, voisine.occ[0]);
    expect(await envoyer(gerant, s2.lot)).toEqual([]);
    const avant = await etat();
    expect((await envoyer(gerant, [patch(occ[1], { plantation_id: voisine.p.id })])).map((x) => x.motif)).toEqual(['ecriture_invalide']);
    expect((await envoyer(gerant, [patch(occ[0], { plantation_id: s2.p2.id })])).map((x) => x.motif)).toEqual(['ecriture_invalide']);
    // Restée arrachée, elle ne revient pas ; sans la copie supprimée, celle-ci resterait vide.
    expect(await envoyer(gerant, [patch(occ[0], { plantation_id: p.id })])).toHaveLength(1);
    expect(await envoyer(gerant, [patch(occ[0], { plantation_id: p.id, reel_au: null })])).toHaveLength(1);
    expect(await etat()).toBe(avant);
    expect(await envoyer(gerant, [patch(occ[0], { plantation_id: p.id, reel_au: null }), supprimer(p2)])).toEqual([]);
  });

  it('une planche hier, le reste aujourd’hui, en un envoi ; puis l’annulation, dans l’ordre du téléphone', async () => {
    const { p, occ } = await creer();
    const [o1, o2, o3] = occ;
    const { p2, lot } = separer(p, o1, '2026-12-01');
    expect(await envoyer(equipier, [...lot, patch(o2, { reel_au: '2026-12-02' }), patch(o3, { reel_au: '2026-12-02' }), patch(p, { date_arrachage: '2026-12-02' })])).toEqual([]);
    expect(await envoyer(equipier, [patch(p, { date_arrachage: null }), patch(o1, { plantation_id: p.id, reel_au: null }), patch(o2, { reel_au: null }), patch(o3, { reel_au: null }), supprimer(p2)])).toEqual([]);
  });

  it('annuler l’arrachage bien après, puis le refaire, dans l’ordre du téléphone ; redater', async () => {
    const { p, occ } = await creer();
    const { p2, lot } = separer(p, occ[0]);
    expect(await envoyer(equipier, lot)).toEqual([]);
    expect(await envoyer(equipier, [patch(occ[0], { reel_au: '2026-12-05' }), patch(p2, { date_arrachage: '2026-12-05' })])).toEqual([]);
    expect(await envoyer(equipier, [patch(occ[0], { plantation_id: p.id, reel_au: null }), supprimer(p2)])).toEqual([]);
    expect(await envoyer(equipier, [patch(p2, { supprime_le: null }), patch(occ[0], { plantation_id: p2.id, reel_au: '2026-12-05' })])).toEqual([]);
    // Rouverte seule.
    expect(await envoyer(equipier, [patch(occ[0], { reel_au: null }), patch(p2, { date_arrachage: null })])).toEqual([]);
  });

  it('une date de plantation après une campagne existante : refusée en bloc ; la même année passe', async () => {
    const { p, occ } = await creer();
    await q(`INSERT INTO campagne (id, ferme_id, plantation_id, annee) VALUES ($1, $2, $3, 2022)`, [randomUUID(), ferme, p.id]);
    const avant = await etat();
    const redater = (date: string) => [patch(p, { date_plantation: date }), ...occ.map((o) => patch(o, { prevu_du: date, reel_du: date }))];
    expect((await envoyer(gerant, redater('2023-01-01'))).map((x) => x.motif)).toContain('ecriture_invalide');
    expect(await etat()).toBe(avant);
    expect(await envoyer(gerant, redater('2022-01-01'))).toEqual([]);
  });

  it('vider une plantation sur une copie puis la supprimer : refusé', async () => {
    const { p, occ } = await creer();
    const avant = await etat();
    const { p2 } = separer(p, occ[0]);
    expect((await envoyer(gerant, [p2, ...occ.map((o) => patch(o, { plantation_id: p2.id, reel_au: '2026-12-01' })), supprimer(p)])).length).toBe(5);
    expect(await etat()).toBe(avant);
  });

  it('deux téléphones arrachent la même planche : le second est refusé, l’annulation du premier passe', async () => {
    const { p, occ } = await creer();
    const un = separer(p, occ[0]);
    expect(await envoyer(gerant, un.lot)).toEqual([]);
    expect((await envoyer(equipier, separer(p, occ[0], '2026-12-02').lot)).length).toBe(2);
    expect(await envoyer(gerant, [patch(occ[0], { plantation_id: p.id, reel_au: null }), supprimer(un.p2)])).toEqual([]);
  });
});
