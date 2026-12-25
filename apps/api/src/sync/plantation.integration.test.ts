/**
 * Tests d'acceptation T142 (critique) — POST /sync/upload accepte les plantations pérennes et leurs
 * occupations, dans la ferme du jeton seulement. Exécution : DATABASE_URL.
 *
 * Contrat : tables ouvertes `plantation` (colonnes de Postgres, dont `precision_date`, absente =
 * 'jour' ; `nombre_plants` facultatif) et occupation d'une plantation (`plantation_id`, sans série ni
 * couverture, `prevu_du` = date de plantation, `prevu_au` = '9999-12-31', `reel_du` / `reel_au`).
 * Comme une série (T10e) : lot tout ou rien, renvoi identique sans effet, historique
 * ('Plantation', 'Occupation'), suppression douce, pas de DELETE, ligne d'une autre ferme =
 * inexistante. Espèce et variété de la ferme ou de la bibliothèque ; emplacement de la ferme, non
 * supprimé (planche ou rang). Droits : ceux d'une série (tout membre actif). Un conflit de place ne
 * refuse rien (il se voit sur le plan). Arrachage : date_arrachage et reel_au, rien n'est effacé.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type ExpediteurCourriel, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, peuplerFerme, type BaseJetable, type LignesDeFerme } from './test/base-jetable.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-12-24T08:00:00Z');
const muet: ExpediteurCourriel = { envoyer: () => Promise.resolve() };

interface Ecriture {
  readonly op: 'PUT' | 'PATCH' | 'DELETE';
  readonly table: 'plantation' | 'occupation';
  readonly id: string;
  readonly donnees?: Record<string, unknown>;
}
interface Refus {
  readonly table: string;
  readonly id: string;
  readonly motif: string;
}

decrireAvecBase('T142')('T142 : POST /sync/upload accepte les plantations', { timeout: 30_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;
  let app: ReturnType<typeof creerApp>;
  let horloge = MAINTENANT.getTime();
  let ferme = '';
  let autre = '';
  let gerant = '';
  let equipier = '';
  let voisin = '';
  let invite = '';
  let retire = '';
  let chezNous: LignesDeFerme;
  let chezElle: LignesDeFerme;
  const r = { espece: '', variete: '', especeBib: '', varieteAutreEspece: '', especeVoisine: '', varieteVoisine: '', rang: '', planche: '', supprimee: '' };

  const q = (sql: string, p: readonly unknown[] = []) => base.pool.query<Record<string, unknown>>(sql, [...p]);
  const lignes = async (table: string, fermeId: string) => (await q(`SELECT to_jsonb(t) AS l FROM ${table} t WHERE ferme_id = $1 ORDER BY id`, [fermeId])).rows.map((x) => x.l as Record<string, unknown>);
  const ligne = async (table: string, id: string) => (await q(`SELECT to_jsonb(t) AS l FROM ${table} t WHERE id = $1`, [id])).rows[0]?.l as Record<string, unknown> | undefined;
  const historique = async (id: string) => (await q(`SELECT nom_table, operation, auteur_id FROM modification WHERE ligne_id = $1 ORDER BY horodatage`, [id])).rows;
  const etat = async () => JSON.stringify([await lignes('plantation', ferme), await lignes('occupation', ferme), await lignes('plantation', autre), await lignes('occupation', autre)]);

  async function envoyer(qui: string, ecritures: readonly Ecriture[]): Promise<{ statut: number; refus: readonly Refus[] }> {
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, qui, MAINTENANT);
    const res = await app.request('/sync/upload', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` },
      body: JSON.stringify({ ecritures }),
    });
    const corps = (await res.json()) as { refus?: readonly Refus[] };
    return { statut: res.status, refus: corps.refus ?? [] };
  }

  const plantation = (d: Record<string, unknown> = {}, id: string = randomUUID()): Ecriture => ({
    op: 'PUT',
    table: 'plantation',
    id,
    donnees: { ferme_id: ferme, espece_id: r.espece, variete_id: r.variete, date_plantation: '2019-01-01', precision_date: 'annee', nombre_plants: null, date_arrachage: null, ...d },
  });
  const occupation = (p: Ecriture, emplacement: string, d: Record<string, unknown> = {}, id: string = randomUUID()): Ecriture => ({
    op: 'PUT',
    table: 'occupation',
    id,
    donnees: {
      ferme_id: p.donnees?.ferme_id,
      emplacement_id: emplacement,
      serie_id: null,
      plantation_id: p.id,
      evenement_id: null,
      longueur_m: 30,
      nombre_places: null,
      position_m: null,
      prevu_du: p.donnees?.date_plantation,
      prevu_au: '9999-12-31',
      reel_du: p.donnees?.date_plantation,
      reel_au: null,
      ...d,
    },
  });
  const patch = (e: Ecriture, donnees: Record<string, unknown>): Ecriture => ({ op: 'PATCH', table: e.table, id: e.id, donnees });

  /** Crée une plantation sur deux emplacements et vérifie qu'elle est acceptée. */
  async function creer(): Promise<{ p: Ecriture; occ: readonly Ecriture[] }> {
    const p = plantation();
    const occ = [occupation(p, r.rang), occupation(p, r.planche)];
    const res = await envoyer(gerant, [p, ...occ]);
    expect(res).toEqual({ statut: 200, refus: [] });
    return { p, occ };
  }

  beforeAll(async () => {
    base = await creerBaseJetable('t142_plant');
    cles = { active: await genererCleSignature('cle-t142'), precedentes: [] };
    app = creerApp({ db: drizzle(base.pool), expediteur: muet, cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant: () => new Date(horloge++), envoisMaxParMinute: 1_000_000 });
    ferme = await creerFerme(base.pool);
    autre = await creerFerme(base.pool, 'Ferme voisine');
    const membre = async (f: string, o: Parameters<typeof ajouterMembre>[3]) => {
      const u = await creerUtilisateur(base.pool);
      await ajouterMembre(base.pool, u.id, f, o);
      return u.id;
    };
    gerant = await membre(ferme, { role: 'gerant' });
    equipier = await membre(ferme, { role: 'equipier' });
    voisin = await membre(autre, { role: 'gerant' });
    invite = await membre(ferme, { etat: 'invite' });
    retire = await membre(ferme, { retire: true });
    chezNous = await peuplerFerme(base.pool, ferme);
    chezElle = await peuplerFerme(base.pool, autre);

    const famille = async (f: string | null) => {
      const id = randomUUID();
      await q(`INSERT INTO famille (id, ferme_id, nom, delai_retour_minimal_ans, delai_retour_conseille_ans) VALUES ($1, $2, 'Asparagacées', 4, 6)`, [id, f]);
      return id;
    };
    const espece = async (f: string | null, fam: string) => {
      const id = randomUUID();
      await q(`INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte) VALUES ($1, $2, $3, 'Asperge', 'legume', true, 'kg')`, [id, f, fam]);
      return id;
    };
    const variete = async (f: string | null, e: string) => {
      const id = randomUUID();
      await q(`INSERT INTO variete (id, ferme_id, espece_id, nom) VALUES ($1, $2, $3, 'Argenteuil')`, [id, f, e]);
      return id;
    };
    const fam = await famille(ferme);
    r.espece = await espece(ferme, fam);
    r.variete = await variete(ferme, r.espece);
    r.especeBib = await espece(null, await famille(null));
    r.varieteAutreEspece = await variete(ferme, await espece(ferme, fam));
    r.especeVoisine = await espece(autre, await famille(autre));
    r.varieteVoisine = await variete(autre, r.especeVoisine);
    const emplacement = async (code: string, sorte: string, supprime: Date | null = null) => {
      const zone = randomUUID();
      const id = randomUUID();
      await q(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, $3, 'plein_champ')`, [zone, ferme, `Asperges ${code}`]);
      await q(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du, supprime_le) VALUES ($1, $2, $3, $4, $5, 30, '2010-01-01', $6)`, [id, ferme, zone, code, sorte, supprime]);
      return id;
    };
    r.rang = await emplacement('R1', 'rang');
    r.planche = await emplacement('P1', 'planche');
    r.supprimee = await emplacement('P9', 'planche', MAINTENANT);
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  it('année seule sur un rang et une planche : écrite, relue avec sa précision, historisée', async () => {
    const { p, occ } = await creer();
    expect(await ligne('plantation', p.id)).toMatchObject({ ferme_id: ferme, date_plantation: '2019-01-01', precision_date: 'annee', nombre_plants: null });
    for (const o of occ) expect(await ligne('occupation', o.id)).toMatchObject({ plantation_id: p.id, serie_id: null, prevu_au: '9999-12-31' });
    expect(await historique(p.id)).toEqual([{ nom_table: 'Plantation', operation: 'creation', auteur_id: gerant }]);
    expect(await historique(occ[0]?.id ?? '')).toEqual([{ nom_table: 'Occupation', operation: 'creation', auteur_id: gerant }]);
  });

  it('date complète, précision absente (= jour), 120 plants, espèce de la bibliothèque, par un équipier', async () => {
    const p = plantation({ espece_id: r.especeBib, variete_id: null, date_plantation: '2022-03-15', nombre_plants: 120, precision_date: undefined });
    expect(await envoyer(equipier, [p, occupation(p, r.rang)])).toEqual({ statut: 200, refus: [] });
    expect(await ligne('plantation', p.id)).toMatchObject({ precision_date: 'jour', date_plantation: '2022-03-15', nombre_plants: 120 });
  });

  it('une planche déjà prise par une série : acceptée (le conflit se signale, comme pour une série)', async () => {
    const p = plantation();
    expect(await envoyer(gerant, [p, occupation(p, chezNous.emplacement)])).toEqual({ statut: 200, refus: [] });
  });

  it.each<[string, () => Record<string, unknown>]>([
    ['espèce d’une autre ferme', () => ({ espece_id: r.especeVoisine, variete_id: null })],
    ['variété d’une autre ferme', () => ({ variete_id: r.varieteVoisine })],
    ['variété d’une autre espèce', () => ({ variete_id: r.varieteAutreEspece })],
    ['espèce inconnue', () => ({ espece_id: randomUUID(), variete_id: null })],
    ['précision inconnue', () => ({ precision_date: 'mois' })],
    ['année qui n’est pas au 1er janvier', () => ({ date_plantation: '2019-03-15' })],
    ['date impossible', () => ({ date_plantation: '2019-02-30', precision_date: 'jour' })],
    ['date absente', () => ({ date_plantation: null })],
    ['zéro plant', () => ({ nombre_plants: 0 })],
    ['demi-plant', () => ({ nombre_plants: 1.5 })],
    ['arrachage avant la plantation', () => ({ date_arrachage: '2018-12-31' })],
  ])('refusée, lot entier : %s', async (_nom, d) => {
    const avant = await etat();
    const p = plantation(d());
    const res = await envoyer(gerant, [p, occupation(p, r.rang)]);
    expect(res.statut).toBe(200);
    expect(res.refus.map((x) => [x.table, x.motif])).toEqual(expect.arrayContaining([['plantation', 'ecriture_invalide']]));
    expect(res.refus).toHaveLength(2);
    expect(await etat()).toBe(avant);
  });

  it.each<[string, () => [string, Record<string, unknown>]]>([
    ['planche d’une autre ferme', () => [chezElle.emplacement, {}]],
    ['planche supprimée', () => [r.supprimee, {}]],
    ['planche inconnue', () => [randomUUID(), {}]],
    ['série ET plantation', () => [r.rang, { serie_id: chezNous.serie }]],
    ['début autre que la plantation', () => [r.rang, { prevu_du: '2020-01-01', reel_du: '2020-01-01' }]],
    ['longueur négative', () => [r.rang, { longueur_m: -1 }]],
  ])('occupation refusée, rien n’est écrit : %s', async (_nom, cas) => {
    const avant = await etat();
    const p = plantation();
    const [emplacement, d] = cas();
    const res = await envoyer(gerant, [p, occupation(p, emplacement, d)]);
    expect(res.refus.map((x) => x.table).toSorted()).toEqual(['occupation', 'plantation']);
    expect(await etat()).toBe(avant);
  });

  it('une occupation ne désigne jamais la plantation d’une autre ferme', async () => {
    const chezLui = (await lignes('plantation', autre))[0];
    const avant = await etat();
    const faux: Ecriture = { op: 'PUT', table: 'plantation', id: String(chezLui?.id), donnees: { ferme_id: ferme, date_plantation: '2019-03-15' } };
    const res = await envoyer(gerant, [occupation(faux, r.rang)]);
    expect(res.refus.map((x) => x.motif)).toEqual(['ecriture_invalide']);
    expect(await etat()).toBe(avant);
  });

  it('non-membre, invité, membre retiré : « ferme_interdite », rien d’écrit', async () => {
    for (const qui of [voisin, invite, retire]) {
      const avant = await etat();
      const p = plantation();
      const res = await envoyer(qui, [p, occupation(p, r.rang)]);
      expect(res.refus.map((x) => x.motif)).toContain('ferme_interdite');
      expect(res.refus).toHaveLength(2);
      expect(await etat()).toBe(avant);
    }
  });

  it('la voisine ne modifie ni ne supprime notre plantation, ni n’y plante chez elle', async () => {
    const { p, occ } = await creer();
    const avant = await etat();
    for (const e of [patch(p, { date_plantation: '2000-01-01' }), patch(p, { supprime_le: MAINTENANT.toISOString() }), patch(occ[0] ?? p, { reel_au: '2026-12-01' })]) {
      expect((await envoyer(voisin, [e])).refus.map((x) => x.motif)).toEqual(['ecriture_invalide']);
    }
    const chezElleSurNotre = occupation({ ...p, donnees: { ...p.donnees, ferme_id: autre } }, chezElle.emplacement);
    expect((await envoyer(voisin, [chezElleSurNotre])).refus.map((x) => x.motif)).toEqual(['ecriture_invalide']);
    expect(await etat()).toBe(avant);
  });

  it('fin réelle sans début : refusée, à la création comme à la modification (T157 ne l’ignore que pour une série)', async () => {
    const p = plantation();
    expect((await envoyer(gerant, [p, occupation(p, r.rang, { reel_du: null, reel_au: '2026-12-01' })])).refus.length).toBeGreaterThan(0);
    expect(await ligne('plantation', p.id)).toBeUndefined();
    const { occ } = await creer();
    const avant = await etat();
    expect((await envoyer(gerant, [patch(occ[0] ?? p, { reel_du: null, reel_au: '2026-12-01' })])).refus.map((x) => x.motif)).toEqual(['ecriture_invalide']);
    expect(await etat()).toBe(avant);
  });

  it('envoi en double : ni doublon ni historique en plus', async () => {
    const { p, occ } = await creer();
    const avant = await etat();
    expect(await envoyer(gerant, [p, ...occ])).toEqual({ statut: 200, refus: [] });
    expect(await etat()).toBe(avant);
    expect(await historique(p.id)).toHaveLength(1);
  });

  it('annulation : suppression douce de la plantation et de ses occupations, puis rétablissement', async () => {
    const { p, occ } = await creer();
    const seule = await envoyer(gerant, [patch(p, { supprime_le: MAINTENANT.toISOString() })]);
    expect(seule.refus.map((x) => x.motif)).toEqual(['ecriture_invalide']);
    const tout = [p, ...occ].map((e) => patch(e, { supprime_le: MAINTENANT.toISOString() }));
    expect(await envoyer(gerant, tout)).toEqual({ statut: 200, refus: [] });
    expect((await ligne('plantation', p.id))?.supprime_le).not.toBeNull();
    expect((await historique(p.id)).map((h) => h.operation)).toEqual(['creation', 'suppression']);
    expect(await envoyer(gerant, [p, ...occ].map((e) => patch(e, { supprime_le: null })))).toEqual({ statut: 200, refus: [] });
    expect((await ligne('plantation', p.id))?.supprime_le).toBeNull();
  });

  it('arrachage : une date, rien n’est effacé', async () => {
    const { p, occ } = await creer();
    const res = await envoyer(gerant, [patch(p, { date_arrachage: '2026-12-01' }), ...occ.map((o) => patch(o, { reel_au: '2026-12-01' }))]);
    expect(res).toEqual({ statut: 200, refus: [] });
    expect(await ligne('plantation', p.id)).toMatchObject({ date_plantation: '2019-01-01', precision_date: 'annee', date_arrachage: '2026-12-01', supprime_le: null });
    for (const o of occ) expect(await ligne('occupation', o.id)).toMatchObject({ reel_du: '2019-01-01', reel_au: '2026-12-01', supprime_le: null });
  });

  it('plantation sans aucune planche : refusée (200, la file avance), rien n’est écrit ; l’envoi suivant passe', async () => {
    const avant = await etat();
    const res = await envoyer(gerant, [plantation()]);
    expect([res.statut, res.refus.map((x) => [x.table, x.motif])]).toEqual([200, [['plantation', 'ecriture_invalide']]]);
    expect(await etat()).toBe(avant);
    await creer();
  });

  it('DELETE refusé, rien ne bouge', async () => {
    const { p, occ } = await creer();
    const avant = await etat();
    for (const e of [p, occ[0] ?? p]) {
      const res = await envoyer(gerant, [{ op: 'DELETE', table: e.table, id: e.id }]);
      expect(res.refus).toHaveLength(1);
      expect(['table_interdite', 'ajout_seul']).toContain(res.refus[0]?.motif);
    }
    expect(await etat()).toBe(avant);
  });
});
