/**
 * Tests d'acceptation T154 (critique) — POST /sync/upload : séparer une plantation à l'arrachage,
 * corriger, et refuser de supprimer ce qui a une campagne. Exécution : DATABASE_URL.
 *
 * Contrat nouveau : l'occupation d'une plantation peut passer (PATCH `plantation_id`) sur une autre
 * plantation de la même ferme, de même espèce, variété, date et précision ; la plantation quittée
 * garde au moins une planche (sinon refus). Ordre d'un lot : la nouvelle plantation d'abord, puis les
 * occupations. Annuler : les occupations reviennent, la nouvelle plantation est supprimée doucement.
 * Une plantation qui a une campagne non supprimée ne se supprime pas.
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

decrireAvecBase('T154')('T154 : POST /sync/upload, arracher et corriger', { timeout: 30_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;
  let app: ReturnType<typeof creerApp>;
  let horloge = MAINTENANT.getTime();
  let ferme = '';
  let autre = '';
  let gerant = '';
  let equipier = '';
  let voisin = '';
  const r = { espece: '', autreEspece: '', variete: '', rangs: ['', '', ''], chezElle: '' };

  const q = (sql: string, p: readonly unknown[] = []) => base.pool.query<Record<string, unknown>>(sql, [...p]);
  const ligne = async (table: string, id: string) => (await q(`SELECT to_jsonb(t) AS l FROM ${table} t WHERE id = $1`, [id])).rows[0]?.l as Record<string, unknown> | undefined;
  const etat = async () => JSON.stringify((await q(`SELECT (SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM plantation p) AS p, (SELECT jsonb_agg(to_jsonb(o) ORDER BY id) FROM occupation o) AS o, (SELECT count(*) FROM modification) AS m`)).rows[0]);
  const historique = async (id: string) => (await q(`SELECT operation, auteur_id, avant FROM modification WHERE ligne_id = $1 ORDER BY horodatage`, [id])).rows;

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
  const campagne = (plantationId: string, supprimee: Date | null = null) => q(`INSERT INTO campagne (id, ferme_id, plantation_id, annee, supprime_le) VALUES ($1, $2, $3, 2025, $4)`, [randomUUID(), ferme, plantationId, supprimee]);

  beforeAll(async () => {
    base = await creerBaseJetable('t154_arrachage');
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
    voisin = await membre(autre, 'gerant');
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

  it('arrachage partiel par un équipier : deux plantations, mêmes occupations, l’ancienne plantation dans l’historique', async () => {
    const { p, occ } = await creer();
    const { p2, lot } = separer(p, occ[0]);
    expect(await envoyer(equipier, lot)).toEqual([]);
    expect(await ligne('plantation', p.id)).toMatchObject({ date_arrachage: null, supprime_le: null, date_plantation: '2019-01-01' });
    expect(await ligne('plantation', p2.id)).toMatchObject({ date_arrachage: '2026-12-01', precision_date: 'annee', ferme_id: ferme });
    expect(await ligne('occupation', occ[0].id)).toMatchObject({ plantation_id: p2.id, reel_du: '2019-01-01', reel_au: '2026-12-01', supprime_le: null });
    expect(await ligne('occupation', occ[1].id)).toMatchObject({ plantation_id: p.id, reel_au: null });
    const dernier = (await historique(occ[0].id)).at(-1);
    expect(dernier).toMatchObject({ operation: 'modification', auteur_id: equipier, avant: { plantation_id: p.id, reel_au: null } });
  });

  it('envoi en double : rien de plus, ni ligne ni historique', async () => {
    const { p, occ } = await creer();
    const { lot } = separer(p, occ[0]);
    expect(await envoyer(gerant, lot)).toEqual([]);
    const avant = await etat();
    expect(await envoyer(gerant, lot)).toEqual([]);
    expect(await etat()).toBe(avant);
  });

  it('annulation : l’occupation revient, la copie est supprimée doucement', async () => {
    const { p, occ } = await creer();
    const { p2, lot } = separer(p, occ[0]);
    expect(await envoyer(gerant, lot)).toEqual([]);
    expect(await envoyer(gerant, [patch(occ[0], { plantation_id: p.id, reel_au: null }), supprimer(p2)])).toEqual([]);
    expect(await ligne('occupation', occ[0].id)).toMatchObject({ plantation_id: p.id, reel_au: null, supprime_le: null });
    expect((await ligne('plantation', p2.id))?.supprime_le).not.toBeNull();
  });

  it('un téléphone qui n’a pas vu la séparation supprime toute la plantation : refusé en bloc', async () => {
    const { p, occ } = await creer();
    expect(await envoyer(gerant, separer(p, occ[0]).lot)).toEqual([]);
    const avant = await etat();
    expect(await envoyer(equipier, [p, ...occ].map(supprimer))).toHaveLength(4);
    expect(await etat()).toBe(avant);
  });

  it.each<[string, (p: Ecriture) => Record<string, unknown>]>([
    ['une autre espèce', () => ({ espece_id: r.autreEspece })],
    ['une autre variété', () => ({ variete_id: r.variete })],
    ['une autre année', () => ({ date_plantation: '2020-01-01' })],
    ['une autre précision', () => ({ precision_date: 'jour' })],
  ])('refusé en bloc : passer sur une plantation d’%s', async (_nom, d) => {
    const { p, occ } = await creer();
    const avant = await etat();
    const { p2 } = separer(p, occ[0], '2026-12-01', d(p));
    const refus = await envoyer(gerant, [p2, patch(occ[0], { plantation_id: p2.id, reel_au: '2026-12-01', prevu_du: p2.donnees.date_plantation, reel_du: p2.donnees.date_plantation })]);
    expect(refus.map((x) => x.motif)).toContain('ecriture_invalide');
    expect(await etat()).toBe(avant);
  });

  it('refusé : toutes les planches quittent la plantation (elle resterait vide) ; ou la planche change en même temps', async () => {
    const { p, occ } = await creer();
    const avant = await etat();
    const { p2 } = separer(p, occ[0]);
    expect(await envoyer(gerant, [p2, ...occ.map((o) => patch(o, { plantation_id: p2.id, reel_au: '2026-12-01' }))])).toHaveLength(4);
    expect(await etat()).toBe(avant);
    const s = separer(p, occ[0]);
    expect((await envoyer(gerant, [s.p2, patch(occ[0], { plantation_id: s.p2.id, emplacement_id: r.rangs[1] })])).length).toBeGreaterThan(0);
    expect(await etat()).toBe(avant);
  });

  it('autre ferme : ni nos occupations chez elle, ni les nôtres sur sa plantation, ni arrachage chez nous', async () => {
    const { p, occ } = await creer();
    const sienne = plantation({ ferme_id: autre });
    expect(await envoyer(voisin, [sienne, occupation(sienne, r.chezElle)])).toEqual([]);
    const avant = await etat();
    const s = separer(p, occ[0], '2026-12-01', { ferme_id: autre });
    expect((await envoyer(voisin, s.lot)).length).toBeGreaterThan(0);
    expect((await envoyer(gerant, [patch(occ[0], { plantation_id: sienne.id })])).map((x) => x.motif)).toEqual(['ecriture_invalide']);
    expect((await envoyer(voisin, [patch(p, { date_arrachage: '2026-12-01' }), ...occ.map((o) => patch(o, { reel_au: '2026-12-01' }))])).length).toBe(4);
    expect(await etat()).toBe(avant);
  });

  it.each<[string, boolean]>([
    ['plantation puis occupations', true],
    ['occupations puis plantation', false],
  ])('corriger l’année, %s : accepté, l’ancienne année reste dans l’historique', async (_nom, plantationDabord) => {
    const { p, occ } = await creer();
    const corrige = patch(p, { date_plantation: '2020-01-01' });
    const suivent = occ.map((o) => patch(o, { prevu_du: '2020-01-01', reel_du: '2020-01-01' }));
    expect(await envoyer(gerant, plantationDabord ? [corrige, ...suivent] : [...suivent, corrige])).toEqual([]);
    expect((await historique(p.id)).at(-1)).toMatchObject({ operation: 'modification', avant: { date_plantation: '2019-01-01' } });
    expect((await historique(occ[0].id)).at(-1)).toMatchObject({ avant: { prevu_du: '2019-01-01' } });
  });

  it('arrachage total, occupations envoyées avant la plantation : accepté', async () => {
    const { p, occ } = await creer();
    expect(await envoyer(gerant, [...occ.map((o) => patch(o, { reel_au: '2026-12-01' })), patch(p, { date_arrachage: '2026-12-01' })])).toEqual([]);
  });

  it('une plantation à venir (sans début réel) est acceptée, sa variété se corrige', async () => {
    const p = plantation({ date_plantation: '2027-03-15', precision_date: 'jour' });
    expect(await envoyer(gerant, [p, occupation(p, r.rangs[0] ?? '', { reel_du: null })])).toEqual([]);
    expect(await envoyer(gerant, [patch(p, { variete_id: r.variete, nombre_plants: 200 })])).toEqual([]);
  });

  it('supprimer une plantation qui a une campagne : refusé en bloc, quel que soit le téléphone', async () => {
    const { p, occ } = await creer();
    await campagne(p.id);
    const avant = await etat();
    for (const qui of [gerant, equipier]) {
      const refus = await envoyer(qui, [p, ...occ].map(supprimer));
      expect(refus.map((x) => x.motif)).toContain('ecriture_invalide');
      expect(refus).toHaveLength(4);
    }
    expect(await etat()).toBe(avant);
    // L'arrachage, lui, passe : la campagne reste.
    expect(await envoyer(gerant, [patch(p, { date_arrachage: '2026-12-01' }), ...occ.map((o) => patch(o, { reel_au: '2026-12-01' }))])).toEqual([]);
  });

  it('une campagne supprimée ne retient rien', async () => {
    const { p, occ } = await creer();
    await campagne(p.id, MAINTENANT);
    expect(await envoyer(gerant, [p, ...occ].map(supprimer))).toEqual([]);
  });
});
