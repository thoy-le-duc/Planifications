/**
 * Tests d'acceptation T143 — POST /fermes/:id/dictee et les questions : DeepSeek (faux) rend un outil,
 * le serveur ne calcule rien, n'envoie rien de plus qu'avant, et ne rend pas de question à un téléphone
 * d'avant. Contrat : packages/core/src/outils/test/contrat.ts.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { NOMS_QUESTIONS } from '../../../../packages/core/src/outils/test/contrat.ts';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from '../sync/test/base-jetable.ts';
import { creerFauxDeepSeek, type FauxDeepSeek } from './test/faux-deepseek.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-06-10T08:00:00Z');
const PHRASE = 'combien de mètres libres en E1 ?';

decrireAvecBase('T143')('T143 : questions par la route de dictée', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let faux: FauxDeepSeek;
  let cles: TrousseauCles;
  let ferme = '';
  let moi = '';

  beforeAll(async () => {
    faux = await creerFauxDeepSeek();
    base = await creerBaseJetable('t143a');
    cles = { active: await genererCleSignature('cle-t143'), precedentes: [] };
    ferme = await creerFerme(base.pool, 'Nom-de-ferme-secret');
    const autre = await creerFerme(base.pool, 'Ferme voisine');
    moi = (await creerUtilisateur(base.pool, 'adresse-privee@ferme.fr')).id;
    await ajouterMembre(base.pool, moi, ferme, { role: 'gerant' });
    const q = (sql: string, p: unknown[]) => base.pool.query(sql, p);
    const zone = async (f: string, nom: string) => {
      const id = randomUUID();
      await q(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, $3, 'serre')`, [id, f, nom]);
      return id;
    };
    const planche = async (f: string, z: string, code: string) => {
      const id = randomUUID();
      await q(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du) VALUES ($1, $2, $3, $4, 'planche', 37, '2026-01-01')`, [id, f, z, code]);
      return id;
    };
    const e1 = await zone(ferme, 'E1');
    const p1 = await planche(ferme, e1, 'P1');
    await planche(ferme, e1, 'P2');
    await planche(autre, await zone(autre, 'Verger-voisin'), 'CODE-VOISIN');
    const famille = randomUUID();
    await q(`INSERT INTO famille (id, ferme_id, nom, delai_retour_minimal_ans, delai_retour_conseille_ans) VALUES ($1, $2, 'Famille-secrete', 3, 4)`, [famille, ferme]);
    const espece = randomUUID();
    await q(`INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte) VALUES ($1, $2, $3, 'Tomate', 'legume', false, 'kg')`, [espece, ferme, famille]);
    // Des données de la ferme qui ne doivent jamais partir : un traitement et une récolte.
    const produit = randomUUID();
    await q(`INSERT INTO produit_phyto (id, ferme_id, nom_commercial, numero_amm, substance_active, delai_avant_recolte_jours, utilisable_en_bio) VALUES ($1, $2, 'Produit-secret', '2010427', 'cuivre', 21, true)`, [produit, ferme]);
    const evenement = (type: string, detail: unknown) =>
      q(`INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, emplacement_ids, detail) VALUES ($1, $2, $3, '2026-06-08', now(), $4, 'tap', $5, $6)`, [randomUUID(), ferme, type, moi, [p1], JSON.stringify(detail)]);
    await evenement('traitement', { produitPhytoId: produit, recolteAutoriseeLe: '2026-06-29', dose: { valeur: 2, unite: 'kg/ha' }, surfaceTraiteeM2: 100 });
    await evenement('recolte', { quantite: 987654, unite: 'kg', categorie: null });
  }, 120_000);

  afterAll(async () => {
    await faux.fermer();
    await base.supprimer();
  });

  beforeEach(() => {
    faux.requetes.length = 0;
    faux.repondre({ contenu: { actions: [], questions: [{ outil: 'place_libre', args: { zone: 'E1' } }] } });
  });

  async function dicter(gestes?: readonly string[], texte = PHRASE) {
    const app = creerApp({ db: drizzle(base.pool), cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant: () => MAINTENANT, journal: () => undefined, assistant: { cle: 'factice', urlBase: faux.url, delaiMs: 2000 } });
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, moi, MAINTENANT);
    const res = await app.request(`/fermes/${ferme}/dictee`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` },
      body: JSON.stringify({ texte, aujourdhui: '2026-06-10', ...(gestes === undefined ? {} : { gestes }) }),
    });
    return { statut: res.status, corps: (await res.json()) as Record<string, unknown> };
  }
  const envoye = () => JSON.parse(faux.requetes[0]?.brut ?? '{}') as Record<string, unknown> & { messages: { role: string; content: string }[] };

  it('rend l’outil et ses mots, aucun chiffre calculé, un seul appel', async () => {
    const r = await dicter(['arracher', 'questions']);
    expect(r).toEqual({ statut: 200, corps: { actions: [], questions: [{ outil: 'place_libre', args: { zone: 'E1' } }] } });
    expect(faux.requetes).toHaveLength(1);
  });

  it('ce qui part chez DeepSeek n’a pas grandi : mêmes champs, mêmes noms, rien d’autre', async () => {
    const r = await dicter(['questions']);
    expect(r.corps.questions, 'la question est bien passée').toBeDefined();
    const corps = envoye();
    expect(Object.keys(corps).sort()).toEqual(['max_tokens', 'messages', 'model', 'response_format', 'stream', 'temperature', 'thinking']);
    expect(corps.messages.map((m) => m.role)).toEqual(['system', 'user']);
    // Les cultures de la ferme et de la bibliothèque commune (`ferme_id` nul, semée par les migrations) : elles partaient déjà avant T143.
    const { rows: noms } = await base.pool.query<{ espece: string; varietes: string[] }>(
      `SELECT e.nom AS espece, COALESCE(json_agg(v.nom) FILTER (WHERE v.id IS NOT NULL), '[]') AS varietes
         FROM espece e LEFT JOIN variete v ON v.espece_id = e.id AND (v.ferme_id = $1 OR v.ferme_id IS NULL)
        WHERE (e.ferme_id = $1 OR e.ferme_id IS NULL) GROUP BY e.id`,
      [ferme],
    );
    const parNom = (l: readonly { espece: string; varietes: string[] }[]) => l.map((c) => ({ ...c, varietes: [...c.varietes].sort() })).sort((x, y) => (x.espece < y.espece ? -1 : 1));
    const donnees = JSON.parse(corps.messages[1]?.content ?? '{}') as { phrase: string; zones: { nom: string; planches: string[] }[]; cultures: { espece: string; varietes: string[] }[] };
    expect({ ...donnees, cultures: parNom(donnees.cultures) }).toStrictEqual({ phrase: PHRASE, zones: [{ nom: 'E1', planches: ['P1', 'P2'] }], cultures: parNom(noms) });
    // Hors de la phrase et des noms de zones et de planches, pas un chiffre : ni quantité, ni date, ni identifiant.
    expect(JSON.stringify(donnees.cultures)).not.toMatch(/\d/);
    for (const interdit of ['987654', 'Produit-secret', '2010427', 'cuivre', 'recolteAutoriseeLe', '2026-06', '2026-01', 'Famille-secrete', 'Nom-de-ferme-secret', 'adresse-privee', 'Verger-voisin', 'CODE-VOISIN', ferme, moi]) expect(faux.requetes[0]?.brut, interdit).not.toContain(interdit);
    expect(faux.requetes[0]?.brut).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  });

  it('la consigne propose les cinq outils au modèle', async () => {
    await dicter(['questions']);
    const consigne = envoye().messages[0]?.content ?? '';
    for (const nom of NOMS_QUESTIONS) expect(consigne, nom).toContain(nom);
    expect(consigne).not.toMatch(/ou une question ?: aucune action\.?$/m);
  });

  it.each<[string, readonly string[] | undefined]>([
    ['champ absent', undefined],
    ['sans « questions »', ['arracher']],
  ])('téléphone d’avant (%s) : des actions seules, jamais de question', async (_nom, gestes) => {
    faux.repondre({ contenu: { actions: [], questions: [{ outil: 'place_libre', args: { zone: 'E1' } }, { outil: 'vider', args: {} }] } });
    expect(await dicter(gestes)).toEqual({ statut: 200, corps: { actions: [] } });
  });

  it('outil ou argument inventé : jamais transmis, `incompris`', async () => {
    faux.repondre({ contenu: { actions: [], questions: [{ outil: 'vider_la_ferme', args: {} }, { outil: 'place_libre', args: { zone: 'E1', fermeId: randomUUID() } }] } });
    const r = await dicter(['questions']);
    expect(r).toEqual({ statut: 200, corps: { actions: [], incompris: true } });
  });

  it('question et saisie dans la même phrase : les deux, et rien d’écrit', async () => {
    const compter = async () => (await base.pool.query<{ n: number }>('SELECT (SELECT count(*) FROM serie) + (SELECT count(*) FROM evenement) AS n')).rows[0]?.n;
    const avant = await compter();
    faux.repondre({ contenu: { actions: [{ type: 'planter', espece: 'tomate', zone: 'E1' }], questions: [{ outil: 'a_faire', args: {} }] } });
    const r = await dicter(['questions']);
    expect(r.statut).toBe(200);
    expect(r.corps.actions).toHaveLength(1);
    expect(r.corps.questions).toEqual([{ outil: 'a_faire', args: {} }]);
    expect(await compter()).toEqual(avant);
  });
});
