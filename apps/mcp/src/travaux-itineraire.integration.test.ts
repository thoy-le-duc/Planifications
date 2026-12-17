/**
 * T104, complément du développeur : `travaux_du_jour` rend aussi les travaux prévus des
 * itinéraires (T22), datés par le cœur comme l'écran Aujourd'hui, et la mise en place d'un semis
 * direct est un semis. Séries terminées ou supprimées, et autres fermes : jamais.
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
const MAINTENANT = new Date('2026-04-10T08:00:00Z');

const travail = (t: Record<string, unknown>) => ({ repetition: null, outil: null, produit: null, tempsEstime: null, ...t });
const TRAVAUX = [
  travail({ categorie: 'travail_sol', type: 'grelinette', repere: 'mise_en_place', decalageJours: -10, outil: 'grelinette' }),
  travail({ categorie: 'entretien', type: 'désherbage', repere: 'mise_en_place', decalageJours: 14, repetition: { tousLesJours: 14, repereFin: 'debut_recolte' } }),
];

const parametres = (mode: string) => ({
  mode,
  densite: { facon: 'ecartement', rangsParPlanche: 3, ecartementSurRangCm: 30 },
  dureePepiniereJours: mode === 'plant_maison' ? 28 : null,
  periodeUsage: null,
  typeAbri: 'tunnel',
  dureeAvantRecolteJours: 50,
  fenetreRecolteJours: 14,
  margeSecurite: 10,
  rendementAttendu: null,
  perenne: null,
  travauxPrevus: TRAVAUX,
});

decrireAvecBase('T104')('T104 : travaux prévus des itinéraires dans travaux_du_jour', { timeout: 60_000 }, () => {
  let base: BaseJetable;
  let cles: TrousseauCles;
  let client: Client;
  const ids = { ferme: '', emplacement: '', directe: '', terminee: '', autre: '' };

  async function serie(fermeId: string, mode: string, miseEnPlace: string, statut = 'en_cours'): Promise<string> {
    const [famille, espece, itineraire, saison, id] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await base.pool.query(`INSERT INTO famille (id, ferme_id, nom, delai_retour_minimal_ans, delai_retour_conseille_ans) VALUES ($1, $2, 'Chénopodiacées', 2, 3)`, [famille, fermeId]);
    await base.pool.query(`INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte) VALUES ($1, $2, $3, 'Épinard', 'legume', false, 'kg')`, [espece, fermeId, famille]);
    await base.pool.query(`INSERT INTO itineraire (id, ferme_id, espece_id, nom, mode, parametres) VALUES ($1, $2, $3, 'Printemps', $4, $5)`, [itineraire, fermeId, espece, mode, JSON.stringify(parametres(mode))]);
    await base.pool.query(`INSERT INTO saison (id, ferme_id, nom, debut, fin) VALUES ($1, $2, '2026', '2026-01-01', '2026-12-31')`, [saison, fermeId]);
    await base.pool.query(
      `INSERT INTO serie (id, ferme_id, saison_id, espece_id, itineraire_id, parametres, ancre_type, ancre_date,
                          prevu_semis_pepiniere, prevu_mise_en_place, prevu_debut_recolte, prevu_fin_recolte, longueur_m, statut)
       VALUES ($1, $2, $3, $4, $5, $6, 'plantation', $7, NULL, $7, $7::date + 50, $7::date + 64, 30, $8)`,
      [id, fermeId, saison, espece, itineraire, JSON.stringify(parametres(mode)), miseEnPlace, statut],
    );
    return id;
  }

  beforeAll(async () => {
    base = await creerBaseJetable('t104t');
    cles = { active: await genererCleSignature('cle-t104t'), precedentes: [] };
    ids.ferme = await creerFerme(base.pool, 'Ferme Epsilon');
    const u = await creerUtilisateur(base.pool);
    await ajouterMembre(base.pool, u.id, ids.ferme, { role: 'equipier' });
    ids.directe = await serie(ids.ferme, 'semis_direct', '2026-04-10');
    ids.terminee = await serie(ids.ferme, 'semis_direct', '2026-04-10', 'terminee');
    const autreFerme = await creerFerme(base.pool, 'Ferme Zêta');
    ids.autre = await serie(autreFerme, 'semis_direct', '2026-04-10');
    const [cote, coteServeur] = InMemoryTransport.createLinkedPair();
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, u.id, MAINTENANT);
    await creerServeur({ pool: base.pool, cles, emetteur: EMETTEUR, audience: AUDIENCE, jeton, fermeId: ids.ferme, maintenant: () => MAINTENANT }).connect(coteServeur);
    client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(cote);
  });

  afterAll(async () => {
    await client.close();
    await base.supprimer();
  });

  async function lignes(date: string): Promise<Record<string, unknown>[]> {
    const r = (await client.callTool({ name: 'travaux_du_jour', arguments: { date } })) as { isError?: boolean; structuredContent?: { lignes: Record<string, unknown>[] } };
    expect(r.isError ?? false).toBe(false);
    return r.structuredContent?.lignes ?? [];
  }

  it('la mise en place d’un semis direct est un semis ; séries terminées et autres fermes écartées', async () => {
    const l = await lignes('2026-04-10');
    expect(l.map((x) => [x.type, x.serie_id])).toEqual([['semis', ids.directe]]);
    expect(JSON.stringify(l)).not.toContain(ids.autre);
    expect(JSON.stringify(l)).not.toContain(ids.terminee);
  });

  it('un travail prévu tombe à sa date : grelinette 10 j avant, désherbage tous les 14 j jusqu’au début de récolte', async () => {
    expect(await lignes('2026-03-31')).toMatchObject([{ type: 'travail', travail: 'grelinette', categorie: 'travail_sol', outil: 'grelinette', serie_id: ids.directe }]);
    for (const d of ['2026-04-24', '2026-05-08', '2026-05-22']) expect((await lignes(d)).map((x) => [x.type, x.travail]), d).toEqual([['travail', 'désherbage']]);
    // Début de récolte le 2026-05-30 : plus de désherbage au-delà (2026-06-05 serait la suivante).
    expect(await lignes('2026-06-05')).toEqual([]);
    expect(await lignes('2026-04-25')).toEqual([]);
  });
});
