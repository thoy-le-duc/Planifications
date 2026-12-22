/**
 * Tests d'acceptation T111 — POST /sync/upload accepte `arbre` et `surface_plan` du GÉRANT seul, mêmes règles que les chemins (T61).
 *
 * ── Contrat ─────────────────────────────────────────────────────────────────────────────────
 * PUT et PATCH (colonnes du schéma local ; `contour` en texte JSON) ; DELETE refusé. `groupe` absent d'un PUT : null (PowerSync
 * n'envoie pas les colonnes nulles). Règles : validerArbre, validerSurfacePlan du cœur, sur la ligne complète. Lot tout ou rien.
 * Origine du plan : exigée, et figée tant qu'un arbre ou une surface vivants existent. Au plus 2 000 arbres vivants par ferme,
 * comptés sous le verrou de la ferme, à la fin du lot (précision qui dit « 2 000 arbres »).
 */
import { creerGenerateurId } from '@planif/core';
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type ExpediteurCourriel, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from './test/base-jetable.ts';
import { defautsDeForme, jargon } from './test/jargon.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-12-22T06:00:00Z');
const ORIGINE = { latitude: 44, longitude: 1.5 };
const SUPPRIME_LE = '2026-12-22T07:00:00.000Z';
const CARRE = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];

type Table = 'arbre' | 'surface_plan' | 'ferme';
type Ligne = Record<string, unknown>;
interface Ecriture {
  readonly op: 'PUT' | 'PATCH' | 'DELETE';
  readonly table: string;
  readonly id: string;
  readonly donnees?: Record<string, unknown>;
}
interface Reponse {
  readonly refus: readonly { readonly table: string; readonly id: string; readonly motif: string }[];
}
const expediteurMuet: ExpediteurCourriel = { envoyer: () => Promise.resolve() };
let tic = MAINTENANT.getTime() - 60_000;
const nouvelId = creerGenerateurId({ horloge: () => tic++, aleatoire: (n) => crypto.getRandomValues(new Uint8Array(n)) });
let horloge = MAINTENANT.getTime();
const maintenant = (): Date => new Date(horloge++);

decrireAvecBase('T111')('T111 : arbres et surfaces écrits par le gérant, jamais chez une autre ferme', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let app: ReturnType<typeof creerApp>;
  let cles: TrousseauCles;
  let gerant: { id: string; jeton: string };
  let equipier: { id: string; jeton: string };
  let retire: { id: string; jeton: string };
  let ferme: string;
  let autreFerme: string;
  let arbreVoisin: string;
  let surfaceVoisine: string;

  const requete = async (texte: string, valeurs: readonly unknown[] = []): Promise<void> => {
    await base.pool.query(texte, [...valeurs]);
  };
  /** Une ferme neuve avec origine, dont `gerant` est gérant. */
  async function nouvelleFerme(nom: string, origine = true): Promise<string> {
    const f = await creerFerme(base.pool, nom);
    await ajouterMembre(base.pool, gerant.id, f, { role: 'gerant' });
    if (origine) await requete(`UPDATE ferme SET origine_plan = $2::jsonb WHERE id = $1`, [f, JSON.stringify(ORIGINE)]);
    return f;
  }
  const remplir = (f: string, n: number, supprime: string | null = null) =>
    requete(`INSERT INTO arbre (id, ferme_id, x_m, y_m, rayon_m, hauteur_m, sorte, supprime_le) SELECT gen_random_uuid(), $1::uuid, i % 100, i / 100, 1, 2, 'arbuste', $3::timestamptz FROM generate_series(1, $2::int) i`, [f, n, supprime]);
  const vivants = async (f: string): Promise<number> => Number((await base.pool.query<{ n: string }>(`SELECT count(*) AS n FROM arbre WHERE ferme_id = $1 AND supprime_le IS NULL`, [f])).rows[0]?.n);

  beforeAll(async () => {
    base = await creerBaseJetable('t111_api');
    cles = { active: await genererCleSignature('cle-t111'), precedentes: [] };
    app = creerApp({ db: drizzle(base.pool), expediteur: expediteurMuet, cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant, envoisMaxParMinute: 1_000_000 });
    const jeton = (id: string) => emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, id, MAINTENANT);
    const personne = async () => {
      const u = await creerUtilisateur(base.pool);
      return { id: u.id, jeton: await jeton(u.id) };
    };
    gerant = await personne();
    equipier = await personne();
    retire = await personne();
    ferme = await nouvelleFerme('Ferme d’essai');
    await ajouterMembre(base.pool, equipier.id, ferme, { role: 'equipier' });
    await ajouterMembre(base.pool, retire.id, ferme, { role: 'gerant', retire: true });
    autreFerme = await creerFerme(base.pool, 'Ferme voisine');
    const v = await personne();
    await ajouterMembre(base.pool, v.id, autreFerme, { role: 'gerant' });
    await requete(`UPDATE ferme SET origine_plan = $2::jsonb WHERE id = $1`, [autreFerme, JSON.stringify(ORIGINE)]);
    arbreVoisin = randomUUID();
    surfaceVoisine = randomUUID();
    await requete(`INSERT INTO arbre (id, ferme_id, x_m, y_m, rayon_m, hauteur_m, sorte) VALUES ($1, $2, 1, 2, 4, 9, 'noyer')`, [arbreVoisin, autreFerme]);
    await requete(`INSERT INTO surface_plan (id, ferme_id, genre, nom, contour) VALUES ($1, $2, 'cour', 'Cour voisine', $3::jsonb)`, [surfaceVoisine, autreFerme, JSON.stringify(CARRE)]);
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  async function lot(ecritures: readonly Ecriture[], jeton: string = gerant.jeton): Promise<Reponse> {
    const res = await app.request('/sync/upload', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` }, body: JSON.stringify({ ecritures }) });
    expect(res.status).toBe(200);
    return (await res.json()) as Reponse;
  }
  const accepte = async (e: readonly Ecriture[]): Promise<void> => {
    expect(await lot(e)).toEqual({ refus: [] });
  };
  const ligne = async (table: Table, id: string): Promise<Ligne | null> => (await base.pool.query<{ l: Ligne }>(`SELECT to_jsonb(t) AS l FROM ${table} t WHERE id = $1`, [id])).rows[0]?.l ?? null;
  async function message(id: string): Promise<string> {
    const r = await base.pool.query<{ message: string }>(`SELECT message FROM refus_synchro WHERE ligne_id = $1 ORDER BY cree_le DESC LIMIT 1`, [id]);
    const texte = r.rows[0]?.message ?? '';
    expect(texte).not.toBe('');
    expect(jargon(texte), `jargon dans « ${texte} »`).toEqual([]);
    expect(defautsDeForme(texte), `forme de « ${texte} »`).toEqual([]);
    return texte;
  }
  /** Le lot entier est refusé, la fautive avec `motif`, et rien ne change. */
  async function refuse(ecritures: readonly Ecriture[], fautive: Ecriture, motif = 'ecriture_invalide', jeton: string = gerant.jeton): Promise<void> {
    const avant = await ligne(fautive.table as Table, fautive.id);
    const r = await lot(ecritures, jeton);
    expect(r.refus.find((x) => x.id === fautive.id)?.motif, JSON.stringify(r.refus)).toBe(motif);
    for (const e of ecritures) expect(r.refus.some((x) => x.id === e.id), `${e.table} dans les refus (tout ou rien)`).toBe(true);
    expect(await ligne(fautive.table as Table, fautive.id)).toEqual(avant);
  }

  const putArbre = (o: Record<string, unknown> = {}, f: string = ferme): Ecriture => ({ op: 'PUT', table: 'arbre', id: nouvelId(), donnees: { ferme_id: f, x_m: 1, y_m: 2, rayon_m: 4, hauteur_m: 9, sorte: 'noyer', ...o } });
  const putSurface = (o: Record<string, unknown> = {}, f: string = ferme): Ecriture => ({ op: 'PUT', table: 'surface_plan', id: nouvelId(), donnees: { ferme_id: f, genre: 'bassin', nom: 'Bassin A', contour: JSON.stringify(CARRE), ...o } });
  const patch = (table: Table, id: string, donnees: Record<string, unknown>): Ecriture => ({ op: 'PATCH', table, id, donnees });

  it('posés puis relus ; sans `groupe` ni `supprime_le` (colonnes nulles non envoyées) ; renvoi identique sans doublon', async () => {
    const a = putArbre();
    const s = putSurface();
    await accepte([a, s]);
    expect(await ligne('arbre', a.id)).toMatchObject({ ferme_id: ferme, x_m: 1, y_m: 2, rayon_m: 4, hauteur_m: 9, sorte: 'noyer', groupe: null, supprime_le: null });
    expect(await ligne('surface_plan', s.id)).toMatchObject({ genre: 'bassin', nom: 'Bassin A', contour: CARRE });
    await accepte([a, s]);
    expect((await base.pool.query(`SELECT 1 FROM arbre WHERE id = $1`, [a.id])).rowCount).toBe(1);
  });

  it('déplacés, retirés, rétablis', async () => {
    const a = putArbre({ groupe: 'Rangée A' });
    const s = putSurface();
    await accepte([a, s]);
    await accepte([patch('arbre', a.id, { x_m: 7, y_m: -3 }), patch('surface_plan', s.id, { nom: 'Grand bassin' })]);
    expect(await ligne('arbre', a.id)).toMatchObject({ x_m: 7, y_m: -3, rayon_m: 4, groupe: 'Rangée A' });
    await accepte([patch('arbre', a.id, { supprime_le: SUPPRIME_LE }), patch('surface_plan', s.id, { supprime_le: SUPPRIME_LE })]);
    expect((await ligne('arbre', a.id))?.supprime_le).not.toBeNull();
    await accepte([patch('arbre', a.id, { supprime_le: null })]);
    expect((await ligne('arbre', a.id))?.supprime_le).toBeNull();
  });

  it.each([
    ['rayon 0,2 m', { rayon_m: 0.2 }],
    ['rayon 16 m', { rayon_m: 16 }],
    ['hauteur 0,4 m', { hauteur_m: 0.4 }],
    ['hauteur 41 m', { hauteur_m: 41 }],
    ['sorte inconnue', { sorte: 'palmier' }],
    ['groupe blanc', { groupe: '  ' }],
    ['groupe de 81', { groupe: 'g'.repeat(81) }],
    ['x en texte', { x_m: '1' }],
    ['à plus de 5 km', { x_m: 6000 }],
    ['colonne inconnue', { essence: 'chêne' }],
  ])('arbre invalide (%s) : lot refusé, message lisible', async (_c, o) => {
    const bon = putArbre();
    const mauvais = putArbre(o);
    await refuse([bon, mauvais], mauvais);
    await message(mauvais.id);
  });

  it.each([
    ['2 points', { contour: JSON.stringify(CARRE.slice(0, 2)) }],
    ['201 points', { contour: JSON.stringify(Array.from({ length: 201 }, (_, i) => ({ x: 100 * Math.cos(i / 32), y: 100 * Math.sin(i / 32) }))) }],
    ['croisé', { contour: JSON.stringify([CARRE[0], CARRE[2], CARRE[1], CARRE[3]]) }],
    ['illisible', { contour: 'pas du json' }],
    ['tableau forgé', { contour: CARRE }],
    ['texte énorme', { contour: JSON.stringify(CARRE).padEnd(100_000, ' ') }],
    ['genre inconnu', { genre: 'mare' }],
    ['nom blanc', { nom: ' ' }],
  ])('surface invalide (%s) : refusée', async (_c, o) => {
    const s = putSurface(o);
    await refuse([s], s);
    await message(s.id);
  });

  it('équipier et gérant retiré : refusés ; DELETE refusé', async () => {
    const a = putArbre();
    expect((await lot([a], equipier.jeton)).refus[0]?.id).toBe(a.id);
    expect((await lot([a], retire.jeton)).refus[0]?.id).toBe(a.id);
    expect(await ligne('arbre', a.id)).toBeNull();
    await accepte([a]);
    const r = await lot([{ op: 'DELETE', table: 'arbre', id: a.id }]);
    expect(['table_interdite', 'ajout_seul']).toContain(r.refus[0]?.motif);
    expect(await ligne('arbre', a.id)).not.toBeNull();
  });

  it('isolement : écrire dans une autre ferme → « ferme_interdite »', async () => {
    for (const e of [putArbre({}, autreFerme), putSurface({}, autreFerme)]) await refuse([e], e, 'ferme_interdite');
  });

  it('isolement : modifier la ligne d’une autre ferme répond comme un id inexistant', async () => {
    for (const [table, idVoisin] of [['arbre', arbreVoisin], ['surface_plan', surfaceVoisine]] as const) {
      const vise = patch(table, idVoisin, { supprime_le: SUPPRIME_LE });
      await refuse([vise], vise);
      const absent = patch(table, randomUUID(), { supprime_le: SUPPRIME_LE });
      await refuse([absent], absent);
      expect(await message(vise.id)).toBe(await message(absent.id));
    }
  });

  it('`ferme_id` d’une ligne ne change pas, même vers une ferme dont on est gérant', async () => {
    const seconde = await nouvelleFerme('Seconde ferme');
    const a = putArbre();
    await accepte([a]);
    for (const vers of [seconde, autreFerme]) {
      const p = patch('arbre', a.id, { ferme_id: vers });
      await refuse([p], p);
    }
  });

  it('sans origine du plan : refusé ; origine figée tant qu’un arbre ou une surface vivants existent', async () => {
    const sans = await nouvelleFerme('Sans origine', false);
    for (const e of [putArbre({}, sans), putSurface({}, sans)]) await refuse([e], e);
    for (const put of [putArbre, putSurface]) {
      const f = await nouvelleFerme('Origine figée');
      const e = put({}, f);
      await accepte([e]);
      const o = patch('ferme', f, { origine_plan: JSON.stringify({ latitude: 45, longitude: 2 }) });
      await refuse([o], o);
    }
  });

  it('1 999 arbres : le 2 000e passe, le 2 001e est refusé avec « 2 000 arbres » ; retirés et autre ferme hors compte', async () => {
    const f = await nouvelleFerme('Grande ferme');
    await remplir(f, 1999);
    await remplir(f, 50, SUPPRIME_LE);
    await accepte([putArbre({}, f)]);
    const trop = putArbre({}, f);
    await refuse([trop], trop);
    expect(await message(trop.id)).toMatch(/2\s000 arbres/);
    expect(await vivants(f)).toBe(2000);
    // Une autre ferme du même gérant n'est pas concernée.
    await accepte([putArbre()]);
  });

  it('1 999 arbres et un lot de deux : tout est refusé', async () => {
    const f = await nouvelleFerme('Lot trop plein');
    await remplir(f, 1999);
    const a = putArbre({}, f);
    const b = putArbre({}, f);
    const r = await lot([a, b]);
    expect(r.refus.map((x) => x.id).sort()).toEqual([a.id, b.id].sort());
    expect(await vivants(f)).toBe(1999);
  });

  it('à 2 000 : retirer et poser dans le même lot passe ; rétablir un arbre retiré est refusé', async () => {
    const f = await nouvelleFerme('Pleine');
    await remplir(f, 1999);
    const un = putArbre({}, f);
    await accepte([un]);
    await accepte([patch('arbre', un.id, { supprime_le: SUPPRIME_LE }), putArbre({}, f)]);
    const retabli = patch('arbre', un.id, { supprime_le: null });
    await refuse([retabli], retabli);
    expect(await vivants(f)).toBe(2000);
  });

  it('deux envois en même temps à 1 999 : un seul passe', async () => {
    const f = await nouvelleFerme('Concurrence');
    await remplir(f, 1999);
    const reponses = await Promise.all([lot([putArbre({}, f)]), lot([putArbre({}, f)])]);
    expect(reponses.map((r) => r.refus.length).sort()).toEqual([0, 1]);
    expect(await vivants(f)).toBe(2000);
  });

  it('177 écritures (171 arbres, 6 surfaces) en un lot : acceptées, puis annulées en un lot', async () => {
    const f = await nouvelleFerme('Gros plan');
    const lotArbres = Array.from({ length: 171 }, (_, i) => putArbre({ x_m: i }, f));
    const lotSurfaces = Array.from({ length: 6 }, (_, i) => putSurface({ nom: `Surface ${String(i)}` }, f));
    await accepte([...lotArbres, ...lotSurfaces]);
    expect(await vivants(f)).toBe(171);
    await accepte([...lotArbres.map((e) => patch('arbre', e.id, { supprime_le: SUPPRIME_LE })), ...lotSurfaces.map((e) => patch('surface_plan', e.id, { supprime_le: SUPPRIME_LE }))]);
    expect(await vivants(f)).toBe(0);
  });
});
