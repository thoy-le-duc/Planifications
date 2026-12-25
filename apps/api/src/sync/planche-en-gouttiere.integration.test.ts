/**
 * Tests d'acceptation T152, serveur — une planche cultivée passe en gouttière sans rien perdre
 * (docs/backlog/T152-planche-en-gouttiere.md, règles 2, 4 et 5), contre un vrai Postgres.
 *
 * ── Contrat ──────────────────────────────────────────────────────────────────────────────────
 *
 * Une déclaration est UN lot : PATCH emplacement { sorte: 'gouttiere', nombre_pains }, PATCH de
 * chaque occupation en cours ou à venir { longueur_m: null, nombre_places, position_m: null }
 * (et PATCH de sa série quand sa densité passe en contenants). Tout ou rien, réservé au gérant.
 * L'occupation d'une plantation pérenne passe de mètres en places dans ce lot-là seulement.
 *
 * Garde-fou (fin de lot) : aucune écriture ne laisse une gouttière avec, en cours ou à venir, une
 * occupation en mètres — ni le changement de sorte, ni une occupation créée, déplacée ou rétablie.
 * Refus ('ecriture_invalide', réponse 200) dont le message dit « gouttière » et « pains » ou
 * « places ». Les occupations passées restent en mètres. Une gouttière DÉJÀ dans ce cas n'est ni
 * corrigée ni bloquée : le reste de ses écritures passe comme avant.
 */
import { calculerDatesSerie, creerGenerateurId, type ParametresItineraire } from '@planif/core';
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type ExpediteurCourriel, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from './test/base-jetable.ts';
import { jargon } from './test/jargon.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-12-24T06:00:00Z');
const expediteurMuet: ExpediteurCourriel = { envoyer: () => Promise.resolve() };

let tic = MAINTENANT.getTime() - 60_000;
const nouvelId = creerGenerateurId({ horloge: () => tic++, aleatoire: (n) => crypto.getRandomValues(new Uint8Array(n)) });
let horloge = MAINTENANT.getTime();
const maintenant = (): Date => new Date(horloge++);

const COMMUNS = { periodeUsage: null, typeAbri: 'serre', dureeAvantRecolteJours: 60, fenetreRecolteJours: 70, margeSecurite: 5, rendementAttendu: null, perenne: null };
const AU_SOL = { mode: 'plant_achete', ...COMMUNS, densite: { facon: 'ecartement', rangsParPlanche: 2, ecartementSurRangCm: 30 } };
const EN_PAINS = { mode: 'plant_achete', ...COMMUNS, densite: { facon: 'contenants', trousParContenant: 12 } };
const PLANTATION = '2027-02-01';
const DATES = calculerDatesSerie(AU_SOL as unknown as ParametresItineraire, { type: 'plantation', date: PLANTATION as never });

interface Ecriture {
  readonly op: 'PUT' | 'PATCH';
  readonly table: string;
  readonly id: string;
  readonly donnees: Record<string, unknown>;
}
interface Refus {
  readonly id: string;
  readonly motif: string;
}

interface Ferme {
  readonly ferme: string;
  readonly jeton: string;
  readonly zone: string;
  readonly saison: string;
  readonly espece: string;
  readonly itineraire: string;
}

decrireAvecBase('T152')('T152 : planche cultivée en gouttière, côté serveur', { timeout: 30_000 }, () => {
  let base: BaseJetable;
  let app: ReturnType<typeof creerApp>;
  let a: Ferme;
  let b: Ferme;
  let equipier: string;
  let compteur = 0;

  async function ferme(cles: TrousseauCles, nom: string): Promise<Ferme> {
    const f = await creerFerme(base.pool, nom);
    const u = await creerUtilisateur(base.pool);
    await ajouterMembre(base.pool, u.id, f, { role: 'gerant' });
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, u.id, MAINTENANT);
    const [zone, saison, famille, espece, itineraire] = Array.from({ length: 5 }, () => randomUUID()) as [string, string, string, string, string];
    await base.pool.query(`INSERT INTO zone (id, ferme_id, nom, type_abri, equipements_abri) VALUES ($1, $2, 'Serre fraises', 'serre', '["portes","chauffage"]')`, [zone, f]);
    await base.pool.query(`INSERT INTO saison (id, ferme_id, nom, debut, fin) VALUES ($1, $2, '2027', '2027-01-01', '2027-12-31')`, [saison, f]);
    await base.pool.query(`INSERT INTO famille (id, ferme_id, nom, delai_retour_minimal_ans, delai_retour_conseille_ans) VALUES ($1, $2, 'Rosacées', 3, 4)`, [famille, f]);
    await base.pool.query(`INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte) VALUES ($1, $2, $3, 'Fraise', 'petit_fruit', false, 'kg')`, [espece, f, famille]);
    await base.pool.query(`INSERT INTO itineraire (id, ferme_id, espece_id, nom, mode, parametres) VALUES ($1, $2, $3, 'Fraise', 'plant_achete', $4)`, [itineraire, f, espece, JSON.stringify(AU_SOL)]);
    return { ferme: f, jeton, zone, saison, espece, itineraire };
  }

  beforeAll(async () => {
    base = await creerBaseJetable('t152_gouttiere');
    const cles: TrousseauCles = { active: await genererCleSignature('cle-t152'), precedentes: [] };
    app = creerApp({ db: drizzle(base.pool), expediteur: expediteurMuet, cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant, envoisMaxParMinute: 1_000_000 });
    a = await ferme(cles, 'Ferme de Benoît');
    b = await ferme(cles, 'Ferme voisine');
    const u = await creerUtilisateur(base.pool);
    await ajouterMembre(base.pool, u.id, a.ferme, { role: 'equipier' });
    equipier = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, u.id, MAINTENANT);
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  // ── Semis directs en base ───────────────────────────────────────────────────────────────

  async function emplacement(f: Ferme, sorte: 'planche' | 'gouttiere' = 'planche'): Promise<string> {
    const id = randomUUID();
    await base.pool.query(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, nombre_pains, actif_du) VALUES ($1, $2, $3, $4, $5, 30, $6, '2024-01-01')`, [
      id,
      f.ferme,
      f.zone,
      `SECRET${String(++compteur)}`,
      sorte,
      sorte === 'gouttiere' ? 30 : null,
    ]);
    return id;
  }

  /** Une série de 30 m et son occupation en mètres sur `sur`. */
  async function cultiver(f: Ferme, sur: string, o: { longueur?: number; passee?: boolean } = {}): Promise<{ serie: string; occupation: string }> {
    const serie = randomUUID();
    const occupation = randomUUID();
    const d = o.passee === true ? calculerDatesSerie(AU_SOL as unknown as ParametresItineraire, { type: 'plantation', date: '2025-02-01' as never }) : DATES;
    const ancre = o.passee === true ? '2025-02-01' : PLANTATION;
    await base.pool.query(
      `INSERT INTO serie (id, ferme_id, saison_id, espece_id, itineraire_id, parametres, ancre_type, ancre_date, prevu_mise_en_place, prevu_debut_recolte, prevu_fin_recolte, longueur_m, statut)
       VALUES ($1, $2, $3, $4, $5, $6, 'plantation', $7, $8, $9, $10, $11, $12)`,
      [serie, f.ferme, f.saison, f.espece, f.itineraire, JSON.stringify(AU_SOL), ancre, d.miseEnPlace, d.debutRecolte, d.finRecolte, o.longueur ?? 30, o.passee === true ? 'terminee' : 'prevue'],
    );
    await base.pool.query(`INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, prevu_du, prevu_au) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
      occupation,
      f.ferme,
      sur,
      serie,
      o.longueur ?? 30,
      d.miseEnPlace,
      d.finRecolte,
    ]);
    return { serie, occupation };
  }

  async function planter(f: Ferme, sur: string): Promise<{ plantation: string; occupation: string }> {
    const plantation = randomUUID();
    const occupation = randomUUID();
    await base.pool.query(`INSERT INTO plantation (id, ferme_id, espece_id, date_plantation, precision_date) VALUES ($1, $2, $3, '2025-03-01', 'jour')`, [plantation, f.ferme, f.espece]);
    await base.pool.query(`INSERT INTO occupation (id, ferme_id, emplacement_id, plantation_id, longueur_m, prevu_du, prevu_au, reel_du) VALUES ($1, $2, $3, $4, 30, '2025-03-01', '9999-12-31', '2025-03-01')`, [
      occupation,
      f.ferme,
      sur,
      plantation,
    ]);
    return { plantation, occupation };
  }

  // ── Écritures du téléphone ──────────────────────────────────────────────────────────────

  const enGouttiere = (id: string, pains = 30): Ecriture => ({ op: 'PATCH', table: 'emplacement', id, donnees: { sorte: 'gouttiere', nombre_pains: pains } });
  const enPlaces = (id: string, places = 30): Ecriture => ({ op: 'PATCH', table: 'occupation', id, donnees: { longueur_m: null, nombre_places: places, position_m: null } });
  const serieEnPains = (id: string, plants = 360): Ecriture => ({ op: 'PATCH', table: 'serie', id, donnees: { parametres: JSON.stringify(EN_PAINS), longueur_m: null, nombre_plants: plants } });

  async function lot(ecritures: readonly Ecriture[], jeton = a.jeton): Promise<readonly Refus[]> {
    const res = await app.request('/sync/upload', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` },
      body: JSON.stringify({ ecritures }),
    });
    expect(res.status).toBe(200);
    return ((await res.json()) as { refus: Refus[] }).refus;
  }

  async function ligne(table: string, id: string): Promise<Record<string, unknown>> {
    const r = await base.pool.query<{ l: Record<string, unknown> }>(`SELECT to_jsonb(t) AS l FROM ${table} t WHERE id = $1`, [id]);
    return r.rows[0]?.l ?? {};
  }

  async function messages(ids: readonly string[]): Promise<string> {
    const r = await base.pool.query<{ message: string }>(`SELECT message FROM refus_synchro WHERE ligne_id = ANY($1)`, [ids]);
    return r.rows.map((x) => x.message).join(' | ');
  }

  async function modifications(id: string): Promise<number> {
    const r = await base.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM modification WHERE ligne_id = $1`, [id]);
    return r.rows[0]?.n ?? 0;
  }

  const metres = { longueur_m: 30, nombre_places: null };

  /** Refusé pour la bonne raison : la phrase dit la gouttière et les pains (ou places), sans jargon. */
  async function refusePourLaGouttiere(ecritures: readonly Ecriture[], jeton = a.jeton): Promise<void> {
    const refus = await lot(ecritures, jeton);
    expect(refus.length, 'refusé').toBeGreaterThan(0);
    expect(refus.filter((r) => r.motif !== 'ecriture_invalide')).toEqual([]);
    const m = await messages(ecritures.map((e) => e.id));
    expect(m).toMatch(/gouttière/);
    expect(m).toMatch(/pains|places/);
    expect(jargon(m)).toEqual([]);
  }

  // ── La déclaration ──────────────────────────────────────────────────────────────────────

  it('planche, séries et occupations dans le même lot : tout écrit, la serre reste une serre ; renvoyé, rien en double', async () => {
    const p = await emplacement(a);
    const un = await cultiver(a, p, { longueur: 10 });
    const deux = await cultiver(a, p, { longueur: 20 });
    const ecritures = [enGouttiere(p), serieEnPains(un.serie, 120), enPlaces(un.occupation, 10), serieEnPains(deux.serie, 240), enPlaces(deux.occupation, 20)];
    expect(await lot(ecritures)).toEqual([]);
    expect(await ligne('emplacement', p)).toMatchObject({ sorte: 'gouttiere', nombre_pains: 30 });
    expect(await ligne('occupation', un.occupation)).toMatchObject({ longueur_m: null, nombre_places: 10 });
    expect(await ligne('occupation', deux.occupation)).toMatchObject({ longueur_m: null, nombre_places: 20 });
    expect(await ligne('zone', a.zone)).toMatchObject({ type_abri: 'serre', equipements_abri: ['portes', 'chauffage'] });
    const avant = await modifications(un.occupation);
    expect(await lot(ecritures)).toEqual([]);
    expect(await modifications(un.occupation)).toBe(avant);
  });

  it('plantation pérenne sur la planche : ses mètres passent en places dans ce lot', async () => {
    const p = await emplacement(a);
    const { plantation, occupation } = await planter(a, p);
    expect(await lot([enGouttiere(p), enPlaces(occupation)])).toEqual([]);
    expect(await ligne('occupation', occupation)).toMatchObject({ plantation_id: plantation, longueur_m: null, nombre_places: 30, emplacement_id: p, supprime_le: null });
  });

  it('plantation pérenne : hors déclaration, sa place reste figée', async () => {
    const p = await emplacement(a);
    const { occupation } = await planter(a, p);
    expect((await lot([enPlaces(occupation)])).map((r) => r.motif)).toEqual(['ecriture_invalide']);
    expect(await ligne('occupation', occupation)).toMatchObject(metres);
  });

  it('annulation : le lot inverse remet la planche et les mètres', async () => {
    const p = await emplacement(a);
    const s = await cultiver(a, p);
    const pl = await emplacement(a);
    const per = await planter(a, pl);
    expect(await lot([enGouttiere(p), serieEnPains(s.serie), enPlaces(s.occupation), enGouttiere(pl), enPlaces(per.occupation)])).toEqual([]);
    const retour = (e: string): Ecriture => ({ op: 'PATCH', table: 'emplacement', id: e, donnees: { sorte: 'planche', nombre_pains: null } });
    const enMetres = (o: string): Ecriture => ({ op: 'PATCH', table: 'occupation', id: o, donnees: { longueur_m: 30, nombre_places: null, position_m: null } });
    expect(
      await lot([retour(p), { op: 'PATCH', table: 'serie', id: s.serie, donnees: { parametres: JSON.stringify(AU_SOL), longueur_m: 30, nombre_plants: null } }, enMetres(s.occupation), retour(pl), enMetres(per.occupation)]),
    ).toEqual([]);
    for (const [e, o] of [[p, s.occupation], [pl, per.occupation]] as const) {
      expect(await ligne('emplacement', e)).toMatchObject({ sorte: 'planche', nombre_pains: null });
      expect(await ligne('occupation', o)).toMatchObject(metres);
    }
  });

  it('les occupations passées restent en mètres : le changement de la planche seule suffit', async () => {
    const p = await emplacement(a);
    const s = await cultiver(a, p, { passee: true });
    expect(await lot([enGouttiere(p)])).toEqual([]);
    expect(await ligne('occupation', s.occupation)).toMatchObject(metres);
  });

  it('lot tout ou rien : une seule planche sans ses places, rien n’est écrit', async () => {
    const [p, q] = [await emplacement(a), await emplacement(a)];
    const un = await cultiver(a, p);
    const deux = await cultiver(a, q);
    await refusePourLaGouttiere([enGouttiere(p), enPlaces(un.occupation), enGouttiere(q)]);
    for (const e of [p, q]) expect(await ligne('emplacement', e)).toMatchObject({ sorte: 'planche', nombre_pains: null });
    for (const o of [un.occupation, deux.occupation]) expect(await ligne('occupation', o)).toMatchObject(metres);
  });

  // ── Droits ──────────────────────────────────────────────────────────────────────────────

  it('équipier : la déclaration est refusée en entier', async () => {
    const p = await emplacement(a);
    const s = await cultiver(a, p);
    const refus = await lot([enGouttiere(p), serieEnPains(s.serie), enPlaces(s.occupation)], equipier);
    expect(refus).toHaveLength(3);
    expect(await ligne('emplacement', p)).toMatchObject({ sorte: 'planche' });
    expect(await ligne('occupation', s.occupation)).toMatchObject(metres);
  });

  it('équipier, en deux envois (les places, puis la planche) : la planche reste une planche', async () => {
    const p = await emplacement(a);
    const s = await cultiver(a, p);
    await lot([serieEnPains(s.serie), enPlaces(s.occupation)], equipier);
    expect(await lot([enGouttiere(p)], equipier)).toHaveLength(1);
    expect(await ligne('emplacement', p)).toMatchObject({ sorte: 'planche' });
  });

  it('équipier : une planche sans culture change de sorte comme avant', async () => {
    const p = await emplacement(a);
    expect(await lot([enGouttiere(p)], equipier)).toEqual([]);
  });

  it('autre ferme : refusée en entier, rien ne change, et ses refus ne disent rien de la ferme visée', async () => {
    const p = await emplacement(a);
    const s = await cultiver(a, p);
    const ecritures = [enGouttiere(p), enPlaces(s.occupation)];
    expect(await lot(ecritures, b.jeton)).toHaveLength(2);
    expect(await ligne('emplacement', p)).toMatchObject({ sorte: 'planche' });
    expect(await ligne('occupation', s.occupation)).toMatchObject(metres);
    expect(await messages([p, s.occupation])).not.toMatch(/SECRET|Benoît/);
  });

  it('autre ferme : une occupation chez soi ne peut pas viser la planche du voisin', async () => {
    const chezA = await emplacement(a);
    const chezB = await emplacement(b);
    const s = await cultiver(b, chezB);
    const refus = await lot([{ op: 'PATCH', table: 'occupation', id: s.occupation, donnees: { emplacement_id: chezA, longueur_m: null, nombre_places: 30 } }], b.jeton);
    expect(refus.map((r) => r.motif)).toEqual(['ecriture_invalide']);
    expect(await ligne('occupation', s.occupation)).toMatchObject({ emplacement_id: chezB });
  });

  // ── Le garde-fou, par tous les chemins ──────────────────────────────────────────────────

  it('vieux téléphone : sorte seule, sans pains ni occupations, sur une planche cultivée : refusé, puis sa file continue', async () => {
    const p = await emplacement(a);
    const s = await cultiver(a, p);
    await refusePourLaGouttiere([{ op: 'PATCH', table: 'emplacement', id: p, donnees: { sorte: 'gouttiere' } }]);
    expect(await ligne('emplacement', p)).toMatchObject({ sorte: 'planche', nombre_pains: null });
    expect(await ligne('occupation', s.occupation)).toMatchObject(metres);
    const libre = await emplacement(a);
    expect(await lot([{ op: 'PATCH', table: 'emplacement', id: libre, donnees: { code: 'APRES-REFUS' } }])).toEqual([]);
  });

  it('planche cultivée par une pérenne, changée de sorte seule : refusée', async () => {
    const p = await emplacement(a);
    await planter(a, p);
    await refusePourLaGouttiere([enGouttiere(p)]);
    expect(await ligne('emplacement', p)).toMatchObject({ sorte: 'planche' });
  });

  it('nouvelle série posée en mètres sur une gouttière : refusée', async () => {
    const g = await emplacement(a, 'gouttiere');
    const serie = nouvelId();
    const occupation = nouvelId();
    await refusePourLaGouttiere([
      {
        op: 'PUT',
        table: 'serie',
        id: serie,
        donnees: { ferme_id: a.ferme, saison_id: a.saison, espece_id: a.espece, variete_id: null, itineraire_id: a.itineraire, parametres: JSON.stringify(AU_SOL), ancre_type: 'plantation', ancre_date: PLANTATION, prevu_semis_pepiniere: null, prevu_mise_en_place: DATES.miseEnPlace, prevu_debut_recolte: DATES.debutRecolte, prevu_fin_recolte: DATES.finRecolte, longueur_m: 30, nombre_plants: null, statut: 'prevue', rotation_acceptee: null },
      },
      {
        op: 'PUT',
        table: 'occupation',
        id: occupation,
        donnees: { ferme_id: a.ferme, emplacement_id: g, serie_id: serie, plantation_id: null, evenement_id: null, longueur_m: 30, nombre_places: null, position_m: null, prevu_du: DATES.miseEnPlace, prevu_au: DATES.finRecolte, reel_du: null, reel_au: null },
      },
    ]);
    expect(await ligne('serie', serie)).toEqual({});
    expect(await ligne('occupation', occupation)).toEqual({});
  });

  it('nouvelle plantation posée en mètres sur une gouttière : refusée', async () => {
    const g = await emplacement(a, 'gouttiere');
    const plantation = nouvelId();
    const occupation = nouvelId();
    await refusePourLaGouttiere([
      { op: 'PUT', table: 'plantation', id: plantation, donnees: { ferme_id: a.ferme, espece_id: a.espece, variete_id: null, date_plantation: '2026-12-01', precision_date: 'jour', nombre_plants: null, date_arrachage: null } },
      {
        op: 'PUT',
        table: 'occupation',
        id: occupation,
        donnees: { ferme_id: a.ferme, emplacement_id: g, serie_id: null, plantation_id: plantation, evenement_id: null, longueur_m: 30, nombre_places: null, position_m: null, prevu_du: '2026-12-01', prevu_au: '9999-12-31', reel_du: '2026-12-01', reel_au: null },
      },
    ]);
    expect(await ligne('occupation', occupation)).toEqual({});
  });

  it('série déplacée en mètres d’une planche vers une gouttière : refusée', async () => {
    const p = await emplacement(a);
    const g = await emplacement(a, 'gouttiere');
    const s = await cultiver(a, p);
    await refusePourLaGouttiere([{ op: 'PATCH', table: 'occupation', id: s.occupation, donnees: { emplacement_id: g } }]);
    expect(await ligne('occupation', s.occupation)).toMatchObject({ emplacement_id: p, ...metres });
  });

  it('occupation supprimée puis rétablie après le passage en gouttière (« Annuler » tardif) : refusée', async () => {
    const p = await emplacement(a);
    const s = await cultiver(a, p);
    await base.pool.query(`UPDATE occupation SET supprime_le = now() WHERE id = $1`, [s.occupation]);
    expect(await lot([enGouttiere(p)])).toEqual([]);
    await refusePourLaGouttiere([{ op: 'PATCH', table: 'occupation', id: s.occupation, donnees: { supprime_le: null } }]);
    expect((await ligne('occupation', s.occupation)).supprime_le).not.toBeNull();
  });

  it('culture passée, restée en mètres, rouverte sur la gouttière : refusée', async () => {
    const p = await emplacement(a);
    const { occupation } = await planter(a, p);
    await base.pool.query(`UPDATE plantation SET date_arrachage = '2026-12-01' WHERE id = (SELECT plantation_id FROM occupation WHERE id = $1)`, [occupation]);
    await base.pool.query(`UPDATE occupation SET reel_au = '2026-12-01' WHERE id = $1`, [occupation]);
    expect(await lot([enGouttiere(p)])).toEqual([]);
    const plantation = String((await ligne('occupation', occupation)).plantation_id);
    await refusePourLaGouttiere([
      { op: 'PATCH', table: 'plantation', id: plantation, donnees: { date_arrachage: null } },
      { op: 'PATCH', table: 'occupation', id: occupation, donnees: { reel_au: null } },
    ]);
    expect(await ligne('occupation', occupation)).toMatchObject({ reel_au: '2026-12-01' });
  });

  // ── Les gouttières déjà dans ce cas ─────────────────────────────────────────────────────

  it('gouttière déjà en défaut : ni corrigée ni bloquée (code, longueur), puis corrigée par la même déclaration', async () => {
    const g = await emplacement(a, 'gouttiere');
    const s = await cultiver(a, g);
    expect(await lot([{ op: 'PATCH', table: 'emplacement', id: g, donnees: { code: 'G-ANCIENNE' } }])).toEqual([]);
    expect(await lot([{ op: 'PATCH', table: 'occupation', id: s.occupation, donnees: { reel_du: '2026-12-20' } }])).toEqual([]);
    // T157, règle 4 : accepté sans effet, le serveur calcule cette date. Une longueur, elle, s'écrit (une gouttière ne prend pas de position).
    expect(await ligne('occupation', s.occupation)).toMatchObject({ ...metres, reel_du: null });
    expect(await lot([{ op: 'PATCH', table: 'occupation', id: s.occupation, donnees: { longueur_m: 20 } }])).toEqual([]);
    expect(await ligne('occupation', s.occupation)).toMatchObject({ ...metres, longueur_m: 20 });
    expect(await lot([serieEnPains(s.serie), enPlaces(s.occupation)])).toEqual([]);
    expect(await ligne('occupation', s.occupation)).toMatchObject({ longueur_m: null, nombre_places: 30 });
  });

  // ── Relecture critique : rouvrir en convertissant, et le chemin inverse ─────────────────

  /** Une pérenne arrachée, restée en mètres, sur une gouttière déclarée depuis. */
  async function arracheeSurGouttiere(): Promise<{ plantation: string; occupation: string; gouttiere: string }> {
    const p = await emplacement(a);
    const { plantation, occupation } = await planter(a, p);
    await base.pool.query(`UPDATE plantation SET date_arrachage = '2026-12-01' WHERE id = $1`, [plantation]);
    await base.pool.query(`UPDATE occupation SET reel_au = '2026-12-01' WHERE id = $1`, [occupation]);
    expect(await lot([enGouttiere(p)])).toEqual([]);
    return { plantation, occupation, gouttiere: p };
  }
  const rouvrir = (x: { plantation: string; occupation: string }): Ecriture[] => [
    { op: 'PATCH', table: 'plantation', id: x.plantation, donnees: { date_arrachage: null } },
    { op: 'PATCH', table: 'occupation', id: x.occupation, donnees: { reel_au: null } },
  ];

  it('gérant : arrachage annulé et compté en pains dans le même lot', async () => {
    const x = await arracheeSurGouttiere();
    expect(await lot([...rouvrir(x), enPlaces(x.occupation)])).toEqual([]);
    expect(await ligne('occupation', x.occupation)).toMatchObject({ reel_au: null, longueur_m: null, nombre_places: 30 });
  });

  it('sans conversion : la phrase dit ce qui se passe et un geste possible ; équipier : refusé même avec', async () => {
    const x = await arracheeSurGouttiere();
    await refusePourLaGouttiere(rouvrir(x));
    expect(await messages([x.plantation, x.occupation])).toMatch(/gérant/);
    expect((await lot([...rouvrir(x), enPlaces(x.occupation)], equipier)).length).toBeGreaterThan(0);
    expect(await ligne('occupation', x.occupation)).toMatchObject({ reel_au: '2026-12-01', ...metres });
  });

  const enPlanche = (id: string): Ecriture => ({ op: 'PATCH', table: 'emplacement', id, donnees: { sorte: 'planche', nombre_pains: null } });
  const enMetres = (id: string): Ecriture => ({ op: 'PATCH', table: 'occupation', id, donnees: { longueur_m: 30, nombre_places: null, position_m: null } });
  async function gouttiereCultivee(): Promise<{ gouttiere: string; occupation: string }> {
    const g = await emplacement(a);
    const { occupation } = await planter(a, g);
    expect(await lot([enGouttiere(g), enPlaces(occupation)])).toEqual([]);
    return { gouttiere: g, occupation };
  }

  it('gouttière cultivée repassée en planche seule : refusée, sans bloquer la file', async () => {
    const { gouttiere, occupation } = await gouttiereCultivee();
    const refus = await lot([enPlanche(gouttiere)]);
    expect(refus.map((r) => r.motif)).toEqual(['ecriture_invalide']);
    const m = await messages([gouttiere]);
    expect(m).toMatch(/planche/);
    expect(m).toMatch(/pains/);
    expect(jargon(m)).toEqual([]);
    expect(await ligne('emplacement', gouttiere)).toMatchObject({ sorte: 'gouttiere', nombre_pains: 30 });
    expect(await ligne('occupation', occupation)).toMatchObject({ nombre_places: 30 });
    expect(await lot([{ op: 'PATCH', table: 'emplacement', id: await emplacement(a), donnees: { code: 'APRES-RETOUR' } }])).toEqual([]);
  });

  it('… avec ses cultures en mètres : gérant accepté, équipier refusé', async () => {
    const { gouttiere, occupation } = await gouttiereCultivee();
    expect((await lot([enPlanche(gouttiere), enMetres(occupation)], equipier)).length).toBeGreaterThan(0);
    expect(await ligne('emplacement', gouttiere)).toMatchObject({ sorte: 'gouttiere' });
    expect(await lot([enPlanche(gouttiere), enMetres(occupation)])).toEqual([]);
    expect(await ligne('occupation', occupation)).toMatchObject(metres);
  });

  it('culture en pains posée sur une planche : refusée', async () => {
    const p = await emplacement(a);
    const s = await cultiver(a, p);
    expect((await lot([enPlaces(s.occupation)])).map((r) => r.motif)).toEqual(['ecriture_invalide']);
    expect(await ligne('occupation', s.occupation)).toMatchObject(metres);
  });

  it('planche déjà cultivée en pains : ses autres écritures passent, puis le gérant la remet en mètres', async () => {
    const p = await emplacement(a);
    const { occupation } = await planter(a, p);
    await base.pool.query(`UPDATE occupation SET longueur_m = NULL, nombre_places = 30 WHERE id = $1`, [occupation]);
    expect(await lot([{ op: 'PATCH', table: 'emplacement', id: p, donnees: { code: 'P-ANCIENNE' } }])).toEqual([]);
    expect(await lot([enMetres(occupation)])).toEqual([]);
    expect(await ligne('occupation', occupation)).toMatchObject(metres);
  });
});
