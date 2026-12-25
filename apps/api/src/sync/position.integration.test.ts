/**
 * Tests d'acceptation T144, serveur — la position d'une culture sur sa planche (`position_m`),
 * contre un vrai Postgres.
 *
 * ── Contrat ──────────────────────────────────────────────────────────────────────────────────
 *
 * Une écriture d'occupation qui PORTE une position (`position_m` non nul dans le PUT ou le PATCH) :
 *   - refusée ('ecriture_invalide', réponse 200, en français sans jargon) : position sur une gouttière,
 *     négative ou démesurée, ou planche d'une autre ferme ;
 *   - acceptée et gardée, même si elle dépasse la planche ou recouvre une autre culture : c'est un conflit
 *     affiché (T03), pas un refus (T10e, décision 7). Hors ligne d'abord : deux téléphones qui plantent au
 *     même endroit chacun de leur côté ne perdent ni l'un ni l'autre leur saisie.
 * Une écriture SANS position (téléphone d'avant, décalage de dates, longueur changée seule) est
 * acceptée comme aujourd'hui. Renvoyer un lot déjà reçu ne refuse rien. Une autre ferme : même
 * réponse que si la planche était vide.
 */
import { calculerDatesSerie, detecterConflits, type Emplacement, type Occupation, type ParametresItineraire } from '@planif/core';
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
let horloge = MAINTENANT.getTime();

const AU_SOL = { mode: 'plant_achete', periodeUsage: null, typeAbri: 'serre', dureeAvantRecolteJours: 60, fenetreRecolteJours: 70, margeSecurite: 5, rendementAttendu: null, perenne: null, densite: { facon: 'ecartement', rangsParPlanche: 1, ecartementSurRangCm: 50 } };
const dates = (plantation: string) => calculerDatesSerie(AU_SOL as unknown as ParametresItineraire, { type: 'plantation', date: plantation as never });
const PRINTEMPS = '2027-02-01';
const APRES = '2027-07-01';

interface Ecriture {
  readonly op: 'PUT' | 'PATCH';
  readonly table: string;
  readonly id: string;
  readonly donnees: Record<string, unknown>;
}
interface Ferme {
  readonly ferme: string;
  readonly jeton: string;
  readonly zone: string;
  readonly saison: string;
  readonly espece: string;
  readonly itineraire: string;
}

decrireAvecBase('T144')('T144 : position sur la planche, côté serveur', { timeout: 30_000 }, () => {
  let base: BaseJetable;
  let app: ReturnType<typeof creerApp>;
  let a: Ferme;
  let b: Ferme;
  let compteur = 0;

  async function ferme(cles: TrousseauCles, nom: string): Promise<Ferme> {
    const f = await creerFerme(base.pool, nom);
    const u = await creerUtilisateur(base.pool);
    await ajouterMembre(base.pool, u.id, f, { role: 'gerant' });
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, u.id, MAINTENANT);
    const [zone, saison, famille, espece, itineraire] = Array.from({ length: 5 }, () => randomUUID()) as [string, string, string, string, string];
    await base.pool.query(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, 'Serre', 'serre')`, [zone, f]);
    await base.pool.query(`INSERT INTO saison (id, ferme_id, nom, debut, fin) VALUES ($1, $2, '2027', '2027-01-01', '2027-12-31')`, [saison, f]);
    await base.pool.query(`INSERT INTO famille (id, ferme_id, nom, delai_retour_minimal_ans, delai_retour_conseille_ans) VALUES ($1, $2, 'Solanacées', 3, 4)`, [famille, f]);
    await base.pool.query(`INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte) VALUES ($1, $2, $3, 'Tomate', 'legume', false, 'kg')`, [espece, f, famille]);
    await base.pool.query(`INSERT INTO itineraire (id, ferme_id, espece_id, nom, mode, parametres) VALUES ($1, $2, $3, 'Tomate', 'plant_achete', $4)`, [itineraire, f, espece, JSON.stringify(AU_SOL)]);
    return { ferme: f, jeton, zone, saison, espece, itineraire };
  }

  beforeAll(async () => {
    base = await creerBaseJetable('t144_position');
    const cles: TrousseauCles = { active: await genererCleSignature('cle-t144'), precedentes: [] };
    app = creerApp({ db: drizzle(base.pool), expediteur: expediteurMuet, cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant: () => new Date(horloge++), envoisMaxParMinute: 1_000_000 });
    a = await ferme(cles, 'Ferme de Benoît');
    b = await ferme(cles, 'Ferme voisine');
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  async function emplacement(f: Ferme, sorte: 'planche' | 'gouttiere' = 'planche'): Promise<string> {
    const id = randomUUID();
    await base.pool.query(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, nombre_pains, actif_du) VALUES ($1, $2, $3, $4, $5, 40, $6, '2024-01-01')`, [id, f.ferme, f.zone, `SECRET${String(++compteur)}`, sorte, sorte === 'gouttiere' ? 40 : null]);
    return id;
  }

  async function lot(ecritures: readonly Ecriture[], jeton = a.jeton): Promise<readonly { id: string; motif: string }[]> {
    const res = await app.request('/sync/upload', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` }, body: JSON.stringify({ ecritures }) });
    expect(res.status).toBe(200);
    return ((await res.json()) as { refus: { id: string; motif: string }[] }).refus;
  }

  /** Une série et une occupation neuves, comme le téléphone les envoie. */
  function serie(f: Ferme, sur: string, position: number | null, longueur: number, plantation = PRINTEMPS, gouttiere = false) {
    const s = randomUUID();
    const o = randomUUID();
    const d = dates(plantation);
    const ecritures: Ecriture[] = [
      { op: 'PUT', table: 'serie', id: s, donnees: { ferme_id: f.ferme, saison_id: f.saison, espece_id: f.espece, variete_id: null, itineraire_id: f.itineraire, parametres: JSON.stringify(AU_SOL), ancre_type: 'plantation', ancre_date: plantation, prevu_semis_pepiniere: null, prevu_mise_en_place: d.miseEnPlace, prevu_debut_recolte: d.debutRecolte, prevu_fin_recolte: d.finRecolte, longueur_m: longueur, nombre_plants: null, statut: 'prevue', rotation_acceptee: null } },
      { op: 'PUT', table: 'occupation', id: o, donnees: { ferme_id: f.ferme, emplacement_id: sur, serie_id: s, plantation_id: null, evenement_id: null, longueur_m: gouttiere ? null : longueur, nombre_places: gouttiere ? longueur : null, position_m: position, prevu_du: d.miseEnPlace, prevu_au: d.finRecolte, reel_du: null, reel_au: null } },
    ];
    return { s, o, ecritures };
  }

  async function occupation(id: string): Promise<Record<string, unknown>> {
    const r = await base.pool.query<{ l: Record<string, unknown> }>(`SELECT to_jsonb(t) AS l FROM occupation t WHERE id = $1`, [id]);
    return r.rows[0]?.l ?? {};
  }
  async function messages(ids: readonly string[]): Promise<string> {
    const r = await base.pool.query<{ message: string }>(`SELECT message FROM refus_synchro WHERE ligne_id = ANY($1) ORDER BY cree_le`, [ids]);
    return r.rows.map((x) => x.message).join(' | ');
  }
  async function accepte(ecritures: readonly Ecriture[], jeton = a.jeton): Promise<void> {
    expect(await lot(ecritures, jeton)).toEqual([]);
  }
  async function refuse(ecritures: readonly Ecriture[], attendu: RegExp): Promise<void> {
    const refus = await lot(ecritures);
    expect(refus.length, 'refusé').toBeGreaterThan(0);
    expect(refus.filter((r) => r.motif !== 'ecriture_invalide')).toEqual([]);
    const m = await messages(ecritures.map((e) => e.id));
    expect(m).toMatch(attendu);
    expect(jargon(m)).toEqual([]);
  }

  /** Les conflits que le cœur voit sur une planche, d'après ce que la base a gardé. */
  async function conflits(sur: string): Promise<{ sorte: string; occupations: readonly string[] }[]> {
    const e = await base.pool.query<{ longueur: number; zone_id: string }>(`SELECT longueur_m::float8 AS longueur, zone_id FROM emplacement WHERE id = $1`, [sur]);
    const o = await base.pool.query<{ id: string; longueur: number; position: number | null; du: string; au: string }>(
      `SELECT id, longueur_m::float8 AS longueur, position_m::float8 AS position, prevu_du::text AS du, prevu_au::text AS au FROM occupation WHERE emplacement_id = $1 AND supprime_le IS NULL ORDER BY cree_le, id`,
      [sur],
    );
    const planche = { id: sur, supprimeLe: null, sorte: 'planche', longueurM: e.rows[0]?.longueur, actifDu: '2024-01-01', actifAu: null } as unknown as Emplacement;
    const occupations = o.rows.map((l) => ({ id: l.id, supprimeLe: null, emplacementId: sur, occupant: { sorte: 'serie', serieId: l.id }, place: { unite: 'longueur', longueurM: l.longueur }, positionM: l.position, prevuDu: l.du, prevuAu: l.au, reel: null }) as unknown as Occupation);
    return detecterConflits(planche, occupations).map((c) => ({ sorte: c.sorte, occupations: [...c.occupations].sort() }));
  }

  it('position acceptée et gardée ; lot renvoyé : aucun refus ; deux téléphones hors ligne au même endroit : les deux saisies sont gardées, et le conflit se voit', async () => {
    const p = await emplacement(a);
    const premiere = serie(a, p, 0, 30);
    await accepte(premiere.ecritures);
    await accepte(premiere.ecritures);
    expect(await occupation(premiere.o)).toMatchObject({ position_m: 0, longueur_m: 30 });
    const dessus = serie(a, p, 29.99, 5);
    await accepte(dessus.ecritures);
    expect(await occupation(premiere.o)).toMatchObject({ position_m: 0, longueur_m: 30, supprime_le: null });
    expect(await occupation(dessus.o)).toMatchObject({ position_m: 29.99, longueur_m: 5, supprime_le: null });
    expect(await conflits(p)).toEqual([{ sorte: 'chevauchement', occupations: [premiere.o, dessus.o].sort() }]);
    // Bout à bout au centimètre : permis.
    const suite = serie(a, p, 30, 10);
    await accepte(suite.ecritures);
    expect(await occupation(suite.o)).toMatchObject({ position_m: 30 });
  });

  it('bornes : une culture qui dépasse la planche est gardée, c’est un conflit ; une position négative ou démesurée est refusée', async () => {
    const p = await emplacement(a);
    const deborde = serie(a, p, 30.01, 10);
    await accepte(deborde.ecritures);
    expect(await conflits(p)).toEqual([{ sorte: 'depassement', occupations: [deborde.o] }]);
    for (const position of [-1, 1_000_000]) {
      const folle = serie(a, await emplacement(a), position, 10);
      await refuse(folle.ecritures, /position/i);
      expect(await occupation(folle.o)).toEqual({});
    }
  });

  it('pas de position sur une gouttière', async () => {
    const g = await emplacement(a, 'gouttiere');
    const posee = serie(a, g, 0, 10, PRINTEMPS, true);
    await refuse(posee.ecritures, /gouttière|position|place/i);
    await accepte(serie(a, g, null, 10, PRINTEMPS, true).ecritures);
  });

  it('même place à une autre saison, ou à la place d’une culture supprimée : permis, sans conflit ; dans le même lot, l’une sur l’autre : gardées, en conflit', async () => {
    const p = await emplacement(a);
    const premiere = serie(a, p, 0, 40);
    await accepte(premiere.ecritures);
    await accepte(serie(a, p, 0, 40, APRES).ecritures);
    await accepte([{ op: 'PATCH', table: 'occupation', id: premiere.o, donnees: { supprime_le: MAINTENANT.toISOString() } }, { op: 'PATCH', table: 'serie', id: premiere.s, donnees: { supprime_le: MAINTENANT.toISOString() } }]);
    await accepte(serie(a, p, 0, 20).ecritures);
    expect(await conflits(p)).toEqual([]);
    const q = await emplacement(a);
    const un = serie(a, q, 0, 20);
    const deux = serie(a, q, 10, 20);
    await accepte([...un.ecritures, ...deux.ecritures]);
    expect((await conflits(q)).map((c) => c.sorte)).toEqual(['chevauchement']);
  });

  it('vieux téléphone, sans position : jamais bloqué ; un PATCH qui déplace une culture sur une autre est gardé, en conflit', async () => {
    const p = await emplacement(a);
    const posee = serie(a, p, 0, 20);
    await accepte(posee.ecritures);
    const ancienne = serie(a, p, null, 40);
    await accepte(ancienne.ecritures);
    await accepte([{ op: 'PATCH', table: 'occupation', id: posee.o, donnees: { longueur_m: 25 } }]);
    expect(await occupation(posee.o)).toMatchObject({ position_m: 0, longueur_m: 25 });
    const autre = serie(a, p, 25, 10);
    await accepte(autre.ecritures);
    await accepte([{ op: 'PATCH', table: 'occupation', id: autre.o, donnees: { position_m: 5 } }]);
    expect(await occupation(autre.o)).toMatchObject({ position_m: 5 });
    expect((await conflits(p)).some((c) => c.sorte === 'chevauchement' && c.occupations.includes(autre.o))).toBe(true);
  });

  it('autre ferme : ni place prise chez elle, ni rien d’appris d’une planche du voisin', async () => {
    const occupee = await emplacement(a);
    const vide = await emplacement(a);
    await accepte(serie(a, occupee, 0, 40).ecritures);
    const surOccupee = serie(b, occupee, 0, 10);
    const surVide = serie(b, vide, 0, 10);
    const r1 = await lot(surOccupee.ecritures, b.jeton);
    const r2 = await lot(surVide.ecritures, b.jeton);
    expect(r1.map((r) => r.motif)).toEqual(r2.map((r) => r.motif));
    const [m1, m2] = [await messages([surOccupee.o]), await messages([surVide.o])];
    expect(m1).toBe(m2);
    expect(m1).not.toMatch(/SECRET|Benoît/);
    // La ferme voisine pose la sienne sans être gênée ; chez A, le conflit ne montre que ses propres cultures.
    await accepte(serie(b, await emplacement(b), 0, 40).ecritures, b.jeton);
    await accepte(serie(a, occupee, 0, 10).ecritures);
    expect((await conflits(occupee))[0]?.occupations).toHaveLength(2);
  });
});
