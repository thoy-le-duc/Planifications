/**
 * Tests d'acceptation T143b (coupe A) — la route de dictée et les nouvelles saisies : rien de plus ne
 * part chez DeepSeek (ni produits, ni vannes, ni recettes), ancien téléphone, aucune écriture.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from '../sync/test/base-jetable.ts';
import { creerFauxDeepSeek, type FauxDeepSeek } from './test/faux-deepseek.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-09-30T08:00:00Z');
const PHRASE = '2 kilos de bouillie sur E1 ce matin';
const TRAITER = { type: 'traiter', zone: 'E1', produit: 'bouillie', dose: 2, doseUnite: 'kg', decalageJours: 0 };

decrireAvecBase('T143b')('T143b : nouvelles saisies par la route de dictée', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let faux: FauxDeepSeek;
  let cles: TrousseauCles;
  let ferme = '';
  let moi = '';

  beforeAll(async () => {
    faux = await creerFauxDeepSeek();
    base = await creerBaseJetable('t143b_route');
    cles = { active: await genererCleSignature('cle-t143b'), precedentes: [] };
    ferme = await creerFerme(base.pool, 'Ferme A');
    moi = (await creerUtilisateur(base.pool)).id;
    await ajouterMembre(base.pool, moi, ferme, { role: 'equipier' });
    const q = (sql: string, p: unknown[]) => base.pool.query(sql, p);
    const zone = randomUUID();
    await q(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, 'E1', 'serre')`, [zone, ferme]);
    await q(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du) VALUES ($1, $2, $3, 'P1', 'planche', 30, '2026-01-01')`, [randomUUID(), ferme, zone]);
    await q(`INSERT INTO produit_phyto (id, ferme_id, nom_commercial, numero_amm, substance_active, delai_avant_recolte_jours, utilisable_en_bio) VALUES ($1, $2, 'Produit-secret', '2010427', 'substance-secrete', 21, true)`, [randomUUID(), ferme]);
    await q(`INSERT INTO secteur_irrigation (id, ferme_id, numero_vanne, nom) VALUES ($1, $2, 12, 'Vanne-secrete')`, [randomUUID(), ferme]);
  }, 120_000);

  afterAll(async () => {
    await faux.fermer();
    await base.supprimer();
  });

  beforeEach(() => {
    faux.requetes.length = 0;
    faux.repondre({ contenu: { actions: [TRAITER] } });
  });

  async function dicter(gestes?: readonly string[]) {
    const app = creerApp({ db: drizzle(base.pool), cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant: () => MAINTENANT, journal: () => undefined, assistant: { cle: 'factice', urlBase: faux.url, delaiMs: 2000 } });
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, moi, MAINTENANT);
    const res = await app.request(`/fermes/${ferme}/dictee`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` },
      body: JSON.stringify({ texte: PHRASE, aujourdhui: '2026-09-30', ...(gestes === undefined ? {} : { gestes }) }),
    });
    return { statut: res.status, corps: (await res.json()) as { actions?: Record<string, unknown>[] } };
  }
  const compter = async () => (await base.pool.query<{ n: string }>('SELECT (SELECT count(*) FROM evenement) + (SELECT count(*) FROM proposition) AS n')).rows[0]?.n;

  it('rend le geste et les mots, sans rien écrire', async () => {
    const avant = await compter();
    const r = await dicter(['arracher', 'questions', 'saisies']);
    expect(r.statut).toBe(200);
    expect(r.corps.actions?.[0]).toMatchObject({ type: 'traiter', date: '2026-09-30', mots: { produit: 'bouillie', dose: 2, doseUnite: 'kg', cible: null } });
    expect(await compter()).toEqual(avant);
  });

  it('le corps envoyé à DeepSeek ne porte aucune donnée de plus : phrase, zones, cultures', async () => {
    expect((await dicter(['saisies'])).statut).toBe(200);
    const corps = JSON.parse(faux.requetes[0]?.brut ?? '{}') as { messages: { content: string }[] };
    expect(Object.keys(JSON.parse(corps.messages[1]?.content ?? '{}') as object).sort()).toEqual(['cultures', 'phrase', 'zones']);
    for (const interdit of ['Produit-secret', 'substance-secrete', '2010427', 'Vanne-secrete', ferme, moi]) expect(faux.requetes[0]?.brut, interdit).not.toContain(interdit);
  });

  // Ticket coupé le 25 décembre : "irriguer", "fertiliser", "abri" et "observer" viennent en T143d.
  it('la consigne présente le nouveau geste au modèle', async () => {
    await dicter(['saisies']);
    const consigne = (JSON.parse(faux.requetes[0]?.brut ?? '{}') as { messages: { content: string }[] }).messages[0]?.content ?? '';
    for (const mot of ['"traiter"', '"produit"', '"doseUnite"']) expect(consigne, mot).toContain(mot);
  });

  it.each<[string, readonly string[] | undefined]>([['champ absent', undefined], ['sans « saisies »', ['arracher', 'questions']]])('téléphone d’avant (%s) : une ligne bloquée, rien de perdu', async (_n, gestes) => {
    const r = await dicter(gestes);
    expect(r.statut).toBe(200);
    expect(r.corps.actions).toHaveLength(1);
    expect(r.corps.actions?.[0]).toMatchObject({ type: 'fait', tache: 'traitement', problemes: ['culture_manquante', 'emplacement_manquant'] });
    expect(r.corps.actions?.[0]).not.toHaveProperty('mots');
  });

  // Un téléphone resté à T143b annonce 'saisies' et ne sait afficher que « traiter ».
  const TERRAIN = [
    { type: 'irriguer', vanne: '12', duree: 20 },
    { type: 'fertiliser', zone: 'E1', produit: 'compost', dose: 2, doseUnite: 't' },
    { type: 'abri', zone: 'E1', equipement: 'portes', actif: false },
    { type: 'observer', zone: 'E1', nature: 'ravageur', note: 'pucerons' },
  ];
  it('téléphone de T143b (« saisies » sans « terrain ») : le traitement passe, le reste en lignes bloquées qu’il sait lire', async () => {
    faux.repondre({ contenu: { actions: [TRAITER, ...TERRAIN] } });
    const r = await dicter(['arracher', 'questions', 'saisies']);
    expect(r.corps.actions?.map((a) => a.type)).toEqual(['traiter', 'fait', 'fait', 'fait', 'fait']);
    expect(r.corps.actions?.slice(1).map((a) => a.tache)).toEqual(['irrigation', 'apport', 'état de serre', 'observation']);
    for (const a of r.corps.actions?.slice(1) ?? []) {
      expect(a.problemes).toEqual(['culture_manquante', 'emplacement_manquant']);
      expect(a).not.toHaveProperty('mots');
    }
  });

  it('téléphone à jour : les gestes de terrain et leurs mots', async () => {
    faux.repondre({ contenu: { actions: TERRAIN } });
    const r = await dicter(['arracher', 'questions', 'saisies', 'terrain']);
    expect(r.corps.actions?.map((a) => a.type)).toEqual(['irriguer', 'fertiliser', 'abri', 'observer']);
    expect(r.corps.actions?.[0]?.mots).toMatchObject({ vanne: '12', duree: 20, volume: null });
  });

  it('la consigne présente les gestes de terrain', async () => {
    await dicter(['saisies', 'terrain']);
    const consigne = (JSON.parse(faux.requetes[0]?.brut ?? '{}') as { messages: { content: string }[] }).messages[0]?.content ?? '';
    for (const mot of ['"irriguer"', '"fertiliser"', '"abri"', '"observer"', '"vanne"', '"duree"', '"recette"', '"equipement"']) expect(consigne, mot).toContain(mot);
  });
});
