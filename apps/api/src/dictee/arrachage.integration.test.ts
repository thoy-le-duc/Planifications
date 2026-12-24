/**
 * Tests d'acceptation T154 — la route de dictée pour « j'ai arraché les 7 rangs de gauche d'asperges » :
 * elle lit quelles cultures pérennes sont en place sur chaque rang, dans la ferme du jeton seulement, et
 * n'écrit rien. Faux DeepSeek local. Contrat : packages/core/src/dictee/arrachage.test.ts. DATABASE_URL.
 *
 * L'écran d'avant la mise à jour plante sur un type inconnu : le téléphone annonce donc ce qu'il sait
 * afficher (`gestes: ['arracher']` dans le corps). Sans cela, jamais `arracher` : une ligne 'fait' sans
 * culture ni planche, avec un problème déjà connu de l'ancien écran, qui ne se valide pas telle quelle.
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

decrireAvecBase('T154')('T154 : dictée d’un arrachage', () => {
  let base: BaseJetable;
  let faux: FauxDeepSeek;
  let cles: TrousseauCles;
  let moi = '';
  let ferme = '';
  const zone = randomUUID();
  const rangs = Array.from({ length: 12 }, () => randomUUID());
  const voisins = Array.from({ length: 12 }, () => randomUUID());

  beforeAll(async () => {
    faux = await creerFauxDeepSeek();
    base = await creerBaseJetable('t154_dictee');
    cles = { active: await genererCleSignature('cle-t154d'), precedentes: [] };
    ferme = await creerFerme(base.pool);
    const autre = await creerFerme(base.pool, 'Ferme voisine');
    moi = (await creerUtilisateur(base.pool)).id;
    await ajouterMembre(base.pool, moi, ferme, { role: 'gerant' });
    const q = (sql: string, p: unknown[]) => base.pool.query(sql, p);
    const contour = JSON.stringify([{ x: 85, y: 80 }, { x: 115, y: 80 }, { x: 115, y: 120 }, { x: 85, y: 120 }]);
    const famille = randomUUID();
    await q(`INSERT INTO famille (id, ferme_id, nom, delai_retour_minimal_ans, delai_retour_conseille_ans) VALUES ($1, NULL, 'Asparagacées', 4, 6)`, [famille]);
    const asperge = randomUUID();
    await q(`INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte) VALUES ($1, NULL, $2, 'Asperge', 'legume', true, 'kg')`, [asperge, famille]);
    const planter = async (f: string, z: string, ids: readonly string[], dejaArraches: number) => {
      await q(`INSERT INTO zone (id, ferme_id, nom, type_abri, contour) VALUES ($1, $2, 'Asperges', 'plein_champ', $3::jsonb)`, [z, f, contour]);
      for (const [i, id] of ids.entries()) {
        await q(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du, placement_x_m, placement_y_m, orientation_deg) VALUES ($1, $2, $3, $4, 'rang', 30, '2010-01-01', $5, 0, 0)`, [id, f, z, `R${String(i + 1)}`, -12 + 2 * i]);
        const p = randomUUID();
        const fin = i < dejaArraches ? '2025-11-01' : null;
        await q(`INSERT INTO plantation (id, ferme_id, espece_id, date_plantation, date_arrachage) VALUES ($1, $2, $3, '2015-03-01', $4)`, [p, f, asperge, fin]);
        await q(`INSERT INTO occupation (id, ferme_id, emplacement_id, plantation_id, longueur_m, prevu_du, prevu_au, reel_du, reel_au) VALUES ($1, $2, $3, $4, 30, '2015-03-01', '9999-12-31', '2015-03-01', $5)`, [randomUUID(), f, id, p, fin]);
      }
    };
    // Chez nous, R1 et R2 sont déjà arrachés ; la voisine a ses douze rangs.
    await planter(ferme, zone, rangs, 2);
    await planter(autre, randomUUID(), voisins, 0);
  }, 120_000);

  afterAll(async () => {
    await faux.fermer();
    await base.supprimer();
  });

  interface Recue {
    readonly type: string;
    readonly especeId: string | null;
    readonly emplacementIds: readonly string[];
    readonly date: string;
    readonly quantite: number | null;
    readonly problemes: readonly string[];
    readonly plantation?: unknown;
    readonly groupe?: unknown;
  }
  const plantations = async () => (await base.pool.query<{ p: unknown }>('SELECT jsonb_agg(to_jsonb(p) ORDER BY id) AS p FROM plantation p')).rows[0]?.p;

  /** `gestes` absent : le corps d'un téléphone d'avant la mise à jour. */
  async function dicter(gestes?: unknown): Promise<{ statut: number; brut: string; action: Recue | undefined }> {
    faux.repondre({ contenu: { actions: [{ type: 'arracher', espece: 'asperge', cote: 'gauche', nombre: 7, temps: 'passe' }] } });
    const app = creerApp({ db: drizzle(base.pool), cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant: () => MAINTENANT, journal: () => undefined, assistant: { cle: 'factice', urlBase: faux.url, delaiMs: 2000 } });
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, moi, MAINTENANT);
    const res = await app.request(`/fermes/${ferme}/dictee`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` },
      body: JSON.stringify({ texte: 'j’ai arraché les 7 rangs de gauche d’asperges', aujourdhui: '2026-12-24', ...(gestes === undefined ? {} : { gestes }) }),
    });
    const brut = await res.text();
    return { statut: res.status, brut, action: (JSON.parse(brut) as { actions?: Recue[] }).actions?.[0] };
  }

  it('les 7 de gauche parmi les rangs encore plantés : R3 à R9, rien d’écrit, rien de la voisine', async () => {
    const avant = await plantations();
    const { statut, brut, action: a } = await dicter(['arracher']);
    expect(statut, brut).toBe(200);
    expect([a?.type, a?.emplacementIds, a?.date, a?.problemes]).toEqual(['arracher', rangs.slice(2, 9), '2026-12-24', []]);
    for (const id of voisins) expect(brut).not.toContain(id);
    const consigne = (JSON.parse(faux.requetes[0]?.brut ?? '{}') as { messages: { content: string }[] }).messages[0]?.content ?? '';
    expect(consigne).toContain('"arracher"');
    expect(await plantations()).toEqual(avant);
  });

  it.each<[string, unknown]>([
    ['un téléphone d’avant (champ absent)', undefined],
    ['une liste vide', []],
    ['une valeur inconnue seule', ['voler']],
  ])('%s : jamais « arracher », une ligne que l’ancien écran affiche et ne peut pas valider', async (_nom, gestes) => {
    const avant = await plantations();
    const { statut, brut, action: a } = await dicter(gestes);
    expect(statut, brut).toBe(200);
    // Ni « planter », ni « semer », ni « recolter » : une correction à l'ancien écran n'écrirait rien de faux.
    expect([a?.type, a?.especeId, a?.emplacementIds, a?.quantite, a?.plantation, a?.groupe]).toEqual(['fait', null, [], null, undefined, undefined]);
    expect(a?.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const connus = ['culture_manquante', 'emplacement_manquant', 'zone_manquante', 'planche_ambigue'];
    expect(a?.problemes.length).toBeGreaterThan(0);
    for (const probleme of a?.problemes ?? []) expect(connus).toContain(probleme);
    expect(await plantations()).toEqual(avant);
  });

  it('une valeur inconnue à côté d’« arracher » est ignorée', async () => {
    const { statut, brut, action } = await dicter(['voler', 'arracher']);
    expect(statut, brut).toBe(200);
    expect(action?.type).toBe('arracher');
  });

  it.each<[string, unknown]>([
    ['un texte', 'arracher'],
    ['un nombre', 1],
    ['un objet', { arracher: true }],
    ['autre chose que des textes', ['arracher', 1]],
    ['une liste démesurée', Array.from({ length: 1000 }, () => 'arracher')],
  ])('`gestes` mal formé (%s) : 400, sans appel au modèle', async (_nom, gestes) => {
    const appels = faux.requetes.length;
    const { statut, brut } = await dicter(gestes);
    expect([statut, JSON.parse(brut)]).toEqual([400, { erreur: 'requete_invalide' }]);
    expect(faux.requetes.length).toBe(appels);
  });
});
