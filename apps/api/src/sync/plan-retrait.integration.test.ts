/**
 * Tests d'acceptation T97 (synchro) — contre un vrai Postgres, même amorçage que plan-chemins-retrait.integration.test.ts.
 *
 * Retirer un bâtiment ou vider le plan, c'est UN lot de suppressions douces (PATCH { supprime_le }) dans l'ordre du cœur
 * (packages/core/src/placement/retrait.test.ts) : lieux de rangement, planches, bâtiments, zones (sous-zones avant leur parente), chemins, points du plan.
 *
 * 1. Le serveur accepte ce lot, d'un bloc ; il accepte aussi l'annulation (supprime_le remis à null, dans l'ordre inverse).
 * 2. Un lot qui retire une zone avant ses planches (ou avant son bâtiment) est refusé en entier : l'ordre du cœur est nécessaire.
 * 3. Isolement entre fermes : le gérant d'une ferme ne retire aucune ligne d'une autre ferme (bâtiment, zone, planche, chemin, point, lieu), seul ou mêlé
 *    à un lot valide (le lot est alors refusé en entier) ; les lignes de l'autre ferme ne changent pas.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type ExpediteurCourriel, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from './test/base-jetable.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-10-22T06:00:00Z');
const SUPPRIME_LE = '2026-10-22T07:00:00.000Z';
const expediteurMuet: ExpediteurCourriel = { envoyer: () => Promise.resolve() };
let horloge = MAINTENANT.getTime();
const maintenant = (): Date => new Date(horloge++);

type Table = 'lieu_rangement' | 'emplacement' | 'batiment' | 'zone' | 'chemin' | 'point_plan';
interface Ecriture {
  readonly op: 'PATCH';
  readonly table: Table;
  readonly id: string;
  readonly donnees: Record<string, unknown>;
}
interface Reponse {
  readonly status: number;
  readonly refus: readonly { id: string; motif: string }[];
}
interface Plan {
  readonly batiment: string;
  readonly zone: string;
  readonly sousZones: readonly [string, string];
  readonly planches: readonly [string, string, string];
  /** Une gouttière (fraises hors-sol), dans la première sous-zone. */
  readonly gouttiere: string;
  readonly lieu: string;
  readonly chemin: string;
  readonly point: string;
}

decrireAvecBase('T97')('T97 : retrait du plan par la synchro, et isolement entre fermes', { timeout: 30_000 }, () => {
  let base: BaseJetable;
  let app: ReturnType<typeof creerApp>;
  let jeton: string;
  let ferme: string;
  let autre: string;

  beforeAll(async () => {
    base = await creerBaseJetable('t97_retrait');
    const cles: TrousseauCles = { active: await genererCleSignature('cle-t97'), precedentes: [] };
    app = creerApp({ db: drizzle(base.pool), expediteur: expediteurMuet, cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant, envoisMaxParMinute: 1_000_000 });
    ferme = await creerFerme(base.pool, 'Jardins de Garonne');
    autre = await creerFerme(base.pool, 'Ferme voisine');
    const g = await creerUtilisateur(base.pool);
    await ajouterMembre(base.pool, g.id, ferme, { role: 'gerant' });
    jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, g.id, MAINTENANT);
    for (const f of [ferme, autre]) await base.pool.query(`UPDATE ferme SET origine_plan = $2::jsonb WHERE id = $1`, [f, JSON.stringify({ latitude: 44, longitude: 1.5 })]);
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  const sql = async (texte: string, valeurs: readonly unknown[] = []): Promise<void> => {
    await base.pool.query(texte, [...valeurs]);
  };
  async function lot(ecritures: readonly Ecriture[]): Promise<Reponse> {
    const res = await app.request('/sync/upload', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` },
      body: JSON.stringify({ ecritures }),
    });
    const corps = res.status === 200 ? ((await res.json()) as { refus: { id: string; motif: string }[] }) : { refus: [] };
    return { status: res.status, refus: corps.refus };
  }
  const colonne = async (table: string, id: string): Promise<unknown> => (await base.pool.query<{ supprime_le: unknown }>(`SELECT supprime_le FROM ${table} WHERE id = $1`, [id])).rows[0]?.supprime_le;
  const retire = (table: Table, id: string, valeur: string | null = SUPPRIME_LE): Ecriture => ({ op: 'PATCH', table, id, donnees: { supprime_le: valeur } });

  /** Une serre (bâtiment, lieu de rangement sans outil, zone abritée, 2 sous-zones, 3 planches), un chemin et un point du plan, dans la ferme `f`. */
  async function planDe(f: string): Promise<Plan> {
    const p: Plan = { batiment: randomUUID(), zone: randomUUID(), sousZones: [randomUUID(), randomUUID()], planches: [randomUUID(), randomUUID(), randomUUID()], lieu: randomUUID(), chemin: randomUUID(), point: randomUUID(), gouttiere: randomUUID() };
    await sql(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, $3, 'serre')`, [p.zone, f, `Serre ${p.zone.slice(0, 6)}`]);
    for (const [i, z] of p.sousZones.entries()) {
      await sql(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri) VALUES ($1, $2, $3, $4, 'serre')`, [z, f, `Bande ${String(i + 1)} ${z.slice(0, 6)}`, p.zone]);
    }
    for (const [i, e] of p.planches.entries()) {
      await sql(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, largeur_m, actif_du) VALUES ($1, $2, $3, $4, 'planche', 30, 0.75, '2026-01-01')`, [e, f, p.sousZones[i % 2], `P${String(i + 1)}`]);
    }
    await sql(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, nombre_places, nombre_pains, actif_du) VALUES ($1, $2, $3, 'G1', 'gouttiere', 12, 48, 96, '2026-01-01')`, [p.gouttiere, f, p.sousZones[0]]);
    await sql(`INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id) VALUES ($1, $2, $3, 'serre_tunnel', 40, 10, 4, 0, 0, 0, $4)`, [p.batiment, f, `Serre ${p.batiment.slice(0, 6)}`, p.zone]);
    await sql(`INSERT INTO lieu_rangement (id, ferme_id, batiment_id) VALUES ($1, $2, $3)`, [p.lieu, f, p.batiment]);
    await sql(`INSERT INTO chemin (id, ferme_id, nom, points, largeur_m) VALUES ($1, $2, 'Allée', $3::jsonb, 2)`, [p.chemin, f, JSON.stringify([{ x: 0, y: 0 }, { x: 10, y: 0 }])]);
    await sql(`INSERT INTO point_plan (id, ferme_id, nom, sorte, x_m, y_m) VALUES ($1, $2, 'Robinet', 'repere', 5, 5)`, [p.point, f]);
    return p;
  }

  /** L'ordre du cœur : lieux, planches, bâtiments, zones (sous-zones avant leur parente), chemins, points du plan. */
  const ordreDuCoeur = (p: Plan): Ecriture[] => [
    retire('lieu_rangement', p.lieu),
    ...p.planches.map((e) => retire('emplacement', e)),
    retire('emplacement', p.gouttiere),
    retire('batiment', p.batiment),
    ...p.sousZones.map((z) => retire('zone', z)),
    retire('zone', p.zone),
    retire('chemin', p.chemin),
    retire('point_plan', p.point),
  ];
  const toutes = (p: Plan): [Table, string][] => [
    ['lieu_rangement', p.lieu],
    ...p.planches.map((e): [Table, string] => ['emplacement', e]),
    ['emplacement', p.gouttiere],
    ['batiment', p.batiment],
    ...p.sousZones.map((z): [Table, string] => ['zone', z]),
    ['zone', p.zone],
    ['chemin', p.chemin],
    ['point_plan', p.point],
  ];

  it('le lot de retrait dans l’ordre du cœur est accepté d’un bloc : toutes les lignes ont supprime_le, rien n’est effacé', async () => {
    const p = await planDe(ferme);
    expect(await lot(ordreDuCoeur(p))).toEqual({ status: 200, refus: [] });
    for (const [t, i] of toutes(p)) expect(await colonne(t, i), `${t} ${i}`).not.toBeNull();
  });

  it('une gouttière du lot (fraises hors-sol) : retirée avec les planches, rétablie par l’annulation, ses places et ses pains inchangés', async () => {
    const p = await planDe(ferme);
    expect(await lot(ordreDuCoeur(p))).toEqual({ status: 200, refus: [] });
    expect(await colonne('emplacement', p.gouttiere)).not.toBeNull();
    const inverse = [...ordreDuCoeur(p)].reverse().map((e) => retire(e.table, e.id, null));
    expect(await lot(inverse)).toEqual({ status: 200, refus: [] });
    const g = (await base.pool.query<{ supprime_le: unknown; nombre_places: number; nombre_pains: number; sorte: string }>(`SELECT supprime_le, nombre_places, nombre_pains, sorte FROM emplacement WHERE id = $1`, [p.gouttiere])).rows[0];
    expect(g).toMatchObject({ supprime_le: null, nombre_places: 48, nombre_pains: 96, sorte: 'gouttiere' });
  });

  it('l’annulation (supprime_le remis à null, dans l’ordre inverse) est acceptée aussi : tout est rétabli', async () => {
    const p = await planDe(ferme);
    expect(await lot(ordreDuCoeur(p))).toEqual({ status: 200, refus: [] });
    const inverse = [...ordreDuCoeur(p)].reverse().map((e) => retire(e.table, e.id, null));
    expect(await lot(inverse)).toEqual({ status: 200, refus: [] });
    for (const [t, i] of toutes(p)) expect(await colonne(t, i), `${t} ${i}`).toBeNull();
  });

  it('retirer une zone avant ses planches (même lot) : refusé en entier, rien ne change', async () => {
    const p = await planDe(ferme);
    const mauvais = [retire('zone', p.sousZones[0]), ...ordreDuCoeur(p)];
    const r = await lot(mauvais);
    expect(r.status).toBe(200);
    expect(r.refus.length).toBeGreaterThan(0);
    for (const [t, i] of toutes(p)) expect(await colonne(t, i), `${t} ${i}`).toBeNull();
  });

  it('retirer la zone abritée avant le bâtiment qui l’abrite : refusé en entier', async () => {
    const p = await planDe(ferme);
    const r = await lot([...p.planches.map((e) => retire('emplacement', e)), ...p.sousZones.map((z) => retire('zone', z)), retire('zone', p.zone), retire('batiment', p.batiment)]);
    expect(r.refus.length).toBeGreaterThan(0);
    for (const [t, i] of toutes(p)) expect(await colonne(t, i), `${t} ${i}`).toBeNull();
  });

  describe('isolement entre fermes', () => {
    it.each([
      ['un bâtiment', 'batiment'],
      ['une zone', 'zone'],
      ['une planche', 'emplacement'],
      ['un chemin', 'chemin'],
      ['un point du plan', 'point_plan'],
      ['un lieu de rangement', 'lieu_rangement'],
    ] as const)('le gérant ne retire pas %s d’une autre ferme : refusé, la ligne ne change pas', async (_nom, table) => {
      const voisin = await planDe(autre);
      const id = { batiment: voisin.batiment, zone: voisin.sousZones[0], emplacement: voisin.planches[0], chemin: voisin.chemin, point_plan: voisin.point, lieu_rangement: voisin.lieu }[table];
      const r = await lot([retire(table, id)]);
      expect(r.status).toBe(200);
      expect(r.refus.map((x) => x.id)).toEqual([id]);
      expect(await colonne(table, id)).toBeNull();
    });

    it('un lot valide de la ferme ouverte mêlé à un retrait de l’autre ferme est refusé en entier : aucune ligne ne change, ni d’une ferme ni de l’autre', async () => {
      const mien = await planDe(ferme);
      const voisin = await planDe(autre);
      const r = await lot([...ordreDuCoeur(mien), retire('batiment', voisin.batiment)]);
      expect(r.refus.map((x) => x.id)).toContain(voisin.batiment);
      for (const [t, i] of toutes(mien)) expect(await colonne(t, i), `${t} ${i} de la ferme ouverte`).toBeNull();
      for (const [t, i] of toutes(voisin)) expect(await colonne(t, i), `${t} ${i} de l’autre ferme`).toBeNull();
    });

    it('le lot complet d’une autre ferme (ordre du cœur) est refusé en entier', async () => {
      const voisin = await planDe(autre);
      const r = await lot(ordreDuCoeur(voisin));
      expect(r.refus.length).toBeGreaterThan(0);
      for (const [t, i] of toutes(voisin)) expect(await colonne(t, i), `${t} ${i}`).toBeNull();
    });
  });
});
