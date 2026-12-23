/**
 * Tests d'acceptation T127 — la grille détaillée dans POST /sync/upload, contre un vrai Postgres.
 * Contrat : packages/core/src/placement/test/contrat-serre-un-batiment.ts.
 */
import { creerGenerateurId } from '@planif/core';
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, type ExpediteurCourriel, type TrousseauCles } from '../auth/index.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from './test/base-jetable.ts';
import { defautsDeForme, jargon } from './test/jargon.ts';
import { GRILLE_GRANDE_SERRE } from '../../../../packages/core/src/placement/test/contrat-serre-un-batiment.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';
const MAINTENANT = new Date('2026-12-23T06:00:00Z');

interface EcritureEnvoyee {
  readonly op: 'PUT' | 'PATCH' | 'DELETE';
  readonly table: string;
  readonly id: string;
  readonly donnees?: Record<string, unknown>;
}
interface ReponseUpload {
  readonly refus: readonly { readonly table: string; readonly id: string; readonly motif: string }[];
}
type Ligne = Record<string, unknown>;

const expediteurMuet: ExpediteurCourriel = { envoyer: () => Promise.resolve() };
let tic = MAINTENANT.getTime() - 60_000;
const nouvelId = creerGenerateurId({ horloge: () => tic++, aleatoire: (n) => crypto.getRandomValues(new Uint8Array(n)) });
let horloge = MAINTENANT.getTime();
const maintenant = (): Date => new Date(horloge++);

decrireAvecBase('T127')('T127 : la grille détaillée dans POST /sync/upload', { timeout: 30_000 }, () => {
  let base: BaseJetable;
  let compteur = 0;
  const unique = (p: string): string => `${p}-${String(++compteur)}`;
  let cles: TrousseauCles;
  let app: ReturnType<typeof creerApp>;
  let gerant: { id: string; jeton: string };
  let equipier: { id: string; jeton: string };
  let ferme: string;
  let fermeVoisine: string;
  const jetonPour = (id: string): Promise<string> => emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, id, MAINTENANT);

  async function envoyer(ecritures: readonly EcritureEnvoyee[], jeton: string): Promise<ReponseUpload> {
    const res = await app.request('/sync/upload', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` },
      body: JSON.stringify({ ecritures }),
    });
    expect(res.status).toBe(200);
    return (await res.json()) as ReponseUpload;
  }
  const accepte = async (ecritures: readonly EcritureEnvoyee[], jeton: string = gerant.jeton): Promise<void> => {
    expect(await envoyer(ecritures, jeton)).toEqual({ refus: [] });
  };

  async function ligne(table: 'zone' | 'batiment', id: string): Promise<Ligne | null> {
    const r = await base.pool.query<{ l: Ligne }>(`SELECT to_jsonb(t) AS l FROM ${table} t WHERE id = $1`, [id]);
    return r.rows[0]?.l ?? null;
  }
  async function dernierMessage(id: string): Promise<string> {
    const r = await base.pool.query<{ message: string }>(`SELECT message FROM refus_synchro WHERE ligne_id = $1 ORDER BY cree_le DESC LIMIT 1`, [id]);
    const message = r.rows[0]?.message ?? '';
    expect(message, `un refus enregistré pour ${id}`).not.toBe('');
    expect(jargon(message), `jargon dans « ${message} »`).toEqual([]);
    expect(defautsDeForme(message), `forme de « ${message} »`).toEqual([]);
    return message;
  }

  const putSerre = (zoneId: string | null, donnees: Record<string, unknown> = {}): EcritureEnvoyee => ({
    op: 'PUT',
    table: 'batiment',
    id: nouvelId(),
    donnees: {
      ferme_id: ferme, nom: unique('Grande serre'), type: 'serre_chapelle', longueur_m: 300.8, largeur_m: 124.8, hauteur_m: 6,
      centre_x_m: 0, centre_y_m: 0, orientation_deg: 0, zone_id: zoneId, nb_chapelles: 13, nb_troncons: 2, largeur_allee_m: 4.8,
      grille_detail: JSON.stringify(GRILLE_GRANDE_SERRE), ...donnees,
    },
  });
  const patch = (table: 'zone' | 'batiment', id: string, donnees: Record<string, unknown>): EcritureEnvoyee => ({ op: 'PATCH', table, id, donnees });
  const detail = (exceptions: unknown): string => JSON.stringify({ ...GRILLE_GRANDE_SERRE, exceptions });
  const putZone = (parente: string, chapelle: number): EcritureEnvoyee => ({
    op: 'PUT',
    table: 'zone',
    id: nouvelId(),
    donnees: { ferme_id: ferme, nom: unique('Kiwis'), zone_parente_id: parente, type_abri: 'serre', surface_m2: null, chapelle_debut: chapelle, chapelle_fin: chapelle, troncon: 2 },
  });

  /** Lot refusé en entier, `ecriture_invalide`, ligne inchangée, message en français. */
  async function refuse(table: 'zone' | 'batiment', e: EcritureEnvoyee, jeton: string = gerant.jeton): Promise<void> {
    const avant = await ligne(table, e.id);
    const reponse = await envoyer([e], jeton);
    expect(reponse.refus.map((r) => [r.id, r.motif])).toEqual([[e.id, 'ecriture_invalide']]);
    expect(await ligne(table, e.id)).toEqual(avant);
    await dernierMessage(e.id);
  }

  async function grandeSerre(): Promise<{ zone: string; serre: EcritureEnvoyee }> {
    const zone = randomUUID();
    await base.pool.query(`INSERT INTO zone (id, ferme_id, nom, type_abri) VALUES ($1, $2, $3, 'serre')`, [zone, ferme, unique('Racine')]);
    const serre = putSerre(zone);
    await accepte([serre]);
    return { zone, serre };
  }

  let serreVoisine: string;
  beforeAll(async () => {
    base = await creerBaseJetable('t127_grille');
    cles = { active: await genererCleSignature('cle-t127'), precedentes: [] };
    app = creerApp({ db: drizzle(base.pool), expediteur: expediteurMuet, cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant, envoisMaxParMinute: 1_000_000 });
    ferme = await creerFerme(base.pool, 'Jardins de Garonne');
    fermeVoisine = await creerFerme(base.pool, 'Ferme voisine');
    const g = await creerUtilisateur(base.pool);
    const e = await creerUtilisateur(base.pool);
    await ajouterMembre(base.pool, g.id, ferme, { role: 'gerant' });
    await ajouterMembre(base.pool, e.id, ferme, { role: 'equipier' });
    await ajouterMembre(base.pool, (await creerUtilisateur(base.pool)).id, fermeVoisine, { role: 'gerant' });
    gerant = { id: g.id, jeton: await jetonPour(g.id) };
    equipier = { id: e.id, jeton: await jetonPour(e.id) };
    for (const f of [ferme, fermeVoisine]) await base.pool.query(`UPDATE ferme SET origine_plan = '{"latitude":44,"longitude":1.5}' WHERE id = $1`, [f]);
    serreVoisine = randomUUID();
    await base.pool.query(
      `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, nb_chapelles, nb_troncons, largeur_allee_m)
       VALUES ($1, $2, 'Serre voisine', 'serre_chapelle', 300.8, 124.8, 6, 0, 0, 0, 13, 2, 4.8)`,
      [serreVoisine, fermeVoisine],
    );
  }, 120_000);

  afterAll(async () => {
    await base.supprimer();
  });

  it('écrite en objet JSON ; un téléphone d’avant qui renomme ou déplace la serre ne la perd pas', async () => {
    const { serre } = await grandeSerre();
    expect((await ligne('batiment', serre.id))?.grille_detail).toEqual(GRILLE_GRANDE_SERRE);
    await accepte([patch('batiment', serre.id, { nom: 'Grande', centre_x_m: 3 })]);
    expect((await ligne('batiment', serre.id))?.grille_detail).toEqual(GRILLE_GRANDE_SERRE);
  });

  it('refusé : longueur changée par un téléphone d’avant, somme fausse, cases qui se chevauchent, texte illisible', async () => {
    const { serre } = await grandeSerre();
    await refuse('batiment', patch('batiment', serre.id, { longueur_m: 280 }));
    await refuse('batiment', patch('batiment', serre.id, { grille_detail: JSON.stringify({ ...GRILLE_GRANDE_SERRE, allees_m: [5] }) }));
    const absente = { troncon: 2, chapelle_debut: 13, chapelle_fin: 13, debut_m: 0, longueur_m: 0 };
    await refuse('batiment', patch('batiment', serre.id, { grille_detail: detail([...GRILLE_GRANDE_SERRE.exceptions, absente]) }));
    await refuse('batiment', patch('batiment', serre.id, { grille_detail: '{' }));
  });

  it('une zone ne se pose pas sur une case absente, et une case occupée ne se réduit pas', async () => {
    const { zone, serre } = await grandeSerre();
    await refuse('zone', putZone(zone, 11));
    const kiwis = putZone(zone, 10);
    await accepte([kiwis]);
    const [, onzeATreize] = GRILLE_GRANDE_SERRE.exceptions;
    await refuse('batiment', patch('batiment', serre.id, { grille_detail: detail([{ troncon: 2, chapelle_debut: 10, chapelle_fin: 10, debut_m: 60, longueur_m: 117.9 }, onzeATreize]) }));
    await refuse('batiment', patch('batiment', serre.id, { grille_detail: detail([{ troncon: 2, chapelle_debut: 10, chapelle_fin: 13, debut_m: 0, longueur_m: 0 }]) }));
  });

  it('isolement : la serre d’une autre ferme reste sans détail ; un équipier ne règle pas la grille', async () => {
    const e = patch('batiment', serreVoisine, { grille_detail: JSON.stringify(GRILLE_GRANDE_SERRE) });
    const reponse = await envoyer([e], gerant.jeton);
    expect(reponse.refus.map((r) => r.id)).toEqual([serreVoisine]);
    expect((await ligne('batiment', serreVoisine))?.grille_detail ?? null).toBeNull();
    const { serre } = await grandeSerre();
    const avant = await ligne('batiment', serre.id);
    expect((await envoyer([patch('batiment', serre.id, { grille_detail: null })], equipier.jeton)).refus).toHaveLength(1);
    expect(await ligne('batiment', serre.id)).toEqual(avant);
  });
});
