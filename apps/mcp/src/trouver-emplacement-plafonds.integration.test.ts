/**
 * T107, règle 2 : `trouver_emplacement` ne dépasse jamais 200 lignes par réponse, planches d'une
 * zone comprises (une zone de 450 planches se lit en plusieurs pages, sans perte ni doublon), et
 * une recherche coupée à 2 000 candidats le dit, jamais en silence.
 *
 * Ambiguïtés tranchées par ces tests (le ticket ne dit pas comment on « signale ») :
 *  - une « ligne » compte pour 1, plus 1 par planche imbriquée (`planches`) d'une zone ;
 *  - le signal est dans le TEXTE de la réponse : il cite « 2000 » (ou « 2 000 ») et dit que la
 *    liste est coupée / tronquée / incomplète / limitée ; il doit figurer au moins sur la dernière
 *    page lue (celle qui n'a plus de `suite`), pour que la personne qui arrive au bout le sache ;
 *  - exactement 2 000 candidats : rien n'est coupé, aucun signal.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { emettreJetonAcces, genererCleSignature, type TrousseauCles } from '../../api/src/auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from '../../api/src/sync/test/base-jetable.ts';
import { creerServeur } from './serveur.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-10-10T08:00:00Z');
const PLAFOND = 200;
const SIGNAL_COUPE = /2[\s\u00a0\u202f]?000/;
const SIGNAL_MOT = /coup|tronqu|incompl|limit|partiel/i;

interface Page {
  readonly erreur: boolean;
  readonly texte: string;
  readonly lignes: Record<string, unknown>[];
  readonly resultat: string | undefined;
  readonly suite: string | null | undefined;
}

/** Nombre de lignes d'une page, planches imbriquées d'une zone comprises. */
const taille = (p: Page): number => p.lignes.reduce<number>((n, l) => n + 1 + (Array.isArray(l.planches) ? l.planches.length : 0), 0);
/** Identifiants d'emplacements d'une page : les lignes elles-mêmes (sorte ≠ zone) et les planches des zones. */
const idsEmplacements = (p: Page): string[] =>
  p.lignes.flatMap((l) => (l.sorte === 'zone' ? ((l.planches as { id: string }[] | undefined) ?? []).map((x) => x.id) : [String(l.id)]));

decrireAvecBase('T107')('T107 : trouver_emplacement, plafonds de 200 lignes et de 2 000 candidats', { timeout: 120_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;

  async function ouvrir(): Promise<{ client: Client; ferme: string }> {
    const ferme = await creerFerme(base.pool, 'Ferme Plafonds');
    const u = await creerUtilisateur(base.pool);
    await ajouterMembre(base.pool, u.id, ferme, { role: 'gerant' });
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, u.id, MAINTENANT);
    const [cote, coteServeur] = InMemoryTransport.createLinkedPair();
    await creerServeur({ pool: base.pool, cles, emetteur: EMETTEUR, audience: AUDIENCE, jeton, fermeId: ferme, maintenant: () => MAINTENANT }).connect(coteServeur);
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(cote);
    return { client, ferme };
  }

  async function appeler(client: Client, args: Record<string, unknown>): Promise<Page> {
    const r = (await client.callTool({ name: 'trouver_emplacement', arguments: args })) as {
      isError?: boolean;
      content?: { text?: string }[];
      structuredContent?: { lignes: Record<string, unknown>[]; resultat?: string; suite: string | null };
    };
    return {
      erreur: r.isError === true,
      texte: (r.content ?? []).map((c) => c.text ?? '').join('\n'),
      lignes: r.structuredContent?.lignes ?? [],
      resultat: r.structuredContent?.resultat,
      suite: r.structuredContent?.suite,
    };
  }

  /** Toutes les pages d'une recherche (au plus 30). */
  async function toutLire(client: Client, texte: string): Promise<Page[]> {
    const pages: Page[] = [];
    let suite: string | null | undefined;
    for (let i = 0; i < 30; i++) {
      const p = await appeler(client, suite === undefined || suite === null ? { texte } : { texte, suite });
      expect(p.erreur, p.texte).toBe(false);
      pages.push(p);
      if (p.suite === null || p.suite === undefined) break;
      suite = p.suite;
    }
    return pages;
  }

  async function zoneAvecPlanches(ferme: string, nom: string, n: number): Promise<{ zone: string; ids: string[] }> {
    const zone = randomUUID();
    await base.pool.query(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, $3, 'tunnel')`, [zone, ferme, nom]);
    const { rows } = await base.pool.query<{ id: string }>(
      `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du)
       SELECT gen_random_uuid(), $1, $2, 'P' || lpad(n::text, 5, '0'), 'planche', 30, '2026-01-01' FROM generate_series(1, $3::int) n RETURNING id::text`,
      [ferme, zone, n],
    );
    return { zone, ids: rows.map((r) => r.id) };
  }

  /** `n` zones, chacune avec une planche « P1 » : « planche 1 » a `n` candidats. */
  async function nCandidats(ferme: string, n: number): Promise<void> {
    await base.pool.query(
      `WITH z AS (INSERT INTO zone (id, ferme_id, nom, type_abri) SELECT gen_random_uuid(), $1, 'Z' || x, 'tunnel' FROM generate_series(1, $2::int) x RETURNING id)
       INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du) SELECT gen_random_uuid(), $1, z.id, 'P1', 'planche', 30, '2026-01-01' FROM z`,
      [ferme, n],
    );
  }

  beforeAll(async () => {
    base = await creerBaseJetable('t107p');
    cles = { active: await genererCleSignature('cle-t107p'), precedentes: [] };
  });

  afterAll(async () => {
    await base.supprimer();
  });

  it('une zone de 450 planches (par son nom) : aucune page au-delà de 200 lignes, toutes les planches lues une fois', async () => {
    const { client, ferme } = await ouvrir();
    const { ids } = await zoneAvecPlanches(ferme, 'Grande serre', 450);
    const pages = await toutLire(client, 'Grande serre');
    for (const [i, p] of pages.entries()) expect(taille(p), `page ${String(i + 1)}`).toBeLessThanOrEqual(PLAFOND);
    expect(pages.length).toBeGreaterThanOrEqual(3);
    const lues = pages.flatMap(idsEmplacements);
    expect(lues).toHaveLength(450);
    expect([...lues].sort()).toEqual([...ids].sort());
    // Une coupe à 200 n'est pas une coupe à 2 000 : aucun signal de coupe ici.
    expect(pages.some((p) => SIGNAL_COUPE.test(p.texte) && SIGNAL_MOT.test(p.texte))).toBe(false);
  });

  it('une zone de 200 planches : la zone elle-même est une ligne de plus, donc deux pages, 200 lignes au plus chacune', async () => {
    const { client, ferme } = await ouvrir();
    const { ids } = await zoneAvecPlanches(ferme, 'Serre pile', 200);
    const pages = await toutLire(client, 'Serre pile');
    for (const p of pages) expect(taille(p)).toBeLessThanOrEqual(PLAFOND);
    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect([...pages.flatMap(idsEmplacements)].sort()).toEqual([...ids].sort());
  });

  it('une petite zone (4 planches) tient dans une page et garde sa forme : zone + planches, sans suite', async () => {
    const { client, ferme } = await ouvrir();
    const { zone, ids } = await zoneAvecPlanches(ferme, 'E1', 4);
    const p = await appeler(client, { texte: 'E1' });
    expect(p.suite).toBeNull();
    expect(p.resultat).toBe('unique');
    expect(p.lignes).toHaveLength(1);
    expect(p.lignes[0]).toMatchObject({ id: zone, sorte: 'zone', zone: 'E1' });
    expect((p.lignes[0]?.planches as { id: string }[]).map((x) => x.id).sort()).toEqual([...ids].sort());
  });

  it('une zone de 2 100 planches : la coupe à 2 000 est dite, et au plus 2 000 planches sont rendues', async () => {
    const { client, ferme } = await ouvrir();
    await zoneAvecPlanches(ferme, 'Immense', 2100);
    const pages = await toutLire(client, 'Immense');
    for (const p of pages) expect(taille(p)).toBeLessThanOrEqual(PLAFOND);
    const lues = pages.flatMap(idsEmplacements);
    expect(lues.length).toBeLessThanOrEqual(2000);
    expect(new Set(lues).size).toBe(lues.length);
    const derniere = pages[pages.length - 1] ?? { texte: '', suite: undefined };
    expect(derniere.texte).toMatch(SIGNAL_COUPE);
    expect(derniere.texte).toMatch(SIGNAL_MOT);
  });

  it('2 001 candidats (« planche 1 » dans 2 001 zones) : coupe à 2 000 signalée sur la dernière page, jamais en silence', async () => {
    const { client, ferme } = await ouvrir();
    await nCandidats(ferme, 2001);
    const pages = await toutLire(client, 'planche 1');
    for (const p of pages) expect(taille(p)).toBeLessThanOrEqual(PLAFOND);
    const lues = pages.flatMap(idsEmplacements);
    expect(lues).toHaveLength(2000);
    expect(new Set(lues).size).toBe(2000);
    expect(pages[0]?.resultat).toBe('ambigu');
    const derniere = pages[pages.length - 1] ?? { texte: '', suite: undefined };
    expect(derniere.suite ?? null).toBeNull();
    expect(derniere.texte).toMatch(SIGNAL_COUPE);
    expect(derniere.texte).toMatch(SIGNAL_MOT);
  });

  it('exactement 2 000 candidats : tous rendus (dix pages de 200), aucun signal de coupe', async () => {
    const { client, ferme } = await ouvrir();
    await nCandidats(ferme, 2000);
    const pages = await toutLire(client, 'planche 1');
    expect(pages).toHaveLength(10);
    const lues = pages.flatMap(idsEmplacements);
    expect(new Set(lues).size).toBe(2000);
    for (const p of pages) expect(SIGNAL_MOT.test(p.texte) && SIGNAL_COUPE.test(p.texte), p.texte).toBe(false);
  });

  it('une recherche sans coupe (3 candidats) ne mentionne aucune coupe', async () => {
    const { client, ferme } = await ouvrir();
    await nCandidats(ferme, 3);
    const p = await appeler(client, { texte: 'planche 1' });
    expect(p.resultat).toBe('ambigu');
    expect(p.lignes).toHaveLength(3);
    expect(p.texte).not.toMatch(SIGNAL_MOT);
  });
});
