/**
 * T157 — banc commun des tests « dates réelles » : une base jetable, l'API, une ferme (gérant et équipier), une ferme
 * voisine, et des séries créées PAR L'ENVOI d'un téléphone (PUT série + occupations), comme en vrai.
 * La batavia de T02 : mise en place prévue le 12/04/2027, fin de récolte le 14/06/2027, planches de 30 m.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { creerApp } from '../../app.ts';
import { emettreJetonAcces, genererCleSignature, type ExpediteurCourriel, type TrousseauCles } from '../../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, type BaseJetable } from './base-jetable.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
export const MAINTENANT = new Date('2027-07-01T06:00:00Z');
const muet: ExpediteurCourriel = { envoyer: () => Promise.resolve() };

export const PREVU_DU = '2027-04-12';
export const PREVU_AU = '2027-06-14';

export interface Ecriture {
  readonly op: 'PUT' | 'PATCH';
  readonly table: string;
  readonly id: string;
  readonly donnees: Record<string, unknown>;
}

const PARAMETRES = {
  mode: 'plant_maison',
  densite: { facon: 'ecartement', rangsParPlanche: 3, ecartementSurRangCm: 30 },
  dureePepiniereJours: 28,
  grainesParMotte: 1,
  plantsParMotte: 1,
  pertePepiniere: 10,
  alveolesParPlaque: 77,
  periodeUsage: null,
  typeAbri: 'tunnel',
  dureeAvantRecolteJours: 49,
  fenetreRecolteJours: 14,
  margeSecurite: 10,
  rendementAttendu: null,
  perenne: null,
};

/** Les références d'une ferme. */
export interface References {
  readonly ferme: string;
  readonly saison: string;
  readonly espece: string;
  readonly itineraire: string;
  readonly planches: readonly [string, string, string, string];
}

export async function creerBanc(prefixe: string) {
  const base: BaseJetable = await creerBaseJetable(prefixe);
  const cles: TrousseauCles = { active: await genererCleSignature(`cle-${prefixe}`), precedentes: [] };
  let horloge = MAINTENANT.getTime();
  const app = creerApp({ db: drizzle(base.pool), expediteur: muet, cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant: () => new Date(horloge++), envoisMaxParMinute: 1_000_000 });
  const q = <T extends Record<string, unknown> = Record<string, unknown>>(sql: string, p: readonly unknown[] = []) => base.pool.query<T>(sql, [...p]);

  async function ferme(nom: string): Promise<References> {
    const f = await creerFerme(base.pool, nom);
    const [famille, espece, itineraire, saison, zone] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await q(`INSERT INTO famille (id, ferme_id, nom, delai_retour_minimal_ans, delai_retour_conseille_ans) VALUES ($1, $2, 'Astéracées', 2, 3)`, [famille, f]);
    await q(`INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte) VALUES ($1, $2, $3, 'Laitue', 'legume', false, 'piece')`, [espece, f, famille]);
    await q(`INSERT INTO itineraire (id, ferme_id, espece_id, nom, mode, parametres) VALUES ($1, $2, $3, 'Batavia', 'plant_maison', $4)`, [itineraire, f, espece, JSON.stringify(PARAMETRES)]);
    await q(`INSERT INTO saison (id, ferme_id, nom, debut, fin) VALUES ($1, $2, '2027', '2027-01-01', '2027-12-31')`, [saison, f]);
    await q(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, 'Tunnel 2', 'tunnel')`, [zone, f]);
    const planches = [randomUUID(), randomUUID(), randomUUID(), randomUUID()] as const;
    for (const [i, p] of planches.entries()) await q(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, actif_du) VALUES ($1, $2, $3, $4, 'planche', 30, '2026-01-01')`, [p, f, zone, `P${String(i + 1)}`]);
    return { ferme: f, saison, espece, itineraire, planches };
  }

  const r = await ferme('Jardins de Garonne');
  const voisine = await ferme('Ferme voisine');
  const membre = async (f: string, role: 'gerant' | 'equipier') => {
    const u = await creerUtilisateur(base.pool);
    await ajouterMembre(base.pool, u.id, f, { role });
    return u.id;
  };
  const gerant = await membre(r.ferme, 'gerant');
  const equipier = await membre(r.ferme, 'equipier');
  const voisin = await membre(voisine.ferme, 'gerant');

  async function envoyer(qui: string, ecritures: readonly Ecriture[]): Promise<readonly { table: string; motif: string }[]> {
    const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, qui, MAINTENANT);
    const res = await app.request('/sync/upload', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` }, body: JSON.stringify({ ecritures }) });
    expect(res.status).toBe(200);
    return ((await res.json()) as { refus?: { table: string; motif: string }[] }).refus ?? [];
  }
  /** Envoi qui doit passer en entier. */
  const accepter = async (qui: string, ecritures: readonly Ecriture[]) => {
    expect(await envoyer(qui, ecritures), 'aucun refus').toEqual([]);
  };

  const serie = (x: References = r): Ecriture => ({
    op: 'PUT',
    table: 'serie',
    id: randomUUID(),
    donnees: {
      ferme_id: x.ferme, saison_id: x.saison, espece_id: x.espece, variete_id: null, itineraire_id: x.itineraire, parametres: PARAMETRES,
      ancre_type: 'plantation', ancre_date: PREVU_DU, prevu_semis_pepiniere: '2027-03-15', prevu_mise_en_place: PREVU_DU,
      prevu_debut_recolte: '2027-05-31', prevu_fin_recolte: PREVU_AU, longueur_m: 60, nombre_plants: null, statut: 'prevue', rotation_acceptee: null,
    },
  });
  const occupation = (s: Ecriture, emplacement: string, d: Record<string, unknown> = {}): Ecriture => ({
    op: 'PUT',
    table: 'occupation',
    id: randomUUID(),
    donnees: { ferme_id: s.donnees.ferme_id, emplacement_id: emplacement, serie_id: s.id, plantation_id: null, evenement_id: null, longueur_m: 30, nombre_places: null, position_m: null, prevu_du: PREVU_DU, prevu_au: PREVU_AU, reel_du: null, reel_au: null, ...d },
  });
  /** Une série sur les deux premières planches, déjà sur le serveur. */
  async function creerSerie(x: References = r, qui = gerant) {
    const s = serie(x);
    const occ = [occupation(s, x.planches[0]), occupation(s, x.planches[1])] as const;
    await accepter(qui, [s, ...occ]);
    return { s, occ };
  }

  let pas = 0;
  /** L'événement tel qu'un téléphone l'envoie (listes et détail en texte JSON) ; horodatages croissants. */
  const evenement = (s: Ecriture, type: 'realise' | 'recolte', date: string, planches: readonly string[], detail: unknown, d: Record<string, unknown> = {}, auteur = gerant): Ecriture => ({
    op: 'PUT',
    table: 'evenement',
    id: randomUUID(),
    donnees: {
      ferme_id: s.donnees.ferme_id, auteur_id: auteur, type, date, horodatage: new Date(Date.parse('2027-06-20T06:00:00Z') + 1000 * pas++).toISOString(), source: 'tap', serie_id: s.id, campagne_id: null,
      emplacement_ids: JSON.stringify(planches), note: null, photos: '[]', remplace_sorte: null, remplace_evenement_id: null, detail: JSON.stringify(detail), ...d,
    },
  });
  const planter = (s: Ecriture, date: string, planches: readonly string[], auteur = gerant) => evenement(s, 'realise', date, planches, { etape: 'plantation', quantiteReelle: null }, {}, auteur);
  const arracher = (s: Ecriture, date: string, planches: readonly string[], auteur = gerant) => evenement(s, 'realise', date, planches, { etape: 'arrachage', quantiteReelle: null }, {}, auteur);
  const recolter = (s: Ecriture, date: string, planches: readonly string[]) => evenement(s, 'recolte', date, planches, { quantite: 10, unite: 'piece', categorie: null });
  /** Correction (autre date ou autres planches) ou annulation de la saisie `e`. */
  const remplacer = (e: Ecriture, sorte: 'correction' | 'annulation', d: Record<string, unknown> = {}): Ecriture => ({
    op: 'PUT',
    table: 'evenement',
    id: randomUUID(),
    donnees: { ...e.donnees, horodatage: new Date(Date.parse('2027-06-20T06:00:00Z') + 1000 * pas++).toISOString(), remplace_sorte: sorte, remplace_evenement_id: e.id, ...d },
  });

  /** [reel_du, reel_au] d'une occupation. */
  async function reel(o: Ecriture | string): Promise<[string | null, string | null]> {
    const res = await q<{ du: string | null; au: string | null }>(`SELECT reel_du::text AS du, reel_au::text AS au FROM occupation WHERE id = $1`, [typeof o === 'string' ? o : o.id]);
    const l = res.rows[0];
    if (l === undefined) throw new Error('occupation absente');
    return [l.du, l.au];
  }
  const ligne = async (table: string, id: string) => (await q<{ l: Record<string, unknown> }>(`SELECT to_jsonb(t) AS l FROM ${table} t WHERE id = $1`, [id])).rows[0]?.l;

  return { base, q, r, voisine, gerant, equipier, voisin, envoyer, accepter, serie, occupation, creerSerie, planter, arracher, recolter, evenement, remplacer, reel, ligne };
}

export type Banc = Awaited<ReturnType<typeof creerBanc>>;
