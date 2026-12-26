/**
 * T178 — la règle du chef, sur le serveur (vrai Postgres, DATABASE_URL), jugée en fin de lot : après le lot,
 * chaque récolte a encore une culture. Cas communs avec le téléphone :
 * packages/core/src/plantation/test/cas-recoltes-decisions.ts.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { DATES_DECIDEES, SUPPRESSIONS_DECIDEES, type SituationDecidee } from '../../../../packages/core/src/plantation/test/cas-recoltes-decisions.ts';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type ExpediteurCourriel, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from './test/base-jetable.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-12-26T08:00:00Z');
const muet: ExpediteurCourriel = { envoyer: () => Promise.resolve() };

interface Ecriture {
  readonly op: 'PUT' | 'PATCH';
  readonly table: 'plantation' | 'occupation' | 'evenement';
  readonly id: string;
  readonly donnees: Record<string, unknown>;
}

decrireAvecBase('T178')('T178 : décisions sur les récoltes sans campagne, sur le serveur', { timeout: 30_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;
  let app: ReturnType<typeof creerApp>;
  let horloge = MAINTENANT.getTime();
  let seconde = 0;
  let ferme = '';
  let gerant = '';
  const r = { asperge: '', fraise: '' };

  const q = (sql: string, p: readonly unknown[] = []) => base.pool.query<Record<string, unknown>>(sql, [...p]);
  const ligne = async (table: string, id: string) => (await q(`SELECT to_jsonb(t) AS l FROM ${table} t WHERE id = $1`, [id])).rows[0]?.l as Record<string, unknown> | undefined;

  async function envoyer(qui: string, ecritures: readonly Ecriture[]) {
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, qui, MAINTENANT);
    const res = await app.request('/sync/upload', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` }, body: JSON.stringify({ ecritures }) });
    expect(res.status, 'un refus n’est jamais un 500').toBe(200);
    return ((await res.json()) as { refus: readonly { readonly id: string; readonly motif: string }[] }).refus;
  }
  const accepte = async (ecritures: readonly Ecriture[], qui = gerant) => {
    expect(await envoyer(qui, ecritures)).toEqual([]);
  };

  /** Une planche neuve : les récoltes d'un cas ne débordent pas sur le suivant. */
  async function planche(fermeId = ferme): Promise<string> {
    const zone = randomUUID();
    const id = randomUUID();
    await q(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, $3, 'plein_champ')`, [zone, fermeId, `Zone ${zone}`]);
    await q(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du) VALUES ($1, $2, $3, $4, 'planche', 30, '2010-01-01')`, [id, fermeId, zone, `P-${id.slice(0, 8)}`]);
    return id;
  }

  async function planter(especeId: string, planches: readonly string[], d: { du?: string; au?: string | null; varieteId?: string | null; precision?: string } = {}) {
    const du = d.du ?? '2019-01-01';
    const au = d.au ?? null;
    const p: Ecriture = { op: 'PUT', table: 'plantation', id: randomUUID(), donnees: { ferme_id: ferme, espece_id: especeId, variete_id: null, date_plantation: du, precision_date: d.precision ?? (du.endsWith('-01-01') ? 'annee' : 'jour'), nombre_plants: null, date_arrachage: au } };
    const occ: Ecriture[] = planches.map((emplacement) => ({ op: 'PUT', table: 'occupation', id: randomUUID(), donnees: { ferme_id: ferme, emplacement_id: emplacement, serie_id: null, plantation_id: p.id, evenement_id: null, longueur_m: 30, nombre_places: null, position_m: null, prevu_du: du, prevu_au: '9999-12-31', reel_du: du, reel_au: au } }));
    await accepte([p, ...occ]);
    return { p, occ };
  }

  function recolte(date: string, planches: readonly string[], plus: Record<string, unknown> = {}): Ecriture {
    seconde += 1;
    return {
      op: 'PUT',
      table: 'evenement',
      id: randomUUID(),
      donnees: { ferme_id: ferme, type: 'recolte', date, horodatage: new Date(MAINTENANT.getTime() - 3_600_000 + seconde * 1000).toISOString(), auteur_id: gerant, source: 'tap', serie_id: null, campagne_id: null, emplacement_ids: JSON.stringify(planches), note: null, photos: '[]', remplace_sorte: null, remplace_evenement_id: null, detail: JSON.stringify({ quantite: 30, unite: 'kg', categorie: null }), ...plus },
    };
  }

  /** La plantation éprouvée et ses récoltes, comme au téléphone. */
  async function situer(s: SituationDecidee) {
    const planches = { A: await planche(), B: await planche(), C: await planche() };
    if (s.fraises !== undefined) await planter(r.fraise, [planches.A], s.fraises);
    const { p, occ } = await planter(r.asperge, [planches.A, planches.B], s.plantee === undefined ? {} : { du: s.plantee });
    const notees: Ecriture[] = [];
    for (const x of s.recoltes) {
      const origine = recolte(x.date, s.aussiSurB === true ? [planches[x.planche], planches.B] : [planches[x.planche]]);
      notees.push(origine);
      await accepte([origine]);
      if (s.deplaceeSurC === true) await accepte([recolte(x.date, [planches.C], { remplace_sorte: 'correction', remplace_evenement_id: origine.id })]);
    }
    return { p, occ, planches, notees };
  }

  const patch = (e: Ecriture, donnees: Record<string, unknown>): Ecriture => ({ op: 'PATCH', table: e.table, id: e.id, donnees });
  const suppression = (p: Ecriture, occ: readonly Ecriture[]) => [p, ...occ].map((e) => patch(e, { supprime_le: '2026-12-26T07:59:00.000Z' }));
  const corriger = (p: Ecriture, occ: readonly Ecriture[], date: string, precision: string) => [patch(p, { date_plantation: date, precision_date: precision }), ...occ.map((o) => patch(o, { prevu_du: date, reel_du: date }))];
  const actives = async (p: Ecriture, occ: readonly Ecriture[]) => Promise.all([p, ...occ].map(async (e) => (await ligne(e.table, e.id))?.supprime_le === null));

  beforeAll(async () => {
    base = await creerBaseJetable('t178_decisions');
    cles = { active: await genererCleSignature('cle-t178-decisions'), precedentes: [] };
    app = creerApp({ db: drizzle(base.pool), expediteur: muet, cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant: () => new Date(horloge++), envoisMaxParMinute: 1_000_000 });
    ferme = await creerFerme(base.pool);
    gerant = (await creerUtilisateur(base.pool)).id;
    await ajouterMembre(base.pool, gerant, ferme, { role: 'gerant' });
    
    const espece = async (f: string, nom: string) => {
      const famille = randomUUID();
      const id = randomUUID();
      await q(`INSERT INTO famille (id, ferme_id, nom, delai_retour_minimal_ans, delai_retour_conseille_ans) VALUES ($1, $2, $3, 4, 6)`, [famille, f, `Famille ${nom}`]);
      await q(`INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte) VALUES ($1, $2, $3, $4, 'legume', true, 'kg')`, [id, f, famille, nom]);
      return id;
    };
    r.asperge = await espece(ferme, 'Asperge');
    r.fraise = await espece(ferme, 'Fraise');
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  it.each(DATES_DECIDEES)('date : $nom', async (cas) => {
    const { p, occ } = await situer(cas);
    const refus = await envoyer(gerant, corriger(p, occ, cas.nouvelleDate, cas.precision));
    expect(refus.length === 0, JSON.stringify(refus)).toBe(cas.acceptee);
    expect((await ligne('plantation', p.id))?.date_plantation).toBe(cas.acceptee ? cas.nouvelleDate : '2019-01-01');
  });

  it('date : l’ordre du téléphone, planches d’abord, ne contourne pas le refus', async () => {
    const { p, occ } = await situer({ nom: '', recoltes: [{ date: '2020-04-10', planche: 'A' }] });
    expect(await envoyer(gerant, [...corriger(p, occ, '2021-01-01', 'annee')].reverse())).not.toEqual([]);
    expect((await ligne('plantation', p.id))?.date_plantation).toBe('2019-01-01');
  });

  it.each(SUPPRESSIONS_DECIDEES)('suppression : $nom', async (cas) => {
    const { p, occ } = await situer(cas);
    const refus = await envoyer(gerant, suppression(p, occ));
    expect(refus.length === 0, JSON.stringify(refus)).toBe(cas.supprimable);
    expect(await actives(p, occ)).toEqual(Array(3).fill(!cas.supprimable));
    if (cas.supprimable) return;
    const { message } = (await q(`SELECT message FROM refus_synchro WHERE ligne_id = $1`, [p.id])).rows[0] as { message: string };
    expect(message).toMatch(/récolte du 10\/05\/2020 n’aurait plus de culture/);
    expect(message, 'une issue, pas coupée').toMatch(/arrachez la plantation, ou notez d’abord la culture qui était là/);
  });

  it('deux voisines : ensemble, refusées ; l’une puis l’autre, la seconde seule est refusée', async () => {
    const { p, occ, planches } = await situer({ nom: '', recoltes: [{ date: '2020-05-10', planche: 'A' }] });
    const voisine = await planter(r.fraise, [planches.A]);
    expect(await envoyer(gerant, [...suppression(p, occ), ...suppression(voisine.p, voisine.occ)])).not.toEqual([]);
    expect(await actives(p, occ)).toEqual([true, true, true]);
    expect(await actives(voisine.p, voisine.occ)).toEqual([true, true]);
    await accepte(suppression(p, occ));
    expect(await envoyer(gerant, suppression(voisine.p, voisine.occ))).not.toEqual([]);
    expect(await actives(voisine.p, voisine.occ)).toEqual([true, true]);
  });

  it('une voisine supprimée avant, ou d’une autre ferme, ne garde rien', async () => {
    const { p, occ, planches } = await situer({ nom: '', recoltes: [] });
    const voisine = await planter(r.fraise, [planches.A]);
    await accepte(suppression(voisine.p, voisine.occ));
    const autre = await creerFerme(base.pool, 'Ferme voisine');
    const etrangere = randomUUID();
    await q(`INSERT INTO plantation (id, ferme_id, espece_id, date_plantation) VALUES ($1, $2, $3, '2015-01-01')`, [etrangere, autre, r.fraise]);
    await q(`INSERT INTO occupation (id, ferme_id, emplacement_id, plantation_id, longueur_m, prevu_du, prevu_au, reel_du) VALUES ($1, $2, $3, $4, 30, '2015-01-01', '9999-12-31', '2015-01-01')`, [randomUUID(), autre, planches.A, etrangere]);
    await accepte([recolte('2020-05-10', [planches.A])]);
    expect(await envoyer(gerant, suppression(p, occ))).not.toEqual([]);
    expect(await actives(p, occ)).toEqual([true, true, true]);
  });

  it('c : « Arracher une partie » emporte une planche récoltée : la copie ne se supprime pas ; annuler l’arrachage, si', async () => {
    const { p, occ } = await situer({ nom: '', recoltes: [{ date: '2020-05-10', planche: 'A' }] });
    const [o] = occ;
    if (o === undefined) throw new Error('occupation absente');
    const copie: Ecriture = { op: 'PUT', table: 'plantation', id: randomUUID(), donnees: { ...p.donnees, date_arrachage: '2026-10-01' } };
    await accepte([copie, patch(o, { plantation_id: copie.id, reel_au: '2026-10-01' })]);
    expect(await envoyer(gerant, suppression(copie, [o]))).not.toEqual([]);
    expect(await actives(copie, [o])).toEqual([true, true]);
    await accepte([patch(o, { plantation_id: p.id, reel_au: null }), patch(copie, { supprime_le: '2026-12-26T07:59:00.000Z' })]);
    expect(await actives(copie, [o])).toEqual([false, true]);
  });

  it('e : un ancien téléphone date l’arrachage avant une récolte : accepté comme avant', async () => {
    const { p, occ } = await situer({ nom: '', recoltes: [{ date: '2020-05-10', planche: 'A' }] });
    await accepte([patch(p, { date_arrachage: '2020-04-01' }), ...occ.map((o) => patch(o, { reel_au: '2020-04-01' }))]);
  });

  it.each(['avant', 'après'])('la récolte annulée dans le même lot, %s la suppression : acceptée', async (place) => {
    const { p, occ, planches, notees } = await situer({ nom: '', recoltes: [{ date: '2020-04-10', planche: 'A' }] });
    const annulation = recolte('2020-04-10', [planches.A], { remplace_sorte: 'annulation', remplace_evenement_id: notees[0]?.id });
    await accepte(place === 'avant' ? [annulation, ...suppression(p, occ)] : [...suppression(p, occ), annulation]);
    expect(await actives(p, occ)).toEqual([false, false, false]);
  });

  it('une suppression refusée ne bloque pas la file : le lot suivant passe', async () => {
    const { p, occ, planches } = await situer({ nom: '', recoltes: [{ date: '2020-04-10', planche: 'A' }] });
    expect(await envoyer(gerant, suppression(p, occ))).not.toEqual([]);
    const suivante = recolte('2026-12-20', [planches.B]);
    await accepte([suivante]);
    expect(await ligne('evenement', suivante.id)).toBeDefined();
  });
});
