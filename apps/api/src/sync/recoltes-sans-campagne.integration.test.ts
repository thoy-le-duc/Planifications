/**
 * Tests d'acceptation T178 (critique), points 1, 2 et 5 sur le serveur, contre un vrai Postgres
 * (DATABASE_URL). Les cas des points 1 et 2 sont ceux du téléphone
 * (packages/core/src/plantation/test/cas-recoltes-sans-campagne.ts).
 *
 * Contrat : une pérenne avec une récolte en vigueur (avec ou sans campagne) ne se supprime pas, quel que
 * soit l'ordre des écritures du lot ; une récolte envoyée après la suppression est quand même écrite.
 * Saisie refusée d'une récolte sans série ni campagne : `saisie_culture` est la pérenne de ses planches à
 * sa date, dans la ferme de l'événement ; deux espèces : « culture non reconnue ».
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CAS_DE_DATE, CAS_DE_SUPPRESSION, type Situation } from '../../../../packages/core/src/plantation/test/cas-recoltes-sans-campagne.ts';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type ExpediteurCourriel, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, peuplerFerme, type BaseJetable, type LignesDeFerme } from './test/base-jetable.ts';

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

decrireAvecBase('T178')('T178 : récoltes de pérennes sans campagne, sur le serveur', { timeout: 30_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;
  let app: ReturnType<typeof creerApp>;
  let horloge = MAINTENANT.getTime();
  let seconde = 0;
  let ferme = '';
  let autre = '';
  let gerant = '';
  let voisin = '';
  let chezNous: LignesDeFerme;
  const r = { asperge: '', fraise: '', especeVoisine: '', blanche: '', verte: '' };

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
    const p: Ecriture = { op: 'PUT', table: 'plantation', id: randomUUID(), donnees: { ferme_id: ferme, espece_id: especeId, variete_id: d.varieteId ?? null, date_plantation: du, precision_date: d.precision ?? (du.endsWith('-01-01') ? 'annee' : 'jour'), nombre_plants: null, date_arrachage: au } };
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
  async function situer(s: Situation) {
    const planches = { A: await planche(), B: await planche(), C: await planche() };
    const { p, occ } = await planter(r.asperge, [planches.A, planches.B], { au: s.arracheeLe ?? null });
    if (s.partagee === true) await planter(r.fraise, [planches.A]);
    for (const x of s.recoltes) {
      const sur = [planches[x.planche]];
      if (x.autreFerme === true) {
        // Un téléphone ne désigne pas la planche d'une autre ferme : écrite droit en base, pour la défense.
        const e = recolte(x.date, sur, { ferme_id: autre, auteur_id: voisin }).donnees;
        await q(
          `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, emplacement_ids, detail) VALUES ($1, $2, 'recolte', $3, $4, $5, 'tap', $6, $7)`,
          [randomUUID(), autre, x.date, e.horodatage, voisin, sur, e.detail],
        );
        continue;
      }
      const origine = recolte(x.date, sur, x.serie === true ? { serie_id: chezNous.serie } : {});
      await accepte([origine]);
      if (x.annulee === true) await accepte([recolte(x.date, sur, { remplace_sorte: 'annulation', remplace_evenement_id: origine.id })]);
      if (x.corrigeeAu !== undefined) await accepte([recolte(x.corrigeeAu, sur, { remplace_sorte: 'correction', remplace_evenement_id: origine.id })]);
    }
    return { p, occ, planches };
  }

  const patch = (e: Ecriture, donnees: Record<string, unknown>): Ecriture => ({ op: 'PATCH', table: e.table, id: e.id, donnees });
  const suppression = (p: Ecriture, occ: readonly Ecriture[]) => [p, ...occ].map((e) => patch(e, { supprime_le: '2026-12-26T07:59:00.000Z' }));
  const corriger = (p: Ecriture, occ: readonly Ecriture[], date: string, precision: string) => [patch(p, { date_plantation: date, precision_date: precision }), ...occ.map((o) => patch(o, { prevu_du: date, reel_du: date }))];
  const actives = async (p: Ecriture, occ: readonly Ecriture[]) => Promise.all([p, ...occ].map(async (e) => (await ligne(e.table, e.id))?.supprime_le === null));

  beforeAll(async () => {
    base = await creerBaseJetable('t178_recoltes');
    cles = { active: await genererCleSignature('cle-t178'), precedentes: [] };
    app = creerApp({ db: drizzle(base.pool), expediteur: muet, cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant: () => new Date(horloge++), envoisMaxParMinute: 1_000_000 });
    ferme = await creerFerme(base.pool);
    autre = await creerFerme(base.pool, 'Ferme voisine');
    gerant = (await creerUtilisateur(base.pool)).id;
    voisin = (await creerUtilisateur(base.pool)).id;
    await ajouterMembre(base.pool, gerant, ferme, { role: 'gerant' });
    await ajouterMembre(base.pool, voisin, autre, { role: 'gerant' });
    chezNous = await peuplerFerme(base.pool, ferme);
    await peuplerFerme(base.pool, autre);
    const espece = async (f: string, nom: string) => {
      const famille = randomUUID();
      const id = randomUUID();
      await q(`INSERT INTO famille (id, ferme_id, nom, delai_retour_minimal_ans, delai_retour_conseille_ans) VALUES ($1, $2, $3, 4, 6)`, [famille, f, `Famille ${nom}`]);
      await q(`INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte) VALUES ($1, $2, $3, $4, 'legume', true, 'kg')`, [id, f, famille, nom]);
      return id;
    };
    const variete = async (nom: string) => {
      const id = randomUUID();
      await q(`INSERT INTO variete (id, ferme_id, espece_id, nom) VALUES ($1, $2, $3, $4)`, [id, ferme, r.asperge, nom]);
      return id;
    };
    r.asperge = await espece(ferme, 'Asperge');
    r.fraise = await espece(ferme, 'Fraise');
    r.especeVoisine = await espece(autre, 'Pivoine du voisin');
    r.blanche = await variete('Argenteuil');
    r.verte = await variete('Grolim');
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  describe('point 1 : la date de plantation ne passe pas après une récolte sans campagne', () => {
    it.each(CAS_DE_DATE)('$nom', async (cas) => {
      const { p, occ } = await situer(cas);
      const refus = await envoyer(gerant, corriger(p, occ, cas.nouvelleDate, cas.precision));
      expect(refus.length === 0, JSON.stringify(refus)).toBe(cas.acceptee);
      expect((await ligne('plantation', p.id))?.date_plantation).toBe(cas.acceptee ? cas.nouvelleDate : '2019-01-01');
    });

    it('récoltes présentes, arrachage noté sans toucher la date : accepté', async () => {
      const { p, occ } = await situer({ nom: '', recoltes: [{ date: '2020-04-10', planche: 'A' }] });
      await accepte([patch(p, { date_arrachage: '2026-12-01' }), ...occ.map((o) => patch(o, { reel_au: '2026-12-01' }))]);
    });
  });

  describe('point 2 : une pérenne déjà récoltée ne se supprime pas', () => {
    it.each(CAS_DE_SUPPRESSION)('$nom', async (cas) => {
      const { p, occ } = await situer(cas);
      const refus = await envoyer(gerant, suppression(p, occ));
      expect(refus.length === 0, JSON.stringify(refus)).toBe(cas.supprimable);
      expect(await actives(p, occ)).toEqual(Array(3).fill(!cas.supprimable));
    });

    it('un lot qui retire les planches d’abord ne contourne pas le refus', async () => {
      const { p, occ } = await situer({ nom: '', recoltes: [{ date: '2020-04-10', planche: 'A' }] });
      expect(await envoyer(gerant, [...suppression(p, occ)].reverse())).not.toEqual([]);
      expect(await actives(p, occ)).toEqual([true, true, true]);
    });

    it('deux téléphones : la récolte arrive avant la suppression, celle-ci est refusée', async () => {
      const { p, occ, planches } = await situer({ nom: '', recoltes: [] });
      const note = recolte('2026-12-20', [planches.A]);
      await accepte([note]);
      expect(await envoyer(gerant, suppression(p, occ))).not.toEqual([]);
      expect(await actives(p, occ)).toEqual([true, true, true]);
      expect(await ligne('evenement', note.id)).toBeDefined();
    });

    it('deux téléphones : la récolte arrive après la suppression, elle est écrite ; le renvoi de la suppression passe', async () => {
      const { p, occ, planches } = await situer({ nom: '', recoltes: [] });
      await accepte(suppression(p, occ));
      const note = recolte('2026-12-20', [planches.A]);
      await accepte([note]);
      expect((await q(`SELECT 1 FROM evenements_en_vigueur WHERE id = $1`, [note.id])).rows).toHaveLength(1);
      // Réponse perdue : l'ancien téléphone renvoie son lot, sans effet ni refus.
      await accepte(suppression(p, occ));
    });
  });

  describe('point 5 : la culture dans la saisie refusée', () => {
    /** Une récolte refusée (unité inconnue), et la culture de son résumé. */
    async function cultureResumee(date: string, planches: readonly string[], plus: Record<string, unknown> = {}): Promise<string | null> {
      const e = recolte(date, planches, { detail: JSON.stringify({ quantite: 4, unite: 'tonne', categorie: null }), ...plus });
      expect((await envoyer(gerant, [e])).map((x) => x.id)).toContain(e.id);
      const l = (await q(`SELECT saisie_culture FROM refus_synchro WHERE ligne_id = $1`, [e.id])).rows;
      expect(l).toHaveLength(1);
      return l[0]?.saisie_culture as string | null;
    }

    it('une récolte par ses seules planches : espèce et variété', async () => {
      const p1 = await planche();
      await planter(r.asperge, [p1], { varieteId: r.blanche });
      expect(await cultureResumee('2026-12-20', [p1])).toBe('Asperge Argenteuil');
    });

    it('deux variétés de la même espèce : l’espèce seule', async () => {
      const [p1, p2] = [await planche(), await planche()];
      await planter(r.asperge, [p1], { varieteId: r.blanche });
      await planter(r.asperge, [p2], { varieteId: r.verte });
      expect(await cultureResumee('2026-12-20', [p1, p2])).toBe('Asperge');
    });

    it('arrachée puis replantée : le nom à la date de la récolte', async () => {
      const p1 = await planche();
      await planter(r.asperge, [p1], { au: '2026-06-01' });
      await planter(r.fraise, [p1], { du: '2026-07-01' });
      expect(await cultureResumee('2026-05-20', [p1])).toBe('Asperge');
      expect(await cultureResumee('2026-12-20', [p1])).toBe('Fraise');
    });

    it('deux espèces ce jour-là : « culture non reconnue »', async () => {
      const p1 = await planche();
      await planter(r.asperge, [p1], { au: '2026-06-01' });
      await planter(r.fraise, [p1], { du: '2026-06-01' });
      expect(await cultureResumee('2026-06-01', [p1])).toMatch(/^culture non reconnue$/i);
    });

    it('jamais la culture d’une autre ferme, même si sa planche est désignée', async () => {
      const chezElle = await planche(autre);
      const plantation = randomUUID();
      await q(`INSERT INTO plantation (id, ferme_id, espece_id, date_plantation) VALUES ($1, $2, $3, '2019-01-01')`, [plantation, autre, r.especeVoisine]);
      await q(`INSERT INTO occupation (id, ferme_id, emplacement_id, plantation_id, longueur_m, prevu_du, prevu_au, reel_du) VALUES ($1, $2, $3, $4, 30, '2019-01-01', '9999-12-31', '2019-01-01')`, [randomUUID(), autre, chezElle, plantation]);
      expect((await cultureResumee('2026-12-20', [chezElle])) ?? '').not.toMatch(/pivoine/i);
      // Événement déclaré chez la voisine, dont le gérant n'est pas membre.
      expect(await cultureResumee('2026-12-20', [chezElle], { ferme_id: autre })).toBeNull();
      // La nôtre reste nommée : la planche étrangère ne brouille rien et ne dit rien.
      const p1 = await planche();
      await planter(r.asperge, [p1]);
      expect(await cultureResumee('2026-12-20', [p1, chezElle])).toBe('Asperge');
    });
  });
});
